import { createHash, randomUUID } from 'node:crypto';
import type { Actor, BookingSnapshot, Invoice, InvoiceBillingSnapshot, InvoiceStatus, PaymentMethod } from '../shared/invoice.js';
import { LOCALES } from '../shared/invoice.js';
import type { InvoiceRepository, InvoiceTransaction } from './repository.js';
import { InvoiceError, type AlertRecord, type AuditRecord, type BookingInvoiceHead, type GatewayBinding,
  type InvoiceDocumentSource, type InvoiceRecord, type InvoiceServiceConfig, type LedgerEvent, type OutboxRecord } from './model.js';
import { parseSignedPayrexxWebhook, buildGatewayPayload } from './payrexx.js';
import { buildInvoiceEmail, type InvoiceEmail } from './email.js';
import { captureBillingSnapshot, derivePaymentReference } from './qr.js';

const sha = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const eventId = (kind: string, key: string) => `${kind}-${sha(key)}`;
const positiveCents = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
// Matches the QR renderer's maximum representable CHF amount. Discount lines
// may be negative; the invoice and every payment must still be positive.
const MAX_LINE_CENTS = 99_999_999_999;
const signedLineCents = (value: unknown): value is number => typeof value === 'number' &&
  Number.isSafeInteger(value) && Math.abs(value) <= MAX_LINE_CENTS;
const validDate = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value));
const manualMethods: PaymentMethod[] = ['bank_transfer', 'qr_bill'];
const payable = (invoice: Invoice) => invoice.status === 'open' || invoice.status === 'overdue';
const owner = (actor: Actor) => {
  if (actor?.role !== 'owner' || !actor.uid) throw new InvoiceError('FORBIDDEN', 403);
};
export function authorizeInvoice(actor: Actor, invoice: Invoice | undefined): asserts invoice is Invoice {
  if (!actor?.uid) throw new InvoiceError('UNAUTHENTICATED', 401);
  if (!invoice || (actor.role !== 'owner' &&
      !(actor.role === 'customer' && invoice.customerId === actor.uid) &&
      !(actor.role === 'guest' && actor.invoiceIds?.includes(invoice.id)))) {
    // Same response for a nonexistent invoice and a different customer's invoice.
    throw new InvoiceError('INVOICE_NOT_FOUND', 404);
  }
}
function validateSnapshot(snapshot: BookingSnapshot) {
  if (!snapshot || !snapshot.id || !snapshot.customerId || !LOCALES.includes(snapshot.locale) ||
      !Number.isSafeInteger(snapshot.revision) || snapshot.revision < 1 ||
      !['confirmed', 'scheduled'].includes(snapshot.status)) throw new InvoiceError('CONFIRMED_BOOKING_REQUIRED', 409);
  if (!validDate(snapshot.serviceDate) || !validDate(snapshot.dueAt) || !positiveCents(snapshot.totalCents)) throw new InvoiceError('INVALID_SERVER_SNAPSHOT');
  for (const address of [snapshot.customer, snapshot.serviceAddress]) {
    if (!address || ['name', 'street', 'houseNumber', 'postalCode', 'city', 'country'].some(key =>
      typeof (address as unknown as Record<string, unknown>)[key] !== 'string')) throw new InvoiceError('INCOMPLETE_ADDRESS');
  }
  if (!Array.isArray(snapshot.lines) || snapshot.lines.length === 0 || snapshot.lines.length > 200) throw new InvoiceError('INVALID_LINES');
  let total = 0;
  for (const line of snapshot.lines) {
    const extended = Math.round(line.quantity * line.unitCents);
    if (!Number.isFinite(line.quantity) || line.quantity <= 0 || !signedLineCents(line.unitCents) ||
        !signedLineCents(line.totalCents) || !signedLineCents(extended) || extended !== line.totalCents ||
        LOCALES.some(locale => typeof line.description?.[locale] !== 'string' || !line.description[locale].trim())) throw new InvoiceError('INVALID_LINES');
    total += line.totalCents;
    if (!Number.isSafeInteger(total)) throw new InvoiceError('INVALID_LINES');
  }
  if (total !== snapshot.totalCents || !Number.isSafeInteger(total) ||
      LOCALES.some(locale => !snapshot.serviceName?.[locale])) throw new InvoiceError('LINE_TOTAL_MISMATCH');
}
export interface ManualPaymentInput {
  idempotencyKey: string; date: string; amountCents: number; method: 'bank_transfer' | 'qr_bill'; note: string;
}
export interface WebhookOutcome { accepted: boolean; duplicate?: boolean; code: string; invoiceId?: string; }

