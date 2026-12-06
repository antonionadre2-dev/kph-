import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { auth } from '../../src/auth/firebase-client';
import { LoaderCircle, Plus, Download } from 'lucide-react';
import type { DashboardData, Gateway, Locale } from '../../src/dashboard/types';
import type { BookingInvoice, BookingInvoicePaymentDetails, BookingInvoiceManualOptions, BookingInvoiceCashSummary } from '../../src/invoicing/types';
import { BookingInvoiceClientError, createBookingInvoiceClient } from '../../src/invoicing/client';
import { checkedInvoiceCheckoutUrl, invoiceCanUseBookingCheckout, invoicePaymentFingerprint, invoicePaymentPresentation } from '../../src/invoicing/presentation';
import { serviceName } from '../../src/booking/serviceNames';
import InvoicePanel, { type InvoiceManualPaymentInput } from './InvoicePanel';
import { invoiceAccountText } from './invoice-account-copy';
import './invoice-test-panel.css';
import {phase1InvoiceText} from './phase1-invoice-copy';
import {loadInvoiceCache,peekInvoiceCache,updateInvoiceCache} from '../../src/invoicing/session-cache';
import {createInvoicePaymentClient} from '../../src/invoicing/payment-page-client';
import {invoiceCanOpenPaymentPage} from '../../src/invoicing/payment-page-actions';

