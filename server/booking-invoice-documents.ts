import { createHash } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { jsPDF } from 'jspdf';
import type { BookingInvoiceDocumentSource } from './booking-invoices.ts';
import type { Locale } from '../integrations/invoices-test/shared/invoice';
import { INVOICE_STATUS, VAT_NOTICE, PAYMENT_METHOD } from '../integrations/invoices-test/shared/invoice.ts';
import { SwissQRBill, SwissQRCode } from 'swissqrbill/svg';
import type { Data as SwissQrData, Language as SwissQrLanguage } from 'swissqrbill/types';
import { isSCORReferenceValid } from 'swissqrbill/utils';
import { validateBookingInvoiceBankSnapshot, bookingBankTestNotices } from './booking-bank-config.ts';
import type { BookingInvoicePaymentDetails as InvoicePaymentDetails } from '../src/invoicing/types.ts';
import { invoiceBrandLogo } from './booking-invoice-brand.ts';

export const MAX_BOOKING_INVOICE_PDF_BYTES = 768 * 1024;
export type BookingInvoiceDocumentKind = 'invoice' | 'receipt';
export interface BookingInvoiceDocument {
  id: string; documentId: string; invoiceId: string; test: boolean; kind: BookingInvoiceDocumentKind; locale: Locale;
  filename: string; sourceHash: string; sha256: string; size: number; bytes: Buffer; createdAt: string;
  translationCopy?: {version:1;originalDocumentId:string;originalSha256:string;paymentPart:boolean};
}
export interface BookingInvoiceArchive {
  get(documentId: string, test: boolean): Promise<BookingInvoiceDocument | null>;
  putIfAbsent(document: BookingInvoiceDocument): Promise<BookingInvoiceDocument>;
}
export interface BookingInvoiceAttachmentDescriptor { documentId:string;sha256:string;filename:string;test:boolean;locale?:Locale; }
export class BookingInvoiceDocumentError extends Error {
  constructor(public readonly code: string) { super(code); this.name = 'BookingInvoiceDocumentError'; }
}
const fail = (code: string): never => { throw new BookingInvoiceDocumentError(code); };
const locales: Locale[] = ['de', 'en', 'es', 'pt', 'it', 'fr'];
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.entries(value).filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, item]) => JSON.stringify(key) + ':' + canonical(item)).join(',') + '}';
  return JSON.stringify(value);
}
const winAnsiExtra = new Set(Array.from('ŒœŠšŸŽžƒˆ˜–—‘’‚“”„†‡•…‰‹›€™'));
/** Core PDF fonts cover the site's six Latin languages. Reject an unsupported
 * customer glyph rather than silently changing a name or printing gibberish. */
function printable(value: unknown): string {
  if (typeof value !== 'string' || value.length > 8000) return fail('INVOICE_DOCUMENT_INVALID_TEXT');
  const text = value.normalize('NFC').replace(/\r\n?/g, '\n').replace(/\t/g, '    ').replace(/\u202f/g, ' ');
  for (const char of text) {
    const code = char.codePointAt(0)!;
    if (char !== '\n' && !(code >= 32 && code <= 126) && !(code >= 160 && code <= 255) && !winAnsiExtra.has(char)) {
      return fail('INVOICE_DOCUMENT_UNSUPPORTED_TEXT');
    }
  }
  return text;
}
const financialManualPayment=(payment:BookingInvoiceDocumentSource['invoice']['payment'])=>payment?.source==='owner_manual'?{
  id:payment.id,amountCents:payment.amountCents,method:payment.method,paidAt:payment.paidAt,source:payment.source,
}:null;
function digestSource(source: BookingInvoiceDocumentSource, kind: BookingInvoiceDocumentKind, locale: Locale) {
  const invoice = source.invoice;
  return hash(canonical({ version: source.documentVersion, agreementHash: source.agreementHash, issuer: source.issuerSnapshot, locale,
    ...(source.brandingVersion===1||source.brandingVersion===2?{brandingVersion:source.brandingVersion}:{}),
    // Firebase account linkage is authorization metadata, not printed financial
    // identity. It can change when a guest claims the same frozen agreement.
    invoice: { id: invoice.id, number: invoice.number, bookingId: invoice.bookingId,
      customer: invoice.customer, serviceAddress: invoice.serviceAddress, serviceName: invoice.serviceName,
      serviceDate: invoice.serviceDate, issuedAt: invoice.issuedAt, dueAt: invoice.dueAt, currency: invoice.currency,
      lines: invoice.lines, totalCents: invoice.totalCents, test: invoice.test },
    // A later provider read updates verifiedAt, not the financial identity.
    // The first archived receipt retains its honest verification timestamp.
    ...(kind === 'receipt' ? { paymentProof: invoice.paymentProof ? {
      transactionId:invoice.paymentProof.transactionId,amountCents:invoice.paymentProof.amountCents,
    } : null,...(financialManualPayment(invoice.payment)?{manualPayment:financialManualPayment(invoice.payment)}:{}),refundedCents: invoice.refundedCents } : {issuanceSnapshot:source.issuanceSnapshot?.payment?{
      ...source.issuanceSnapshot,payment:financialManualPayment(source.issuanceSnapshot.payment),
    }:source.issuanceSnapshot,
      ...(source.bankSnapshot?{bankSnapshot:source.bankSnapshot}:{})}) }));
}
function validateSource(source: BookingInvoiceDocumentSource, locale: Locale): void {
  const invoice = source?.invoice, issuer = source?.issuerSnapshot;
  if(source?.brandingVersion!==undefined&&source.brandingVersion!==1&&source.brandingVersion!==2)return fail('INVOICE_DOCUMENT_INVALID_BRANDING');
  if (source?.documentVersion !== 1 || !/^[a-f0-9]{64}$/.test(source.agreementHash) || !locales.includes(locale) || !invoice || !issuer
    || typeof invoice.test !== 'boolean' || !/^[A-Za-z0-9_-]{1,160}$/.test(invoice.id) || !/^(?:TEST-)?R-\d{4}-\d{4,12}$/.test(invoice.number)
    || invoice.number.startsWith('TEST-') !== invoice.test || invoice.currency !== 'CHF'
    || !Number.isSafeInteger(invoice.totalCents) || invoice.totalCents <= 0 || invoice.totalCents > 99_999_999_999
    || !Array.isArray(invoice.lines) || !invoice.lines.length || invoice.lines.length > 200) return fail('INVOICE_DOCUMENT_INVALID_SOURCE');
  for (const date of [invoice.serviceDate, invoice.issuedAt, invoice.dueAt]) if (typeof date !== 'string' || !Number.isFinite(Date.parse(date))) return fail('INVOICE_DOCUMENT_INVALID_SOURCE');
  for (const field of ['companyName', 'owner', 'address', 'uid', 'email', 'phone', 'updatedAt'] as const) {
    if (!printable(issuer[field]).trim()) return fail('INVOICE_DOCUMENT_INVALID_SOURCE');
  }
  for (const address of [invoice.customer, invoice.serviceAddress]) {
    if (!address) return fail('INVOICE_DOCUMENT_INVALID_SOURCE');
    for (const field of ['name', 'street', 'houseNumber', 'postalCode', 'city', 'country'] as const) {
      if (!printable(address[field]).trim() && field !== 'houseNumber') return fail('INVOICE_DOCUMENT_INVALID_SOURCE');
    }
  }
  printable(invoice.serviceName?.[locale]);
  let sum = 0;
  for (const line of invoice.lines) {
    if (!Number.isFinite(line.quantity) || line.quantity <= 0 || !Number.isSafeInteger(line.unitCents) || !Number.isSafeInteger(line.totalCents)
      || Math.abs(line.unitCents) > 99_999_999_999 || Math.abs(line.totalCents) > 99_999_999_999
      || Math.round(line.quantity * line.unitCents) !== line.totalCents) return fail('INVOICE_DOCUMENT_INVALID_SOURCE');
    printable(line.description?.[locale]); sum += line.totalCents;
    if (!Number.isSafeInteger(sum)) return fail('INVOICE_DOCUMENT_INVALID_SOURCE');
  }
  if (sum !== invoice.totalCents) return fail('INVOICE_DOCUMENT_INVALID_SOURCE');
  const proof=invoice.paymentProof;
  if(proof&&(typeof proof.transactionId!=='string'||!printable(proof.transactionId).trim()||proof.amountCents!==invoice.totalCents
    ||proof.verifiedAt!==null&&(typeof proof.verifiedAt!=='string'||!Number.isFinite(Date.parse(proof.verifiedAt)))))return fail('INVOICE_DOCUMENT_INVALID_SOURCE');
  if(!Number.isSafeInteger(invoice.refundedCents)||invoice.refundedCents<0||invoice.refundedCents>invoice.totalCents)return fail('INVOICE_DOCUMENT_INVALID_SOURCE');
  if(invoice.payment&&(proof||invoice.payment.source!=='owner_manual'||!['bank_transfer','qr_bill','cash','twint_direct'].includes(invoice.payment.method)
    ||invoice.payment.amountCents!==invoice.totalCents||typeof invoice.payment.id!=='string'||!printable(invoice.payment.id).trim()
    ||typeof invoice.payment.paidAt!=='string'||!Number.isFinite(Date.parse(invoice.payment.paidAt))))return fail('INVOICE_DOCUMENT_INVALID_SOURCE');
  const issuance=source.issuanceSnapshot;
  if(issuance&&(!['open','overdue','paid','void','partially_refunded','refunded'].includes(issuance.status)
    ||!Number.isSafeInteger(issuance.refundedCents)||issuance.refundedCents<0||issuance.refundedCents>invoice.totalCents
    ||issuance.paymentProof&&(typeof issuance.paymentProof.transactionId!=='string'||!issuance.paymentProof.transactionId
      ||issuance.paymentProof.amountCents!==invoice.totalCents||issuance.paymentProof.verifiedAt!==null&&!Number.isFinite(Date.parse(issuance.paymentProof.verifiedAt)))))return fail('INVOICE_DOCUMENT_INVALID_SOURCE');
  if(issuance?.payment&&(issuance.payment.source!=='owner_manual'||!['bank_transfer','qr_bill','cash','twint_direct'].includes(issuance.payment.method)
    ||issuance.payment.amountCents!==invoice.totalCents||!printable(issuance.payment.id).trim()||!Number.isFinite(Date.parse(issuance.payment.paidAt))))return fail('INVOICE_DOCUMENT_INVALID_SOURCE');
}

