import type { BookingBankConfiguration, BookingInvoiceBankAccount, BookingInvoiceBankProfile, BookingInvoiceBankSnapshot } from '../src/invoicing/types.ts';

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
  // This version deliberately uses ISO 11649 SCOR references with ordinary IBANs.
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
function frozen<T>(value: T): T {
  if (value && typeof value === 'object') { Object.values(value).forEach(frozen); Object.freeze(value); }
  return value;
}
export function validateBookingBankConfiguration(value: unknown): BookingBankConfiguration {
  keys(value, ['version', 'live', 'test']);
  if (value.version !== 1 || value.live === undefined && value.test === undefined) invalid();
  const configuration: BookingBankConfiguration = { version: 1,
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
  return frozen({ version: 1, mode, source: selected.source, bank: structuredClone(selected.bank),
    ownershipVerified: false, ibanChecksumValid: true, paymentReference: bookingInvoiceScorReference(number), paymentReferenceType: 'SCOR' });
}
export function validateBookingInvoiceBankSnapshot(value: unknown, number: string, mode: 'live' | 'test'): BookingInvoiceBankSnapshot {
  keys(value, ['version', 'mode', 'source', 'bank', 'ownershipVerified', 'ibanChecksumValid', 'paymentReference', 'paymentReferenceType']);
  if (value.version !== 1 || value.mode !== mode || value.ownershipVerified !== false || value.ibanChecksumValid !== true
    || value.paymentReferenceType !== 'SCOR' || value.paymentReference !== bookingInvoiceScorReference(number)
    || number.startsWith('TEST-') !== (mode === 'test')) invalid('BANK_SNAPSHOT_INVALID');
  const selected = profile({ source: value.source, bank: value.bank }, mode);
  return frozen({ version: 1, mode, source: selected.source, bank: selected.bank, ownershipVerified: false, ibanChecksumValid: true,
    paymentReference: value.paymentReference as string, paymentReferenceType: 'SCOR' });
}
