import type { Locale } from '../../integrations/invoices-test/shared/invoice';
import type { BookingInvoice, BookingInvoicePaymentDetails } from './types';
import { BookingInvoiceClientError, checkedBookingInvoice, checkedBookingInvoicePaymentDetails } from './client';
import { isInvoicePaymentLocator, invoicePaymentLoginReturn } from './payment-page-path';
import type { PublicPaymentCapability } from '../config/payment-methods';
import {checkedPaymentSummary,type InvoicePaymentSummary} from './payment-page-summary';

export type InvoicePaymentState = 'verify_email' | 'ready' | 'awaiting_payment' | 'instructions_issued' | 'checking' | 'failed' | 'paid' | 'expired' | 'void' | 'error';
export interface InvoicePaymentData {
  state: InvoicePaymentState;
  requiresAccount?: boolean;
  invoice?: BookingInvoice;
  paymentDetails?: BookingInvoicePaymentDetails;
  summary?: InvoicePaymentSummary;
  capabilities: PublicPaymentCapability & { allowedCheckoutOrigins: string[] };
}
export interface InvoicePaymentIdentity { uid: string; getIdToken(): Promise<string>; }
const states: InvoicePaymentState[] = ['verify_email', 'ready', 'awaiting_payment', 'instructions_issued', 'checking', 'failed', 'paid', 'expired', 'void', 'error'];
const brandIds = new Set(['twint', 'visa', 'mastercard', 'post-finance-pay', 'apple-pay', 'google-pay']);
const invalid = (code = 'INVALID_INVOICE_PAYMENT_DATA', status = 502): never => { throw new BookingInvoiceClientError(code, status); };
export function checkedInvoicePaymentData(value: unknown): InvoicePaymentData {
  const v = value as InvoicePaymentData;
  if (!v || !states.includes(v.state) || v.requiresAccount !== undefined && typeof v.requiresAccount !== 'boolean') return invalid();
  const p = v.capabilities;
  if (!p || typeof p.paymentReady !== 'boolean' || typeof p.onlineCheckoutOffered !== 'boolean' || !Array.isArray(p.allowedCheckoutOrigins)
    || p.allowedCheckoutOrigins.length > 4 || p.allowedCheckoutOrigins.some(origin => { try { const u = new URL(origin); return u.origin !== origin || u.protocol !== 'https:' || u.username || u.password; } catch { return true; } })
    || !Array.isArray(p.paymentBrands) || p.paymentBrands.length > 6 || p.paymentBrands.some(brand => !brand || !brandIds.has(brand.id) || typeof brand.label !== 'string' || brand.label.length > 60)) return invalid();
  const capabilities = { paymentReady: p.paymentReady, onlineCheckoutOffered: p.onlineCheckoutOffered, allowedCheckoutOrigins: [...p.allowedCheckoutOrigins], paymentBrands: p.paymentBrands.map(brand => ({ id: brand.id, label: brand.label })) };
  if (['verify_email', 'expired', 'void', 'error'].includes(v.state)) {
    if (v.invoice !== undefined || v.paymentDetails !== undefined || v.summary!==undefined) return invalid();
    return { state: v.state, ...(v.requiresAccount !== undefined ? { requiresAccount: v.requiresAccount } : {}), capabilities };
  }
  const invoice = checkedBookingInvoice(v.invoice);
  if (v.state === 'paid' ? !['paid', 'partially_refunded', 'refunded'].includes(invoice.status)
    || (invoice.payment?.amountCents ?? invoice.paymentProof?.amountCents) !== invoice.totalCents : !['open', 'overdue'].includes(invoice.status)) return invalid();
  let paymentDetails: BookingInvoicePaymentDetails | undefined;
  if (v.paymentDetails && ['ready', 'awaiting_payment', 'instructions_issued', 'failed'].includes(v.state)) {
    try { paymentDetails = checkedBookingInvoicePaymentDetails(v.paymentDetails, invoice); }
    catch (error) { if (!(error instanceof BookingInvoiceClientError)) throw error; /* Unavailable bank instructions do not disable verified online checkout. */ }
  }
  let summary:InvoicePaymentSummary|undefined;
  try{summary=checkedPaymentSummary(v.summary);}catch{return invalid();}
  return { state: v.state, invoice, ...(paymentDetails ? { paymentDetails } : {}), ...(summary?{summary}:{}), capabilities };
}