export default function ConnectedInvoices({ data, gateway, admin, locale, refreshDashboard }: { data: DashboardData; gateway: Gateway; admin: boolean; locale: Locale; refreshDashboard(): Promise<void> }) {
  const mayIssue=admin&&data.session.role==='admin';
  const [cashMonth,setCashMonth]=useState(()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Zurich',year:'numeric',month:'2-digit'}).format(new Date()));
  const [cashSummary,setCashSummary]=useState<(BookingInvoiceCashSummary & {viewerUid:string})|null>(null),[cashLoading,setCashLoading]=useState(mayIssue),[cashError,setCashError]=useState(false),[exporting,setExporting]=useState(false);
  const cashGeneration=useRef(0);
  const [manualOptions,setManualOptions]=useState<Record<string,{fingerprint:string;options:BookingInvoiceManualOptions}>>({});
  const uid = data.session.uid, dataRef = useRef(data); dataRef.current = data;
  const invoiceContextKey=admin?'':data.bookings.map(row=>`${row.id}:${row.revision}`).sort().join('|');
  const alive = useRef(false), generation = useRef(0), keys = useRef(new Map<string,string>()), objectUrls = useRef(new Set<string>()), issuingRef = useRef(false);
  const [snapshot, setSnapshot] = useState<{ uid: string; context:string; invoices: BookingInvoice[] } | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState(false);
  const [bankSnapshot, setBankSnapshot] = useState<{ uid: string; byId: Record<string, { fingerprint: string; details: BookingInvoicePaymentDetails }> } | null>(null);
  const openedId = useRef<string | null>(null);
  const [selectedBooking, setSelectedBooking] = useState(''), [issuing, setIssuing] = useState(false), [issueError, setIssueError] = useState(false);
  const rows = snapshot?.uid === uid && (admin||snapshot.context===invoiceContextKey) ? snapshot.invoices : [];
  const trustedCashSummary=cashSummary?.viewerUid===uid&&cashSummary.month===cashMonth?cashSummary:null;
  const loadingCurrent=loading||!admin&&snapshot?.context!==invoiceContextKey&&!error;
  const t = (key: Parameters<typeof invoiceAccountText>[1]) => invoiceAccountText(locale,key);
  const assertCurrent = useCallback(() => { if (auth.currentUser?.uid !== uid || dataRef.current.session.uid !== uid) throw new BookingInvoiceClientError('SESSION_CHANGED',401); },[uid]);
  const client = useMemo(() => typeof window === 'undefined' ? null : createBookingInvoiceClient({ uid, identity: () => auth.currentUser, origin: window.location.origin,
    prepareMutation: async () => { assertCurrent(); const response = await fetch('/api/booking/config',{credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'strict-origin'}); assertCurrent(); if (!response.ok) throw new BookingInvoiceClientError('MUTATION_POLICY_REQUIRED',503); } }),[uid,assertCurrent]);
  const load = useCallback(async (force=false) => {
    if (!client) return;
    const ticket = ++generation.current; assertCurrent();
    const invoices = admin?await client.list():await loadInvoiceCache({uid,currentUid:()=>auth.currentUser?.uid,load:()=>client.list(),force}); assertCurrent();
    if (alive.current && ticket === generation.current) { setSnapshot({uid,context:invoiceContextKey,invoices}); setBankSnapshot(null); setError(false); }
  },[client,uid,assertCurrent,admin,invoiceContextKey]);
  useEffect(() => { alive.current = true; return () => { alive.current=false; generation.current++; for (const url of objectUrls.current) URL.revokeObjectURL(url); objectUrls.current.clear(); }; },[]);
  useEffect(() => {
    let hit:BookingInvoice[]|null=null;
    try{hit=!admin?peekInvoiceCache(uid,()=>auth.currentUser?.uid):null;}catch{/* An obsolete identity must not restore a cached invoice. */}
    ++generation.current; setSnapshot(hit?{uid,context:invoiceContextKey,invoices:hit}:null); setBankSnapshot(null);setManualOptions({}); openedId.current=null; setSelectedBooking(''); keys.current.clear(); setError(false); setLoading(!hit); setIssueError(false);
    let current=true;
    void load().catch(() => { if (current && alive.current) setError(true); }).finally(() => { if (current && alive.current) setLoading(false); });
    return () => { current=false; generation.current++; };
  },[uid,load,admin,invoiceContextKey]);
  const refreshCash=useCallback(async()=>{
    if(!mayIssue||!client)return;const ticket=++cashGeneration.current;setCashLoading(true);setCashError(false);setCashSummary(null);
    try{const value=await client.cashSummary(cashMonth);assertCurrent();if(alive.current&&ticket===cashGeneration.current)setCashSummary({...value,viewerUid:uid});}
    catch{if(alive.current&&ticket===cashGeneration.current)setCashError(true);}
    finally{if(alive.current&&ticket===cashGeneration.current)setCashLoading(false);}
  },[mayIssue,client,cashMonth,assertCurrent]);
  useEffect(()=>{void refreshCash();return()=>{cashGeneration.current++;};},[refreshCash]);
  async function exportCash(){if(!client||!mayIssue||exporting||!trustedCashSummary)return;setExporting(true);try{const blob=await client.cashExport(cashMonth);assertCurrent();const url=URL.createObjectURL(blob);objectUrls.current.add(url);const link=document.createElement('a');link.href=url;link.download=`kraken-cash-${trustedCashSummary.mode}-${cashMonth}.csv`;link.rel='noopener';link.click();setTimeout(()=>{URL.revokeObjectURL(url);objectUrls.current.delete(url);},30000);}catch{setCashError(true);}finally{if(alive.current)setExporting(false);}}
  function keyFor(signature:string) { if (!keys.current.has(signature)) keys.current.set(signature,crypto.randomUUID()); return keys.current.get(signature)!; }
  function merge(invoice:BookingInvoice) { assertCurrent(); if(!admin)updateInvoiceCache(uid,invoice,()=>auth.currentUser?.uid); if (alive.current) setSnapshot(current => current?.uid===uid?{uid,context:invoiceContextKey,invoices:[invoice,...current.invoices.filter(row=>row.id!==invoice.id)]}:{uid,context:invoiceContextKey,invoices:[invoice]}); }
  function clearBank(id:string) { setBankSnapshot(current=>current?.uid===uid?{uid,byId:Object.fromEntries(Object.entries(current.byId).filter(([key])=>key!==id))}:null); }
  async function refresh() { assertCurrent(); if(admin)await refreshDashboard(); assertCurrent(); await load(true); if(mayIssue)await refreshCash(); if(openedId.current)await read(openedId.current); }
  async function read(id:string) {
    if (!client) throw new BookingInvoiceClientError('INVOICE_UNAVAILABLE',503);
    const ticket=generation.current; clearBank(id);
    const invoice=await client.get(id); assertCurrent();
    if(ticket!==generation.current)throw new BookingInvoiceClientError('INVOICE_CHANGED',409);
    merge(invoice); openedId.current=id; setManualOptions(current=>Object.fromEntries(Object.entries(current).filter(([key])=>key!==id)));
    if(mayIssue&&['open','overdue'].includes(invoice.status)&&!invoice.payment&&!invoice.paymentProof&&!invoice.paymentReviewCode){try{const options=await client.manualOptions(invoice);assertCurrent();if(alive.current&&ticket===generation.current)setManualOptions(current=>({...current,[id]:{fingerprint:invoicePaymentFingerprint(invoice),options}}));}catch{/* No manual mutation is offered without an authoritative capability. */}}
    if(!['open','overdue'].includes(invoice.status)||invoice.payment||invoice.paymentProof||invoice.paymentReviewCode)return;
    try {
      const details=await client.paymentDetails(invoice); assertCurrent();
      if(alive.current&&ticket===generation.current)setBankSnapshot(current=>({uid,byId:{...(current?.uid===uid?current.byId:{}),[id]:{fingerprint:invoicePaymentFingerprint(invoice),details}}}));
    } catch(cause) { assertCurrent(); if(cause instanceof BookingInvoiceClientError&&cause.code==='SESSION_CHANGED')throw cause; /* Bank availability cannot invent a successful payment or block the invoice itself. */ }
  }
  async function download(id:string,kind:'invoice'|'receipt',language:Locale) {
    if (!client) throw new BookingInvoiceClientError('INVOICE_UNAVAILABLE',503);
    const invoice=await client.get(id); assertCurrent();
    if (kind==='invoice'?!invoice.documentReady:!invoice.receiptReady) throw new BookingInvoiceClientError('DOCUMENT_NOT_READY',409);
    const blob=await client.download(id,kind,language); assertCurrent();
    const url=URL.createObjectURL(blob); objectUrls.current.add(url);
    const link=document.createElement('a'); link.href=url; link.download=invoice.number+(kind==='receipt'?'-receipt':'')+'.pdf'; link.rel='noopener'; link.click();
    setTimeout(()=>{URL.revokeObjectURL(url);objectUrls.current.delete(url);},30000);
  }
  async function checkout(id:string) {
    if (!client) throw new BookingInvoiceClientError('INVOICE_UNAVAILABLE',503);
    assertCurrent(); const invoice=await client.get(id); assertCurrent();
    const currentData=dataRef.current,booking=currentData.bookings.find(row=>row.id===invoice.bookingId);
    if(currentData.capabilities?.invoicePaymentPage===true){
      if(!invoiceCanOpenPaymentPage(invoice,currentData.capabilities))throw new BookingInvoiceClientError('BOOKING_CHANGED',409);
      const path=await createInvoicePaymentClient({origin:window.location.origin,identity:()=>auth.currentUser}).link({invoiceId:invoice.id,language:locale});
      assertCurrent();window.location.assign(path);return;
    }
    if (!invoiceCanUseBookingCheckout(invoice,booking,currentData.capabilities)) throw new BookingInvoiceClientError('BOOKING_CHANGED',409);
    clearBank(id);
    const expectedRevision=invoice.bookingRevision;
    const result=await gateway.checkout(invoice.bookingId,expectedRevision,keyFor(JSON.stringify(['invoice-checkout',id,invoice.bookingId,expectedRevision])));
    assertCurrent();
    const latest=dataRef.current,latestBooking=latest.bookings.find(row=>row.id===invoice.bookingId);
    if (!invoiceCanUseBookingCheckout(invoice,latestBooking,latest.capabilities)) throw new BookingInvoiceClientError('BOOKING_CHANGED',409);
    const url=checkedInvoiceCheckoutUrl(invoice,result,latest.capabilities?.allowedCheckoutOrigins||[]);
    assertCurrent(); window.location.assign(url);
  }
  async function manualPayment(id:string,input:InvoiceManualPaymentInput) {
    if(!mayIssue||!client)throw new BookingInvoiceClientError('FORBIDDEN',403);
    assertCurrent(); const invoice=await client.get(id); assertCurrent();
    // An authoritative settled response reconciles an uncertain prior request; no second mutation is necessary.
    if(invoice.payment||invoice.paymentProof){merge(invoice);clearBank(id);return;}
    if(invoice.bookingRevision!==input.expectedRevision||invoice.totalCents!==input.amountCents||!['open','overdue'].includes(invoice.status)||invoice.paymentReviewCode)throw new BookingInvoiceClientError('INVOICE_CHANGED',409);
    const options=await client.manualOptions(invoice); assertCurrent();
    if(!options.methods.includes(input.method as any)||input.receiptConfirmed!==true||input.method==='bank_transfer'&&options.reference!==input.reference)throw new BookingInvoiceClientError('BANK_PAYMENT_NOT_ALLOWED',409);
    const result=await client.manualPayment(id,{expectedRevision:input.expectedRevision,amountCents:input.amountCents,...(input.method==='bank_transfer'?{reference:input.reference,...(options.referenceType==='NON'?{referenceType:'NON' as const}:{})}:{}),paidDate:input.date,method:input.method as any,receiptConfirmed:true,note:input.note},input.idempotencyKey); assertCurrent();
    if(result.id!==invoice.id||result.test!==invoice.test||result.totalCents!==invoice.totalCents)throw new BookingInvoiceClientError('INVALID_INVOICE_DATA',502);
    merge(result);clearBank(id);setManualOptions(current=>Object.fromEntries(Object.entries(current).filter(([key])=>key!==id)));await refreshCash();
    await refreshDashboard().catch(()=>undefined);assertCurrent();
  }
  const candidates=mayIssue?data.bookings.filter(booking=>!booking.isTest&&!booking.legacy&&!booking.requiresCustomerAcceptance&&['confirmed','in_progress','completed'].includes(booking.status)&&Boolean(booking.confirmedPrice?.totalCents)&&!rows.some(invoice=>invoice.bookingId===booking.id&&invoice.status!=='void')):[];
  async function issue(event:FormEvent) {
    event.preventDefault(); if (!mayIssue||!client||issuingRef.current) return;
    const booking=candidates.find(row=>row.id===selectedBooking); if (!booking) return;
    issuingRef.current=true; setIssuing(true); setIssueError(false);
    try { const invoice=await client.issue(booking.id,booking.revision,keyFor(JSON.stringify(['issue',booking.id,booking.revision]))); assertCurrent(); merge(invoice); setSelectedBooking(''); }
    catch { if (alive.current&&auth.currentUser?.uid===uid) setIssueError(true); }
    finally { issuingRef.current=false; if (alive.current) setIssuing(false); }
  }
  const payments=Object.fromEntries(rows.map(invoice=>{
    const bank=bankSnapshot?.uid===uid?bankSnapshot.byId[invoice.id]:undefined;
    return [invoice.id,{onlineAvailable:invoiceCanOpenPaymentPage(invoice,data.capabilities)||invoiceCanUseBookingCheckout(invoice,data.bookings.find(booking=>booking.id===invoice.bookingId),data.capabilities),...(bank?.fingerprint===invoicePaymentFingerprint(invoice)?invoicePaymentPresentation(bank.details):{}),...(manualOptions[invoice.id]?.fingerprint===invoicePaymentFingerprint(invoice)?{manualRecordingAllowed:true,manualMethods:manualOptions[invoice.id].options.methods,manualReference:manualOptions[invoice.id].options.reference,manualReferenceType:manualOptions[invoice.id].options.referenceType}:{})}];
  }));
  const monthlyRows=mayIssue?rows.filter(row=>trustedCashSummary?.invoiceIds.includes(row.id)):rows;
  return <div className="kr-invoice-test">
    {mayIssue&&<section className="iv-cash-month"><label>{phase1InvoiceText(locale,'month')}<input type="month" value={cashMonth} min="2000-01" max="2099-12" onChange={event=>setCashMonth(event.target.value)}/></label><p>{phase1InvoiceText(locale,'basis')}</p><button className="iv-button iv-button-secondary" type="button" disabled={exporting||cashLoading||!trustedCashSummary} onClick={()=>void exportCash()}>{exporting?<LoaderCircle className="iv-spin" size={18}/>:<Download size={18}/>}<span>{phase1InvoiceText(locale,'export')}</span></button>{cashError&&<p role="alert">{phase1InvoiceText(locale,'unavailable')}</p>}{Boolean(trustedCashSummary?.excludedReview)&&<p>{phase1InvoiceText(locale,'review')}</p>}</section>}
    {mayIssue&&!loading&&!error&&candidates.length>0&&<section className="iv-card iv-issue-card"><h2>{t('issueTitle')}</h2><p>{t('issueIntro')}</p><form onSubmit={issue}><label><span>{t('booking')}</span><select required disabled={issuing} value={selectedBooking} onChange={event=>setSelectedBooking(event.target.value)}><option value="">{t('choose')}</option>{candidates.map(booking=><option key={booking.id} value={booking.id}>{booking.reference} · {serviceName(locale,booking.scopeSnapshot.selection|| (booking.service==='moveout'?'endOfTenancy':booking.service))}{booking.isTest?' · TEST':''}</option>)}</select></label><button className="iv-button iv-button-primary" type="submit" disabled={issuing||!candidates.some(booking=>booking.id===selectedBooking)}>{issuing?<LoaderCircle className="iv-spin" size={18}/>:<Plus size={18}/>}<span>{t(issuing?'working':'issue')}</span></button></form>{issueError&&<p className="iv-error" role="alert">{t('issueError')}</p>}</section>}
    <InvoicePanel paymentPolicy={data.capabilities} environment="account" actor={{uid,role:admin&&data.session.role==='admin'?'owner':'customer'}} invoices={monthlyRows} cashSummary={trustedCashSummary||undefined} locale={locale} loading={loadingCurrent||mayIssue&&cashLoading} error={error||mayIssue&&cashError} paymentDetails={payments} allowManualPayment={mayIssue} actions={{read,download,checkout,refresh,...(mayIssue?{manualPayment}:{})}}/>
  </div>;
}