/** Financial logic always executes on the server. No method accepts browser-supplied
 * invoice totals, due dates, owner identity or an instruction to mark Payrexx paid. */
export class InvoiceService {
  private clock: () => Date;
  private readonly billingSnapshot?: InvoiceBillingSnapshot;
  constructor(public readonly repository: InvoiceRepository, private config: InvoiceServiceConfig) {
    if (config.mode !== 'TEST') throw new Error('This review deliverable is restricted to TEST mode');
    if (!config.webhookSigningKey || config.webhookSigningKey.length < 16 || !config.payrexxInstance) throw new Error('Explicit TEST signing key and Payrexx instance required');
    const origin = new URL(config.returnOrigin);
    if (!['https:', 'http:'].includes(origin.protocol) || origin.username || origin.password) throw new Error('Invalid return origin');
    this.clock = config.now || (() => new Date());
    // Clone once: later environment/config changes cannot mutate emitted facts.
    if (config.billingSnapshot && config.billingSnapshot.version !== 1) throw new Error('Unsupported billing snapshot version');
    this.billingSnapshot = config.billingSnapshot ? captureBillingSnapshot({ ...config.billingSnapshot,
      environment: 'test', bankDetailsVerified: false, allowPaymentQr: false }) : undefined;
  }
  private now() { return this.clock().toISOString(); }
  private public(invoice: InvoiceRecord, actor: Actor): Invoice {
    const { bookingRevision, snapshotHash, checkout, billingSnapshot, ...safe } = structuredClone(invoice);
    if (safe.payment && actor.role !== 'owner') {
      delete safe.payment.note; delete safe.payment.recordedBy; delete safe.payment.recordedAt;
    }
    if (payable(safe) && Date.parse(safe.dueAt) < this.clock().getTime()) safe.status = 'overdue';
    return safe;
  }
  private audit(tx: InvoiceTransaction, invoiceId: string, actorId: string, action: string, extras: Partial<AuditRecord> = {}) {
    const id = randomUUID();
    tx.create('audit', id, { id, invoiceId, actorId, action, at: this.now(), ...extras } satisfies AuditRecord);
  }
  private alert(tx: InvoiceTransaction, code: string, details: Partial<AlertRecord> = {}) {
    const id = randomUUID();
    tx.create('alerts', id, { id, code, createdAt: this.now(), resolved: false, ...details } satisfies AlertRecord);
  }
  private outbox(tx: InvoiceTransaction, invoice: Invoice, kind: OutboxRecord['kind'], uniqueSuffix = '') {
    const id = eventId(kind, invoice.id + uniqueSuffix);
    tx.create('outbox', id, { id, invoiceId: invoice.id, locale: invoice.locale, kind,
      createdAt: this.now(), state: 'pending' } satisfies OutboxRecord);
  }

