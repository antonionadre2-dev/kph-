import type { BookingSelection } from '../booking/pricing';
export type Locale = 'es' | 'de' | 'en' | 'fr' | 'it' | 'pt';
export type Role = 'customer' | 'admin';
export type ServiceId = 'windows' | 'regular' | 'deep' | 'moveout' | 'moving' | 'construction';
export type OrderStatus = 'requested' | 'date_proposed' | 'confirmed' | 'in_progress' | 'completed' | 'cancelled';
export type PaymentStatus = 'not_requested' | 'awaiting_payment' | 'processing' | 'paid' | 'failed';
export type RefundStatus = 'none' | 'review' | 'processing' | 'partial' | 'refunded' | 'failed';
export interface Session { uid: string; role: Role; name: string; email: string; locale: Locale }
export interface Customer { id: string; name: string; email: string; phone: string; locale: Locale; isTest: boolean; /** Staff only. */ internalNote?: string; noteRevision?: number }
export interface CleaningPreferences {
  extras: string[]; includedAreas: string[]; excludedAreas: string[];
  frequency: 'once' | 'weekly' | 'fortnightly' | 'monthly'; important: string;
  selection?: BookingSelection;
}
export interface Property {
  id: string; ownerId: string; name: string; type: 'apartment' | 'house';
  street: string; number: string; postalCode: string; city: string;
  rooms: number; areaM2: number; bathrooms: number; floor: string; elevator: boolean;
  fragranceFree: boolean; pets: boolean; notes: string; favoriteService: ServiceId;
  archived: boolean; revision: number; preferences?: CleaningPreferences;
  /** Historical guest records can lack home measurements; never present zero as a real measurement. */
  snapshotIncomplete?: boolean;
  /** Imported guest data: unknown values are never usable for pricing until completed. */
  incompleteFields?: Array<'type' | 'street' | 'number' | 'rooms' | 'areaM2' | 'bathrooms'>;
}
export type PropertyInput = Omit<Property, 'id' | 'ownerId' | 'revision' | 'archived' | 'snapshotIncomplete' | 'incompleteFields'>;
export interface Scope { extras: string[]; notes: string; selection?: BookingSelection; frequency?: 'once' | 'weekly' | 'fortnightly' | 'monthly'; includedAreas?: string[]; excludedAreas?: string[]; important?: string }
export interface Price { totalCents: number | null; currency: 'CHF'; pricingVersion: string }
export interface Booking {
  id: string; reference: string; customerId: string; service: ServiceId;
  propertySnapshot: Property; scopeSnapshot: Scope; price: Price; confirmedPrice: Price | null;
  requestedStart: string; confirmedStart: string | null; proposedStart: string | null;
  status: OrderStatus; paymentStatus: PaymentStatus; refundStatus: RefundStatus;
  paidCents: number; refundedCents: number; locale: Locale;
  terms: { version: string; acceptedAt: string }; createdAt: string;
  revision: number; isTest: boolean; requiresCustomerAcceptance: boolean;
  legacy?: boolean;
  billingMode?: 'single_visit' | 'monthly';
  billingPeriod?: { start: string; end: string; visits: number };
  /** Server-evaluated v3 entitlement after existing reservations; null means no authorized amount. */
  refundableAllowanceCents?: number | null;
  paymentDueAt?: string | null; overdue?: boolean; unpaidTomorrow?: boolean;
  manualPayment?: boolean; receiptAvailable?: boolean; refundOverdue?: boolean; archived?: boolean; canArchiveTest?: boolean;
  rescheduleRequest?: { id: string; requestedStart: string; message: string; createdAt: string; status: 'requested' | 'reviewed' } | null;
  /** Staff only; never included in customer DTOs. */ internalNote?: string;
}
export interface ThreadMessage {
  id: string; bookingId: string; author: 'customer' | 'admin' | 'system'; text: string;
  createdAt: string; delivery: 'draft' | 'queued' | 'sent' | 'failed' | 'unknown' | 'demo'; locale: Locale;
}
export interface AuditEvent { id: string; bookingId: string; action: string; createdAt: string; actor: string; isTest: boolean }
/** Read-only contact inbox. The private API includes it only for authorized staff. */
export interface ContactEnquiry {
  id: string; reference: string | null; name: string; email: string; phone: string;
  service: 'windows' | 'end' | 'regular' | 'deep' | 'moving' | 'unsure' | null;
  postalCode: string; message: string; subject: string; locale: Locale;
  channel: 'email' | 'phone' | 'whatsapp' | null;
  effectiveChannel: 'email' | 'phone' | 'whatsapp' | null;
  createdAt: string | null;
}
export interface DashboardData {
  session: Session; customers: Customer[]; properties: Property[]; bookings: Booking[];
  messages: ThreadMessage[]; audit: AuditEvent[];
  contactEnquiries?: ContactEnquiry[]; cashSummary?: CashSummary;
  capabilities?: { allowedCheckoutOrigins: string[]; testMode?: boolean; emailReady?: boolean; paymentReady?: boolean; messages?: boolean; emailReplies?: boolean; payments?: boolean; refunds?: boolean; manualPayments?: boolean; cashExport?: boolean; customerCancellation?: boolean; dateChangeRequests?: boolean; receipts?: boolean; internalNotes?: boolean };
}
export interface QuoteInput { propertyId: string; service: ServiceId; scope: Scope; locale: Locale }
export interface Quote {
  id: string; price: Price; expiresAt: string; propertyRevision: number;
  requiresReview: boolean; isTest: boolean;
}
export interface BookingRequest extends QuoteInput {
  quoteId: string; requestedStart: string; termsVersion: string; acceptTerms: boolean;
}
export type AdminAction =
  | { type: 'confirm'; confirmedStart: string; totalCents: number; billingPeriod?: { start: string; end: string; visits: number } }
  | { type: 'propose_date'; proposedStart: string; message: string }
  | { type: 'cancel'; reason: string }
  | { type: 'start' }
  | { type: 'complete'; actualHours: number; note: string }
  | { type: 'request_refund'; amountCents: number; reason: string }
  | { type: 'retry_message'; messageId: string }
  | { type: 'record_payment'; method: 'bank_transfer' | 'qr_invoice'; amountCents: number; paidAt: string; reference: string; confirmed: true }
  | { type: 'record_refund'; amountCents: number; refundedAt: string; reference: string; confirmed: true }
  | { type: 'send_payment_reminder' }
  | { type: 'note'; text: string }
  | { type: 'archive_test'; confirmed: true };