type Copy = { invoice: string; receipt: string; issued: string; due: string; booking: string; billedTo: string; serviceAt: string;
  serviceDate: string; description: string; quantity: string; unit: string; total: string; status: string; transaction: string;
  verifiedAt: string; received: string; refunded: string; noDate: string; test: string; continuation: string; original: string };
const copy: Record<Locale, Copy> = {
  de: { invoice:'Rechnung',receipt:'Zahlungsbeleg',issued:'Ausgestellt',due:'Zahlbar bis',booking:'Auftrag',billedTo:'Rechnung an',serviceAt:'Leistungsort',serviceDate:'Leistungsdatum',description:'Leistung',quantity:'Menge',unit:'Einzelpreis',total:'Gesamtbetrag',status:'Status',transaction:'Payrexx-Transaktion',verifiedAt:'Verifiziert am',received:'Verifizierter Zahlungseingang',refunded:'Zurückerstattet',noDate:'Verifizierungszeitpunkt nicht verfügbar',test:'TEST - KEINE ECHTE RECHNUNG ODER ZAHLUNG',continuation:'Fortsetzung',original:'Die ursprüngliche Rechnung bleibt unverändert. Den aktuellen Zahlungsstatus finden Sie im Kundenbereich.' },
  en: { invoice:'Invoice',receipt:'Payment receipt',issued:'Issued',due:'Payable by',booking:'Order',billedTo:'Billed to',serviceAt:'Service address',serviceDate:'Service date',description:'Service',quantity:'Quantity',unit:'Unit price',total:'Total amount',status:'Status',transaction:'Payrexx transaction',verifiedAt:'Verified on',received:'Verified payment received',refunded:'Refunded',noDate:'Verification time unavailable',test:'TEST - NO REAL INVOICE OR PAYMENT',continuation:'Continued',original:'The original invoice remains unchanged. The customer area shows the current payment status.' },
  es: { invoice:'Factura',receipt:'Justificante de pago',issued:'Emitida',due:'Pagar hasta el',booking:'Encargo',billedTo:'Facturado a',serviceAt:'Dirección del servicio',serviceDate:'Fecha del servicio',description:'Servicio',quantity:'Cantidad',unit:'Precio unitario',total:'Importe total',status:'Estado',transaction:'Transacción de Payrexx',verifiedAt:'Verificado el',received:'Pago recibido y verificado',refunded:'Reembolsado',noDate:'Fecha de verificación no disponible',test:'PRUEBA - SIN FACTURA NI PAGO REALES',continuation:'Continuación',original:'La factura original se conserva sin cambios. Consulte el estado actual del pago en su área de cliente.' },
  pt: { invoice:'Fatura',receipt:'Comprovativo de pagamento',issued:'Emitida',due:'Pagar até',booking:'Serviço',billedTo:'Faturado a',serviceAt:'Morada do serviço',serviceDate:'Data do serviço',description:'Serviço',quantity:'Quantidade',unit:'Preço unitário',total:'Montante total',status:'Estado',transaction:'Transação Payrexx',verifiedAt:'Verificado em',received:'Pagamento recebido e verificado',refunded:'Reembolsado',noDate:'Data de verificação indisponível',test:'TESTE - SEM FATURA OU PAGAMENTO REAIS',continuation:'Continuação',original:'A fatura original permanece inalterada. Consulte o estado atual do pagamento na sua área de cliente.' },
  it: { invoice:'Fattura',receipt:'Ricevuta di pagamento',issued:'Emessa',due:'Da pagare entro',booking:'Incarico',billedTo:'Fatturato a',serviceAt:'Indirizzo del servizio',serviceDate:'Data del servizio',description:'Servizio',quantity:'Quantità',unit:'Prezzo unitario',total:'Importo totale',status:'Stato',transaction:'Transazione Payrexx',verifiedAt:'Verificato il',received:'Pagamento ricevuto e verificato',refunded:'Rimborsato',noDate:'Data di verifica non disponibile',test:'TEST - NESSUNA FATTURA O PAGAMENTO REALE',continuation:'Segue',original:'La fattura originale rimane invariata. L’area clienti mostra lo stato attuale del pagamento.' },
  fr: { invoice:'Facture',receipt:'Justificatif de paiement',issued:'Émise',due:'À payer avant le',booking:'Prestation',billedTo:'Facturé à',serviceAt:'Adresse de la prestation',serviceDate:'Date de la prestation',description:'Prestation',quantity:'Quantité',unit:'Prix unitaire',total:'Montant total',status:'Statut',transaction:'Transaction Payrexx',verifiedAt:'Vérifié le',received:'Paiement reçu et vérifié',refunded:'Remboursé',noDate:'Date de vérification indisponible',test:'TEST - AUCUNE FACTURE OU PAIEMENT RÉEL',continuation:'Suite',original:'La facture originale reste inchangée. L’espace client indique le statut actuel du paiement.' },
};
const localeTags: Record<Locale,string> = { de:'de-CH',en:'en-GB',es:'es-ES',pt:'pt-PT',it:'it-CH',fr:'fr-CH' };
const manualCopy:Record<Locale,{confirmed:string;paidAt:string;reference:string;method:string}>={
  de:{confirmed:'Manuell bestätigter Zahlungseingang',paidAt:'Gutschrift am',reference:'Zahlungsreferenz',method:'Zahlungsart'},
  en:{confirmed:'Payment confirmed manually',paidAt:'Credited on',reference:'Payment reference',method:'Payment method'},
  es:{confirmed:'Pago confirmado manualmente',paidAt:'Fecha del abono',reference:'Referencia del abono',method:'Forma de pago'},
  pt:{confirmed:'Pagamento confirmado manualmente',paidAt:'Data do crédito',reference:'Referência do pagamento',method:'Meio de pagamento'},
  it:{confirmed:'Pagamento confermato manualmente',paidAt:'Data dell’accredito',reference:'Riferimento del pagamento',method:'Modalità di pagamento'},
  fr:{confirmed:'Paiement confirmé manuellement',paidAt:'Date du crédit',reference:'Référence du paiement',method:'Moyen de paiement'},
};
const money = (cents:number,locale:Locale) => printable(new Intl.NumberFormat(localeTags[locale],{style:'currency',currency:'CHF',currencyDisplay:'code'}).format(cents/100));
const date = (value:string,locale:Locale) => printable(new Intl.DateTimeFormat(localeTags[locale],{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'Europe/Zurich'}).format(new Date(value)));

