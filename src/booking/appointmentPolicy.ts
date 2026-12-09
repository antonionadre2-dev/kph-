/** Operational policy for agreements accepting the AGB of 5 December 2026. */
export const CURRENT_APPOINTMENT_POLICY = Object.freeze({
  // §4.1. The payment due date is snapshotted at confirmation.
  advanceNoticeHours: 72,
  advancePaymentHours: 48,
  shortNoticePaymentHours: 24,
  immediateNoticeHours: 12,
  // §7.2. Free cancellation and agenda reopening are different decisions.
  freeCancellationHours: 48,
  // §9.3. Count from the end of the cleaning to the official handover.
  handoverHours: 72,
  handoverReportHours: 24,
  // Internal rule in Phase B2. This does not determine the customer's refund.
  autoReopenNoticeHours: 72,
});
