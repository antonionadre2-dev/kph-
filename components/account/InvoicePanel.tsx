import PaymentBrands from '../PaymentBrands';
import type {PublicPaymentCapability} from '../../src/config/payment-methods';
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowLeft, ArrowUpRight, CalendarDays, CheckCircle2, Clock3, CreditCard, Download, FileText, Landmark, LoaderCircle, QrCode, ReceiptText, RefreshCw, Search, ShieldCheck, Wallet, X } from 'lucide-react';
import { INVOICE_STATUS, PAYMENT_METHOD, VAT_NOTICE, type Actor, type Invoice, type InvoiceStatus, type Locale } from '../../integrations/invoices-test/shared/invoice';
import { invoicePanelText, type InvoicePanelCopyKey } from './invoice-test-copy';
import './invoice-test-panel.css';
import type { BookingInvoice, BookingInvoiceCashSummary, ManualPaymentMethod } from '../../src/invoicing/types';
import {phase1InvoiceText} from './phase1-invoice-copy';
import {verifiedPayrexxMethodLabel} from '../../src/invoicing/payrexx-method';
import {paymentPageText} from '../../src/invoicing/payment-page-copy';

export interface InvoiceManualPaymentInput {
  amountCents: number; date: string; method: 'bank_transfer' | 'qr_bill' | 'cash' | 'twint_direct'; note: string; idempotencyKey: string;
  expectedRevision?: number; reference?: string; bankReceiptConfirmed?: true; receiptConfirmed?: true;
}
export interface InvoicePaymentPresentation {
  onlineAvailable?: boolean;
  /** Legacy TEST fixture capability only; never proves ownership of a LIVE bank account. */
  bankDetailsVerified?: boolean;
  /** Host fetched and checked invoice-specific bank facts through the authenticated API. */
  bankDetailsAuthorized?: boolean;
  manualRecordingAllowed?: boolean; manualMethods?: ManualPaymentMethod[]; manualReference?: string; manualReferenceType?:'NON';
  bank?: { holder: string; bankName?: string; iban: string; reference: string; referenceType?:'NON' };
  qr?: { svg: string; mode: 'preview' | 'payment'; amountCents: number };
}
export interface InvoicePanelActions {
  read?(invoiceId: string): Promise<void>;
  download?(invoiceId: string, kind: 'invoice' | 'receipt', locale: Locale): Promise<void>;
  /** The trusted host adapter owns checkout navigation. This panel never marks an invoice paid. */
  checkout?(invoiceId: string): Promise<void>;
  manualPayment?(invoiceId: string, input: InvoiceManualPaymentInput): Promise<void>;
  refresh?(): Promise<void>;
}
export type InvoicePanelRecord = Invoice & Partial<Pick<BookingInvoice, 'documentReady' | 'receiptReady' | 'paymentProof' | 'bookingRevision' | 'paymentInstructionsIssued'>>;
export interface InvoicePanelProps {
  /** Supplied by the authenticated host. No query string selects a role. */
  actor: Actor | null; invoices: InvoicePanelRecord[]; environment?: 'test' | 'account'; locale?: Locale; loading?: boolean; error?: boolean | string;
  cashSummary?: BookingInvoiceCashSummary; paymentPolicy?:PublicPaymentCapability;
  initialInvoiceId?: string; paymentDetails?: Record<string, InvoicePaymentPresentation>; allowManualPayment?: boolean;
  actions?: InvoicePanelActions;
}
const locales: Locale[] = ['de', 'en', 'es', 'pt', 'it', 'fr'];
const dateLocales: Record<Locale, string> = { de: 'de-CH', en: 'en-GB', es: 'es-ES', pt: 'pt-PT', it: 'it-CH', fr: 'fr-CH' };
const statuses: InvoiceStatus[] = ['open', 'overdue', 'paid', 'void', 'partially_refunded', 'refunded'];
export function visibleInvoiceRows(actor: Actor | null, invoices: InvoicePanelRecord[], environment: 'test' | 'account' = 'test'): InvoicePanelRecord[] {
  if (!actor?.uid) return [];
  return invoices.filter(invoice => typeof invoice.test === 'boolean' && (environment === 'account' || invoice.test === true) && invoice.currency === 'CHF' && (actor.role === 'owner' || actor.role === 'customer' && invoice.customerId === actor.uid || actor.role === 'guest' && actor.invoiceIds?.includes(invoice.id)))
    .slice().sort((a, b) => b.issuedAt.localeCompare(a.issuedAt) || b.number.localeCompare(a.number));
}
export function invoiceIsPayable(invoice: InvoicePanelRecord, environment: 'test' | 'account' = 'test'): boolean {
  return typeof invoice.test === 'boolean' && (environment === 'account' || invoice.test === true) && invoice.currency === 'CHF' && ['open', 'overdue'].includes(invoice.status) && !invoice.payment && !invoice.paymentProof && !invoice.paymentReviewCode;
}
export function invoiceMoney(cents: number, locale: Locale = 'de'): string {
  return Number.isSafeInteger(cents) ? new Intl.NumberFormat(dateLocales[locale] || 'de-CH', { style: 'currency', currency: 'CHF', currencyDisplay: 'code' }).format(cents / 100) : '—';
}
const dateLabel = (value: string, locale: Locale) => Number.isFinite(Date.parse(value)) ? new Intl.DateTimeFormat(dateLocales[locale], { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Europe/Zurich' }).format(new Date(value)) : '—';
const addressLines = (address: Invoice['customer']) => [address.name, `${address.street} ${address.houseNumber}`.trim(), `${address.postalCode} ${address.city}`.trim(), address.country].filter(Boolean);
const paidStates = ['paid', 'partially_refunded', 'refunded'];
export function invoiceMatchesFilter(status:InvoiceStatus,filter:'all'|InvoiceStatus,customer:boolean):boolean {
  if(filter==='all')return true;
  if(customer&&filter==='open')return ['open','overdue'].includes(status);
  if(customer&&filter==='paid')return ['paid','partially_refunded'].includes(status);
  return status===filter;
}
export function restoreInvoiceFocus(previous: Pick<HTMLElement, 'isConnected' | 'focus' | 'hasAttribute'> | null, fallback: () => void) {
  if (previous?.isConnected && !previous.hasAttribute('disabled')) previous.focus({ preventScroll: true });
  else fallback();
}
const hasPaymentInstructions = (invoice: InvoicePanelRecord) => invoice.paymentInstructionsIssued === true && invoiceIsPayable(invoice, 'account');
function InvoiceStatusBadge({ invoice, locale }: { invoice: InvoicePanelRecord; locale: Locale }) {
  const status = INVOICE_STATUS[invoice.status]?.[locale] || '—';
  const instructions = hasPaymentInstructions(invoice) ? paymentPageText(locale, 'instructionsIssued') : '';
  const label = instructions ? invoice.status === 'overdue' ? status + ' · ' + instructions : instructions : status;
  return <><span className={'iv-status iv-status-' + invoice.status}><span aria-hidden="true"/>{label}</span>{invoice.test && <small className="iv-document-test">TEST</small>}</>;
}

/** Authorized invoice presentation. Data changes, downloads and transport belong to injected adapters. */
export default function InvoicePanel({ actor, invoices, environment = 'test', locale = 'de', loading = false, error = false, initialInvoiceId, cashSummary, paymentPolicy, paymentDetails = {}, allowManualPayment = false, actions = {} }: InvoicePanelProps) {
  const selectedLocale = locales.includes(locale) ? locale : 'de';
  const t = (key: InvoicePanelCopyKey) => invoicePanelText(selectedLocale, key), money = (value: number) => invoiceMoney(value, selectedLocale);
  const [selectedId, setSelectedId] = useState<string | null>(initialInvoiceId || null), [filter, setFilter] = useState<'all' | InvoiceStatus>('all'), [search, setSearch] = useState('');
  const [busy, setBusy] = useState<string | null>(null), [actionError, setActionError] = useState(false), [manualId, setManualId] = useState<string | null>(null);
  const pending = useRef(false), alive = useRef(false), heading = useRef<HTMLHeadingElement>(null), actorKey = actor ? actor.uid + ':' + actor.role : '';
  const currentActor = useRef(actorKey); currentActor.current = actorKey;
  const previousSelection = useRef(selectedId), manualIntents = useRef(new Map<string, InvoiceManualPaymentInput>());
  const focusHeading = () => heading.current?.focus({ preventScroll: true });
  const readable = useMemo(() => visibleInvoiceRows(actor, invoices, environment), [actor, invoices, environment]);
  const current = selectedId ? readable.find(invoice => invoice.id === selectedId) || null : null;
  const manualInvoice = allowManualPayment && actor?.role === 'owner' && actions.manualPayment ? readable.find(invoice => invoice.id === manualId && invoiceIsPayable(invoice, environment) && (environment === 'test' || paymentDetails[invoice.id]?.manualRecordingAllowed === true)) || null : null;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { setSelectedId(initialInvoiceId || null); setManualId(null); setActionError(false); }, [actorKey, initialInvoiceId]);
  useEffect(() => { if (previousSelection.current !== selectedId) focusHeading(); previousSelection.current = selectedId; }, [selectedId]);
  useEffect(() => { manualIntents.current.clear(); }, [actorKey]);
  async function run(kind: string, work: () => Promise<void>): Promise<boolean> {
    if (pending.current) return false;
    pending.current = true; setBusy(kind); setActionError(false); const identity = actorKey;
    try { await work(); return alive.current && currentActor.current === identity; }
    catch { if (alive.current && currentActor.current === identity) setActionError(true); return false; }
    finally { pending.current = false; if (alive.current) setBusy(null); }
  }
  async function open(invoice: Invoice) {
    if (actions.read && !await run('read:' + invoice.id, () => actions.read!(invoice.id))) return;
    setSelectedId(invoice.id); setActionError(false);
  }
  function back() { setSelectedId(null); setActionError(false); }
  const owner = actor?.role === 'owner', customer=actor?.role==='customer', headingInvoice = !loading && !error ? current : null;
  const filtered = readable.filter(invoice => invoiceMatchesFilter(invoice.status,filter,customer) && (customer||!search.trim() || [invoice.number, invoice.bookingId, invoice.customer.name, invoice.serviceName[selectedLocale] || invoice.serviceName.de].join(' ').toLocaleLowerCase(selectedLocale).includes(search.trim().toLocaleLowerCase(selectedLocale))));
  const financialRows = environment === 'account' ? readable.filter(invoice => !invoice.test) : readable;
  const outstanding = cashSummary?.totals.pendingCents ?? (environment === 'test' ? financialRows.filter(invoice => ['open', 'overdue'].includes(invoice.status)).reduce((total, invoice) => total + invoice.totalCents, 0) : 0);
  const received = cashSummary?.totals.receivedCents ?? (environment === 'test' ? financialRows.reduce((total, invoice) => total + Math.max(0, (invoice.payment?.amountCents ?? invoice.paymentProof?.amountCents ?? 0) - invoice.refundedCents), 0) : 0);
  const overdue = cashSummary?.totals.overdueCents ?? (environment === 'test' ? financialRows.filter(invoice => invoice.status === 'overdue').reduce((total, invoice) => total + invoice.totalCents, 0) : 0);
  const pdfButton = (invoice: InvoicePanelRecord, kind: 'invoice' | 'receipt') => actions.download && (environment === 'test' || (kind === 'invoice' ? invoice.documentReady === true : invoice.receiptReady === true)) ? <button type="button" className="iv-button iv-button-secondary" disabled={Boolean(busy)} onClick={() => void run('download:' + kind + ':' + invoice.id, () => actions.download!(invoice.id, kind, selectedLocale))}>{busy === 'download:' + kind + ':' + invoice.id ? <LoaderCircle className="iv-spin" size={18}/> : <Download size={18}/>}<span>{t(kind === 'invoice' ? 'pdf' : 'receipt')}</span></button> : null;
  const canManual = (invoice: Invoice) => owner && allowManualPayment && Boolean(actions.manualPayment) && invoiceIsPayable(invoice, environment) && (environment === 'test' || paymentDetails[invoice.id]?.manualRecordingAllowed === true);
  const refreshButton = actions.refresh ? <button type="button" className="iv-button iv-button-secondary" disabled={Boolean(busy)} onClick={() => void run('refresh', () => actions.refresh!())}>{busy === 'refresh' ? <LoaderCircle className="iv-spin" size={18}/> : <RefreshCw size={18}/>}<span>{t('refresh')}</span></button> : null;
  const actionsFor = (invoice: Invoice) => <div className="iv-row-actions"><button type="button" className="iv-icon-button" disabled={Boolean(busy)} aria-label={t('invoiceView') + ' ' + invoice.number} onClick={() => void open(invoice)}>{busy === 'read:' + invoice.id ? <LoaderCircle className="iv-spin" size={18}/> : <ArrowUpRight size={19}/>}</button>{canManual(invoice) && <button type="button" className="iv-icon-button" disabled={Boolean(busy)} aria-label={t('recordPayment') + ' ' + invoice.number} onClick={() => setManualId(invoice.id)}><Landmark size={19}/></button>}</div>;
  return <section className="kr-invoice-test" aria-busy={loading || Boolean(busy)}>
    {(environment === 'test' || current?.test === true) && <p className="iv-test-notice"><ShieldCheck size={17}/>{t('previewShort')}</p>}
    <header className="iv-page-heading"><div><p className="iv-eyebrow">KRAKEN PFM</p><h2 ref={heading} tabIndex={-1}>{headingInvoice ? headingInvoice.number : owner ? t('cashTitle') : t('invoices')}</h2><p>{headingInvoice ? headingInvoice.serviceName[selectedLocale] || headingInvoice.serviceName.de : owner ? t('cashIntro') : t('listIntro')}</p></div>{!loading && actor && refreshButton}</header>
    {actionError && <p className="iv-error" role="alert">{t('actionError')}</p>}
    {loading ? <div className="iv-loading-skeleton" role="status" aria-label={t('loading')}><div className="iv-skeleton-totals">{[0,1,2,3].map(key=><i key={key}/>)}</div>{[0,1,2,3,4].map(key=><i className="iv-skeleton-row" key={key}/>)}</div> : !actor?.uid ? <p className="iv-empty">{t('signIn')}</p> : error ? <div className="iv-empty" role="alert"><p>{t('loadError')}</p>{refreshButton}</div> : current ? <>
      <div className="iv-detail-toolbar"><button type="button" className="iv-button iv-button-text" disabled={Boolean(busy)} onClick={back}><ArrowLeft size={18}/>{t('back')}</button><div className="iv-document-actions">{pdfButton(current, 'invoice')}{(environment === 'account' ? current.receiptReady === true : Boolean(current.payment) && paidStates.includes(current.status)) && pdfButton(current, 'receipt')}</div></div>
      <div className="iv-detail-grid">
        <article className="iv-document" aria-label={t('invoice') + ' ' + current.number}>
          <header className="iv-document-header"><div className="iv-brand"><span className="iv-brand-image"><img src="/logo-kraken-azul.webp" alt="Kraken" width="160" height="160"/></span><span>Properties &amp;<br/>Facilities Management</span></div><div><p className="iv-label">{t('invoice')}</p><strong>{current.number}</strong><InvoiceStatusBadge invoice={current} locale={selectedLocale}/></div></header>
          <dl className="iv-facts"><div><dt>{t('issued')}</dt><dd>{dateLabel(current.issuedAt, selectedLocale)}</dd></div><div><dt>{t('due')}</dt><dd>{dateLabel(current.dueAt, selectedLocale)}</dd></div><div><dt>{t('serviceDate')}</dt><dd>{dateLabel(current.serviceDate, selectedLocale)}</dd></div><div><dt>{t('reference')}</dt><dd>{current.bookingId}</dd></div></dl>
          <div className="iv-address-grid"><section><h3>{t('billedTo')}</h3><address>{addressLines(current.customer).map((line, index) => <span key={index}>{line}</span>)}</address></section><section><h3>{t('serviceAddress')}</h3><address>{addressLines(current.serviceAddress).map((line, index) => <span key={index}>{line}</span>)}</address></section></div>
          <table className="iv-lines"><caption className="iv-sr-only">{t('description')}</caption><thead><tr><th scope="col">{t('description')}</th><th scope="col">{t('quantity')}</th><th scope="col">{t('unitPrice')}</th><th scope="col">{t('amount')}</th></tr></thead><tbody>{current.lines.map((line, index) => <tr key={index}><td>{line.description[selectedLocale] || line.description.de}</td><td>{new Intl.NumberFormat(dateLocales[selectedLocale]).format(line.quantity)}</td><td>{money(line.unitCents)}</td><td>{money(line.totalCents)}</td></tr>)}</tbody></table>
          <div className="iv-total"><span>{t('total')}</span><strong>{money(current.totalCents)}</strong></div><p className="iv-vat">{VAT_NOTICE[selectedLocale]}</p>
          {hasPaymentInstructions(current) && <p className="iv-meta-note">{paymentPageText(selectedLocale,'instructionsHint')}</p>}
          {(current.payment || current.paymentProof) && <section className="iv-payment-receipt"><h3><CheckCircle2 size={20}/>{t('payment')}</h3><dl className="iv-facts"><div><dt>{t('amountPaid')}</dt><dd>{money(current.payment?.amountCents ?? current.paymentProof?.amountCents ?? 0)}</dd></div>{current.payment && <div><dt>{t('paymentDate')}</dt><dd>{dateLabel(current.payment.paidAt, selectedLocale)}</dd></div>}{!current.payment && current.paymentProof?.verifiedAt && <div><dt>{t('verifiedAt')}</dt><dd>{dateLabel(current.paymentProof.verifiedAt, selectedLocale)}</dd></div>}<div><dt>{t('paymentMethod')}</dt><dd>{current.payment ? PAYMENT_METHOD[current.payment.method][selectedLocale] : verifiedPayrexxMethodLabel(current.paymentProof?.method)}</dd></div>{current.refundedCents > 0 && <div><dt>{t('refundedAmount')}</dt><dd>{money(current.refundedCents)}</dd></div>}{owner && current.payment?.recordedBy && <div><dt>{t('recordedBy')}</dt><dd>{current.payment.recordedBy}</dd></div>}{owner && current.payment?.recordedAt && <div><dt>{t('recordedAt')}</dt><dd>{dateLabel(current.payment.recordedAt, selectedLocale)}</dd></div>}</dl></section>}
        </article>
        <aside className="iv-payment-side">
          {current.paymentReviewCode ? <div className="iv-card iv-warning"><ShieldCheck size={24}/><h3>{t('securityTitle')}</h3><p>{t('reviewBody')}</p></div> : current.status === 'void' ? <div className="iv-card"><FileText size={24}/><p>{current.replacementInvoiceId ? t('voidHint') : t('cancelled')}</p>{current.replacementInvoiceId && readable.some(invoice => invoice.id === current.replacementInvoiceId) && <button type="button" className="iv-button iv-button-secondary" disabled={Boolean(busy)} onClick={() => void open(readable.find(invoice => invoice.id === current.replacementInvoiceId)!)}>{t('newInvoice')}<ArrowUpRight size={17}/></button>}</div> : invoiceIsPayable(current, environment) ? <InvoicePaymentMethods paymentPolicy={paymentPolicy} environment={environment} invoice={current} details={paymentDetails[current.id]} locale={selectedLocale} onlineConnected={Boolean(actions.checkout)} busy={Boolean(busy)} checkoutBusy={busy === 'checkout:' + current.id} onCheckout={() => { if (paymentDetails[current.id]?.onlineAvailable === true) void run('checkout:' + current.id, () => actions.checkout!(current.id)); }}/> : <div className="iv-card iv-paid"><CheckCircle2 size={25}/><h3>{INVOICE_STATUS[current.status][selectedLocale]}</h3><strong>{money(current.payment?.amountCents ?? current.paymentProof?.amountCents ?? current.totalCents)}</strong>{current.refundedCents > 0 && <p>{t('refundedAmount')}: {money(current.refundedCents)}</p>}</div>}
          {canManual(current) && <div className="iv-card"><Landmark size={24}/><h3>{t('recordPayment')}</h3><p>{t('recordHint')}</p><button type="button" className="iv-button iv-button-secondary" disabled={Boolean(busy)} onClick={() => setManualId(current.id)}>{t('recordPayment')}</button></div>}
        </aside>
      </div>
    </> : <>
      {owner && environment === 'account' && (cashSummary || readable.some(invoice => invoice.test)) && <p className="iv-meta-note">{cashSummary?.mode==='test'?phase1InvoiceText(selectedLocale,'testTotals'):t('realTotals')}</p>}
      {owner && (environment==='test'||cashSummary) && <div className="iv-stat-grid"><div><span className="iv-stat-icon"><Wallet size={21}/></span><span>{t('outstanding')}</span><strong>{money(outstanding)}</strong></div><div><span className="iv-stat-icon"><CheckCircle2 size={21}/></span><span>{t('received')}</span><strong>{money(received)}</strong></div><div><span className="iv-stat-icon iv-stat-warning"><Clock3 size={21}/></span><span>{t('overdue')}</span><strong>{money(overdue)}</strong></div>{cashSummary&&<div><span className="iv-stat-icon"><ReceiptText size={21}/></span><span>{phase1InvoiceText(selectedLocale,'refunded')}</span><strong>{money(cashSummary.totals.refundedCents)}</strong></div>}</div>}
      <div className="iv-filter-bar">{!customer&&<label className="iv-search"><Search size={19}/><span className="iv-sr-only">{t('searchInvoices')}</span><input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder={t('searchInvoices')}/></label>}<label className="iv-filter"><span className="iv-sr-only">{t('status')}</span><select value={filter} onChange={event => setFilter(event.target.value as typeof filter)}><option value="all">{t('all')}</option>{customer?<><option value="open">{t('customerOpen')}</option><option value="paid">{t('customerPaid')}</option></>:statuses.map(status => <option key={status} value={status}>{INVOICE_STATUS[status][selectedLocale]}</option>)}</select></label></div>
      {!filtered.length ? <div className="iv-empty"><ReceiptText size={30}/><p>{t(customer&&!readable.length?'customerEmpty':'empty')}</p></div> : <><div className="iv-desktop-list"><table className="iv-cash-table"><caption className="iv-sr-only">{t('invoices')}</caption><thead><tr><th scope="col">{t('invoice')}</th>{owner && <th scope="col">{t('client')}</th>}<th scope="col">{t('due')}</th><th scope="col">{t('amount')}</th><th scope="col">{t('status')}</th><th scope="col"><span className="iv-sr-only">{t('actions')}</span></th></tr></thead><tbody>{filtered.map(invoice => <tr key={invoice.id}><td><button type="button" className="iv-invoice-link" disabled={Boolean(busy)} onClick={() => void open(invoice)}>{invoice.number}</button><small>{invoice.serviceName[selectedLocale] || invoice.serviceName.de}</small></td>{owner && <td>{invoice.customer.name}</td>}<td>{dateLabel(invoice.dueAt, selectedLocale)}</td><td className="iv-nowrap">{money(invoice.totalCents)}</td><td><InvoiceStatusBadge invoice={invoice} locale={selectedLocale}/>{invoice.paymentReviewCode && <small className="iv-review-label">{t('securityTitle')}</small>}</td><td>{actionsFor(invoice)}</td></tr>)}</tbody></table></div><div className="iv-mobile-list">{filtered.map(invoice => <article className="iv-mobile-invoice" key={invoice.id}><header><span className="iv-mobile-invoice-icon"><FileText size={22}/></span><div><strong>{invoice.number}</strong><p>{invoice.serviceName[selectedLocale] || invoice.serviceName.de}</p></div><strong>{money(invoice.totalCents)}</strong></header>{owner && <p className="iv-mobile-client">{invoice.customer.name}</p>}<div className="iv-mobile-meta"><InvoiceStatusBadge invoice={invoice} locale={selectedLocale}/><span><CalendarDays size={15}/>{dateLabel(invoice.dueAt, selectedLocale)}</span></div>{invoice.paymentReviewCode && <p className="iv-review-label">{t('securityTitle')}</p>}<footer><button type="button" className="iv-button iv-button-secondary" disabled={Boolean(busy)} onClick={() => void open(invoice)}>{t('invoiceView')}<ArrowUpRight size={17}/></button>{canManual(invoice) && <button type="button" className="iv-icon-button" disabled={Boolean(busy)} aria-label={t('recordPayment') + ' ' + invoice.number} onClick={() => setManualId(invoice.id)}><Landmark size={20}/></button>}</footer></article>)}</div></>}
    </>}
    {!loading && !error && manualInvoice && <ManualPaymentDialog key={manualInvoice.id} invoice={manualInvoice} environment={environment} methods={paymentDetails[manualInvoice.id]?.manualMethods} reference={paymentDetails[manualInvoice.id]?.manualReference||paymentDetails[manualInvoice.id]?.bank?.reference} referenceType={paymentDetails[manualInvoice.id]?.manualReferenceType||paymentDetails[manualInvoice.id]?.bank?.referenceType} locale={selectedLocale} busy={Boolean(busy)} error={actionError} pendingPayment={manualIntents.current.get(manualInvoice.id)} onFallbackFocus={focusHeading} onClose={() => { setManualId(null); setActionError(false); }} onSubmit={async input => {
      const prior = manualIntents.current.get(manualInvoice.id);
      const submitted = prior || input;
      manualIntents.current.set(manualInvoice.id, submitted);
      const ok = await run('manual:' + manualInvoice.id, async () => {
        try { await actions.manualPayment!(manualInvoice.id, submitted); manualIntents.current.delete(manualInvoice.id); }
        catch (cause) {
          // A definitive HTTP rejection permits correction. A lost/5xx response
          // keeps the original payload and key even after closing the dialog.
          const status = typeof cause === 'object' && cause !== null && 'status' in cause ? Number(cause.status) : 0;
          if (status >= 400 && status < 500 && status !== 408) manualIntents.current.delete(manualInvoice.id);
          throw cause;
        }
      });
      if (ok) setManualId(null);
    }}/> }
  </section>;
}

function InvoicePaymentMethods({ invoice, details, locale, environment, paymentPolicy, onlineConnected, busy, checkoutBusy, onCheckout }: { paymentPolicy?:PublicPaymentCapability; environment: 'test' | 'account'; invoice: Invoice; details?: InvoicePaymentPresentation; locale: Locale; onlineConnected: boolean; busy: boolean; checkoutBusy: boolean; onCheckout(): void }) {
  const t = (key: InvoicePanelCopyKey) => invoicePanelText(locale, key);
  const authorized = environment === 'test' ? details?.bankDetailsVerified === true : details?.bankDetailsAuthorized === true;
  const bank = authorized ? details.bank : undefined;
  const qr = authorized && details.qr?.svg && (environment === 'test' || invoice.test ? details.qr.mode === 'preview' && details.qr.amountCents === 0 : details.qr.mode === 'payment' && details.qr.amountCents === invoice.totalCents) ? details.qr : undefined;
  const online = onlineConnected && details?.onlineAvailable === true;
  if (environment === 'account' && !invoice.test && !online && !bank && !qr) return <div className="iv-card"><h3>{t('payment')}</h3><p>{t('paymentNotReady')}</p></div>;
  return <div className="iv-card iv-methods"><h3>{t('paymentOptions')}</h3>
    {online ? <div className="iv-method"><CreditCard size={22}/><p>{t('onlineHint')}</p><PaymentBrands policy={paymentPolicy}/><button type="button" className="iv-button iv-button-primary" disabled={busy} onClick={onCheckout}>{checkoutBusy ? <LoaderCircle className="iv-spin" size={19}/> : <ShieldCheck size={19}/>}<span>{t(checkoutBusy ? 'working' : invoice.test ? 'onlinePay' : 'onlinePayLive')}</span></button></div> : environment === 'test' || invoice.test ? <div className="iv-method iv-method-unavailable"><CreditCard size={22}/><strong>Payrexx TEST</strong><p>{t('unavailable')}</p></div> : null}
    {(environment === 'test' || qr) && <div className="iv-method"><h4><QrCode size={21}/>{t('qr')}</h4>{qr ? <><img className="iv-qr" src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(qr.svg)} alt={t('qr') + ' · ' + invoice.number} width="220" height="220"/><strong>{invoiceMoney(qr.amountCents, locale)}</strong>{(environment === 'test' || invoice.test) && <p className="iv-qr-test">{t('qrTest')}</p>}</> : <p className="iv-muted">{t('notConfigured')}</p>}</div>}
    {(environment === 'test' || bank) && <div className="iv-method"><h4><Landmark size={21}/>{t('bank')}</h4>{bank ? <><dl className="iv-bank-details"><div><dt>{t('holder')}</dt><dd>{bank.holder}</dd></div>{bank.bankName && <div><dt>{t('bankInstitution')}</dt><dd>{bank.bankName}</dd></div>}<div><dt>{t('iban')}</dt><dd>{bank.iban}</dd></div><div><dt>{t(bank.referenceType==='NON'?'bankMessageLabel':'reference')}</dt><dd style={bank.referenceType==='NON'?{whiteSpace:'pre-wrap'}:undefined}>{bank.reference}</dd></div></dl>{bank.referenceType==='NON'&&<p className="iv-muted">{t('bankMessageExact')}</p>}{environment === 'account' && <p className="iv-muted">{t('bankProvided')}</p>}<p className="iv-muted">{t(bank.referenceType==='NON'?'bankMessageWait':'bankWait')}</p></> : <p className="iv-muted">{t('notConfigured')}</p>}</div>}
  </div>;
}