export interface BookingInvoiceQrPaymentDetails extends InvoicePaymentDetails {
  qrAmountCents:number;
  qrSvg:string;paymentPartSvg:string;slipLanguage:SwissQrLanguage;
  validation:{ibanChecksumValid:true;referenceChecksumValid:true|null;ownershipVerified:false;sixPortalChecked:false};
}
const slipLanguage=(locale:Locale):SwissQrLanguage=>({de:'DE',en:'EN',es:'EN',pt:'EN',it:'IT',fr:'FR'} as const)[locale];
const qrNotice:Record<SwissQrLanguage,string>={DE:'NICHT ZUR ZAHLUNG VERWENDEN',EN:'DO NOT USE FOR PAYMENT',FR:'NE PAS UTILISER POUR LE PAIEMENT',IT:'NON UTILIZZARE PER IL PAGAMENTO',RM:'BETG DUVRAR PER IL PAJAMENT'};
function qrAddress(value:BookingInvoiceDocumentSource['invoice']['customer']){
  const lengths={name:70,street:70,houseNumber:16,postalCode:16,city:35,country:2} as const;
  for(const field of Object.keys(lengths) as Array<keyof typeof lengths>){
    const text=printable(value[field]);
    if(text.length>lengths[field]||text.includes('\n')||(!text.trim()&&field!=='houseNumber'))return fail('INVOICE_QR_INVALID_ADDRESS');
  }
  if(!/^[A-Z]{2}$/.test(value.country))return fail('INVOICE_QR_INVALID_ADDRESS');
  // Keep an unparsed guest street intact. Never infer a house/flat number.
  return{name:value.name,address:value.street,buildingNumber:value.houseNumber,zip:value.postalCode,city:value.city,country:value.country};
}
function qrForSource(source:BookingInvoiceDocumentSource,locale:Locale){
  if(!source.bankSnapshot)return fail('INVOICE_BANK_NOT_CONFIGURED');
  const invoice=source.invoice,mode=invoice.test?'test':'live';
  const snapshot=validateBookingInvoiceBankSnapshot(source.bankSnapshot,invoice.number,mode);
  // A zero-amount TEST notification must retain an official SIX notice inside
  // the encoded message. Its payment-part language follows that frozen notice.
  const testLanguage=snapshot.version===2&&invoice.test?Object.entries(bookingBankTestNotices).find(([,notice])=>notice===snapshot.paymentMessage)?.[0] as SwissQrLanguage|undefined:undefined;
  if(snapshot.version===2&&invoice.test&&!testLanguage)return fail('INVOICE_QR_INVALID_TEST_MESSAGE');
  const language=testLanguage||slipLanguage(locale);
  if(snapshot.paymentReferenceType==='SCOR'&&!isSCORReferenceValid(snapshot.paymentReference))return fail('INVOICE_QR_INVALID_REFERENCE');
  const data:SwissQrData={currency:'CHF',amount:invoice.test?0:invoice.totalCents/100,
    creditor:{...qrAddress(snapshot.bank),account:snapshot.bank.iban},debtor:qrAddress(invoice.customer),
    // The official SDK treats an empty string as SCOR. NON requires the
    // reference property to be absent; its payload reference field stays blank.
    ...(snapshot.paymentReferenceType==='SCOR'?{reference:snapshot.paymentReference}:{}),
    message:snapshot.version===2?snapshot.paymentMessage:invoice.test?qrNotice[language]:invoice.number};
  const slip=new SwissQRBill(data,{language,fontName:'Helvetica',outlines:true,scissors:false});
  const code=new SwissQRCode(data);
  // Independent serializer for decoder comparison. The library creates/validates
  // the actual symbol; this is not an alternative QR encoder.
  const address=(value:NonNullable<SwissQrData['debtor']>)=>['S',value.name,value.address,String(value.buildingNumber||''),String(value.zip),value.city,value.country];
  const payload=['SPC','0200','1',snapshot.bank.iban,...address(data.creditor),...Array(7).fill(''),data.amount!.toFixed(2),'CHF',...address(data.debtor!),
    snapshot.paymentReferenceType,snapshot.paymentReference,data.message!,'EPD'].join('\n');
  return{snapshot,data,slip,code,language,payload};
}
function standaloneQrSvg(code:SwissQRCode,testNotice=false):string{
  // SwissQRCode intentionally supplies only its 46 mm symbol. Give the private
  // screen image an opaque 5 mm quiet zone independently of page CSS/background.
  code.element.setAttribute('x','5mm');code.element.setAttribute('y','5mm');
  // Keep the TEST marker outside the symbol and its full 5 mm quiet zone.
  // It must never modify a mandatory routing message encoded in the symbol.
  if(testNotice)return '<svg xmlns="http://www.w3.org/2000/svg" width="56mm" height="64mm"><rect width="56mm" height="64mm" fill="white"/>'+code.toString()+'<text x="28mm" y="61mm" font-family="sans-serif" font-size="2.8mm" text-anchor="middle" fill="black">TEST - NOT FOR PAYMENT</text></svg>';
  return '<svg xmlns="http://www.w3.org/2000/svg" width="56mm" height="56mm"><rect width="56mm" height="56mm" fill="white"/>'+code.toString()+'</svg>';
}
/** Must be called only after the existing invoice ownership check. Bank facts
 * are never part of public config, list DTOs, or an unauthenticated SVG URL. */
