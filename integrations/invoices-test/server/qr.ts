import { SwissQRBill, SwissQRCode } from 'swissqrbill/svg';
import {
  calculateQRReferenceChecksum, calculateSCORReferenceChecksum,
  isIBANValid, isQRIBAN, isQRReferenceValid, isSCORReferenceValid,
} from 'swissqrbill/utils';
import type { Data, Language } from 'swissqrbill/types';
import type { Address, Invoice, InvoiceBillingSnapshot, Locale } from '../shared/invoice.js';
import type { InvoiceDocumentSource } from './model.js';

export interface BillingEnvironment {
  biller: Address & { email?: string };
  bank: Address & { iban: string };
  environment: string;
  bankDetailsVerified: boolean;
  allowPaymentQr: boolean;
}
export interface PaymentReference { paymentReference: string; paymentReferenceType: 'SCOR' | 'QRR' }
export type QrMode = 'preview' | 'payment';
export interface QrOptions { mode?: QrMode; locale?: Locale }
export interface InvoiceQr {
  svg: string;
  slipSvg: string;
  payload: string;
  data: Data;
  reference: string;
  referenceType: 'SCOR' | 'QRR';
  language: Language;
  amount: number;
  mode: QrMode;
  validation: { library: 'swissqrbill@4.4.4'; dataValid: true; referenceValid: true; structuredAddresses: true; noPaymentNotice: boolean; sixPortalChecked: false };
}

const ALLOWED_CHARACTERS = /^[\u0020-\u007E\u00A0-\u017F\u0218-\u021B\u20AC]*$/u;
const REQUIRED_BILLER = ['NAME', 'STREET', 'HOUSE_NUMBER', 'POSTAL_CODE', 'CITY', 'COUNTRY'] as const;

function plainText(value: string, label: string, max: number, allowEmpty = false): string {
  const result = value.trim();
  if ((!allowEmpty && !result) || result.length > max || !ALLOWED_CHARACTERS.test(result)) {
    throw new Error(`Invalid Swiss QR field: ${label}`);
  }
  return result;
}

function normalizeAddress(address: Address, label: string): Address {
  const normalized = {
    name: plainText(address.name, `${label}.name`, 70),
    street: plainText(address.street, `${label}.street`, 70),
    houseNumber: plainText(address.houseNumber, `${label}.houseNumber`, 16, true),
    postalCode: plainText(address.postalCode, `${label}.postalCode`, 16),
    city: plainText(address.city, `${label}.city`, 35),
    country: plainText(address.country, `${label}.country`, 2).toUpperCase(),
  };
  if (!/^[A-Z]{2}$/.test(normalized.country)) throw new Error(`Invalid country: ${label}`);
  return normalized;
}

/** No credentials, account number or holder has a fallback value. */
export function readBillingEnvironment(env: NodeJS.ProcessEnv = process.env): BillingEnvironment {
  const required = (key: string): string => {
    const value = env[key];
    if (value === undefined || value.trim() === '') throw new Error(`Missing billing environment variable: ${key}`);
    return value.trim();
  };
  for (const suffix of REQUIRED_BILLER) required(`KRAKEN_BILLER_${suffix}`);
  const addressFrom = (prefix: string, nameKey: string): Address => normalizeAddress({
    name: required(nameKey), street: required(`${prefix}_STREET`),
    houseNumber: required(`${prefix}_HOUSE_NUMBER`), postalCode: required(`${prefix}_POSTAL_CODE`),
    city: required(`${prefix}_CITY`), country: required(`${prefix}_COUNTRY`),
  }, prefix);
  const biller = addressFrom('KRAKEN_BILLER', 'KRAKEN_BILLER_NAME');
  const bank = addressFrom('KRAKEN_BANK', 'KRAKEN_BANK_HOLDER_NAME');
  const iban = required('KRAKEN_BANK_IBAN').replace(/\s/g, '').toUpperCase();
  assertSwissIban(iban);
  return {
    biller: { ...biller, ...(env.KRAKEN_BILLER_EMAIL ? { email: env.KRAKEN_BILLER_EMAIL } : {}) },
    bank: { ...bank, iban }, environment: env.KRAKEN_ENVIRONMENT ?? 'test',
    bankDetailsVerified: env.KRAKEN_BANK_DETAILS_VERIFIED === 'true',
    allowPaymentQr: env.KRAKEN_ALLOW_PAYMENT_QR === 'true',
  };
}

/** Copy only the non-secret billing facts that an issued document must retain. */
export function captureBillingSnapshot(config: BillingEnvironment): InvoiceBillingSnapshot {
  assertSwissIban(config.bank.iban);
  return {
    version: 1,
    biller: { ...normalizeAddress(config.biller, 'biller'), ...(config.biller.email ? { email: config.biller.email } : {}) },
    bank: { ...normalizeAddress(config.bank, 'creditor'), iban: config.bank.iban },
  };
}

/** Policy flags stay current; historical issuer/bank facts come from the invoice. */
export function resolveBillingEnvironment(invoice: InvoiceDocumentSource, current: BillingEnvironment): BillingEnvironment {
  if (!invoice.billingSnapshot) {
    if (!invoice.test) throw new Error('Non-TEST invoice requires its frozen billing snapshot');
    return current; // Only legacy TEST fixtures lack a snapshot.
  }
  if (invoice.billingSnapshot.version !== 1) throw new Error('Unsupported billing snapshot version');
  const snapshot = captureBillingSnapshot({ ...current, ...invoice.billingSnapshot });
  return { ...current, biller: snapshot.biller, bank: snapshot.bank };
}

