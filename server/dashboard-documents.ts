import {jsPDF} from 'jspdf';
import {DashboardError,cents,isTestBooking,zurichDate} from './dashboard-domain.ts';
import type {CashSummary} from '../src/dashboard/types.ts';

const copy:Record<string,string[]>={
 de:['Zahlungsbeleg','Auftrag','Kunde','Zahlung erhalten','Zurückerstattet','Datum','Zahlungsart','Referenz','Banküberweisung','QR-Rechnung','Online-Zahlung','Kein Mehrwertsteuerausweis.','TEST - Keine echte Zahlung'],
 es:['Recibo de pago','Encargo','Cliente','Importe recibido','Devuelto','Fecha','Método de pago','Referencia','Transferencia bancaria','Factura QR','Pago online','No se cobra IVA.','TEST - Sin pago real'],
 en:['Payment receipt','Booking','Customer','Amount received','Refunded','Date','Payment method','Reference','Bank transfer','QR invoice','Online payment','No VAT charged.','TEST - No live payment'],
 fr:['Reçu de paiement','Prestation','Client','Montant reçu','Remboursé','Date','Mode de paiement','Référence','Virement bancaire','Facture QR','Paiement en ligne','Aucune TVA facturée.','TEST - Aucun paiement réel'],
 it:['Ricevuta di pagamento','Incarico','Cliente','Importo ricevuto','Rimborsato','Data','Metodo di pagamento','Riferimento','Bonifico bancario','Fattura QR','Pagamento online','IVA non addebitata.','TEST - Nessun pagamento reale'],
 pt:['Recibo de pagamento','Serviço','Cliente','Montante recebido','Reembolsado','Data','Método de pagamento','Referência','Transferência bancária','Fatura QR','Pagamento online','Não se cobra IVA.','TESTE - Sem pagamento real'],
};
const validAmount=(v:any)=>{if(!cents(v))throw new DashboardError('INVALID_LEDGER',409);return v;};
const at=(v:any)=>typeof v==='number'&&Number.isFinite(v)?v:typeof v==='string'&&Number.isFinite(Date.parse(v))?Date.parse(v):null;
const monthAt=(v:any)=>{const n=at(v);return n===null?null:zurichDate(n).slice(0,7);};
export function assertCashMonth(month:any):string{if(typeof month!=='string'||!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month)||month<'2000-01'||month>'2100-12')throw new DashboardError('INVALID_MONTH');return month;}
export interface CashRow{reference:string;customer:string;kind:'payment'|'refund'|'pending';date:string;amountCents:number;method:string;paymentReference:string}
/** Historical amounts without an immutable financial timestamp stay unallocated. */
export function monthlyCash(records:any[],month:string):{summary:CashSummary;rows:CashRow[]}{
 assertCashMonth(month);const summary:CashSummary={month,currency:'CHF',receivedCents:0,pendingCents:0,refundedCents:0,unallocatedCents:0},rows:CashRow[]=[];
 for(const r of records){
  if(isTestBooking(r))continue;
  const paid=validAmount(r.payment?.amountPaidCents||0),refunded=validAmount(r.payment?.refundedCents||0);if(refunded>paid)throw new DashboardError('INVALID_LEDGER',409);
  const base={reference:String(r.reference||r.bookingId),customer:String(r.customer?.name||'')};
  const append=(kind:CashRow['kind'],amount:number,date:any,method:string,reference='')=>{if(!amount)return;const m=monthAt(date);if(m===null){summary.unallocatedCents+=amount;return;}if(m!==month)return;const dateAt=at(date)!;rows.push({...base,kind,date:new Date(dateAt).toISOString(),amountCents:amount,method,paymentReference:reference});if(kind==='payment')summary.receivedCents+=amount;else if(kind==='refund')summary.refundedCents+=amount;else summary.pendingCents+=amount;};
  const manual=r.payment?.manualPayments||[];let manualTotal=0;
  for(const p of manual){manualTotal+=validAmount(p.amountCents);append('payment',p.amountCents,p.paidAt,p.method,p.reference);}
  if(manualTotal>paid)throw new DashboardError('INVALID_LEDGER',409);
  const extra=r.payment?.extraPayment,extraPaid=['paid','test_paid'].includes(extra?.status)?validAmount(extra.amountCents):0;
  if(extraPaid>paid-manualTotal)throw new DashboardError('INVALID_LEDGER',409);
  append('payment',paid-manualTotal-extraPaid,r.payment?.paidAt,'payrexx',r.payment?.transactionId||'');if(extraPaid)append('payment',extraPaid,extra.paidAt,'payrexx',extra.transactionId||'');
  let allocatedRefunds=0;for(const p of r.payment?.refunds||[])if(p.status==='verified'){allocatedRefunds+=validAmount(p.amountCents);append('refund',p.amountCents,p.verifiedAt,p.method||'payrexx',p.reference||p.providerId||'');}
  if(allocatedRefunds>refunded)throw new DashboardError('INVALID_LEDGER',409);summary.unallocatedCents+=refunded-allocatedRefunds;
  const total=r.workSettlement?.finalTotalCents??r.payment?.totalDueCents;
  if(r.status==='confirmed'&&cents(total)&&total>paid-refunded){const date=r.confirmedAt?`${r.scheduling?.date}T12:00:00Z`:null;append('pending',total-paid+refunded,date,'pending');}
 }
 for(const v of Object.values(summary))if(typeof v==='number'&&!cents(v))throw new DashboardError('LEDGER_OVERFLOW',409);
 return{summary,rows:rows.sort((a,b)=>a.date.localeCompare(b.date)||a.reference.localeCompare(b.reference))};
}
/** Quote cells and neutralize spreadsheet formulas, including after leading whitespace. */
export function cashCsv(rows:CashRow[]):string{
 const cell=(value:unknown)=>{let s=String(value??'').replace(/\u0000/g,'');if(/^[\s\uFEFF]*[=+@\-]/.test(s)||/^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
 return '\uFEFF'+[['reference','customer','kind','date','currency','amount','method','payment_reference'],...rows.map(r=>[r.reference,r.customer,r.kind,r.date,'CHF',(r.amountCents/100).toFixed(2),r.method,r.paymentReference])].map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n';
}
/** Financial event snapshot: no preferences, internal notes, tokens or mutable profile data. */
export function receiptSnapshot(record:any){
 const pick=(value:any,keys:string[])=>Object.fromEntries(keys.filter(key=>value?.[key]!==undefined).map(key=>[key,structuredClone(value[key])]));
 const payment=pick(record.payment,['status','amountPaidCents','refundedCents','paidAt','transactionId']);
 if(Array.isArray(record.payment?.manualPayments))payment.manualPayments=record.payment.manualPayments.map((row:any)=>pick(row,['id','amountCents','method','paidAt','reference']));
 return{...pick(record,['reference','bookingId','mode','language']),isTest:isTestBooking(record),customer:pick(record.customer,['name','email','address','postalCode','city']),payment};
}
/** Caller must authorize ownership first. Only immutable amounts and actual payments enter this PDF. */
export function renderReceiptPdf(record:any,language:string=record.language||'de'):Buffer{
 const paid=validAmount(record.payment?.amountPaidCents||0),refunded=validAmount(record.payment?.refundedCents||0);
 if(!paid||refunded>paid||!['paid','test_paid','refunded','partially_refunded'].includes(record.payment?.status))throw new DashboardError('RECEIPT_UNAVAILABLE',409);
 const t=copy[language]||copy.de,pdf=new jsPDF({unit:'mm',format:'a4',compress:true,putOnlyUsedFonts:true});pdf.setProperties({title:`Kraken PFM - ${t[0]} - ${record.reference}`,author:'Kraken PFM'});pdf.setLanguage((['de','en','es','fr','it','pt'].includes(language)?language:'de') as 'de');
 let y=24;const line=(value:string,size=11,bold=false)=>{pdf.setFont('helvetica',bold?'bold':'normal');pdf.setFontSize(size);const lines=pdf.splitTextToSize(String(value).replace(/[\u0000-\u001f]/g,' '),170);if(y+lines.length*6>275){pdf.addPage();y=22;}pdf.text(lines,20,y);y+=lines.length*6+3;};
 line('KRAKEN PFM',20,true);line('Properties & Facilities Management');line('Seewadelstrasse 3 - 8203 Schaffhausen');line('kai@krakenpfm.ch - +41 77 450 57 05');y+=8;
 if(isTestBooking(record))line(t[12],14,true);line(t[0],18,true);line(`${t[1]}: ${record.reference}`);line(`${t[2]}: ${record.customer?.name||''}`);line(record.customer?.address||'');line(`${record.customer?.postalCode||''} ${record.customer?.city||''}`);line(record.customer?.email||'');y+=4;
 line(`${t[3]}: CHF ${(paid/100).toFixed(2)}`,14,true);if(refunded)line(`${t[4]}: CHF ${(refunded/100).toFixed(2)}`);
 for(const p of record.payment?.manualPayments||[]){const date=at(p.paidAt);line(`${t[5]}: ${date===null?'':zurichDate(date)} - ${t[6]}: ${p.method==='qr_invoice'?t[9]:t[8]}`);line(`${t[7]}: ${p.reference||''} - CHF ${(validAmount(p.amountCents)/100).toFixed(2)}`);}
 if(!(record.payment?.manualPayments||[]).length){line(`${t[6]}: ${t[10]}`);if(record.payment?.paidAt)line(`${t[5]}: ${zurichDate(at(record.payment.paidAt)!)}`);if(record.payment?.transactionId)line(`${t[7]}: ${record.payment.transactionId}`);}
 line(t[11]);return Buffer.from(pdf.output('arraybuffer'));
}