export function bookingInvoicePaymentDetails(source:BookingInvoiceDocumentSource,locale:Locale=source.invoice.locale):BookingInvoiceQrPaymentDetails {
  validateSource(source,locale);
  const invoice=source.invoice;
  if(!['open','overdue'].includes(invoice.status)||invoice.paymentReviewCode||invoice.paymentProof||invoice.payment||invoice.refundedCents)return fail('INVOICE_BANK_PAYMENT_NOT_AVAILABLE');
  const qr=qrForSource(source,locale);
  return{invoiceId:invoice.id,number:invoice.number,test:invoice.test,currency:'CHF',totalCents:invoice.totalCents,dueAt:invoice.dueAt,qrAmountCents:invoice.test?0:invoice.totalCents,
    paymentReference:qr.snapshot.paymentReference,paymentReferenceType:qr.snapshot.paymentReferenceType,...(qr.snapshot.version===2?{paymentMessage:qr.snapshot.paymentMessage}:{}),source:qr.snapshot.source,ibanChecksumValid:true,ownershipVerified:false,
    bank:{holderName:qr.snapshot.bank.name,...(qr.snapshot.bank.bankName?{bankName:qr.snapshot.bank.bankName}:{}),iban:qr.snapshot.bank.iban},qrSvg:standaloneQrSvg(qr.code,invoice.test&&qr.snapshot.version===2),paymentPartSvg:qr.slip.toString(),slipLanguage:qr.language,
    validation:{ibanChecksumValid:true,referenceChecksumValid:qr.snapshot.paymentReferenceType==='SCOR'?true:null,ownershipVerified:false,sixPortalChecked:false}};
}

/** Translate only the official library's documented SVG shapes into jsPDF
 * vectors. No QR geometry, bill text, layout or algorithm is reimplemented. */
function drawOfficialSlip(doc:jsPDF,element:SVGElement,top:number){
  const mm=72/25.4,px=72/96,width=210*mm,height=105*mm;
  const unit=(value:string|null,extent=0):number=>{
    if(value===null||value==='')return 0;
    const found=/^(-?\d+(?:\.\d+)?)(mm|pt|px|%)?$/.exec(value);if(!found)return fail('INVOICE_QR_SVG_UNSUPPORTED');
    return Number(found[1])*(found[2]==='mm'?mm:found[2]==='pt'?1:found[2]==='%'?extent/100:px);
  };
  const attr=(el:Element,key:string)=>el.getAttribute(key);
  const textValue=(el:Element)=>Array.from(el.childNodes).filter(node=>node.nodeType===3).map(node=>node.textContent||'').join('');
  const drawText=(el:Element,originX:number,originY:number)=>{
    let x=originX+unit(attr(el,'x')),y=originY+unit(attr(el,'y'))+unit(attr(el,'dy'));
    const paint=(node:Element)=>{
      if(node!==el){
        if(attr(node,'x')!==null)x=originX+unit(attr(node,'x'));
        if(attr(node,'y')!==null)y=originY+unit(attr(node,'y'));
        y+=unit(attr(node,'dy'));
      }
      const size=unit(attr(node,'font-size')||attr(el,'font-size')||'12px');
      doc.setFont('helvetica',attr(node,'font-weight')==='bold'?'bold':'normal').setFontSize(size).setTextColor(0,0,0);
      const text=printable(textValue(node));
      const anchor=attr(node,'text-anchor')||attr(el,'text-anchor');
      if(text)doc.text(text,x,y,{align:anchor==='end'?'right':anchor==='middle'?'center':'left'});
      x+=doc.getTextWidth(text);
    };
    if(textValue(el))paint(el);
    for(const span of Array.from(el.children)){if(span.tagName.toLowerCase()!=='tspan')return fail('INVOICE_QR_SVG_UNSUPPORTED');paint(span);}
  };
  const visit=(el:Element,x:number,y:number,w:number,h:number)=>{
    const tag=el.tagName.toLowerCase();
    if(tag==='svg'){
      const nextX=x+unit(attr(el,'x')),nextY=y+unit(attr(el,'y'));
      const nextW=attr(el,'width')?unit(attr(el,'width'),w):w,nextH=attr(el,'height')?unit(attr(el,'height'),h):h;
      for(const child of Array.from(el.children))visit(child,nextX,nextY,nextW,nextH);
    }else if(tag==='rect'){
      const fill=attr(el,'fill');if(!['black','#000','#000000','white','#fff','#ffffff'].includes(fill||''))return fail('INVOICE_QR_SVG_UNSUPPORTED');
      const white=['white','#fff','#ffffff'].includes(fill!),colour=white?255:0;doc.setFillColor(colour,colour,colour);
      doc.rect(x+unit(attr(el,'x')),y+unit(attr(el,'y')),unit(attr(el,'width'),w),unit(attr(el,'height'),h),'F');
    }else if(tag==='line'){
      doc.setDrawColor(0).setLineWidth(unit(attr(el,'stroke-width')||'1px'));
      doc.setLineDashPattern(attr(el,'stroke-dasharray')?[unit(attr(el,'stroke-dasharray'))]:[],0);
      doc.line(x+unit(attr(el,'x1')),y+unit(attr(el,'y1')),x+unit(attr(el,'x2')),y+unit(attr(el,'y2')));doc.setLineDashPattern([],0);
    }else if(tag==='text')drawText(el,x,y);
    else return fail('INVOICE_QR_SVG_UNSUPPORTED');
  };
  visit(element,0,top,width,height);
  doc.setDrawColor(0).setLineWidth(0.5).setLineDashPattern([2,2],0).line(0,top,width,top).setLineDashPattern([],0);
}

/** Existing invoices without a frozen bank snapshot keep their original
 * renderer path. New eligible invoices append the official Swiss payment part. */
