import type { Invoice, Locale, PaymentMethod } from '../../integrations/invoices-test/shared/invoice';

export type InvoiceIdentity = { uid: string; getIdToken(): Promise<string> };
export class InvoiceClientError extends Error {
  constructor(public code: string, public status = 0) { super(code); }
}

const locales = ['de', 'en', 'es', 'pt', 'it', 'fr'];
const statuses = ['open', 'overdue', 'paid', 'void', 'partially_refunded', 'refunded'];
const text = (value: unknown, empty = false) => typeof value === 'string' && value.length <= 4000 && (empty || value.trim().length > 0);
const cents = (value: unknown, signed = false) => Number.isSafeInteger(value) && Math.abs(Number(value)) <= 100_000_000 && (signed || Number(value) >= 0);
const date = (value: unknown) => text(value) && Number.isFinite(Date.parse(value as string));
function checkedInvoice(value: unknown): Invoice {
  const invoice = value as Invoice;
  const invalid = () => { throw new InvoiceClientError('INVALID_TEST_INVOICE', 502); };
  if (!invoice || typeof invoice !== 'object' || !/^[A-Za-z0-9_-]{1,160}$/.test(invoice.id) || !/^R-\d{4}-\d{4,}$/.test(invoice.number)
    || !text(invoice.bookingId) || !text(invoice.customerId) || !locales.includes(invoice.locale) || invoice.test !== true || invoice.currency !== 'CHF'
    || !statuses.includes(invoice.status) || !cents(invoice.totalCents) || invoice.totalCents <= 0 || !cents(invoice.refundedCents)
    || invoice.refundedCents > invoice.totalCents || ![invoice.serviceDate, invoice.issuedAt, invoice.dueAt].every(date)) invalid();
  for (const address of [invoice.customer, invoice.serviceAddress]) {
    if (!address || !['name', 'street', 'houseNumber', 'postalCode', 'city', 'country'].every(key => text((address as any)[key], key === 'houseNumber'))) invalid();
  }
  if (!invoice.serviceName || !locales.every(locale => text(invoice.serviceName[locale as Locale]))
    || !Array.isArray(invoice.lines) || !invoice.lines.length || invoice.lines.length > 200) invalid();
  let total = 0;
  for (const line of invoice.lines) {
    if (!line || !Number.isFinite(line.quantity) || line.quantity <= 0 || !cents(line.unitCents, true) || !cents(line.totalCents, true)
      || Math.round(line.quantity * line.unitCents) !== line.totalCents || !line.description || !locales.every(locale => text(line.description[locale as Locale]))) invalid();
    total += line.totalCents;
  }
  if (!Number.isSafeInteger(total) || total !== invoice.totalCents) invalid();
  if (invoice.payment && (!text(invoice.payment.id) || invoice.payment.amountCents !== invoice.totalCents || !date(invoice.payment.paidAt)
    || !['twint', 'card', 'bank_transfer', 'qr_bill'].includes(invoice.payment.method) || !['payrexx_signed', 'owner_manual'].includes(invoice.payment.source))) invalid();
  if (['paid', 'partially_refunded', 'refunded'].includes(invoice.status) && !invoice.payment) invalid();
  if (invoice.status === 'refunded' && invoice.refundedCents !== invoice.totalCents) invalid();
  return invoice;
}

/** Transport for the isolated TEST router. Uses the host identity and mutation
 * policy; it does not initialize Firebase or infer a role from browser input. */
export function createInvoiceTestClient({ uid, identity, origin, prepareMutation, fetcher = fetch, deadlineMs = 15000 }: {
  uid: string;
  identity(): InvoiceIdentity | null;
  origin: string;
  prepareMutation?(): Promise<void>;
  fetcher?: typeof fetch;
  deadlineMs?: number;
}) {
  const base = new URL(origin);
  if (base.username || base.password || base.pathname !== '/' || base.search || base.hash
    || base.protocol !== 'https:' && !(base.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname))) {
    throw new InvoiceClientError('INVALID_ORIGIN');
  }
  if (!Number.isSafeInteger(deadlineMs) || deadlineMs < 1 || deadlineMs > 30000) throw new InvoiceClientError('INVALID_REQUEST_DEADLINE');
  const assertCurrent = () => {
    const person = identity();
    if (!uid || person?.uid !== uid) throw new InvoiceClientError('SESSION_CHANGED', 401);
    return person;
  };
  const idPath = (id: string) => {
    if (!/^[A-Za-z0-9_-]{1,160}$/.test(id)) throw new InvoiceClientError('INVALID_INVOICE_ID');
    return '/invoices/' + encodeURIComponent(id);
  };
  const request = async (route: string, { method = 'GET', body, key, document = false }: {
    method?: 'GET' | 'POST'; body?: unknown; key?: string; document?: boolean;
  } = {}) => {
    const controller = new AbortController();
    const ensure = () => { if (controller.signal.aborted) throw new InvoiceClientError('REQUEST_TIMEOUT', 408); return assertCurrent(); };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new InvoiceClientError('REQUEST_TIMEOUT', 408)); }, deadlineMs); });
    const work = async () => {
    const person = ensure();
    if (method !== 'GET') {
      if (!prepareMutation) throw new InvoiceClientError('MUTATION_POLICY_REQUIRED');
      await prepareMutation(); ensure();
    }
    const token = await person.getIdToken(); ensure();
    const response = await fetcher(new URL('/api/kraken-invoices-test' + route, base), {
      method, credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: controller.signal,
      headers: { Authorization: 'Bearer ' + token, Accept: document ? 'application/pdf' : 'application/json',
        ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}), ...(key ? { 'Idempotency-Key': key } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    ensure();
    if (!response.ok) {
      const error = await response.json().catch(() => null); ensure();
      throw new InvoiceClientError(typeof error?.error === 'string' ? error.error : 'INVOICE_REQUEST_FAILED', response.status);
    }
    if (document) {
      if (!response.headers.get('content-type')?.startsWith('application/pdf')) throw new InvoiceClientError('INVALID_DOCUMENT', 502);
      const bytes = await response.blob(); ensure(); return bytes;
    }
    const result = await response.json(); ensure(); return result;
    };
    try { return await Promise.race([work(), deadline]); }
    finally { if (timer) clearTimeout(timer); }
  };
  return {
    async list(): Promise<Invoice[]> {
      const result = await request('/invoices');
      if (!Array.isArray(result?.invoices)) throw new InvoiceClientError('INVALID_SERVER_DATA', 502);
      return result.invoices.map(checkedInvoice);
    },
    async get(id: string) { return checkedInvoice(await request(idPath(id))); },
    async download(id: string, kind: 'invoice' | 'receipt', _locale?: Locale): Promise<Blob> {
      if (!['invoice', 'receipt'].includes(kind)) throw new InvoiceClientError('INVALID_DOCUMENT_KIND');
      return request(idPath(id) + (kind === 'invoice' ? '/pdf' : '/receipt'), { document: true });
    },
    async checkout(id: string) { return request(idPath(id) + '/checkout', { method: 'POST', body: { renew: false } }); },
    async manualPayment(id: string, input: { amountCents: number; date: string; method: Extract<PaymentMethod, 'bank_transfer' | 'qr_bill'>; note: string; idempotencyKey: string }) {
      const route = idPath(id), { idempotencyKey, ...body } = input;
      if (!/^[A-Za-z0-9._:-]{8,160}$/.test(idempotencyKey)) throw new InvoiceClientError('INVALID_IDEMPOTENCY_KEY');
      return checkedInvoice(await request('/admin' + route + '/manual-payment', { method: 'POST', body, key: idempotencyKey }));
    },
  };
}
