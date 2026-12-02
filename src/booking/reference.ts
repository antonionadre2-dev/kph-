export const BOOKING_REFERENCE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
/** Keep the historical exact format usable; only newly issued references use the new alphabet. */
export const BOOKING_REFERENCE_PATTERN = `(?:K[${BOOKING_REFERENCE_ALPHABET}]{12}|K-[0-9]{4}-[A-Z0-9_\\-]{8})`;
const referenceFormat = new RegExp(`^${BOOKING_REFERENCE_PATTERN}$`);

export function parseBookingReference(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 64) return null;
  const reference = value.trim().toUpperCase();
  return referenceFormat.test(reference) ? reference : null;
}