  /** Call from the trusted booking-confirmation service using its already-priced snapshot.
   * This reference keeps dueAt unchanged. The host must connect the confirmation transaction
   * or a durable idempotent outbox so a process crash cannot lose invoice issuance. */
  async issueForConfirmedBooking(actor: Actor, input: BookingSnapshot): Promise<Invoice> {
    owner(actor);
    const snapshot = structuredClone(input);
    validateSnapshot(snapshot);
    const { revision, status, ...financialSnapshot } = snapshot;
    const hash = sha(financialSnapshot);
    const year = new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'Europe/Zurich' }).format(this.clock());
    const result = await this.repository.runTransaction(async tx => {
      const head = await tx.get<BookingInvoiceHead>('bookingInvoiceHeads', snapshot.id);
      const previous = head ? await tx.get<InvoiceRecord>('invoices', head.invoiceId) : undefined;
      if (head && revision < head.revision) throw new InvoiceError('STALE_BOOKING_REVISION', 409);
      if (head && revision === head.revision && hash !== head.snapshotHash) throw new InvoiceError('REVISION_REUSED_WITH_DIFFERENT_DATA', 409);
      if (head && hash === head.snapshotHash && previous) {
        if (revision > head.revision) tx.set('bookingInvoiceHeads', snapshot.id, { ...head, revision });
        return { invoice: previous };
      }
      const counter = await tx.get<{ value: number }>('invoiceCounters', year);
      if (counter && (!Number.isSafeInteger(counter.value) || counter.value < 0 || counter.value >= Number.MAX_SAFE_INTEGER)) {
        throw new InvoiceError('INVALID_INVOICE_COUNTER', 503);
      }
      if (previous?.paymentReviewCode) throw new InvoiceError('PAYMENT_RECONCILIATION_REQUIRED', 409);
      if (previous?.payment || previous?.refundedCents) {
        this.alert(tx, 'PAID_AMENDMENT_REQUIRES_SETTLEMENT_REVIEW', { invoiceId: previous.id });
        return { error: 'PAID_AMENDMENT_REQUIRES_SETTLEMENT_REVIEW' };
      }
      if (previous?.checkout && previous.checkout.state !== 'retired') {
        this.alert(tx, 'CHECKOUT_REQUIRES_RETIREMENT', { invoiceId: previous.id });
        return { error: 'CHECKOUT_REQUIRES_RETIREMENT' };
      }
      const sequence = (counter?.value || 0) + 1;
      const number = `R-${year}-${String(sequence).padStart(4, '0')}`;
      const invoice: InvoiceRecord = {
        id: number, number, bookingId: snapshot.id, customerId: snapshot.customerId, locale: snapshot.locale,
        customer: snapshot.customer, serviceAddress: snapshot.serviceAddress, serviceName: snapshot.serviceName,
        serviceDate: snapshot.serviceDate, issuedAt: this.now(), dueAt: snapshot.dueAt, currency: 'CHF',
        lines: snapshot.lines, totalCents: snapshot.totalCents, status: 'open', refundedCents: 0, test: true,
        bookingRevision: revision, snapshotHash: hash,
        ...(this.billingSnapshot ? derivePaymentReference(number, this.billingSnapshot.bank.iban) :
          this.config.referenceForNumber?.(number) || {}),
        ...(this.billingSnapshot ? { billingSnapshot: structuredClone(this.billingSnapshot) } : {}),
        ...(previous ? { previousInvoiceId: previous.id } : {}),
      };
      tx.set('invoiceCounters', year, { value: sequence });
      tx.create('invoices', invoice.id, invoice);
      tx.set('bookingInvoiceHeads', snapshot.id, { invoiceId: invoice.id, revision, snapshotHash: hash } satisfies BookingInvoiceHead);
      if (previous) {
        tx.set('invoices', previous.id, { ...previous, status: 'void', replacementInvoiceId: invoice.id,
          voidReason: 'CONFIRMED_BOOKING_CHANGED' });
        this.audit(tx, previous.id, actor.uid, 'invoice_voided_for_revision');
      }
      this.audit(tx, invoice.id, actor.uid, 'invoice_issued');
      this.outbox(tx, invoice, 'invoice_issued');
      return { invoice };
    });
    if ('error' in result) throw new InvoiceError(result.error!, 409);
    return this.public(result.invoice!, actor);
  }

  async get(actor: Actor, id: string): Promise<Invoice> {
    const invoice = await this.repository.get<InvoiceRecord>('invoices', id);
    authorizeInvoice(actor, invoice);
    return this.public(invoice as InvoiceRecord, actor);
  }

  /** Same ownership checks as JSON; only server document/bank adapters receive
   * historical billing facts. There is deliberately no raw-source HTTP route. */
  async getDocumentSource(actor: Actor, id: string): Promise<InvoiceDocumentSource> {
    const invoice = await this.repository.get<InvoiceRecord>('invoices', id);
    authorizeInvoice(actor, invoice);
    const record = invoice as InvoiceRecord;
    return { ...this.public(record, actor),
      ...(record.billingSnapshot ? { billingSnapshot: structuredClone(record.billingSnapshot) } : {}) };
  }
  async list(actor: Actor, status?: InvoiceStatus): Promise<Invoice[]> {
    if (!actor?.uid) throw new InvoiceError('UNAUTHENTICATED', 401);
    let invoices: InvoiceRecord[];
    if (actor.role === 'owner') invoices = await this.repository.list<InvoiceRecord>('invoices');
    else if (actor.role === 'customer') invoices = await this.repository.list<InvoiceRecord>('invoices', [{ field: 'customerId', value: actor.uid }]);
    else if (actor.role === 'guest') {
      invoices = (await Promise.all((actor.invoiceIds || []).map(id => this.repository.get<InvoiceRecord>('invoices', id))))
        .filter((invoice): invoice is InvoiceRecord => !!invoice);
    } else throw new InvoiceError('FORBIDDEN', 403);
    return invoices.map(invoice => this.public(invoice, actor)).filter(invoice => !status || invoice.status === status)
      .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt) || b.number.localeCompare(a.number));
  }
  async alerts(actor: Actor): Promise<AlertRecord[]> { owner(actor); return this.repository.list<AlertRecord>('alerts'); }
  async auditTrail(actor: Actor, invoiceId: string): Promise<AuditRecord[]> {
    owner(actor); await this.get(actor, invoiceId);
    return this.repository.list<AuditRecord>('audit', [{ field: 'invoiceId', value: invoiceId }]);
  }
  async recordManualPayment(actor: Actor, id: string, input: ManualPaymentInput): Promise<Invoice> {
    owner(actor);
    if (!input || typeof input.idempotencyKey !== 'string' || !/^[A-Za-z0-9_-]{8,160}$/.test(input.idempotencyKey) ||
        !validDate(input.date) || Date.parse(input.date) > this.clock().getTime() || !positiveCents(input.amountCents) ||
        !manualMethods.includes(input.method) || typeof input.note !== 'string' || !input.note.trim() || input.note.length > 2000) {
      throw new InvoiceError('INVALID_MANUAL_PAYMENT');
    }
    const data = structuredClone(input);
    const key = eventId('manual', `${id}:${data.idempotencyKey}`);
    const fingerprint = sha({ invoiceId: id, ...data });
    const result = await this.repository.runTransaction(async tx => {
      const invoice = await tx.get<InvoiceRecord>('invoices', id);
      const event = await tx.get<LedgerEvent>('paymentEvents', key);
      authorizeInvoice(actor, invoice);
      const record = invoice as InvoiceRecord;
      if (event) {
        if (event.fingerprint !== fingerprint) throw new InvoiceError('IDEMPOTENCY_KEY_REUSED', 409);
        return { invoice: record };
      }
      if (record.paymentReviewCode) throw new InvoiceError('PAYMENT_RECONCILIATION_REQUIRED', 409);
      if (!payable(record) || record.payment) throw new InvoiceError('INVOICE_NOT_PAYABLE', 409);
      if (data.amountCents !== record.totalCents) {
        this.alert(tx, 'MANUAL_AMOUNT_MISMATCH', { invoiceId: id, expectedCents: record.totalCents, receivedCents: data.amountCents });
        return { error: 'MANUAL_AMOUNT_MISMATCH' };
      }
      // An active/uncertain card checkout could still charge. Require reconciliation first.
      if (record.checkout && record.checkout.state !== 'retired') {
        this.alert(tx, 'MANUAL_PAYMENT_CHECKOUT_REVIEW', { invoiceId: id });
        return { error: 'MANUAL_PAYMENT_CHECKOUT_REVIEW' };
      }
      record.status = 'paid';
      record.payment = { id: key, amountCents: data.amountCents, method: data.method,
        paidAt: new Date(data.date).toISOString(), source: 'owner_manual', recordedBy: actor.uid,
        recordedAt: this.now(), note: data.note.trim() };
      tx.set('invoices', id, record);
      tx.create('paymentEvents', key, { id: key, invoiceId: id, fingerprint, result: 'paid', recordedAt: this.now() } satisfies LedgerEvent);
      this.audit(tx, id, actor.uid, 'manual_payment_recorded', { amountCents: data.amountCents, note: data.note.trim(), paymentMethod: data.method });
      this.outbox(tx, record, 'payment_receipt');
      return { invoice: record };
    });
    if ('error' in result) throw new InvoiceError(result.error!, 409);
    return this.public(result.invoice!, actor);
  }

  async processPayrexxWebhook(rawBody: Buffer, signature: string | undefined): Promise<WebhookOutcome> {
    const transaction = parseSignedPayrexxWebhook(rawBody, signature, this.config.webhookSigningKey);
    const transactionId = String(transaction.id);
    const reference = transaction.invoice.referenceId;
    const gatewayId = transaction.invoice.paymentRequestId;
    const key = eventId('payrexx', `${this.config.payrexxInstance}:${transactionId}:${transaction.status}`);
    const fingerprint = sha({ id: transaction.id, status: transaction.status, amount: transaction.amount,
      currency: transaction.invoice.currency, reference, gatewayId, refundedAmount: transaction.invoice.refundedAmount,
      originalTransactionId: transaction.originalTransactionId, mode: transaction.mode, test: transaction.invoice.test });
    const outcome = await this.repository.runTransaction(async tx => {
      const event = await tx.get<LedgerEvent>('paymentEvents', key);
      const binding = Number.isSafeInteger(gatewayId) ? await tx.get<GatewayBinding>('gatewayBindings', String(gatewayId)) : undefined;
      const invoice = binding ? await tx.get<InvoiceRecord>('invoices', binding.invoiceId) :
        /^R-\d{4}-\d{4,}$/.test(reference) ? await tx.get<InvoiceRecord>('invoices', reference) : undefined;
      const reject = (code: string): WebhookOutcome => {
        if (invoice && transaction.status === 'confirmed' &&
            ['PAYREXX_AMOUNT_MISMATCH', 'PAYREXX_REFERENCE_MISMATCH', 'PAYREXX_CURRENCY_MISMATCH'].includes(code)) {
          // A mismatched confirmed transaction may still represent money received.
          // Freeze every payment path until the existing owner reconciliation resolves it.
          invoice.paymentReviewCode ||= code;
          if (invoice.checkout) invoice.checkout.state = 'uncertain';
          tx.set('invoices', invoice.id, invoice);
        }
        this.alert(tx, code, { ...(invoice ? { invoiceId: invoice.id, expectedCents: invoice.totalCents } : {}),
          transactionId, receivedCents: transaction.amount });
        if (!event) tx.create('paymentEvents', key, { id: key, invoiceId: invoice?.id || '', fingerprint,
          result: code, recordedAt: this.now() } satisfies LedgerEvent);
        return { accepted: false, code, ...(invoice ? { invoiceId: invoice.id } : {}) };
      };
      if (event) {
        if (event.fingerprint !== fingerprint) return reject('PAYREXX_EVENT_MUTATED');
        return { accepted: ['paid', 'not_paid', 'refunded', 'partially_refunded'].includes(event.result), duplicate: true,
          code: event.result, ...(event.invoiceId ? { invoiceId: event.invoiceId } : {}) };
      }
      if (transaction.mode !== 'TEST' || transaction.invoice.test !== 1 ||
          transaction.instance.name !== this.config.payrexxInstance ||
          (this.config.payrexxInstanceUuid && transaction.instance.uuid !== this.config.payrexxInstanceUuid)) return reject('PAYREXX_ENVIRONMENT_MISMATCH');
      if (!binding && invoice?.checkout?.state === 'creating') {
        // A legitimate provider callback can race the create response. Ask Payrexx to retry;
        // don't persist a rejection that would permanently swallow that payment event.
        return { accepted: false, code: 'PAYREXX_BINDING_PENDING', invoiceId: invoice.id };
      }
      if (!invoice || !binding || binding.retired || invoice.gatewayId !== gatewayId || reference !== invoice.number ||
          (transaction.referenceId !== undefined && transaction.referenceId !== invoice.number)) return reject('PAYREXX_REFERENCE_MISMATCH');
      if (transaction.invoice.currency !== 'CHF' || !invoice.test) return reject('PAYREXX_CURRENCY_MISMATCH');
      if (transaction.status === 'confirmed') {
        if (transaction.amount !== invoice.totalCents || transaction.invoice.originalAmount !== invoice.totalCents || transaction.invoice.refundedAmount !== 0) return reject('PAYREXX_AMOUNT_MISMATCH');
        if (invoice.paymentReviewCode) return reject('PAYMENT_RECONCILIATION_REQUIRED');
        if (invoice.payment) {
          // A different transaction is not an idempotent retry, even for the same reference.
          return reject('POSSIBLE_DOUBLE_PAYMENT');
        }
        if (!payable(invoice)) return reject('PAYMENT_ON_NON_PAYABLE_INVOICE');
        const brand = transaction.payment.brand;
        if (!['twint', 'visa', 'mastercard', 'american-express'].includes(brand)) return reject('UNEXPECTED_PAYMENT_METHOD');
        invoice.status = 'paid';
        invoice.payment = { id: transactionId, amountCents: transaction.amount,
          method: brand === 'twint' ? 'twint' : 'card', paidAt: transaction.time, source: 'payrexx_signed', recordedAt: this.now() };
        tx.set('invoices', invoice.id, invoice);
        tx.create('paymentEvents', key, { id: key, invoiceId: invoice.id, fingerprint, result: 'paid', recordedAt: this.now() } satisfies LedgerEvent);
        this.audit(tx, invoice.id, 'payrexx:signed-webhook', 'online_payment_verified', { amountCents: transaction.amount, paymentMethod: invoice.payment.method });
        this.outbox(tx, invoice, 'payment_receipt');
        return { accepted: true, code: 'paid', invoiceId: invoice.id };
      }
      if (['partially-refunded', 'refunded'].includes(transaction.status)) {
        if (!invoice.payment || invoice.payment.source !== 'payrexx_signed' ||
            String(transaction.originalTransactionId) !== invoice.payment.id ||
            transaction.invoice.originalAmount !== invoice.totalCents) return reject('REFUND_ORIGIN_MISMATCH');
        const cumulative = transaction.invoice.refundedAmount;
        if (!Number.isSafeInteger(cumulative) || cumulative < 0 || cumulative > invoice.totalCents ||
            !Number.isSafeInteger(transaction.amount) || transaction.amount === 0 || Math.abs(transaction.amount) > cumulative ||
            (transaction.status === 'refunded' && cumulative !== invoice.totalCents) ||
            (transaction.status === 'partially-refunded' && (cumulative === 0 || cumulative >= invoice.totalCents))) return reject('REFUND_AMOUNT_MISMATCH');
        // Cumulative amounts are snapshots, not deltas. An older event must never undo a refund.
        invoice.refundedCents = Math.max(invoice.refundedCents, cumulative);
        invoice.status = invoice.refundedCents === invoice.totalCents ? 'refunded' : 'partially_refunded';
        tx.set('invoices', invoice.id, invoice);
        tx.create('paymentEvents', key, { id: key, invoiceId: invoice.id, fingerprint, result: invoice.status,
          amountCents: Math.abs(transaction.amount), recordedAt: this.now() } satisfies LedgerEvent);
        this.audit(tx, invoice.id, 'payrexx:signed-webhook', 'refund_verified', { amountCents: Math.abs(transaction.amount) });
        return { accepted: true, code: invoice.status, invoiceId: invoice.id };
      }
      if (['chargeback', 'disputed'].includes(transaction.status)) return reject('PAYMENT_DISPUTE_REQUIRES_REVIEW');
      tx.create('paymentEvents', key, { id: key, invoiceId: invoice.id, fingerprint, result: 'not_paid', recordedAt: this.now() } satisfies LedgerEvent);
      return { accepted: true, code: 'not_paid', invoiceId: invoice.id };
    });
    if (outcome.code === 'PAYREXX_BINDING_PENDING') throw new InvoiceError(outcome.code, 503);
    return outcome;
  }

  async checkout(actor: Actor, id: string, options: { renew?: boolean } = {}): Promise<{ link: string; gatewayId: number }> {
    if (!this.config.checkout) throw new InvoiceError('TEST_CHECKOUT_NOT_CONFIGURED', 503);
    // Authorize before contacting any external provider.
    const invoice = await this.repository.get<InvoiceRecord>('invoices', id);
    authorizeInvoice(actor, invoice);
    if (invoice.paymentReviewCode) throw new InvoiceError('PAYMENT_RECONCILIATION_REQUIRED', 409);
    if (!payable(invoice) || invoice.payment) throw new InvoiceError('INVOICE_NOT_PAYABLE', 409);
    if (options.renew && invoice.gatewayId && invoice.checkout?.state !== 'retired') {
      // Only a host integration that can prove the old flow is no longer chargeable may retire.
      // The default HTTP adapter intentionally refuses this operation.
      const retirementAttempt = randomUUID();
      await this.repository.runTransaction(async tx => {
        const current = await tx.get<InvoiceRecord>('invoices', id);
        if (current?.paymentReviewCode) throw new InvoiceError('PAYMENT_RECONCILIATION_REQUIRED', 409);
        if (!current || current.payment || !payable(current) || current.gatewayId !== invoice.gatewayId ||
            !current.checkout || current.checkout.state !== 'active') throw new InvoiceError('PAYMENT_RECONCILIATION_REQUIRED', 409);
        current.checkout = { ...current.checkout, state: 'retiring', attemptId: retirementAttempt };
        tx.set('invoices', id, current);
      });
      let safe = false;
      try { safe = await this.config.checkout.retireIfDefinitelyUnpaid?.(invoice.gatewayId) === true; } catch { /* An uncertain retirement stays blocked. */ }
      await this.repository.runTransaction(async tx => {
        const current = await tx.get<InvoiceRecord>('invoices', id);
        if (current?.paymentReviewCode) throw new InvoiceError('PAYMENT_RECONCILIATION_REQUIRED', 409);
        if (!current || current.payment || !payable(current) || current.gatewayId !== invoice.gatewayId ||
            current.checkout?.attemptId !== retirementAttempt) throw new InvoiceError('CHECKOUT_CHANGED', 409);
        const binding = await tx.get<GatewayBinding>('gatewayBindings', String(current.gatewayId));
        current.checkout.state = safe ? 'retired' : 'uncertain';
        tx.set('invoices', id, current);
        if (safe && binding) tx.set('gatewayBindings', String(binding.gatewayId), { ...binding, retired: true });
        if (!safe) this.alert(tx, 'PAYMENT_RECONCILIATION_REQUIRED', { invoiceId: id });
      });
      if (!safe) throw new InvoiceError('PAYMENT_RECONCILIATION_REQUIRED', 409);
    }
    const attemptId = randomUUID();
    const reservation = await this.repository.runTransaction(async tx => {
      const current = await tx.get<InvoiceRecord>('invoices', id);
      authorizeInvoice(actor, current);
      const record = current as InvoiceRecord;
      if (record.paymentReviewCode) throw new InvoiceError('PAYMENT_RECONCILIATION_REQUIRED', 409);
      if (!payable(record) || record.payment) throw new InvoiceError('INVOICE_NOT_PAYABLE', 409);
      if (record.checkout?.state === 'active') {
        if (record.checkout.link && record.gatewayId && Date.parse(record.checkout.expiresAt || '') > this.clock().getTime()) {
          return { existing: { link: record.checkout.link, gatewayId: record.gatewayId } };
        }
        throw new InvoiceError('PAYMENT_RECONCILIATION_REQUIRED', 409);
      }
      if (record.checkout && ['creating', 'retiring', 'uncertain'].includes(record.checkout.state)) throw new InvoiceError('CHECKOUT_RESULT_UNCERTAIN', 409);
      record.checkout = { state: 'creating', attemptId, startedAt: this.now() };
      tx.set('invoices', id, record);
      return { invoice: record };
    });
    if ('existing' in reservation) return reservation.existing!;
    try {
      const payload = buildGatewayPayload(reservation.invoice!, this.config);
      const created = await this.config.checkout.create(payload); // NEVER auto-retry a failed/ambiguous create.
      if (!Number.isSafeInteger(created.id) || created.id < 1) throw new Error('Invalid Gateway ID');
      const link = new URL(created.link);
      if (link.protocol !== 'https:' || link.username || link.password ||
          link.hostname !== `${this.config.payrexxInstance}.payrexx.com`) throw new Error('Unexpected Payrexx checkout origin');
      await this.repository.runTransaction(async tx => {
        const current = await tx.get<InvoiceRecord>('invoices', id);
        const binding = await tx.get<GatewayBinding>('gatewayBindings', String(created.id));
        if (!current || current.checkout?.attemptId !== attemptId || current.paymentReviewCode || !payable(current) || current.payment || binding) {
          throw new InvoiceError('CHECKOUT_CHANGED', 409);
        }
        current.gatewayId = created.id;
        current.checkout = { state: 'active', attemptId, startedAt: current.checkout.startedAt, link: created.link,
          expiresAt: new Date(this.clock().getTime() + payload.validity * 60000).toISOString() };
        tx.set('invoices', id, current);
        tx.create('gatewayBindings', String(created.id), { invoiceId: id, gatewayId: created.id, retired: false } satisfies GatewayBinding);
        this.audit(tx, id, actor.uid, 'checkout_created');
      });
      return { link: created.link, gatewayId: created.id };
    } catch {
      await this.repository.runTransaction(async tx => {
        const current = await tx.get<InvoiceRecord>('invoices', id);
        if (current?.checkout?.attemptId === attemptId && current.checkout.state === 'creating') {
          current.checkout.state = 'uncertain';
          tx.set('invoices', id, current);
          this.alert(tx, 'CHECKOUT_RESULT_UNCERTAIN', { invoiceId: id });
        }
      });
      throw new InvoiceError('CHECKOUT_RESULT_UNCERTAIN', 409);
    }
  }

  async reminderPreview(actor: Actor, id: string, invoiceUrl: string): Promise<InvoiceEmail> {
    owner(actor); const invoice = await this.get(actor, id);
    if (invoice.paymentReviewCode) throw new InvoiceError('PAYMENT_RECONCILIATION_REQUIRED', 409);
    if (!payable(invoice)) throw new InvoiceError('INVOICE_NOT_PAYABLE', 409);
    return buildInvoiceEmail(invoice, 'payment_reminder', invoiceUrl);
  }
  async queueReminder(actor: Actor, id: string, idempotencyKey: string): Promise<{ queued: true; sent: false }> {
    owner(actor);
    if (!/^[A-Za-z0-9_-]{8,160}$/.test(idempotencyKey)) throw new InvoiceError('INVALID_IDEMPOTENCY_KEY');
    const key = eventId('payment_reminder', id + idempotencyKey);
    await this.repository.runTransaction(async tx => {
      const invoice = await tx.get<InvoiceRecord>('invoices', id);
      const existing = await tx.get<OutboxRecord>('outbox', key);
      authorizeInvoice(actor, invoice);
      if (invoice.paymentReviewCode) throw new InvoiceError('PAYMENT_RECONCILIATION_REQUIRED', 409);
      if (existing) return;
      if (!payable(invoice)) throw new InvoiceError('INVOICE_NOT_PAYABLE', 409);
      this.outbox(tx, invoice, 'payment_reminder', idempotencyKey);
      this.audit(tx, id, actor.uid, 'reminder_queued');
    });
    // This deliverable deliberately has no mail sender. An authenticated host outbox worker
    // must resolve account/guest URLs using existing access control before sending.
    return { queued: true, sent: false };
  }
}