const translatedCopyLabel:Record<Locale,string>={de:'Übersetzte Kopie',en:'Translated copy',es:'Copia traducida',pt:'Cópia traduzida',it:'Copia tradotta',fr:'Copie traduite'};
const statusAtIssuanceLabel:Record<Locale,string>={de:'Status bei Ausstellung',en:'Status when issued',es:'Estado al emitirse',pt:'Estado na emissão',it:'Stato all’emissione',fr:'Statut à l’émission'};
export function renderBookingInvoicePdf(source:BookingInvoiceDocumentSource,kind:BookingInvoiceDocumentKind,locale:Locale=source.invoice.locale,options?:{translationCopy?:boolean;translationPaymentPart?:boolean}):Buffer {
  if(source.brandingVersion===2)return renderBookingInvoicePdfV2(source,kind,locale,options);
  validateSource(source,locale);
  const invoice=source.invoice,c=copy[locale],issuer=source.issuerSnapshot;
  if(!['invoice','receipt'].includes(kind))return fail('INVOICE_DOCUMENT_INVALID_KIND');
  const proof=invoice.paymentProof;
  const manual=financialManualPayment(invoice.payment);
  const verifiedOnline=proof&&printable(proof.transactionId).trim()&&proof.amountCents===invoice.totalCents
    &&(proof.verifiedAt===null||Number.isFinite(Date.parse(proof.verifiedAt)));
  if(kind==='receipt'&&(!['paid','partially_refunded','refunded'].includes(invoice.status)||!verifiedOnline&&!manual))return fail('INVOICE_RECEIPT_NOT_VERIFIED');
  const doc=new jsPDF({unit:'pt',format:'a4',compress:false});
  const width=doc.internal.pageSize.getWidth(),height=doc.internal.pageSize.getHeight(),left=42,right=width-42;
  doc.setCreationDate(new Date(invoice.issuedAt));
  doc.setFileId(digestSource(source,kind,locale).slice(0,32));
  doc.setProperties({title:`${kind==='invoice'?c.invoice:c.receipt} ${invoice.number}`,author:issuer.companyName,creator:'Kraken PFM'});
  let y=44;
  const lineHeight=14;
  const text=(value:string,x:number,at:number,options?:{align?:'left'|'right'})=>doc.text(printable(value),x,at,options);
  const startPage=()=>{doc.addPage();y=44;doc.setFont('helvetica','bold').setFontSize(11).setTextColor(5,41,75);text(`${invoice.number} · ${c.continuation}`,left,y);y+=28;};
  const ensure=(space:number)=>{if(y+space>height-55)startPage();};
  const paragraph=(value:string,size=10,bold=false)=>{
    doc.setFont('helvetica',bold?'bold':'normal').setFontSize(size).setTextColor(5,41,75);
    const lines=doc.splitTextToSize(printable(value),right-left) as string[];
    for(const line of lines){ensure(lineHeight);text(line,left,y);y+=lineHeight;}y+=5;
  };
  if(source.brandingVersion===1){
    const logoWidth=90,logoHeight=logoWidth*invoiceBrandLogo.height/invoiceBrandLogo.width;
    doc.addImage(invoiceBrandLogo.dataUri,'PNG',left,32,logoWidth,logoHeight,'kraken-original-logo','FAST');
    doc.setFont('helvetica','normal').setFontSize(11).setTextColor(5,41,75);
    text('Properties & Facilities Management',left+108,53);
    y=82;paragraph(issuer.companyName,10,true);
  }else paragraph(issuer.companyName,14,true);
  paragraph([issuer.address,issuer.uid,issuer.email,issuer.phone].join(' · '),8);
  if(invoice.test)paragraph(c.test,9,true);
  y+=7;paragraph(`${kind==='invoice'?c.invoice:c.receipt} ${invoice.number}`,21,true);
  if(options?.translationCopy)paragraph(translatedCopyLabel[locale],10,true);
  paragraph(`${c.booking}: ${invoice.bookingId}`,9);
  paragraph(`${c.issued}: ${date(invoice.issuedAt,locale)}${kind==='invoice'?` · ${c.due}: ${date(invoice.dueAt,locale)}`:''}`,9);
  y+=8;
  const address=(label:string,value:typeof invoice.customer)=>paragraph(`${label}\n${value.name}\n${value.street} ${value.houseNumber}\n${value.postalCode} ${value.city} · ${value.country}`,10);
  address(c.billedTo,invoice.customer);
  address(c.serviceAt,invoice.serviceAddress);
  paragraph(`${printable(invoice.serviceName[locale])} · ${c.serviceDate}: ${date(invoice.serviceDate,locale)}`,11,true);
  y+=8;
  if(kind==='invoice'){
    const columns=()=>{ensure(30);doc.setFont('helvetica','bold').setFontSize(8);text(c.description,left,y);text(c.quantity,360,y,{align:'right'});text(c.unit,455,y,{align:'right'});text(c.total,right,y,{align:'right'});y+=18;};
    columns();
    for(const row of invoice.lines){
      doc.setFont('helvetica','normal').setFontSize(9);
      const lines=doc.splitTextToSize(printable(row.description[locale]),275) as string[];
      lines.forEach((line,index)=>{
        if(y+lineHeight>height-55){startPage();columns();doc.setFont('helvetica','normal').setFontSize(9);}
        text(line,left,y);
        if(index===0){text(new Intl.NumberFormat(localeTags[locale],{maximumFractionDigits:3}).format(row.quantity),360,y,{align:'right'});text(money(row.unitCents,locale),455,y,{align:'right'});text(money(row.totalCents,locale),right,y,{align:'right'});}
        y+=lineHeight;
      });y+=9;
    }
    y+=8;paragraph(`${c.total}: ${money(invoice.totalCents,locale)}`,15,true);
    if(source.issuanceSnapshot){
      paragraph(`${c.status}: ${INVOICE_STATUS[source.issuanceSnapshot.status][locale]}`,10);
      const issuedProof=source.issuanceSnapshot.paymentProof;
      if(issuedProof){paragraph(`${c.transaction}: ${issuedProof.transactionId}`,9);paragraph(issuedProof.verifiedAt?`${c.verifiedAt}: ${date(issuedProof.verifiedAt,locale)}`:c.noDate,9);}
      const issuedManual=financialManualPayment(source.issuanceSnapshot.payment);
      if(issuedManual){paragraph(manualCopy[locale].confirmed,9);paragraph(`${manualCopy[locale].paidAt}: ${date(issuedManual.paidAt,locale)}`,9);}
      if(source.issuanceSnapshot.refundedCents)paragraph(`${c.refunded}: ${money(source.issuanceSnapshot.refundedCents,locale)}`,10);
    }
    paragraph(VAT_NOTICE[locale],9);
    paragraph(c.original,9);
  }else{
    paragraph(`${c.received}: ${money(manual?.amountCents??proof!.amountCents,locale)}`,15,true);
    if(manual){
      const m=manualCopy[locale];paragraph(m.confirmed,10,true);paragraph(`${m.method}: ${PAYMENT_METHOD[manual.method][locale]}`,10);
      paragraph(`${m.reference}: ${manual.id}`,10);paragraph(`${m.paidAt}: ${date(manual.paidAt,locale)}`,10);
    }else{
      paragraph(`${c.transaction}: ${proof!.transactionId}`,10);
      paragraph(proof!.verifiedAt?`${c.verifiedAt}: ${date(proof!.verifiedAt,locale)}`:c.noDate,10);
    }
    paragraph(`${c.status}: ${INVOICE_STATUS[invoice.status][locale]}`,10);
    if(invoice.refundedCents)paragraph(`${c.refunded}: ${money(invoice.refundedCents,locale)}`,11,true);
    paragraph(VAT_NOTICE[locale],9);
  }
  const issued=source.issuanceSnapshot;
  const hasPaymentPart=kind==='invoice'&&!!source.bankSnapshot&&(options?.translationCopy?options.translationPaymentPart===true:issued?['open','overdue'].includes(issued.status)&&!issued.payment&&!issued.paymentProof&&!issued.refundedCents:
    ['open','overdue'].includes(invoice.status)&&!invoice.payment&&!invoice.paymentProof&&!invoice.refundedCents);
  if(hasPaymentPart){
    const qr=qrForSource(source,locale),top=height-105*72/25.4;
    if(y+18>top-12)startPage();
    // The standardised part has its own complete official text and geometry.
    drawOfficialSlip(doc,qr.slip.element,top);
  }
  const pages=doc.getNumberOfPages();
  for(let page=1;page<=pages;page++){
    doc.setPage(page);doc.setFont('helvetica','normal').setFontSize(8).setTextColor(90,108,125);
    // Never print the site's footer over the Swiss 210 x 105 mm payment part.
    if(hasPaymentPart&&page===pages)text(`${invoice.number} · ${page}/${pages}`,left,20);
    else text(`${invoice.number} · ${page}/${pages}`,left,height-26);
  }
  const bytes=Buffer.from(doc.output('arraybuffer'));
  if(bytes.length>MAX_BOOKING_INVOICE_PDF_BYTES)return fail('INVOICE_DOCUMENT_TOO_LARGE');
  return bytes;
}

