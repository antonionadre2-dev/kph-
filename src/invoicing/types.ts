import type { Invoice } from '../../integrations/invoices-test/shared/invoice';
import type { VerifiedPayrexxMethod } from './payrexx-method';

/** Financial state remains owned by the existing booking/payment service. */
export interface BookingInvoice extends Invoice {
  bookingRevision: number;
  canCheckout: boolean;
  documentReady?: boolean;
  receiptReady?: boolean;
  /** Indicates authorized QR or bank instructions were issued. The invoice is still unpaid. */
  paymentInstructionsIssued?: true;
  /** Verification time is not an invented transaction date or payment method. */
  paymentProof?: { transactionId: string; amountCents: number; verifiedAt: string | null; method?: VerifiedPayrexxMethod };
}

/** Private server configuration/snapshots. Never return these in invoice lists. */
export interface BookingInvoiceBankAccount {
  /** Account holder; bankName identifies the financial institution separately. */
  name: string;
  bankName?: string;
  street: string;
  houseNumber: string;
  postalCode: string;
  city: string;
  country: 'CH' | 'LI';
  iban: string;
}
export interface BookingInvoiceBankProfile {
  source: 'owner_supplied' | 'test_fixture';
  bank: BookingInvoiceBankAccount;
}
export interface BookingBankConfigurationV1 {
  version: 1;
  live?: BookingInvoiceBankProfile;
  test?: BookingInvoiceBankProfile;
}
/** Explicit opt-in for an ordinary CH/LI IBAN whose routing message is mandatory.
 * This is not evidence that the receiving bank accepts or credits QR transfers. */
export interface BookingInvoiceBankAccountV2 extends Omit<BookingInvoiceBankAccount, 'country'> {
  country: 'CH' | 'LI' | 'LT';
}
export interface BookingInvoiceBankProfileV2 {
  source: 'owner_supplied' | 'test_fixture';
  bank: BookingInvoiceBankAccountV2;
  paymentReferenceType: 'NON';
  /** Exact bank instruction. Never trim, translate or append the invoice number. */
  paymentMessage: string;
}
export interface BookingBankConfigurationV2 {
  version: 2;
  live?: BookingInvoiceBankProfileV2;
  test?: BookingInvoiceBankProfileV2;
}
export type BookingBankConfiguration = BookingBankConfigurationV1 | BookingBankConfigurationV2;
export interface BookingInvoiceBankSnapshotV1 extends BookingInvoiceBankProfile {
  version: 1;
  mode: 'live' | 'test';
  ibanChecksumValid: true;
  /** A valid checksum and an owner's statement do not verify account ownership. */
  ownershipVerified: false;
  paymentReference: string;
  paymentReferenceType: 'SCOR';
}
export interface BookingInvoiceBankSnapshotV2 extends BookingInvoiceBankProfileV2 {
  version: 2;
  mode: 'live' | 'test';
  ibanChecksumValid: true;
  ownershipVerified: false;
  /** Invoice binding remains separate from the bank's shared routing message. */
  invoiceNumber: string;
  paymentReference: '';
}
export type BookingInvoiceBankSnapshot = BookingInvoiceBankSnapshotV1 | BookingInvoiceBankSnapshotV2;
/** Available only through the authenticated invoice-specific payment endpoint. */
export interface BookingInvoicePaymentDetails {
  invoiceId: string;
  number: string;
  test: boolean;
  currency: 'CHF';
  totalCents: number;
  dueAt: string;
  bank: { holderName: string; bankName?: string; iban: string };
  paymentReference: string;
  paymentReferenceType: 'SCOR' | 'NON';
  /** Present only for explicit NON instructions, including their exact message. */
  paymentMessage?: string;
  source: 'owner_supplied' | 'test_fixture';
  ibanChecksumValid: true;
  ownershipVerified: false;
  qrAmountCents?: number;
  qrSvg?: string;
  paymentPartSvg?: string;
  slipLanguage?: 'DE' | 'EN' | 'FR' | 'IT' | 'RM';
  validation?: { ibanChecksumValid: true; referenceChecksumValid: true | null; ownershipVerified: false; sixPortalChecked: false };
  /** Set only by the host after its real administrative authorization checks. */
  canRecordBankPayment?: boolean;
}

export type ManualPaymentMethod = 'bank_transfer' | 'cash' | 'twint_direct';
export interface BookingInvoiceManualOptions {
  invoiceId: string; expectedRevision: number; amountCents: number; methods: ManualPaymentMethod[]; reference?: string;
  /** NON carries the mandatory message in reference; it cannot identify an invoice. */
  referenceType?: 'NON';
}
export interface BookingInvoiceCashSummary {
  version: 1; month: string; basis: 'issued_at'; currency: 'CHF'; mode: 'live' | 'test'; generatedAt: string;
  invoiceIds: string[]; totals: { receivedCents: number; pendingCents: number; overdueCents: number; refundedCents: number };
  excludedTest: number; excludedReview: number;
}