export function checkedInvoicePaymentLink(value: unknown): string {
  const path = (value as any)?.path;
  return invoicePaymentLoginReturn(path) || invalid('INVALID_INVOICE_PAYMENT_LINK');
}

/** No amount, recipient, account role or bank fact is supplied by this browser client. */
export function createInvoicePaymentClient({ origin, identity, fetcher = fetch, deadlineMs = 15000 }: {
  origin: string; identity(): InvoicePaymentIdentity | null; fetcher?: typeof fetch; deadlineMs?: number;
}) {
  const base = new URL(origin);
  if (base.username || base.password || base.pathname !== '/' || base.search || base.hash
    || base.protocol !== 'https:' && !(base.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))
    || typeof window !== 'undefined' && window.location.origin !== base.origin) invalid('INVALID_ORIGIN', 400);
  if (!Number.isSafeInteger(deadlineMs) || deadlineMs < 1 || deadlineMs > 30000) invalid('INVALID_REQUEST_DEADLINE', 400);
  const id = (value: string) => { if (!isInvoicePaymentLocator(value)) return invalid('INVALID_INVOICE_PAYMENT_LINK', 400); return '/' + value; };
  async function request(path: string, { body, key, document: documentKind, signal, bookingAccess }: { body?: unknown; key?: string; document?: boolean; signal?: AbortSignal; bookingAccess?: string } = {}) {
    const person = identity(), uid = person?.uid ?? null, controller = new AbortController();
    const abort = () => controller.abort(); signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) controller.abort();
    const assertIdentity = () => { if (controller.signal.aborted) invalid('REQUEST_ABORTED', 408); if ((identity()?.uid ?? null) !== uid) invalid('SESSION_CHANGED', 401); };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new BookingInvoiceClientError('REQUEST_TIMEOUT', 408)); }, deadlineMs); });
    const work = (async () => {
      assertIdentity();
      // A known identity's failed token retrieval cannot silently become an anonymous request.
      const token = person ? await person.getIdToken() : null; assertIdentity();
      if (person && (typeof token !== 'string' || !token)) invalid('SESSION_REQUIRED', 401);
      if (body !== undefined) {
        const config = await fetcher(new URL('/api/booking/config', base), { method: 'GET', credentials: 'same-origin', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer', signal: controller.signal });
        assertIdentity(); if (!config.ok) invalid('MUTATION_POLICY_REQUIRED', 503);
      }
      const response = await fetcher(new URL('/api/booking/invoice-payment' + path, base), {
        method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer', signal: controller.signal,
        headers: { Accept: documentKind ? 'application/pdf' : 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(key ? { 'Idempotency-Key': key } : {}), ...(bookingAccess ? { 'X-Kraken-Booking-Access': bookingAccess } : {}) },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      assertIdentity();
      if (!response.ok) { const v = await response.json().catch(() => null); assertIdentity(); throw new BookingInvoiceClientError(typeof v?.code === 'string' ? v.code : typeof v?.error?.code === 'string' ? v.error.code : 'INVOICE_PAYMENT_UNAVAILABLE', response.status); }
      if (documentKind) {
        if (!response.headers.get('Content-Type')?.startsWith('application/pdf')) invalid('INVALID_DOCUMENT');
        const blob = await response.blob(); assertIdentity();
        if (!blob.size || blob.size > 20 * 1024 * 1024 || await blob.slice(0, 5).text() !== '%PDF-') invalid('INVALID_DOCUMENT');
        assertIdentity(); return blob;
      }
      const result = await response.json(); assertIdentity(); return result;
    })();
    try { return await Promise.race([work, deadline]); }
    finally { if (timer) clearTimeout(timer); signal?.removeEventListener('abort', abort); }
  }
  return {
    async link(input: { invoiceId?: string; bookingId?: string; language: Locale }, options: { bookingAccess?: string; signal?: AbortSignal } = {}): Promise<string> {
      if (Boolean(input.invoiceId) === Boolean(input.bookingId) || !/^[A-Za-z0-9_-]{1,160}$/.test(input.invoiceId || input.bookingId || '')) invalid('INVALID_INVOICE_REQUEST', 400);
      return checkedInvoicePaymentLink((await request('/link', { body: input, ...options })).data);
    },
    async read(locator: string, signal?: AbortSignal): Promise<InvoicePaymentData> { return checkedInvoicePaymentData((await request(id(locator), { signal })).data); },
    async requestCode(locator: string, language: Locale, signal?: AbortSignal): Promise<{ challengeId: string; expiresAt: number }> {
      const response = await request(id(locator) + '/request-code', { body: { language }, signal }), data = response.data ?? response;
      if (data.status !== 'accepted' || !/^[a-f0-9]{48}$/.test(data.challengeId) || !Number.isSafeInteger(data.expiresAt)) invalid();
      return { challengeId: data.challengeId, expiresAt: data.expiresAt };
    },
    async verifyCode(locator: string, challengeId: string, code: string, signal?: AbortSignal): Promise<void> {
      if (!/^[a-f0-9]{48}$/.test(challengeId) || !/^\d{6}$/.test(code)) invalid('INVALID_VERIFICATION_REQUEST', 400);
      const response = await request(id(locator) + '/verify-code', { body: { challengeId, code }, signal }), data = response.data ?? response;
      if (data.verified !== true) invalid();
    },
    async checkout(locator: string, invoice: BookingInvoice, language: Locale, key: string, allowedOrigins: string[]): Promise<string> {
      if (!/^[A-Za-z0-9._:-]{8,160}$/.test(key)) invalid('INVALID_IDEMPOTENCY_KEY', 400);
      const result = (await request(id(locator) + '/checkout', { body: { language, expectedRevision: invoice.bookingRevision }, key })).data;
      if (!result || result.isTest !== invoice.test || typeof result.url !== 'string') invalid('CHECKOUT_MODE_MISMATCH');
      let target: URL; try { target = new URL(result.url); } catch { return invalid('INVALID_CHECKOUT_URL'); }
      if (target.protocol !== 'https:' || target.username || target.password || !allowedOrigins.includes(target.origin)) invalid('INVALID_CHECKOUT_URL');
      return target.href;
    },
    async reconcile(locator: string, signal?: AbortSignal,providerReturn=false): Promise<InvoicePaymentData> { return checkedInvoicePaymentData((await request(id(locator) + '/reconcile', { body: providerReturn?{providerReturn:true}:{}, signal })).data); },
    async instructions(locator:string,invoice:BookingInvoice,kind:'qr'|'bank',signal?:AbortSignal):Promise<InvoicePaymentData>{
      if(!['qr','bank'].includes(kind))invalid('INVALID_REQUEST',400);
      return checkedInvoicePaymentData((await request(id(locator)+'/instructions',{body:{kind,expectedRevision:invoice.bookingRevision},key:`invoice-instructions:${invoice.id}:${invoice.bookingRevision}:${kind}`,signal})).data);
    },
    async download(locator: string, kind: 'invoice' | 'receipt', language: Locale): Promise<Blob> { return request(id(locator) + (kind === 'receipt' ? '/receipt' : '/pdf') + '?lang=' + encodeURIComponent(language), { document: true }); },
  };
}
