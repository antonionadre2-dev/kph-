import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { type createInvoicePaymentClient, type InvoicePaymentData } from '../src/invoicing/payment-page-client';
import { parseInvoicePaymentPath } from '../src/invoicing/payment-page-path';
import { paymentPageText } from '../src/invoicing/payment-page-copy';
import { BookingInvoiceClientError } from '../src/invoicing/client';
import { publicHref } from '../src/routing/site-paths';
import {paymentReturnHint,paymentReturnClock,paymentReturnDisplayState,type PaymentReturnClock} from '../src/invoicing/payment-page-state';
import InvoicePaymentPage from './InvoicePaymentPage';

/** The URL locates one invoice. Only a checked server response can disclose it or mark it paid. */
export interface InvoicePaymentRouteViewProps {
  client: ReturnType<typeof createInvoicePaymentClient> | null;
  session: {uid: string | null; loading: boolean; resolved?: boolean};
  pathname?: string;
  search?: string;
  navigate?:(url:string)=>void;
}
export default function InvoicePaymentRouteView({client,session,pathname,search,navigate}:InvoicePaymentRouteViewProps) {
  const route = parseInvoicePaymentPath(pathname ?? (typeof window === 'undefined' ? '/' : window.location.pathname));
  const locator = route?.locator || '', locale = route?.language || 'de';
  const {uid,loading,resolved}=session;
  const currentSearch=search ?? (typeof window === 'undefined'?'':window.location.search);
  const scopeKey=JSON.stringify([uid,locator]);
  const [snapshot,setSnapshot]=useState<{key:string;value:InvoicePaymentData}|null>(null);
  const data=snapshot?.key===scopeKey?snapshot.value:null;
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false), [expired, setExpired] = useState(false), [challenge, setChallenge] = useState<{ challengeId: string; expiresAt: number } | null>(null);
  const generation = useRef(0), alive = useRef(false), operations = useRef(new Set<AbortController>()), checkoutKeys = useRef(new Map<string, string>()), downloads = useRef(new Set<string>()), reconciledReturn = useRef(false), immediateReturnStarted = useRef(false), safetyReturnStarted = useRef(false);
  const hint=paymentReturnHint(currentSearch),returnKey=locator+'|'+currentSearch;
  const returnedAt=useRef<PaymentReturnClock|null>(null);
  returnedAt.current=paymentReturnClock(returnedAt.current,returnKey,hint,Date.now());
  useEffect(() => { alive.current = true; return () => { alive.current = false; generation.current++; for (const controller of operations.current) controller.abort(); for (const url of downloads.current) URL.revokeObjectURL(url); }; }, []);
  const read = useCallback(async (reconcile = false) => {
    if (!client || !locator || loading || resolved === false) return;
    const ticket = generation.current, controller = new AbortController(); operations.current.add(controller); setBusy(true); setFailed(false);
    try {
      const next = reconcile ? await client.reconcile(locator, controller.signal,Boolean(hint)) : await client.read(locator, controller.signal);
      if (!alive.current || ticket !== generation.current) return;
      setExpired(false); setSnapshot({key:scopeKey,value:next});
      if (reconcile)reconciledReturn.current=true;
    } catch (error) {
      if (alive.current && ticket === generation.current && !controller.signal.aborted) {
        setSnapshot(null);
        setExpired(error instanceof BookingInvoiceClientError && ['INVOICE_PAYMENT_ACCESS_UNAVAILABLE', 'INVOICE_PAYMENT_LINK_EXPIRED'].includes(error.code));
        setFailed(true);
      }
    } finally { operations.current.delete(controller); if (alive.current && ticket === generation.current) setBusy(false); }
  }, [client, locator, loading, resolved, scopeKey, returnKey]);
  useEffect(() => {
    generation.current++; for (const controller of operations.current) controller.abort(); operations.current.clear();
    setSnapshot(null); setChallenge(null); setFailed(false); setExpired(false); checkoutKeys.current.clear(); reconciledReturn.current = false; immediateReturnStarted.current=false; safetyReturnStarted.current=false;
    void read();
  }, [uid, locator, read]);
  useEffect(() => {
    if(!hint||!data?.invoice||!['ready','awaiting_payment','instructions_issued','checking','failed'].includes(data.state)||immediateReturnStarted.current)return;
    immediateReturnStarted.current=true;
    // Reconcile as soon as recipient authorization is established. Never wait
    // for the delayed safety check or trust the provider's return query.
    void read(true);
  },[hint,data,read]);
  useEffect(() => {
    if (!data?.invoice || !hint || paymentReturnDisplayState(data.state,hint,reconciledReturn.current)!=='checking' || returnedAt.current?.at == null || safetyReturnStarted.current) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      if (timer) clearTimeout(timer);
      if (document.visibilityState !== 'visible' || safetyReturnStarted.current) return;
      timer = setTimeout(() => { if (document.visibilityState === 'visible' && !safetyReturnStarted.current) {safetyReturnStarted.current=true;void read(true);} }, Math.max(0, returnedAt.current!.at! + 10 * 60 * 1000 - Date.now()));
    };
    document.addEventListener('visibilitychange', schedule); schedule();
    return () => { if (timer) clearTimeout(timer); document.removeEventListener('visibilitychange', schedule); };
  }, [data, hint, read]);
  async function requestCode() {
    if (!client) return; const ticket = generation.current;
    const next = await client.requestCode(locator, locale);
    if (alive.current && ticket === generation.current) setChallenge(next);
  }
  async function verifyCode(code: string) {
    if (!client || !challenge || challenge.expiresAt <= Date.now()) throw new BookingInvoiceClientError('VERIFICATION_CODE_EXPIRED', 409);
    const ticket = generation.current; await client.verifyCode(locator, challenge.challengeId, code);
    if (!alive.current || ticket !== generation.current) return;
    setChallenge(null); await read();
  }
  async function checkout() {
    if (!client || !data?.invoice) return;
    const ticket = generation.current, invoice = data.invoice, signature = `${invoice.id}:${invoice.bookingRevision}`;
    if (!checkoutKeys.current.has(signature)) checkoutKeys.current.set(signature, crypto.randomUUID());
    let url:string;
    try{url=await client.checkout(locator, invoice, locale, checkoutKeys.current.get(signature)!, data.capabilities.allowedCheckoutOrigins);}
    catch(error){
      if(error instanceof BookingInvoiceClientError&&error.code==='PAYMENT_ALREADY_SETTLED'){await read();return;}
      throw error;
    }
    if (alive.current && ticket === generation.current) { if(navigate)navigate(url);else window.location.assign(url); }
  }
  async function instructions(kind:'qr'|'bank'){
    if(!client||!data?.invoice)return;
    const ticket=generation.current,next=await client.instructions(locator,data.invoice,kind);
    if(alive.current&&ticket===generation.current)setSnapshot({key:scopeKey,value:next});
  }
  async function download(kind: 'invoice' | 'receipt') {
    if (!client || !data?.invoice) return;
    const ticket = generation.current, invoice = data.invoice, blob = await client.download(locator, kind, locale);
    if (!alive.current || ticket !== generation.current) return;
    const url = URL.createObjectURL(blob); downloads.current.add(url); const link = document.createElement('a');
    link.href = url; link.download = invoice.number + (kind === 'receipt' ? '-receipt' : '') + '.pdf'; link.rel = 'noopener'; link.click();
    setTimeout(() => { URL.revokeObjectURL(url); downloads.current.delete(url); }, 30000);
  }
  const state = !route ? 'expired' : loading || resolved === false ? 'loading' : expired ? 'expired' : failed ? 'error' : data ? paymentReturnDisplayState(data.state,hint,reconciledReturn.current) : 'loading';
  const loginPath = publicHref('/login', locale) + '?returnTo=' + encodeURIComponent(route ? `/${locale}/zahlung/${locator}` : '/');
  return <Fragment key={scopeKey}><InvoicePaymentPage locale={locale} invoice={data?.invoice || null} paymentDetails={data?.paymentDetails} summary={data?.summary} policy={data?.capabilities}
    state={state} busy={busy} codeSent={Boolean(challenge)} requiresAccount={data?.requiresAccount === true} signInHref={loginPath}
    error={failed && state !== 'error' ? paymentPageText(locale, 'error') : undefined} onRequestCode={data?.requiresAccount ? undefined : requestCode}
    onVerifyCode={verifyCode} onCheckout={checkout} onInstructions={instructions} onDownload={download} onRetry={() => read(Boolean(data?.invoice))}/></Fragment>;
}
