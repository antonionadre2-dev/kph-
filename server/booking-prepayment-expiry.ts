import { PAYMENT_DEADLINE_TERMS_VERSION } from '../src/booking/paymentDeadline.ts';

export type ExpiryDecision = 'skip' | 'wait_for_reminder' | 'needs_payment_review' | 'expire';

/** AGB 4.2 permits release after a reminder. An open payment path or an
 * uncertain provider state always needs a settlement check before release. */
export function prepaymentExpiryDecision(record: any, reminder: any, now: number): ExpiryDecision {
  const payment = record?.payment;
  const due = Date.parse(payment?.paymentDueAt || '');
  if (!record?.capacityClaim || record.termsVersion !== PAYMENT_DEADLINE_TERMS_VERSION ||
    record.status !== 'confirmed' || record.scheduling?.status !== 'confirmed' ||
    record.dashboard?.requiresCustomerAcceptance || record.dashboardExecution?.startedAt ||
    !Number.isFinite(due) || due > now || payment.model !== 'full_prepayment' ||
    payment.amountPaidCents !== 0 || payment.refundedCents !== 0) return 'skip';
  if (record.checkout || record.checkoutHistory?.length || payment.transactionId ||
    record.capacityExpiryRequiresReview || record.invoicePaymentInstructions || record.invoiceDocumentPending ||
    record.settlementNeedsReview || payment.settlementNeedsReview ||
    !['awaiting_payment', 'not_started'].includes(payment.status)) return 'needs_payment_review';
  if (!reminder || reminder.bookingId !== record.bookingId || reminder.kind !== 'payment_reminder' ||
    reminder.paymentDueAt !== payment.paymentDueAt || reminder.status !== 'sent' ||
    typeof reminder.providerId !== 'string' || !reminder.providerId.trim()) return 'wait_for_reminder';
  return 'expire';
}