export function assertSwissIban(iban: string): void {
  if (!/^(CH|LI)\d{2}[A-Z0-9]{17}$/.test(iban) || !isIBANValid(iban)) throw new Error('Invalid Swiss/Liechtenstein IBAN');
}

/** Persist this output atomically together with the newly issued invoice. */
export function derivePaymentReference(number: string, iban: string): PaymentReference {
  assertSwissIban(iban);
  const match = /^R-(\d{4})-(\d{4,12})$/.exec(number);
  if (!match) throw new Error('Invalid invoice number for payment reference');
  if (Number(match[2]) < 1 || String(Number(match[2])).padStart(4, '0') !== match[2]) {
    throw new Error('Invoice sequence is not canonical');
  }
  if (isQRIBAN(iban)) {
    const body = `${match[1]}${match[2]}`.padStart(26, '0');
    const reference = body + calculateQRReferenceChecksum(body);
    if (!isQRReferenceValid(reference)) throw new Error('QR reference checksum failure');
    return { paymentReference: reference, paymentReferenceType: 'QRR' };
  }
  const body = `R${match[1]}${match[2]}`;
  const reference = `RF${calculateSCORReferenceChecksum(body)}${body}`;
  if (!isSCORReferenceValid(reference)) throw new Error('SCOR reference checksum failure');
  return { paymentReference: reference, paymentReferenceType: 'SCOR' };
}

export function qrLanguage(locale: Locale): Language {
  return ({ de: 'DE', en: 'EN', fr: 'FR', it: 'IT', es: 'DE', pt: 'DE' } as const)[locale];
}

const NOTICE: Record<Language, string> = {
  DE: 'NICHT ZUR ZAHLUNG VERWENDEN', EN: 'DO NOT USE FOR PAYMENT',
  FR: 'NE PAS UTILISER POUR LE PAIEMENT', IT: 'NON UTILIZZARE PER IL PAGAMENTO',
  RM: 'BETG DUVRAR PER IL PAJAMENT',
};

function addressData(a: Address) {
  return { name: a.name, address: a.street, buildingNumber: a.houseNumber, zip: a.postalCode, city: a.city, country: a.country };
}

/** A spec-level serializer, used for independent decoder comparison; not the QR encoder. */
export function swissPayload(data: Data): string {
  const addressLines = (a: NonNullable<Data['debtor']>) => ['S', a.name, a.address, String(a.buildingNumber ?? ''), String(a.zip), a.city, a.country];
  const referenceType = data.reference?.startsWith('RF') ? 'SCOR' : data.reference ? 'QRR' : 'NON';
  return [
    'SPC', '0200', '1', data.creditor.account,
    ...addressLines(data.creditor), ...Array(7).fill(''),
    data.amount?.toFixed(2) ?? '', data.currency,
    ...(data.debtor ? addressLines(data.debtor) : Array(7).fill('')),
    referenceType, data.reference ?? '', data.message ?? '', 'EPD',
  ].join('\n');
}

/** Preview emits only the SIX §4.4 zero-amount notification form. */
export function createInvoiceQr(invoice: InvoiceDocumentSource, config: BillingEnvironment, options: QrOptions = {}): InvoiceQr {
  config = resolveBillingEnvironment(invoice, config);
  const mode = options.mode ?? 'preview';
  const language = qrLanguage(options.locale ?? invoice.locale);
  if (!Number.isSafeInteger(invoice.totalCents) || invoice.totalCents <= 0 || invoice.totalCents > 99_999_999_999 || invoice.currency !== 'CHF') {
    throw new Error('Invalid invoice amount or currency');
  }
  assertSwissIban(config.bank.iban);
  if (mode === 'preview' && !invoice.test) throw new Error('Preview QR requires a TEST invoice');
  if (mode === 'payment') {
    if (invoice.test || config.environment !== 'production' || !config.bankDetailsVerified || !config.allowPaymentQr) {
      throw new Error('Payment QR is disabled: explicit production configuration and verified bank details are required');
    }
    if (!['open', 'overdue'].includes(invoice.status)) throw new Error('Invoice is not payable');
    if (!invoice.paymentReference || !invoice.paymentReferenceType) throw new Error('Issued invoice must contain its persisted payment reference');
  }
  const derived = derivePaymentReference(invoice.number, config.bank.iban);
  const reference = invoice.paymentReference ?? derived.paymentReference;
  const referenceType = invoice.paymentReferenceType ?? derived.paymentReferenceType;
  if (reference !== derived.paymentReference || referenceType !== derived.paymentReferenceType) {
    throw new Error('Persisted reference does not match the invoice number and bank account type');
  }
  const creditor = normalizeAddress(config.bank, 'creditor');
  const debtor = normalizeAddress(invoice.customer, 'debtor');
  const data: Data = {
    creditor: { ...addressData(creditor), account: config.bank.iban },
    debtor: addressData(debtor), currency: 'CHF',
    amount: mode === 'preview' ? 0 : invoice.totalCents / 100,
    reference, message: mode === 'preview' ? NOTICE[language] : invoice.number,
  };
  // The maintained library performs its own QR-bill validation before rendering.
  const slip = new SwissQRBill(data, { language, fontName: 'Helvetica', outlines: true });
  const code = new SwissQRCode(data);
  return {
    svg: code.toString(), slipSvg: slip.toString(), payload: swissPayload(data), data,
    reference, referenceType, language, amount: data.amount!, mode,
    validation: { library: 'swissqrbill@4.4.4', dataValid: true, referenceValid: true,
      structuredAddresses: true, noPaymentNotice: mode === 'preview', sixPortalChecked: false },
  };
}
