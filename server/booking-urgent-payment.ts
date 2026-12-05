import { PAYMENT_DEADLINE_RULE } from '../src/booking/paymentDeadline.ts';
import { bookingAppointmentStart } from './customer-notifications.ts';

export interface UrgentPaymentOwnerPolicy { recipient: string; allowedRecipients: string[]; }
const mailbox = (value: unknown): value is string => typeof value === 'string' && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value);

/** No customer data or destination supplied by the browser enters this owner-only outbox. */
export function urgentPaymentOwnerJob(record: any, now: number) {
  if (record.payment?.deadlineRule !== PAYMENT_DEADLINE_RULE || record.payment.immediatePayment !== true) return null;
  return { id: `${record.bookingId}:urgent-payment-owner:${record.revision}`, bookingId: record.bookingId,
    kind: 'urgent_payment_owner', audience: 'owner', status: 'queued', dueAt: now, createdAt: now,
    mode: record.mode, paymentDueAt: record.payment.paymentDueAt, confirmationRevision: record.revision };
}

export function eligibleUrgentPaymentOwner(record: any, job: any) {
  return record?.payment?.deadlineRule === PAYMENT_DEADLINE_RULE && record.payment.immediatePayment === true
    && record.payment.urgentOwnerAlertJobId === job.id && record.payment.paymentDueAt === job.paymentDueAt
    && record.mode === job.mode && ['confirmed', 'in_progress'].includes(record.status)
    && !['paid', 'test_paid', 'refunded', 'partially_refunded'].includes(record.payment.status);
}

/** Explicit server allowlist, with no fallback to the customer's email. Transport is injected by the caller. */
export function urgentPaymentOwnerEnvelope(record: any, job: any, policy: UrgentPaymentOwnerPolicy | undefined, origin: string, sender: string) {
  const recipient = policy?.recipient?.trim().toLowerCase();
  if (!mailbox(recipient) || !policy?.allowedRecipients.some(value => mailbox(value) && value.trim().toLowerCase() === recipient)
    || !eligibleUrgentPaymentOwner(record, job)) throw Object.assign(new Error('URGENT_OWNER_NOTICE_NOT_CONFIGURED'), { definitelyNotSent: true });
  const prefix = record.mode === 'test' ? 'TEST · ' : '';
  const when = new Intl.DateTimeFormat('de-CH', { timeZone: 'Europe/Zurich', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(bookingAppointmentStart(record)!));
  const url = new URL('/es/admin?tab=orders', origin); url.searchParams.set('bookingId', record.bookingId);
  return { from: sender, to: recipient, replyTo: 'kai@krakenpfm.ch',
    subject: `${prefix}Zahlung sofort · ${record.reference}`,
    text: `${prefix}Zahlung sofort\n\nEl encargo ${record.reference} se ha confirmado con menos de 12 horas de antelación. El pago vence inmediatamente.\nServicio: ${when} (Europe/Zurich).\nRevise el pago antes de comenzar; este aviso no confirma ningún cobro.\n\nAbrir encargo: ${url.href}`,
    idempotencyKey: `kraken-booking:${job.id}`, language: 'es' };
}
