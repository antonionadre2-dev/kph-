import type { Invoice } from '../../integrations/invoices-test/shared/invoice';

/** Financial state remains owned by the existing booking/payment service. */
export interface BookingInvoice extends Invoice {
  bookingRevision: number;
  canCheckout: boolean;
  documentReady?: boolean;
  receiptReady?: boolean;
  /** Verification time is not an invented transaction date or payment method. */
  paymentProof?: { transactionId: string; amountCents: number; verifiedAt: string | null };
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
export interface BookingBankConfiguration {
  version: 1;
  live?: BookingInvoiceBankProfile;
  test?: BookingInvoiceBankProfile;
}
export interface BookingInvoiceBankSnapshot extends BookingInvoiceBankProfile {
  version: 1;
  mode: 'live' | 'test';
  ibanChecksumValid: true;
  /** A valid checksum and an owner's statement do not verify account ownership. */
  ownershipVerified: false;
  paymentReference: string;
  paymentReferenceType: 'SCOR';
}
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
  paymentReferenceType: 'SCOR';
  source: 'owner_supplied' | 'test_fixture';
  ibanChecksumValid: true;
  ownershipVerified: false;
  qrAmountCents?: number;
  qrSvg?: string;
  paymentPartSvg?: string;
  slipLanguage?: 'DE' | 'EN' | 'FR' | 'IT' | 'RM';
  validation?: { ibanChecksumValid: true; referenceChecksumValid: true; ownershipVerified: false; sixPortalChecked: false };
  /** Set only by the host after its real administrative authorization checks. */
  canRecordBankPayment?: boolean;
}

export type ManualPaymentMethod = 'bank_transfer' | 'cash' | 'twint_direct';
export interface BookingInvoiceManualOptions {
  invoiceId: string; expectedRevision: number; amountCents: number; methods: ManualPaymentMethod[]; reference?: string;
}
export interface BookingInvoiceCashSummary {
  version: 1; month: string; basis: 'issued_at'; currency: 'CHF'; mode: 'live' | 'test'; generatedAt: string;
  invoiceIds: string[]; totals: { receivedCents: number; pendingCents: number; overdueCents: number; refundedCents: number };
  excludedTest: number; excludedReview: number;
}
