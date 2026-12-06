import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Check, CheckCircle2, Copy, CreditCard, Download, Landmark, LoaderCircle, LockKeyhole, Mail, MapPin, Phone, QrCode, RefreshCw } from 'lucide-react';
import type { Locale } from '../integrations/invoices-test/shared/invoice';
import type { BookingInvoice, BookingInvoicePaymentDetails } from '../src/invoicing/types';
import type { PublicPaymentCapability } from '../src/config/payment-methods';
import { onlineCheckoutOffered } from '../src/config/payment-methods';
import { paymentPageText, type PaymentPageCopyKey } from '../src/invoicing/payment-page-copy';
import PaymentBrands from './PaymentBrands';
import './invoice-payment-page.css';

export type InvoicePaymentPageState = 'loading' | 'verify_email' | 'ready' | 'checking' | 'failed' | 'paid' | 'expired' | 'void' | 'error';
type Action = () => void | Promise<void>;
export interface InvoicePaymentPageProps {
  locale?: Locale;
  invoice: BookingInvoice | null;
  paymentDetails?: BookingInvoicePaymentDetails | null;
  policy?: PublicPaymentCapability;
  state: InvoicePaymentPageState;
  busy?: boolean;
  /** Already-localized public message, never a provider/SDK exception. */
  error?: string;
  maskedEmail?: string;
  requiresAccount?: boolean;
  signInHref?: string;
  codeSent?: boolean;
  onRequestCode?: Action;
  onVerifyCode?: (code: string) => void | Promise<void>;
  onCheckout?: Action;
  onDownload?: (kind: 'invoice' | 'receipt') => void | Promise<void>;
  onRetry?: Action;
}
const dateLocales: Record<Locale, string> = { de: 'de-CH', en: 'en-GB', es: 'es-ES', pt: 'pt-PT', it: 'it-CH', fr: 'fr-CH' };
function dateLabel(value: string, locale: Locale) {
  return Number.isFinite(Date.parse(value)) ? new Intl.DateTimeFormat(dateLocales[locale], { timeZone: 'Europe/Zurich', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(value)) : '—';
}
function verifiedSettlement(invoice: BookingInvoice): 'paid' | 'partially_refunded' | 'refunded' | null {
  if (!Number.isSafeInteger(invoice.totalCents) || invoice.totalCents <= 0 || !Number.isSafeInteger(invoice.refundedCents)
    || invoice.refundedCents < 0 || invoice.refundedCents > invoice.totalCents) return null;
  const proofs = [invoice.payment ? { id: invoice.payment.id, amount: invoice.payment.amountCents } : null,
    invoice.paymentProof ? { id: invoice.paymentProof.transactionId, amount: invoice.paymentProof.amountCents } : null].filter(Boolean);
  if (!proofs.length || proofs.some(proof => typeof proof.id !== 'string' || !proof.id.trim() || proof.amount !== invoice.totalCents)) return null;
  if (invoice.status === 'paid' && invoice.refundedCents === 0) return 'paid';
  if (invoice.status === 'partially_refunded' && invoice.refundedCents > 0 && invoice.refundedCents < invoice.totalCents) return 'partially_refunded';
  if (invoice.status === 'refunded' && invoice.refundedCents === invoice.totalCents) return 'refunded';
  return null;
}
function matchesPaymentDetails(invoice: BookingInvoice, details: BookingInvoicePaymentDetails | null | undefined): details is BookingInvoicePaymentDetails {
  return Boolean(details && details.invoiceId === invoice.id && details.number === invoice.number && details.test === invoice.test
    && details.totalCents === invoice.totalCents && details.currency === invoice.currency && details.dueAt === invoice.dueAt
    && details.bank?.holderName && details.bank.iban && (details.paymentReferenceType === 'NON' ? details.paymentMessage : details.paymentReference));
}
function safeQr(svg: string | undefined) {
  return typeof svg === 'string' && svg.length > 0 && svg.length <= 1_000_000 && /<svg(?:\s|>)/i.test(svg)
    && !/<(?:script|foreignObject|iframe|object|embed|image)\b|\son[a-z]+\s*=|(?:href|src)\s*=\s*["']\s*(?!#)|url\(\s*["']?(?!#)/i.test(svg);
}

/** Presentation only. The host proves identity, verifies provider payments and owns all transport. */
export default function InvoicePaymentPage(props: InvoicePaymentPageProps) {
  const { invoice, paymentDetails, policy, state, onDownload } = props;
  const locale = Object.hasOwn(dateLocales, props.locale || '') ? props.locale! : 'de';
  const t = (key: PaymentPageCopyKey) => paymentPageText(locale, key);
  const codeId = useId(), codeHintId = useId();
  const [code, setCode] = useState(''), [working, setWorking] = useState(false), [actionError, setActionError] = useState(false), [copied, setCopied] = useState(''), [copyFailed, setCopyFailed] = useState(false);
  const lock = useRef(false), generation = useRef(0), mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; generation.current++; }; }, []);
  useEffect(() => { generation.current++; setActionError(false); setCode(''); setCopied(''); setCopyFailed(false); }, [state, invoice?.id, invoice?.bookingRevision]);
  const busy = props.busy || working;
  async function run(action: Action | undefined) {
    if (!action || busy || lock.current) return;
    lock.current = true; setWorking(true); setActionError(false); const ticket = generation.current;
    try { await action(); }
    catch { if (mounted.current && ticket === generation.current) setActionError(true); }
    finally { lock.current = false; if (mounted.current) setWorking(false); }
  }
  async function copyValue(key: string, value: string) {
    const ticket = generation.current; setCopyFailed(false);
    try { await navigator.clipboard.writeText(value); if (mounted.current && ticket === generation.current) setCopied(key); }
    catch { if (mounted.current && ticket === generation.current) setCopyFailed(true); }
  }
  function submitCode(event: FormEvent) { event.preventDefault(); if (/^\d{6}$/.test(code)) void run(() => props.onVerifyCode?.(code)); }
  const authorized = ['ready', 'checking', 'failed', 'paid'].includes(state) && Boolean(invoice);
  const settlement = authorized && invoice ? verifiedSettlement(invoice) : null;
  const paid = settlement !== null;
  const checking = state === 'checking' || (state === 'paid' || ['paid', 'partially_refunded', 'refunded'].includes(invoice?.status || '')) && !paid;
  const payable = authorized && invoice && ['ready', 'failed'].includes(state) && ['open', 'overdue'].includes(invoice.status)
    && !invoice.payment && !invoice.paymentProof && !invoice.paymentReviewCode;
  const online = payable && invoice.canCheckout && onlineCheckoutOffered(policy) && Boolean(props.onCheckout);
  const bank = payable && matchesPaymentDetails(invoice, paymentDetails) ? paymentDetails : null;
  const qr = bank && bank.qrAmountCents === (invoice.test ? 0 : invoice.totalCents) && safeQr(bank.qrSvg) ? bank.qrSvg : null;
  const downloadButton = (kind: 'invoice' | 'receipt', qrCopy = false) => onDownload && invoice && (kind === 'invoice' ? invoice.documentReady : paid && invoice.receiptReady)
    ? <button type="button" className="ip-button ip-secondary" disabled={busy} onClick={() => void run(() => onDownload(kind))}><Download size={19}/>{t(kind === 'receipt' ? 'receipt' : qrCopy ? 'qrDownload' : 'download')}</button> : null;
  const publicError = props.error || (actionError ? t('error') : '');
  const publicStateKey: Partial<Record<InvoicePaymentPageState, PaymentPageCopyKey>> = { expired: 'expired', void: 'void', error: 'error' };

  return <main className="kr-invoice-payment" lang={locale} aria-busy={state === 'loading' || busy}>
    <header className="ip-header"><a href={'/' + (locale === 'de' ? '' : locale)} aria-label="Kraken"><img src="/account-experience/logo-kraken-azul-compact.webp" alt="Kraken" width="150" height="62"/></a><span><LockKeyhole size={17}/>{t('title')}</span></header>
    <div className="ip-content">
      {!authorized ? <section className="ip-card ip-access" aria-labelledby="ip-access-title">
        {state === 'loading' ? <><LoaderCircle className="ip-spin" size={32}/><h1 id="ip-access-title">{t('loading')}</h1></>
          : state === 'verify_email' ? <><Mail size={32}/><h1 id="ip-access-title">{t(props.requiresAccount ? 'accountVerify' : 'verify')}</h1><p>{t(props.requiresAccount ? 'accountVerifyHint' : 'verifyHint')}</p>
            {props.requiresAccount && props.signInHref && <a className="ip-button ip-primary" href={props.signInHref}>{t('signIn')}</a>}
            {!props.requiresAccount && props.codeSent ? <form onSubmit={submitCode}><label htmlFor={codeId}>{t('code')}</label><input id={codeId} value={code} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required aria-describedby={codeHintId} disabled={busy}/><p id={codeHintId}>{t('codeHint')}</p><button className="ip-button ip-primary" type="submit" disabled={busy || !props.onVerifyCode || !/^\d{6}$/.test(code)}>{busy && <LoaderCircle className="ip-spin" size={18}/>} {t(busy ? 'work' : 'verifyCode')}</button></form> : null}
            {!props.requiresAccount && props.onRequestCode && <button type="button" className={'ip-button ' + (props.codeSent ? 'ip-secondary' : 'ip-primary')} disabled={busy} onClick={() => void run(props.onRequestCode)}>{t(busy ? 'work' : props.codeSent ? 'resendCode' : 'sendCode')}</button>}
          </> : <><LockKeyhole size={32}/><h1 id="ip-access-title">{t(publicStateKey[state] || 'error')}</h1>{['expired', 'void'].includes(state) && <p>{t(state === 'void' ? 'voidHint' : 'expiredHint')}</p>}{props.onRetry && state === 'error' && <button type="button" className="ip-button ip-secondary" disabled={busy} onClick={() => void run(props.onRetry)}><RefreshCw size={18}/>{t('retry')}</button>}</>}
        {publicError && state !== 'error' && <p className="ip-error" role="alert">{publicError}</p>}
      </section> : invoice && <>
        <section className="ip-card ip-summary" aria-labelledby="ip-invoice-title">
          <p className="ip-eyebrow">{t('invoice')}</p><h1 id="ip-invoice-title">{invoice.number}</h1>
          <p className="ip-amount">{new Intl.NumberFormat(dateLocales[locale], { style: 'currency', currency: 'CHF', currencyDisplay: 'code' }).format(invoice.totalCents / 100)}</p>
          {!paid && <p className="ip-due">{invoice.status === 'overdue' && <span className="ip-overdue">{t('overdue')} · </span>}{t('due')} <time dateTime={invoice.dueAt}>{dateLabel(invoice.dueAt, locale)}</time></p>}
          {paid ? <div className="ip-paid" role="status"><CheckCircle2 size={28}/><p>{t(settlement === 'partially_refunded' ? 'partiallyRefunded' : settlement === 'refunded' ? 'refunded' : 'paid')}</p>{settlement !== 'paid' && <dl className="ip-refund-amounts">{[
            ['receivedAmount', invoice.totalCents], ['refundedAmount', invoice.refundedCents], ['netPaid', invoice.totalCents - invoice.refundedCents],
          ].map(([key, value]) => <div key={key}><dt>{t(key as PaymentPageCopyKey)}</dt><dd>{new Intl.NumberFormat(dateLocales[locale], { style: 'currency', currency: 'CHF', currencyDisplay: 'code' }).format(Number(value) / 100)}</dd></div>)}</dl>}{downloadButton('receipt')}</div>
            : checking ? <div className="ip-checking" role="status"><LoaderCircle className="ip-spin" size={24}/><strong>{t('checking')}</strong><p>{t('checkingHint')}</p>{props.onRetry && <button type="button" className="ip-button ip-secondary" disabled={busy} onClick={() => void run(props.onRetry)}><RefreshCw size={18}/>{t('retry')}</button>}</div>
              : <>{state === 'failed' && <p className="ip-error" role="alert">{t('failed')}</p>}{online ? <div className="ip-online"><button type="button" className="ip-button ip-primary ip-pay" disabled={busy} onClick={() => void run(props.onCheckout)}>{busy ? <LoaderCircle className="ip-spin" size={22}/> : <CreditCard size={22}/>} {t(busy ? 'work' : 'pay')}</button><PaymentBrands policy={policy}/><p className="ip-secure"><LockKeyhole size={15}/>{t('secure')}</p></div> : <p className="ip-muted">{t('unavailable')}</p>}</>}
          {publicError && <p className="ip-error" role="alert">{publicError}</p>}
        </section>
        <section className="ip-card ip-service" aria-label={t('service')}><dl><div><dt>{t('service')}</dt><dd>{invoice.serviceName[locale] || invoice.serviceName.de}</dd></div><div><dt>{t('appointment')}</dt><dd><time dateTime={invoice.serviceDate}>{dateLabel(invoice.serviceDate, locale)}</time></dd></div><div><dt>{t('address')}</dt><dd><MapPin size={17}/><span>{[`${invoice.serviceAddress.street} ${invoice.serviceAddress.houseNumber}`.trim(), `${invoice.serviceAddress.postalCode} ${invoice.serviceAddress.city}`.trim()].filter(Boolean).join(', ')}</span></dd></div></dl><p className="ip-muted ip-timezone">{t('timeZone')}</p></section>
        {bank && <div className="ip-alternatives">
          {qr && <section className="ip-card ip-qr"><h2><QrCode size={23}/>{t('qr')}</h2><img src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(qr)} width="220" height="220" alt={t('qr') + ' · ' + invoice.number}/>{downloadButton('invoice', true)}</section>}
          <section className="ip-card ip-bank"><h2><Landmark size={23}/>{t('transfer')}</h2><dl>{[
            ['holder', bank.bank.holderName], ['iban', bank.bank.iban], ['reference', bank.paymentReferenceType === 'NON' ? bank.paymentMessage! : bank.paymentReference],
          ].map(([key, value]) => <div key={key}><dt>{t(key as PaymentPageCopyKey)}</dt><dd><span>{value}</span><button type="button" className="ip-copy" aria-label={t('copy') + ': ' + t(key as PaymentPageCopyKey)} onClick={() => void copyValue(key, value)}>{copied === key ? <Check size={17}/> : <Copy size={17}/>}<span>{t(copied === key ? 'copied' : 'copy')}</span></button></dd></div>)}</dl><p role="status" className="ip-copy-status">{copyFailed ? t('copyError') : copied ? t('copied') : ''}</p></section>
        </div>}
        <div className="ip-download">{downloadButton('invoice')}</div>
      </>}
      <footer className="ip-contact"><h2>{t('contact')}</h2><div><a className="ip-button ip-secondary" href="tel:+41774505705"><Phone size={19}/>{t('call')}</a><a className="ip-button ip-secondary" href="https://wa.me/41774505705" rel="noopener noreferrer">{t('whatsapp')}</a></div></footer>
    </div>
  </main>;
}