function PanelDialog({ title, children, closeLabel, onClose, onFallbackFocus }: { title: string; children: ReactNode; closeLabel: string; onClose(): void; onFallbackFocus(): void }) {
  const ref = useRef<HTMLDialogElement>(null), titleId = useId();
  useEffect(() => { const previous = document.activeElement as HTMLElement | null; const dialog = ref.current; dialog?.showModal(); return () => { dialog?.close(); restoreInvoiceFocus(previous, onFallbackFocus); }; }, []);
  return <dialog className="iv-dialog" ref={ref} aria-labelledby={titleId} onCancel={event => { event.preventDefault(); onClose(); }}><header><h2 id={titleId}>{title}</h2><button type="button" className="iv-icon-button" aria-label={closeLabel} onClick={onClose}><X size={21}/></button></header>{children}</dialog>;
}
export function ManualPaymentDialog({ invoice, locale, environment = 'test', reference, referenceType, methods, busy, error, pendingPayment, onClose, onSubmit, onFallbackFocus }: { key?: string; invoice: InvoicePanelRecord; locale: Locale; environment?: 'test' | 'account'; reference?: string; referenceType?:'NON'; methods?: ManualPaymentMethod[]; busy: boolean; error: boolean; pendingPayment?: InvoiceManualPaymentInput; onClose(): void; onFallbackFocus(): void; onSubmit(input: InvoiceManualPaymentInput): Promise<void> }) {
  const t = (key: InvoicePanelCopyKey) => invoicePanelText(locale, key);
  const [date, setDate] = useState(pendingPayment?.date || ''), [amount, setAmount] = useState(((pendingPayment?.amountCents ?? invoice.totalCents) / 100).toFixed(2)), [method, setMethod] = useState<InvoiceManualPaymentInput['method']>(pendingPayment?.method || methods?.[0] || 'bank_transfer'), [note, setNote] = useState(pendingPayment?.note || ''), [formError, setFormError] = useState<InvoicePanelCopyKey | null>(null);
  const [bankReceiptConfirmed, setBankReceiptConfirmed] = useState(pendingPayment?.bankReceiptConfirmed === true);
  const account = environment === 'account';
  const request = useRef<{ fingerprint: string; key: string } | null>(null), pending = useRef(false);
  const locked = busy || Boolean(pendingPayment);
  async function submit(event: FormEvent) {
    event.preventDefault(); if (pending.current || busy) return;
    if (!/^\d+(?:[.,]\d{1,2})?$/.test(amount) || Math.round(Number(amount.replace(',', '.')) * 100) !== invoice.totalCents) { setFormError('recordAmountError'); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) { setFormError('dateRequired'); return; }
    if (!note.trim() || note.trim().length < (account ? 3 : 1) || note.length > (account ? 1000 : 2000)) { setFormError('noteRequired'); return; }
    if (account && (!bankReceiptConfirmed || method==='bank_transfer'&&!reference || !Number.isSafeInteger(invoice.bookingRevision) || methods&&!methods.includes(method as ManualPaymentMethod))) { setFormError('bankReceiptRequired'); return; }
    const value = { amountCents: invoice.totalCents, date, method, note: note.trim(), ...(account ? { expectedRevision: invoice.bookingRevision, ...(method==='bank_transfer'?{reference}:{}), bankReceiptConfirmed: true as const, receiptConfirmed: true as const } : {}) }, fingerprint = JSON.stringify(value);
    if (request.current?.fingerprint !== fingerprint) request.current = { fingerprint, key: pendingPayment?.idempotencyKey || crypto.randomUUID() };
    pending.current = true; setFormError(null);
    try { await onSubmit({ ...value, idempotencyKey: request.current.key }); } finally { pending.current = false; }
  }
  return <PanelDialog title={t('recordPayment')} closeLabel={t('close')} onClose={onClose} onFallbackFocus={onFallbackFocus}><form className="iv-manual-form" onSubmit={submit} aria-busy={busy}><div className="iv-manual-summary"><span>{invoice.number}</span><strong>{invoiceMoney(invoice.totalCents, locale)}</strong></div><p>{invoice.test ? t('manualTest') : t('recordHint')}</p>{account && <p className="iv-bank-record-notice">{method==='bank_transfer'?t('bankNoMovement'):phase1InvoiceText(locale,'noMovement')}</p>}<label>{t('paymentDate')}<input type="date" required disabled={locked} value={date} onChange={event => setDate(event.target.value)}/></label><label>{t('amount')} · CHF<input type="text" inputMode="decimal" required readOnly={account} disabled={locked} value={amount} onChange={event => setAmount(event.target.value)}/></label>{account && methods&&methods.length>1&&<label>{t('paymentMethod')}<select disabled={locked} value={method} onChange={event=>setMethod(event.target.value as ManualPaymentMethod)}>{methods.map(value=><option key={value} value={value}>{PAYMENT_METHOD[value][locale]}</option>)}</select></label>}{account ? method==='bank_transfer'?<label>{t(referenceType==='NON'?'bankMessageLabel':'reference')}<input type="text" readOnly value={pendingPayment?.reference || reference || ''}/></label>:null : <label>{t('paymentMethod')}<select disabled={locked} value={method} onChange={event => setMethod(event.target.value as typeof method)}><option value="bank_transfer">{PAYMENT_METHOD.bank_transfer[locale]}</option><option value="qr_bill">{PAYMENT_METHOD.qr_bill[locale]}</option></select></label>}<label>{t('note')}<textarea required minLength={account ? 3 : 1} maxLength={account ? 1000 : 2000} rows={3} disabled={locked} value={note} onChange={event => setNote(event.target.value)} placeholder={t('notePlaceholder')}/></label>{account && <label className="iv-bank-confirmation"><input type="checkbox" required disabled={locked} checked={bankReceiptConfirmed} onChange={event => setBankReceiptConfirmed(event.target.checked)}/><span>{method==='bank_transfer'?t(referenceType==='NON'?'bankMessageReceiptChecked':'bankReceiptChecked'):phase1InvoiceText(locale,'confirmed')}</span></label>}{account&&method==='bank_transfer'&&referenceType==='NON'&&<p className="iv-bank-record-notice">{t('bankMessageMatchHint')}</p>}{(formError || error) && <p className="iv-error" role="alert">{t(formError || 'actionError')}</p>}<div className="iv-manual-actions"><button type="button" className="iv-button iv-button-secondary" onClick={onClose}>{t('cancel')}</button><button type="submit" className="iv-button iv-button-primary" disabled={busy || account && (!bankReceiptConfirmed || method==='bank_transfer'&&!reference)}>{busy && <LoaderCircle className="iv-spin" size={18}/>}<span>{t(busy ? 'working' : 'recordPayment')}</span></button></div></form></PanelDialog>;
}
