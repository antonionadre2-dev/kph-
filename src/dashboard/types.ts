import type { BookingSelection } from '../booking/pricing';
export type Locale = 'es' | 'de' | 'en' | 'fr' | 'it' | 'pt';
export type Role = 'customer' | 'admin';
export type ServiceId = 'windows' | 'regular' | 'deep' | 'moveout' | 'moving' | 'construction';
export type OrderStatus = 'requested' | 'date_proposed' | 'confirmed' | 'in_progress' | 'completed' | 'cancelled';
export type PaymentStatus = 'not_requested' | 'awaiting_payment' | 'processing' | 'paid' | 'failed';
export type RefundStatus = 'none' | 'review' | 'processing' | 'partial' | 'refunded' | 'failed';
export interface Session { uid: string; role: Role; name: string; email: string; locale: Locale }
export interface Customer { id: string; name: string; email: string; phone: string; locale: Locale; isTest: boolean }
/** Versioned, account-owned UI preference; never an authentication or business entitlement. */
export interface DashboardOnboarding { version: 1; eligible: boolean; status: null | 'completed' | 'dismissed' }
export interface Property {
  id: string; ownerId: string; name: string; type: 'apartment' | 'house';
  street: string; number: string; postalCode: string; city: string;
  rooms: number; areaM2: number; bathrooms: number; floor: string; elevator: boolean;
  fragranceFree: boolean; pets: boolean; notes: string; favoriteService: ServiceId;
  archived: boolean; revision: number;
  /** Historical guest records can lack home measurements; never present zero as a real measurement. */
  snapshotIncomplete?: boolean;
}
export type PropertyInput = Omit<Property, 'id' | 'ownerId' | 'revision' | 'archived' | 'snapshotIncomplete'>;
export interface Scope { extras: string[]; notes: string; selection?: BookingSelection }
export interface Price { totalCents: number | null; currency: 'CHF'; pricingVersion: string }
/** Immutable request facts, validated and copied by the server. Null means not supplied. */
export interface BookingIntakeSnapshot {
  version: 1; source: 'public' | 'account' | 'legacy'; capturedAt: string;
  customer: { name: string | null; email: string | null; phone: string | null; locale: Locale; accountAtRequest: boolean; customerNumber: string | null; previousBookings: number | null };
  address: { street: string | null; number: string | null; postalCode: string | null; city: string | null; floor: string | null; elevator: boolean | null };
  home: { type: 'apartment' | 'house' | null; rooms: number | null; areaM2: number | null; bathrooms: number | null; pets: boolean | null; fragranceFree: boolean | null };
  service: { id: ServiceId; frequency: string | null; hours: number | null; extras: string[]; materials: boolean | null; selection: BookingSelection | null };
  notes: { customer: string | null; access: string | null };
  /** Private media identities; access URLs are fetched separately and never stored in this copy. */
  photos: { id: string; width: number; height: number; label?: PropertyPhotoLabel }[];
}
export type PropertyPhotoLabel = 'kitchen' | 'bathroom' | 'windows' | 'balcony' | 'floors' | 'other';
export interface CustomerCancellationQuote {
 bookingId: string; revision: number; eligible: boolean; reason: string | null; termsVersion: string; refundPercent: number; refundCents: number; retainedCents: number; paidCents: number; alreadyRefundedCents: number; appointmentStart: string | null; calculatedAt: string; quoteId: string;
}
export interface AccountSettings { customerNumber: string | null; emailNotifications: boolean; revision: number; deletion: { eligible: boolean; reason: string | null; stage?: 'preparing' | 'confirming' | 'cleanup_pending' } }
export interface AccountDeletionResult { status: 'deleted' | 'cleanup_pending' | 'verification_required' | 'preparing' | 'verification_pending'; uid: string; }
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
  /** Original persisted deadline. Reading the dashboard never recalculates it. */
  paymentDueAt?: string | null;
  immediatePayment?: boolean;
  paymentDeadlineRule?: string;
  intakeSnapshot?: BookingIntakeSnapshot;
  handover?: { at: string | null; mode: 'selected' | 'flexible'; endsAt?: string };
  includedScope?: { version: string; language: Locale; items: string[]; standardWindow: string };
  paymentExpired?: boolean;
  capacityNeedsRelease?: boolean;
  residentParkingOnly?: boolean;
  capacityExpiryReview?: 'wait_for_reminder' | 'needs_payment_review';
  customerDateRequest?: { requestedStart: string; note: string; createdAt: string; status: 'requested' };
  customerCancellation?: CustomerCancellationQuote;
  /** Staff-only server projection. Archiving does not rewrite the commercial status. */
  adminPresentation?: { archived: boolean; archivedAt: string | null; dateExpired: boolean; canComplete: boolean };
}
export interface ThreadMessage {
  id: string; bookingId: string; author: 'customer' | 'admin' | 'system'; text: string;
  createdAt: string; delivery: 'draft' | 'queued' | 'sent' | 'delivered' | 'bounced' | 'failed' | 'unknown' | 'demo'; locale: Locale;
}
export interface AuditEvent { id: string; bookingId: string; action: string; createdAt: string; actor: string; actorName?:string; isTest: boolean; delivery?:ThreadMessage['delivery']; mailType?:string }
/** Urgency is evaluated by the server, including environment and payment eligibility. */
export interface AdminAlert {id:string;kind:'unpaid_service_48h'|'unconfirmed_request_72h';bookingId:string;reference:string;appointmentStart:string;canResendPaymentLink:boolean}
export interface AdminWorkday {
  version: 1; generatedAt: string; timeZone: 'Europe/Zurich'; today: string; tomorrow: string;
  counts: { unconfirmed: number; unpaid: number; unanswered: number | null; servicesTodayTomorrow: number };
  queues: { unconfirmed: string[]; unpaid: string[]; servicesTodayTomorrow: string[]; unanswered: { conversationId: string; customerId: string; name: string; updatedAt: string; lastText: string }[] | null };
  agendaBookingIds: string[]; mailIncidentBookingIds: string[];
}
/** Staff presentation groups share an email, never an authentication UID or photo permission. */
export interface AdminCustomerGroup {
  id: string; email: string; name: string; phone: string; locale: Locale;
  customerIds: string[]; accountUids: string[]; bookingIds: string[]; propertyIds: string[];
  netPaidCents: number | null; isTest: boolean;
  internalNote: { text: string; revision: number; updatedAt: string | null; updatedByName: string | null };
}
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
  adminAlerts?:AdminAlert[];
  adminWorkday?: AdminWorkday;
  adminCustomers?: AdminCustomerGroup[];
  contactEnquiries?: ContactEnquiry[];
  onboarding?: DashboardOnboarding;
  capabilities?: { allowedCheckoutOrigins: string[]; emailReady?: boolean; paymentReady?: boolean; onlineCheckoutOffered?: boolean; paymentBrands?: {id:string;label:string}[]; invoicePaymentPage?: boolean; messages?: boolean; emailReplies?: boolean; payments?: boolean; refunds?: boolean; invoices?: boolean; availability?: boolean };
}
export interface QuoteInput { propertyId: string; service: ServiceId; scope: Scope; locale: Locale }
export interface Quote {
  id: string; price: Price; expiresAt: string; propertyRevision: number;
  requiresReview: boolean; isTest: boolean;
}
export interface BookingRequest extends QuoteInput {
  quoteId: string; requestedStart: string; termsVersion: string; acceptTerms: boolean; photoIds?: string[];
}
export type AdminAction =
  | { type: 'archive' }
  | { type: 'unarchive' }
  | { type: 'complete_fixed'; servicePerformedConfirmed: true; note?: string }
  | { type: 'confirm'; confirmedStart: string; totalCents: number; agreedHandover?: {date:string;time:string;confirmed:true}; billingPeriod?: { start: string; end: string; visits: number } }
  | { type: 'propose_date'; proposedStart: string; message: string }
  | { type: 'cancel'; reason: string }
  | { type: 'start' }
  | { type: 'complete'; actualHours: number; note: string }
  | { type: 'request_refund'; amountCents: number; reason: string }
  | { type: 'release_capacity' }
  | { type: 'resend_payment_link' }
  | { type: 'retry_message'; messageId: string };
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
  markOnboardingEligible?(): Promise<void>;
  writeOnboarding?(version: 1, status: 'completed' | 'dismissed'): Promise<void>;
  adminAction(bookingId: string, revision: number, action: AdminAction, idempotencyKey: string): Promise<void>;
  saveCustomerNote?(id: string, expectedRevision: number, text: string, idempotencyKey: string): Promise<void>;
  cancellationQuote?(bookingId: string): Promise<CustomerCancellationQuote>;
  cancelBooking?(id: string, revision: number, input: { quoteId: string; confirmed: true; reason?: string }, key: string): Promise<void>;
  requestDateChange?(id: string, revision: number, input: { requestedStart: string; note?: string }, key: string): Promise<void>;
  accountSettings?(): Promise<AccountSettings>;
  updateAccountPreferences?(expectedRevision: number, emailNotifications: boolean, key: string): Promise<void>;
  deleteAccount?(expectedRevision: number, confirmed: true, key: string): Promise<AccountDeletionResult>;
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
