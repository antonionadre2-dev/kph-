import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Invoice } from '../shared/invoice.js';
import { InvoiceError, type CreatedGateway, type GatewayCreateInput, type InvoiceServiceConfig, type PayrexxGatewayPort } from './model.js';

/** Contract checked 29.11.2026 against the current official Payrexx documentation.
 * This is the WEBHOOK signature, not the API's optional Base64 ApiSignature. */
export function verifyPayrexxSignature(raw: Buffer, signature: string | undefined, signingKey: string): boolean {
  if (!Buffer.isBuffer(raw) || !signingKey || !signature || !/^[0-9a-f]{64}$/.test(signature)) return false;
  const expected = createHmac('sha256', Buffer.from(signingKey, 'utf8')).update(raw).digest();
  const received = Buffer.from(signature, 'hex');
  return received.length === expected.length && timingSafeEqual(received, expected);
}
export interface SignedPayrexxTransaction {
  id: number; uuid?: string; amount: number; status: string; time: string; mode: string;
  referenceId?: string; originalTransactionId?: number;
  instance: { name: string; uuid?: string };
  invoice: { referenceId: string; paymentRequestId: number | null; currency: string; test: number;
    originalAmount: number; refundedAmount: number };
  payment: { brand: string };
}
const knownStatuses = new Set(['waiting', 'confirmed', 'cancelled', 'declined', 'authorized', 'reserved',
  'refunded', 'partially-refunded', 'refund_pending', 'chargeback', 'error', 'disputed', 'expired', 'uncaptured']);
export function parseSignedPayrexxWebhook(raw: Buffer, signature: string | undefined, key: string): SignedPayrexxTransaction {
  if (!verifyPayrexxSignature(raw, signature, key)) throw new InvoiceError('INVALID_WEBHOOK_SIGNATURE', 401);
  let body: unknown;
  try { body = JSON.parse(raw.toString('utf8')); } catch { throw new InvoiceError('INVALID_WEBHOOK_JSON'); }
  const transaction = (body as { transaction?: SignedPayrexxTransaction })?.transaction;
  if (!transaction || !Number.isSafeInteger(transaction.id) || transaction.id < 1 ||
      !Number.isSafeInteger(transaction.amount) || !knownStatuses.has(transaction.status) ||
      typeof transaction.time !== 'string' || !Number.isFinite(Date.parse(transaction.time)) ||
      typeof transaction.mode !== 'string' || typeof transaction.instance?.name !== 'string' ||
      typeof transaction.invoice?.referenceId !== 'string' || typeof transaction.invoice.currency !== 'string' ||
      !Number.isSafeInteger(transaction.invoice.test) || !Number.isSafeInteger(transaction.invoice.originalAmount) ||
      !Number.isSafeInteger(transaction.invoice.refundedAmount) ||
      (transaction.invoice.paymentRequestId !== null && !Number.isSafeInteger(transaction.invoice.paymentRequestId)) ||
      (transaction.referenceId !== undefined && typeof transaction.referenceId !== 'string')) {
    throw new InvoiceError('INVALID_WEBHOOK_SHAPE');
  }
  // Failed/pending transactions can omit a payment brand. They never mark an invoice paid.
  if (!transaction.payment || typeof transaction.payment.brand !== 'string') transaction.payment = { brand: '' };
  return transaction;
}

export function buildGatewayPayload(invoice: Invoice, config: InvoiceServiceConfig): GatewayCreateInput {
  if (config.mode !== 'TEST' || !invoice.test) throw new InvoiceError('LIVE_CHECKOUT_DISABLED', 503);
  const allowed = new Set(['twint', 'visa', 'mastercard', 'american-express']);
  if (config.allowPayrexxManualMethods === true) { allowed.add('prepayment'); allowed.add('invoice'); }
  const pm = config.paymentMethods || ['twint', 'visa', 'mastercard'];
  if (!pm.length || pm.some(method => !allowed.has(method))) throw new InvoiceError('INVALID_PAYMENT_METHOD_ALLOWLIST', 503);
  const validity = config.gatewayValidityMinutes || 30;
  if (!Number.isSafeInteger(validity) || validity < 1 || validity > 1440) throw new InvoiceError('INVALID_GATEWAY_VALIDITY', 503);
  const target = new URL(`/dashboard/invoices/${encodeURIComponent(invoice.id)}`, config.returnOrigin);
  // All outcomes return to the same read-only invoice route. The browser may only poll.
  return {
    amount: invoice.totalCents, currency: 'CHF', referenceId: invoice.number,
    purpose: `Kraken ${invoice.number}`, language: invoice.locale, pm: [...new Set(pm)], validity,
    preAuthorization: false, reservation: false, subscriptionState: false,
    successRedirectUrl: target.href, failedRedirectUrl: target.href, cancelRedirectUrl: target.href,
  };
}

export interface PayrexxHttpConfiguration {
  instance: string; apiSecret: string;
  /** Operator must verify the isolated instance/provider is actually in TEST mode.
   * Payrexx's Gateway API does not document a test=true creation parameter. */
  testConfigurationConfirmed: true;
}
/** Optional adapter for the existing server checkout. Constructor is deliberately guarded.
 * No network request is made in the local tests or visual preview. */
export class PayrexxHttpGatewayClient implements PayrexxGatewayPort {
  constructor(private config: PayrexxHttpConfiguration, private transport: typeof fetch = fetch) {
    if (config.testConfigurationConfirmed !== true || !/^[a-zA-Z0-9_-]+$/.test(config.instance) || !config.apiSecret) {
      throw new Error('A verified isolated Payrexx TEST configuration is required');
    }
  }
  async create(input: GatewayCreateInput): Promise<CreatedGateway> {
    const endpoint = new URL('https://api.payrexx.com/v1.19/Gateway/');
    endpoint.searchParams.set('instance', this.config.instance);
    const response = await this.transport(endpoint, {
      method: 'POST', headers: { 'content-type': 'application/json', 'X-API-KEY': this.config.apiSecret },
      body: JSON.stringify(input), signal: AbortSignal.timeout(12000), redirect: 'error',
    });
    if (!response.ok) throw new Error('Payrexx Gateway creation was not confirmed');
    const envelope = await response.json() as { status?: string; data?: Array<{ id?: number; link?: string }> };
    const gateway = envelope.data?.[0];
    if (envelope.status !== 'success' || envelope.data?.length !== 1 ||
        !Number.isSafeInteger(gateway?.id) || typeof gateway?.link !== 'string') throw new Error('Unexpected Payrexx Gateway response; reconcile before retrying');
    return { id: gateway!.id!, link: gateway!.link! };
  }
  async retireIfDefinitelyUnpaid(_gatewayId: number): Promise<boolean> {
    // GET + DELETE alone do not provide documented atomic protection against a payment
    // already in progress. The host must supply a reconciled retirement implementation.
    // Returning false leaves the safe "request a new link / review pending" state.
    return false;
  }
}