/** Layout 2 is selected only by a version frozen on a newly issued invoice.
 * Historical layouts above remain unchanged, including their original bytes. */
function renderBookingInvoicePdfV2(source:BookingInvoiceDocumentSource,kind:BookingInvoiceDocumentKind,locale:Locale,options?:{translationCopy?:boolean;translationPaymentPart?:boolean}):Buffer{
  validateSource(source,locale);
  if(!['invoice','receipt'].includes(kind))return fail('INVOICE_DOCUMENT_INVALID_KIND');
  const invoice=source.invoice,issuer=source.issuerSnapshot,c=copy[locale],proof=invoice.paymentProof,manual=financialManualPayment(invoice.payment);
  if(kind==='receipt'&&(!['paid','partially_refunded','refunded'].includes(invoice.status)||!proof&&!manual))return fail('INVOICE_RECEIPT_NOT_VERIFIED');
  const doc=new jsPDF({unit:'pt',format:'a4',compress:false}),width=doc.internal.pageSize.getWidth(),height=doc.internal.pageSize.getHeight();
  const left=42,right=width-42,content=right-left,navy:[number,number,number]=[5,41,75],muted:[number,number,number]=[83,105,124];
  doc.setCreationDate(new Date(invoice.issuedAt));doc.setFileId(digestSource(source,kind,locale).slice(0,32));
  doc.setProperties({title:`${kind==='invoice'?c.invoice:c.receipt} ${invoice.number}`,author:issuer.companyName,creator:'Kraken PFM'});
  const write=(value:string,x:number,y:number,size=9,bold=false,align:'left'|'right'='left')=>{
    doc.setFont('helvetica',bold?'bold':'normal').setFontSize(size).setTextColor(...navy);doc.text(printable(value),x,y,{align});
  };
  const wrapped=(value:string,maxWidth:number,size=9):string[]=>{doc.setFont('helvetica','normal').setFontSize(size);return doc.splitTextToSize(printable(value),maxWidth) as string[];};
  let y=0;
  const nextPage=()=>{doc.addPage();write(`${invoice.number} · ${c.continuation}`,left,40,10,true);y=65;};
  const ensure=(space:number)=>{if(y+space>height-55)nextPage();};
  const paragraph=(value:string,size=9,bold=false)=>{for(const line of wrapped(value,content,size)){ensure(13);write(line,left,y,size,bold);y+=13;}y+=2;};
  const logoWidth=92;doc.addImage(invoiceBrandLogo.dataUri,'PNG',left,32,logoWidth,logoWidth*invoiceBrandLogo.height/invoiceBrandLogo.width,'kraken-original-logo','FAST');
  write(kind==='invoice'?c.invoice:c.receipt,right,44,18,true,'right');write(invoice.number,right,63,11,false,'right');
  write(`${c.issued}: ${date(invoice.issuedAt,locale)}`,right,82,8.5,false,'right');
  if(kind==='invoice')write(`${c.due}: ${date(invoice.dueAt,locale)}`,right,96,8.5,false,'right');
  if(options?.translationCopy)write(translatedCopyLabel[locale],left,93,9,true);
  y=invoice.test?141:120;
  if(invoice.test){doc.setFillColor(255,245,220).roundedRect(left,109,content,18,4,4,'F');write(c.test,left+8,121,8,true);}
  paragraph(issuer.companyName,10,true);paragraph(issuer.address,8.5);paragraph(`${issuer.uid} · ${issuer.email} · ${issuer.phone}`,8);
  y+=10;
  const gap=16,panelWidth=(content-gap)/2,padding=12;
  const panelLines=(a:typeof invoice.customer)=>[...wrapped(a.name,panelWidth-padding*2,9.5),...wrapped(`${a.street} ${a.houseNumber}`.trim(),panelWidth-padding*2,9.5),...wrapped(`${a.postalCode} ${a.city} · ${a.country}`,panelWidth-padding*2,9.5)];
  const sameAddress=canonical(invoice.customer)===canonical(invoice.serviceAddress);
  const sameAddressLabel:Record<Locale,string>={de:'Wie Rechnungsadresse',en:'Same as billing address',es:'Misma dirección de facturación',pt:'Mesma morada de faturação',it:'Come l’indirizzo di fatturazione',fr:'Identique à l’adresse de facturation'};
  const billLines=panelLines(invoice.customer),serviceLines=sameAddress?wrapped(sameAddressLabel[locale],panelWidth-padding*2,9.5):panelLines(invoice.serviceAddress),panelHeight=Math.max(76,Math.max(billLines.length,serviceLines.length)*13+35);
  ensure(panelHeight+32);
  for(const [x,title,lines] of [[left,c.billedTo,billLines],[left+panelWidth+gap,c.serviceAt,serviceLines]] as Array<[number,string,string[]]>){
    doc.setFillColor(247,250,251).setDrawColor(218,229,236).setLineWidth(.5).roundedRect(x,y,panelWidth,panelHeight,7,7,'FD');
    write(title,x+padding,y+18,8.5,true);lines.forEach((line,index)=>write(line,x+padding,y+36+13*index,9.5,index===0));
  }
  y+=panelHeight+19;paragraph(`${invoice.serviceName[locale]} · ${c.serviceDate}: ${date(invoice.serviceDate,locale)}`,9.5,true);y+=7;
  if(kind==='invoice'){
    const tableHeader=()=>{ensure(30);doc.setFillColor(234,241,246).roundedRect(left,y,content,25,4,4,'F');write(c.description,left+10,y+16,8,true);write(c.quantity,366,y+16,8,true,'right');write(c.unit,455,y+16,8,true,'right');write(c.total,right-10,y+16,8,true,'right');y+=34;};
    tableHeader();
    for(const row of invoice.lines){
      const lines=wrapped(row.description[locale],275,9);let offset=0,first=true;
      while(offset<lines.length){
        let capacity=Math.floor((height-65-y-10)/13);if(capacity<1){nextPage();tableHeader();capacity=Math.floor((height-65-y-10)/13);}
        const chunk=lines.slice(offset,offset+capacity),rowHeight=Math.max(32,chunk.length*13+13);
        chunk.forEach((line,index)=>write(line,left+10,y+13*index,9));
        if(first){write(new Intl.NumberFormat(localeTags[locale],{maximumFractionDigits:3}).format(row.quantity),366,y,9,false,'right');write(money(row.unitCents,locale),455,y,9,false,'right');write(money(row.totalCents,locale),right-10,y,9,false,'right');first=false;}
        y+=rowHeight;doc.setDrawColor(225,233,239).setLineWidth(.4).line(left,y-9,right,y-9);offset+=chunk.length;
        if(offset<lines.length){nextPage();tableHeader();}
      }
    }
    y+=10;ensure(92);
    doc.setFillColor(238,247,243).roundedRect(right-235,y,235,52,7,7,'F');write(c.total,right-223,y+17,8.5,true);write(money(invoice.totalCents,locale),right-12,y+39,18,true,'right');
    write(VAT_NOTICE[locale],left,y+18,8.5);y+=64;
    const atIssuance=source.issuanceSnapshot;
    if(atIssuance)paragraph(`${statusAtIssuanceLabel[locale]}: ${INVOICE_STATUS[atIssuance.status][locale]}`,9);
    paragraph(c.original,8.5);
  }else{
    ensure(150);doc.setFillColor(238,247,243).roundedRect(left,y,content,58,7,7,'F');write(c.received,left+12,y+19,9,true);write(money(manual?.amountCents??proof!.amountCents,locale),left+12,y+43,20,true);y+=79;
    if(manual){const m=manualCopy[locale];paragraph(m.confirmed,10,true);paragraph(`${m.method}: ${PAYMENT_METHOD[manual.method][locale]}`);paragraph(`${m.reference}: ${manual.id}`);paragraph(`${m.paidAt}: ${date(manual.paidAt,locale)}`);}
    else{paragraph(`${c.transaction}: ${proof!.transactionId}`);paragraph(proof!.verifiedAt?`${c.verifiedAt}: ${date(proof!.verifiedAt,locale)}`:c.noDate);}
    paragraph(`${c.status}: ${INVOICE_STATUS[invoice.status][locale]}`);
    if(invoice.refundedCents)paragraph(`${c.refunded}: ${money(invoice.refundedCents,locale)}`,10,true);paragraph(VAT_NOTICE[locale],8.5);
  }
  const issued=source.issuanceSnapshot,hasPaymentPart=kind==='invoice'&&!!source.bankSnapshot&&(options?.translationCopy?options.translationPaymentPart===true:issued?['open','overdue'].includes(issued.status)&&!issued.payment&&!issued.paymentProof&&!issued.refundedCents:['open','overdue'].includes(invoice.status)&&!invoice.payment&&!invoice.paymentProof&&!invoice.refundedCents);
  if(hasPaymentPart){const top=height-105*72/25.4;if(y+10>top-12)nextPage();drawOfficialSlip(doc,qrForSource(source,locale).slip.element,top);}
  const pages=doc.getNumberOfPages();
  for(let page=1;page<=pages;page++){doc.setPage(page);doc.setFont('helvetica','normal').setFontSize(8).setTextColor(...muted);doc.text(`${invoice.number} · ${page}/${pages}`,left,hasPaymentPart&&page===pages?20:height-26);}
  const bytes=Buffer.from(doc.output('arraybuffer'));if(bytes.length>MAX_BOOKING_INVOICE_PDF_BYTES)return fail('INVOICE_DOCUMENT_TOO_LARGE');return bytes;
}

