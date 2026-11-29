import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { auth } from '../firebase';
import { LoaderCircle, Plus } from 'lucide-react';
import type { DashboardData, Gateway, Locale } from '../../src/dashboard/types';
import type { BookingInvoice } from '../../src/invoicing/types';
import { BookingInvoiceClientError, createBookingInvoiceClient } from '../../src/invoicing/client';
import { checkedInvoiceCheckoutUrl, invoiceCanUseBookingCheckout } from '../../src/invoicing/presentation';
import { serviceName } from '../../src/booking/serviceNames';
import InvoicePanel from './InvoicePanel';
import { invoiceAccountText } from './invoice-account-copy';
import './invoice-test-panel.css';

export default function ConnectedInvoices({ data, gateway, admin, locale, refreshDashboard }: { data: DashboardData; gateway: Gateway; admin: boolean; locale: Locale; refreshDashboard(): Promise<void> }) {
  const uid = data.session.uid, dataRef = useRef(data); dataRef.current = data;
  const alive = useRef(false), generation = useRef(0), keys = useRef(new Map<string,string>()), objectUrls = useRef(new Set<string>()), issuingRef = useRef(false);
  const [snapshot, setSnapshot] = useState<{ uid: string; invoices: BookingInvoice[] } | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState(false);
  const [selectedBooking, setSelectedBooking] = useState(''), [issuing, setIssuing] = useState(false), [issueError, setIssueError] = useState(false);
  const rows = snapshot?.uid === uid ? snapshot.invoices : [];
  const t = (key: Parameters<typeof invoiceAccountText>[1]) => invoiceAccountText(locale,key);
  const assertCurrent = useCallback(() => { if (auth.currentUser?.uid !== uid || dataRef.current.session.uid !== uid) throw new BookingInvoiceClientError('SESSION_CHANGED',401); },[uid]);
  const client = useMemo(() => typeof window === 'undefined' ? null : createBookingInvoiceClient({ uid, identity: () => auth.currentUser, origin: window.location.origin,
    prepareMutation: async () => { assertCurrent(); const response = await fetch('/api/booking/config',{credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'strict-origin'}); assertCurrent(); if (!response.ok) throw new BookingInvoiceClientError('MUTATION_POLICY_REQUIRED',503); } }),[uid,assertCurrent]);
  const load = useCallback(async () => {
    if (!client) return;
    const ticket = ++generation.current; assertCurrent();
    const invoices = await client.list(); assertCurrent();
    if (alive.current && ticket === generation.current) { setSnapshot({uid,invoices}); setError(false); }
  },[client,uid,assertCurrent]);
  useEffect(() => { alive.current = true; return () => { alive.current=false; generation.current++; for (const url of objectUrls.current) URL.revokeObjectURL(url); objectUrls.current.clear(); }; },[]);
  useEffect(() => {
    ++generation.current; setSnapshot(null); setSelectedBooking(''); keys.current.clear(); setError(false); setLoading(true); setIssueError(false);
    let current=true;
    void load().catch(() => { if (current && alive.current) setError(true); }).finally(() => { if (current && alive.current) setLoading(false); });
    return () => { current=false; generation.current++; };
  },[uid,load]);
  function keyFor(signature:string) { if (!keys.current.has(signature)) keys.current.set(signature,crypto.randomUUID()); return keys.current.get(signature)!; }
  function merge(invoice:BookingInvoice) { assertCurrent(); if (alive.current) setSnapshot(current => current?.uid===uid?{uid,invoices:[invoice,...current.invoices.filter(row=>row.id!==invoice.id)]}:{uid,invoices:[invoice]}); }
  async function refresh() { assertCurrent(); await refreshDashboard(); assertCurrent(); await load(); }
  async function read(id:string) { if (!client) throw new BookingInvoiceClientError('INVOICE_UNAVAILABLE',503); const invoice=await client.get(id); assertCurrent(); merge(invoice); }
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
    if (!invoiceCanUseBookingCheckout(invoice,booking,currentData.capabilities)) throw new BookingInvoiceClientError('BOOKING_CHANGED',409);
    const expectedRevision=invoice.bookingRevision;
    const result=await gateway.checkout(invoice.bookingId,expectedRevision,keyFor(JSON.stringify(['invoice-checkout',id,invoice.bookingId,expectedRevision])));
    assertCurrent();
    const latest=dataRef.current,latestBooking=latest.bookings.find(row=>row.id===invoice.bookingId);
    if (!invoiceCanUseBookingCheckout(invoice,latestBooking,latest.capabilities)) throw new BookingInvoiceClientError('BOOKING_CHANGED',409);
    const url=checkedInvoiceCheckoutUrl(invoice,result,latest.capabilities?.allowedCheckoutOrigins||[]);
    assertCurrent(); window.location.assign(url);
  }
  const mayIssue=admin&&data.session.role==='admin';
  const candidates=mayIssue?data.bookings.filter(booking=>!booking.legacy&&!booking.requiresCustomerAcceptance&&['confirmed','in_progress','completed'].includes(booking.status)&&Boolean(booking.confirmedPrice?.totalCents)&&!rows.some(invoice=>invoice.bookingId===booking.id&&invoice.status!=='void')):[];
  async function issue(event:FormEvent) {
    event.preventDefault(); if (!mayIssue||!client||issuingRef.current) return;
    const booking=candidates.find(row=>row.id===selectedBooking); if (!booking) return;
    issuingRef.current=true; setIssuing(true); setIssueError(false);
    try { const invoice=await client.issue(booking.id,booking.revision,keyFor(JSON.stringify(['issue',booking.id,booking.revision]))); assertCurrent(); merge(invoice); setSelectedBooking(''); }
    catch { if (alive.current&&auth.currentUser?.uid===uid) setIssueError(true); }
    finally { issuingRef.current=false; if (alive.current) setIssuing(false); }
  }
  const payments=Object.fromEntries(rows.map(invoice=>[invoice.id,{onlineAvailable:invoiceCanUseBookingCheckout(invoice,data.bookings.find(booking=>booking.id===invoice.bookingId),data.capabilities),bankDetailsVerified:false}]));
  return <div className="kr-invoice-test">
    {mayIssue&&!loading&&!error&&candidates.length>0&&<section className="iv-card iv-issue-card"><h2>{t('issueTitle')}</h2><p>{t('issueIntro')}</p><form onSubmit={issue}><label><span>{t('booking')}</span><select required disabled={issuing} value={selectedBooking} onChange={event=>setSelectedBooking(event.target.value)}><option value="">{t('choose')}</option>{candidates.map(booking=><option key={booking.id} value={booking.id}>{booking.reference} · {serviceName(locale,booking.scopeSnapshot.selection|| (booking.service==='moveout'?'endOfTenancy':booking.service))}{booking.isTest?' · TEST':''}</option>)}</select></label><button className="iv-button iv-button-primary" type="submit" disabled={issuing||!candidates.some(booking=>booking.id===selectedBooking)}>{issuing?<LoaderCircle className="iv-spin" size={18}/>:<Plus size={18}/>}<span>{t(issuing?'working':'issue')}</span></button></form>{issueError&&<p className="iv-error" role="alert">{t('issueError')}</p>}</section>}
    <InvoicePanel environment="account" actor={{uid,role:admin&&data.session.role==='admin'?'owner':'customer'}} invoices={rows} locale={locale} loading={loading} error={error} paymentDetails={payments} actions={{read,download,checkout,refresh}}/>
  </div>;
}
