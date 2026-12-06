import type { BookingBankConfiguration, BookingInvoiceBankAccount, BookingInvoiceBankAccountV2, BookingInvoiceBankProfile,
  BookingInvoiceBankProfileV2, BookingInvoiceBankSnapshot, BookingInvoiceBankSnapshotV2 } from '../src/invoicing/types.ts';
import { isExactBankMessage, isExactBankText } from '../src/invoicing/bank-message.ts';

type Data = Record<string, unknown>;
export class BookingBankConfigurationError extends Error {
  constructor(public readonly code: string) { super(code); this.name = 'BookingBankConfigurationError'; }
}
function invalid(code = 'BANK_CONFIGURATION_INVALID'): never { throw new BookingBankConfigurationError(code); }
const record = (value: unknown): value is Data => !!value && typeof value === 'object' && !Array.isArray(value);
function keys(value: unknown, allowed: string[]): asserts value is Data {
  if (!record(value) || Object.keys(value).some(key => !allowed.includes(key))) invalid();
}
function field(value: unknown, max: number, empty = false): string {
  if (typeof value !== 'string' || value.length > max || /[\u0000-\u001f\u007f]/.test(value) || !empty && !value.trim()) invalid();
  return value.trim();
}
function remainder(value: string): number {
  let result = 0;
  for (const character of value) {
    const expanded = /[A-Z]/.test(character) ? String(character.charCodeAt(0) - 55) : character;
    for (const digit of expanded) result = (result * 10 + Number(digit)) % 97;
  }
  return result;
}
/** Format/checksum validation only. Does not establish a real bank account or ownership. */
export function normalizeBookingBankIban(value: unknown): string {
  if (typeof value !== 'string' || value.length > 80) invalid('BANK_IBAN_INVALID');
  const normalized = value.replace(/\s/g, '').toUpperCase();
  if (!/^(?:CH|LI)\d{7}[A-Z0-9]{12}$/.test(normalized) || remainder(normalized.slice(4) + normalized.slice(0, 4)) !== 1) invalid('BANK_IBAN_INVALID');
  // Ordinary IBANs support SCOR (v1) or an explicit NON routing message (v2).
  // QR-IBANs require QRR references and a separately reviewed configuration.
  const iid = Number(normalized.slice(4, 9));
  if (iid >= 30000 && iid <= 31999) invalid('BANK_IBAN_REFERENCE_UNSUPPORTED');
  return normalized;
}
function account(value: unknown): BookingInvoiceBankAccount {
  keys(value, ['name', 'bankName', 'street', 'houseNumber', 'postalCode', 'city', 'country', 'iban']);
  const country = field(value.country, 2).toUpperCase();
  const postalCode = field(value.postalCode, 4);
  if (!['CH', 'LI'].includes(country) || !/^\d{4}$/.test(postalCode)) invalid();
  return { name: field(value.name, 140), ...(value.bankName === undefined ? {} : { bankName: field(value.bankName, 140) }),
    street: field(value.street, 200), houseNumber: field(value.houseNumber, 32, true), postalCode, city: field(value.city, 100),
    country: country as 'CH' | 'LI', iban: normalizeBookingBankIban(value.iban) };
}
function profile(value: unknown, mode: 'live' | 'test'): BookingInvoiceBankProfile {
  keys(value, ['source', 'bank']);
  const requiredSource = mode === 'live' ? 'owner_supplied' : 'test_fixture';
  if (value.source !== requiredSource) invalid('BANK_CONFIGURATION_SOURCE_INVALID');
  return { source: requiredSource, bank: account(value.bank) };
}
/** SIX IG QR-bill v2.4 section 4.4: 0.00 notifications require one of these
 * exact notices inside the code as well as on the visible payment part. */
