/** Presentation and validation of a method already verified by the server.
 * This is not the catalogue of methods offered for a new payment. */
export type VerifiedPayrexxMethod = 'twint' | 'visa' | 'mastercard' | 'american-express' | 'post-finance-pay' | 'apple-pay' | 'google-pay' | 'samsung-pay' | 'klarna';
const labels: Record<VerifiedPayrexxMethod, string> = {
  twint: 'TWINT', visa: 'Visa', mastercard: 'Mastercard', 'american-express': 'American Express',
  'post-finance-pay': 'PostFinance Pay', 'apple-pay': 'Apple Pay', 'google-pay': 'Google Pay', 'samsung-pay': 'Samsung Pay', klarna: 'Klarna',
};
export function isVerifiedPayrexxMethod(value: unknown): value is VerifiedPayrexxMethod {
  return typeof value === 'string' && Object.hasOwn(labels, value);
}
export function verifiedPayrexxMethodLabel(value: unknown): string {
  return isVerifiedPayrexxMethod(value) ? labels[value] : 'Payrexx';
}