const clone=(record:BookingInvoiceDocument):BookingInvoiceDocument=>({...record,bytes:Buffer.from(record.bytes),...(record.translationCopy?{translationCopy:{...record.translationCopy}}:{})});
function stored(value:unknown):BookingInvoiceDocument {
  if(!value||typeof value!=='object'||!Buffer.isBuffer((value as BookingInvoiceDocument).bytes)&&!((value as BookingInvoiceDocument).bytes instanceof Uint8Array))return fail('INVOICE_DOCUMENT_INTEGRITY_MISMATCH');
  return clone(value as BookingInvoiceDocument);
}
/** Private Admin-only collections. First writer wins atomically; no update API. */
export function createFirestoreBookingInvoiceArchive(db:Pick<Firestore,'collection'|'runTransaction'>):BookingInvoiceArchive {
  const collection=(test:boolean)=>db.collection(test?'kraken_test_invoice_documents':'kraken_invoice_documents');
  return {
    async get(documentId,test){if(!/^[a-f0-9]{64}$/.test(documentId))return fail('INVOICE_DOCUMENT_INVALID_ID');const result=await collection(test).doc(documentId).get();return result.exists?stored(result.data()):null;},
    async putIfAbsent(record){
      if(!/^[a-f0-9]{64}$/.test(record.documentId)||record.bytes.length>MAX_BOOKING_INVOICE_PDF_BYTES)return fail('INVOICE_DOCUMENT_TOO_LARGE');
      return db.runTransaction(async tx=>{const ref=collection(record.test).doc(record.documentId),previous=await tx.get(ref);if(previous.exists)return stored(previous.data());tx.create(ref,clone(record));return clone(record);});
    },
  };
}
export function createBookingInvoiceDocuments({archive,clock=Date.now,render=renderBookingInvoicePdf}:{
  archive:BookingInvoiceArchive;clock?:()=>number;render?:typeof renderBookingInvoicePdf;
}) {
  type TranslationOrigin=Pick<NonNullable<BookingInvoiceDocument['translationCopy']>,'originalDocumentId'|'originalSha256'>;
  const validTranslation=(value:BookingInvoiceDocument['translationCopy'])=>value?.version===1
    &&/^[a-f0-9]{64}$/.test(value.originalDocumentId)&&/^[a-f0-9]{64}$/.test(value.originalSha256)&&typeof value.paymentPart==='boolean';
  const getOrCreate=async(source:BookingInvoiceDocumentSource,kind:BookingInvoiceDocumentKind,locale:Locale=source.invoice.locale,origin?:TranslationOrigin):Promise<BookingInvoiceDocument>=>{
    validateSource(source,locale);
    if(!['invoice','receipt'].includes(kind))return fail('INVOICE_DOCUMENT_INVALID_KIND');
    const invoice=source.invoice,financialHash=digestSource(source,kind,locale);
    const sourceHashFor=(translation:BookingInvoiceDocument['translationCopy'])=>translation
      ?hash(canonical({version:1,financialHash,translationCopy:translation})):financialHash;
    const documentId=hash(canonical({test:invoice.test,invoiceId:invoice.id,locale,kind,...(kind==='receipt'?{sourceHash:financialHash}:{})}));
    const check=(record:BookingInvoiceDocument)=>{
      if(record.translationCopy&&(!origin||kind!=='invoice'||!validTranslation(record.translationCopy)
        ||record.translationCopy.originalDocumentId!==origin.originalDocumentId||record.translationCopy.originalSha256!==origin.originalSha256))return fail('INVOICE_DOCUMENT_INTEGRITY_MISMATCH');
      if(record.id!==documentId||record.documentId!==documentId||record.invoiceId!==invoice.id||record.test!==invoice.test||record.kind!==kind||record.locale!==locale||record.sourceHash!==sourceHashFor(record.translationCopy)
        ||!Buffer.isBuffer(record.bytes)||record.size!==record.bytes.length||record.size>MAX_BOOKING_INVOICE_PDF_BYTES||record.bytes.subarray(0,5).toString()!=='%PDF-'
        ||!record.bytes.subarray(-1024).toString('latin1').includes('%%EOF')||hash(record.bytes)!==record.sha256)return fail('INVOICE_DOCUMENT_INTEGRITY_MISMATCH');
      return clone(record);
    };
    const previous=await archive.get(documentId,invoice.test);if(previous)return check(previous);
    if(kind==='invoice'&&!origin){
      const issued=source.issuanceSnapshot;
      const issuedPaid=issued&&['paid','partially_refunded','refunded'].includes(issued.status)
        &&(issued.paymentProof?.amountCents===invoice.totalCents||financialManualPayment(issued.payment)?.amountCents===invoice.totalCents);
      const issuedOpen=(!issued||['open','overdue'].includes(issued.status))&&['open','overdue'].includes(invoice.status)
        &&!invoice.payment&&!invoice.paymentProof&&!invoice.refundedCents;
      if(!issuedPaid&&!issuedOpen)return fail('ORIGINAL_INVOICE_DOCUMENT_NOT_ARCHIVED');
    }
    // This flag is captured once. A language copy made before payment keeps its
    // payment part; a new copy after payment cannot introduce a payable slip.
    // Reading that copy later checks the stored flag, not mutable payment state.
    const translationCopy:BookingInvoiceDocument['translationCopy']=origin?{version:1,...origin,paymentPart:!!source.bankSnapshot
      &&['open','overdue'].includes(invoice.status)&&!invoice.payment&&!invoice.paymentProof&&!invoice.refundedCents}:undefined;
    const bytes=render(structuredClone(source),kind,locale,translationCopy?{translationCopy:true,translationPaymentPart:translationCopy.paymentPart}:undefined);
    if(bytes.length>MAX_BOOKING_INVOICE_PDF_BYTES)return fail('INVOICE_DOCUMENT_TOO_LARGE');
    const candidate:BookingInvoiceDocument={id:documentId,documentId,invoiceId:invoice.id,test:invoice.test,kind,locale,
      filename:`${invoice.number}-${kind}-${locale}.pdf`,sourceHash:sourceHashFor(translationCopy),sha256:hash(bytes),size:bytes.length,bytes:Buffer.from(bytes),createdAt:new Date(clock()).toISOString(),
      ...(translationCopy?{translationCopy}:{})};
    check(candidate);
    return check(await archive.putIfAbsent(candidate));
  };
  return {
    getOrCreate:(source:BookingInvoiceDocumentSource,kind:BookingInvoiceDocumentKind,locale:Locale=source.invoice.locale)=>getOrCreate(source,kind,locale),
    async getForCommunication(source:BookingInvoiceDocumentSource,kind:BookingInvoiceDocumentKind,locale:Locale):Promise<BookingInvoiceDocument>{
      validateSource(source,locale);
      if(kind!=='invoice'||locale===source.invoice.locale)return getOrCreate(source,kind,locale);
      // A translated copy is derivative evidence, never a replacement for a
      // missing original. This also validates the original's frozen source/hash.
      const original=await getOrCreate(source,'invoice',source.invoice.locale);
      return getOrCreate(source,kind,locale,{originalDocumentId:original.documentId,originalSha256:original.sha256});
    },
    paymentDetails:bookingInvoicePaymentDetails,
    async hydrate(descriptor:BookingInvoiceAttachmentDescriptor,expectedInvoiceId?:string,expectedLocale?:Locale):Promise<{filename:string;content:Buffer}>{
      if(!descriptor||typeof descriptor.test!=='boolean'||!/^[a-f0-9]{64}$/.test(descriptor.documentId)||!/^[a-f0-9]{64}$/.test(descriptor.sha256)
        ||typeof descriptor.filename!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}\.pdf$/i.test(descriptor.filename)||descriptor.filename.includes('..')
        ||expectedInvoiceId!==undefined&&(typeof expectedInvoiceId!=='string'||!/^[A-Za-z0-9_-]{1,160}$/.test(expectedInvoiceId))
        ||descriptor.locale!==undefined&&!locales.includes(descriptor.locale)||expectedLocale!==undefined&&!locales.includes(expectedLocale))return fail('INVOICE_ATTACHMENT_DESCRIPTOR_INVALID');
      if(expectedLocale!==undefined&&descriptor.locale!==expectedLocale)return fail('INVOICE_ATTACHMENT_INTEGRITY_MISMATCH');
      const record=await archive.get(descriptor.documentId,descriptor.test);
      if(!record||record.id!==descriptor.documentId||record.documentId!==descriptor.documentId||record.test!==descriptor.test||record.filename!==descriptor.filename
        ||expectedInvoiceId!==undefined&&record.invoiceId!==expectedInvoiceId
        // Old prepared envelopes have no locale field and retain their original
        // descriptor contract; new ones bind document and frozen envelope locale.
        ||descriptor.locale!==undefined&&record.locale!==descriptor.locale||expectedLocale!==undefined&&record.locale!==expectedLocale
        ||record.sha256!==descriptor.sha256||!Buffer.isBuffer(record.bytes)||record.size!==record.bytes.length||record.size>MAX_BOOKING_INVOICE_PDF_BYTES
        ||record.bytes.subarray(0,5).toString()!=='%PDF-'||!record.bytes.subarray(-1024).toString('latin1').includes('%%EOF')||hash(record.bytes)!==descriptor.sha256)return fail('INVOICE_ATTACHMENT_INTEGRITY_MISMATCH');
      return {filename:record.filename,content:Buffer.from(record.bytes)};
    },
  };
}