export const bookingBankTestNotices = Object.freeze({
  DE: 'NICHT ZUR ZAHLUNG VERWENDEN',
  EN: 'DO NOT USE FOR PAYMENT',
  FR: 'NE PAS UTILISER POUR LE PAIEMENT',
  IT: 'NON UTILIZZARE PER IL PAGAMENTO',
  RM: 'BETG DUVRAR PER IL PAJAMENT',
});
function qrField(value: unknown, max: number, empty = false): string {
  if (!isExactBankText(value) || value.length > max || !empty && !value.trim()) invalid();
  return value;
}
function paymentMessage(value: unknown): string {
  if (!isExactBankMessage(value)) invalid('BANK_PAYMENT_MESSAGE_INVALID');
  return value;
}
function accountV2(value: unknown): BookingInvoiceBankAccountV2 {
  keys(value, ['name', 'bankName', 'street', 'houseNumber', 'postalCode', 'city', 'country', 'iban']);
  const country = field(value.country, 2).toUpperCase();
  // Reviewed creditor countries only. The IBAN itself remains CH/LI-only.
  if (!['CH', 'LI', 'LT'].includes(country)) invalid();
  return { name: qrField(value.name, 70), ...(value.bankName === undefined ? {} : { bankName: qrField(value.bankName, 140) }),
    street: qrField(value.street, 70), houseNumber: qrField(value.houseNumber, 16, true), postalCode: qrField(value.postalCode, 16),
    city: qrField(value.city, 35), country: country as BookingInvoiceBankAccountV2['country'], iban: normalizeBookingBankIban(value.iban) };
}
function profileV2(value: unknown, mode: 'live' | 'test'): BookingInvoiceBankProfileV2 {
  keys(value, ['source', 'bank', 'paymentReferenceType', 'paymentMessage']);
  const requiredSource = mode === 'live' ? 'owner_supplied' : 'test_fixture';
  if (value.source !== requiredSource) invalid('BANK_CONFIGURATION_SOURCE_INVALID');
  if (value.paymentReferenceType !== 'NON') invalid('BANK_CONFIGURATION_INVALID');
  const message = paymentMessage(value.paymentMessage);
  if (mode === 'test' && !Object.values(bookingBankTestNotices).some(notice => notice === message)) invalid('BANK_TEST_MESSAGE_REQUIRED');
  return { source: requiredSource, bank: accountV2(value.bank), paymentReferenceType: 'NON', paymentMessage: message };
}
function frozen<T>(value: T): T {
  if (value && typeof value === 'object') { Object.values(value).forEach(frozen); Object.freeze(value); }
  return value;
}
export function validateBookingBankConfiguration(value: unknown): BookingBankConfiguration {
  keys(value, ['version', 'live', 'test']);
  if (![1, 2].includes(value.version as number) || value.live === undefined && value.test === undefined) invalid();
  const configuration: BookingBankConfiguration = value.version === 2 ? { version: 2,
    ...(value.live === undefined ? {} : { live: profileV2(value.live, 'live') }),
    ...(value.test === undefined ? {} : { test: profileV2(value.test, 'test') }) } : { version: 1,
    ...(value.live === undefined ? {} : { live: profile(value.live, 'live') }),
    ...(value.test === undefined ? {} : { test: profile(value.test, 'test') }) };
  if (configuration.live && configuration.test && configuration.live.bank.iban === configuration.test.bank.iban) invalid('BANK_CONFIGURATION_MODE_COLLISION');
  return frozen(configuration);
}
export function parseBookingBankDetailsJson(value: unknown): BookingBankConfiguration | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || value.length > 12000) invalid();
  let parsed: unknown;
  try { parsed = JSON.parse(value); } catch { return invalid(); }
  return validateBookingBankConfiguration(parsed);
}
/** Invalid bank settings disable only this optional feature. This result must not
 * be serialized wholesale or logged; log status/errorCode only, never configuration. */