export interface CancellationPreview {
  bookingId: string; bookingRevision: number; allowed: boolean; currency: 'CHF';
  refundPercent: number; refundCents: number; retainedCents: number; paidCents: number;
  alreadyRefundedCents: number; appointmentStart: string | null; calculatedAt: string;
}
export interface CancellationInput { reason: string; refundCents: number; retainedCents: number }
export interface DateChangeInput { requestedStart: string; message: string }
export interface CashSummary { month: string; currency: 'CHF'; receivedCents: number; pendingCents: number; refundedCents: number; unallocatedCents: number }
export interface Checkout { url: string | null; isTest: boolean; message: string }
export interface Gateway {
  readonly mode: 'demo' | 'live';
  load(): Promise<DashboardData>;
  saveProperty(input: PropertyInput, id?: string, revision?: number): Promise<Property>;
  archiveProperty(id: string, revision: number): Promise<void>;
  quote(input: QuoteInput): Promise<Quote>;
  requestBooking(input: BookingRequest, idempotencyKey: string): Promise<Booking>;
  checkout(bookingId: string, revision: number, idempotencyKey: string): Promise<Checkout>;
  acceptProposal(bookingId: string, revision: number, idempotencyKey: string): Promise<void>;
  sendMessage(bookingId: string, text: string, idempotencyKey: string): Promise<void>;
  updateProfile(input: Pick<Customer, 'name' | 'phone' | 'locale'>): Promise<void>;
  adminAction(bookingId: string, revision: number, action: AdminAction, idempotencyKey: string): Promise<void>;
  previewCancellation?(bookingId: string): Promise<CancellationPreview>;
  cancelBooking?(bookingId: string, revision: number, input: CancellationInput, idempotencyKey: string): Promise<void>;
  requestDateChange?(bookingId: string, revision: number, input: DateChangeInput, idempotencyKey: string): Promise<void>;
  receipt?(bookingId: string): Promise<Blob>;
  cashSummary?(month: string): Promise<CashSummary>;
  exportCash?(month: string): Promise<Blob>;
  saveCustomerNote?(customerId: string, text: string, revision: number, idempotencyKey: string): Promise<void>;
  signOut(): Promise<void>;
}
export interface AuthAdapter {
  signIn(email: string, password: string): Promise<void>;
  register(input: { name: string; email: string; password: string; locale: Locale }): Promise<void>;
  customerAccess(email: string): Promise<void>;
}
export interface RuntimeConfig {
  mode: 'demo' | 'live'; gateway?: Gateway; auth?: AuthAdapter;
  termsUrl?: string; quoteUrl?: string; onAuthSuccess?: () => void;
}
export interface PageProps {
  data: DashboardData; gateway: Gateway; tab: string;
  onTabChange(tab: string): void; refresh(): Promise<void>; notify(message: string): void;
}
declare global { interface Window { KRAKEN_DASHBOARD_CONFIG?: RuntimeConfig } }