export function readBookingBankConfiguration(env: NodeJS.ProcessEnv = process.env): {
  status: 'missing' | 'invalid' | 'configured'; configuration: BookingBankConfiguration | null; errorCode?: string;
} {
  try { const configuration = parseBookingBankDetailsJson(env.BOOKING_BANK_DETAILS_JSON);
    return { status: configuration ? 'configured' : 'missing', configuration }; }
  catch (error) { return { status: 'invalid', configuration: null, errorCode: error instanceof BookingBankConfigurationError ? error.code : 'BANK_CONFIGURATION_INVALID' }; }
}
export function bookingInvoiceScorReference(number: string): string {
  if (typeof number !== 'string' || !/^(?:TEST-)?R-\d{4}-\d{4,9}$/.test(number)) invalid('BANK_REFERENCE_INVALID');
  const body = number.replace(/-/g, '');
  const check = String(98 - remainder(body + 'RF00')).padStart(2, '0');
  return 'RF' + check + body;
}
export function captureBookingInvoiceBankSnapshot(configuration: BookingBankConfiguration | null | undefined, mode: 'live' | 'test', number: string): BookingInvoiceBankSnapshot | undefined {
  if (!configuration) return undefined;
  const valid = validateBookingBankConfiguration(configuration), selected = valid[mode];
  if (!selected) return undefined;
  if (number.startsWith('TEST-') !== (mode === 'test')) invalid('BANK_REFERENCE_MODE_MISMATCH');
  if (valid.version === 2) {
    const selectedV2 = valid[mode]!;
    bookingInvoiceScorReference(number); // Validate syntax only; never use it as the NON reference.
    return frozen({ version: 2, mode, source: selectedV2.source, bank: structuredClone(selectedV2.bank),
      ownershipVerified: false, ibanChecksumValid: true, invoiceNumber: number, paymentReference: '', paymentReferenceType: 'NON',
      paymentMessage: selectedV2.paymentMessage });
  }
  const selectedV1 = valid[mode]!;
  return frozen({ version: 1, mode, source: selectedV1.source, bank: structuredClone(selectedV1.bank),
    ownershipVerified: false, ibanChecksumValid: true, paymentReference: bookingInvoiceScorReference(number), paymentReferenceType: 'SCOR' });
}
export function validateBookingInvoiceBankSnapshot(value: unknown, number: string, mode: 'live' | 'test'): BookingInvoiceBankSnapshot {
  if (record(value) && value.version === 2) return validateSnapshotV2(value, number, mode);
  keys(value, ['version', 'mode', 'source', 'bank', 'ownershipVerified', 'ibanChecksumValid', 'paymentReference', 'paymentReferenceType']);
  if (value.version !== 1 || value.mode !== mode || value.ownershipVerified !== false || value.ibanChecksumValid !== true
    || value.paymentReferenceType !== 'SCOR' || value.paymentReference !== bookingInvoiceScorReference(number)
    || number.startsWith('TEST-') !== (mode === 'test')) invalid('BANK_SNAPSHOT_INVALID');
  const selected = profile({ source: value.source, bank: value.bank }, mode);
  return frozen({ version: 1, mode, source: selected.source, bank: selected.bank, ownershipVerified: false, ibanChecksumValid: true,
    paymentReference: value.paymentReference as string, paymentReferenceType: 'SCOR' });
}
/** Use only after snapshot validation. NON is a routing message, never a unique
 * invoice matcher or evidence that the bank has received a payment. */
export function bookingBankTransferReference(snapshot: BookingInvoiceBankSnapshot): string {
  return snapshot.version === 2 ? snapshot.paymentMessage : snapshot.paymentReference;
}
function validateSnapshotV2(value: Data, number: string, mode: 'live' | 'test'): BookingInvoiceBankSnapshotV2 {
  keys(value, ['version', 'mode', 'source', 'bank', 'ownershipVerified', 'ibanChecksumValid', 'invoiceNumber', 'paymentReference', 'paymentReferenceType', 'paymentMessage']);
  if (value.mode !== mode || value.ownershipVerified !== false || value.ibanChecksumValid !== true
    || value.paymentReferenceType !== 'NON' || value.paymentReference !== '' || value.invoiceNumber !== number
    || typeof number !== 'string' || !/^(?:TEST-)?R-\d{4}-\d{4,9}$/.test(number)
    || number.startsWith('TEST-') !== (mode === 'test')) invalid('BANK_SNAPSHOT_INVALID');
  const selected = profileV2({ source: value.source, bank: value.bank, paymentReferenceType: value.paymentReferenceType, paymentMessage: value.paymentMessage }, mode);
  return frozen({ version: 2, mode, source: selected.source, bank: selected.bank, ownershipVerified: false, ibanChecksumValid: true,
    invoiceNumber: number, paymentReference: '', paymentReferenceType: 'NON', paymentMessage: selected.paymentMessage });
}
