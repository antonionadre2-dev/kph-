import { createBookingService, BOOKING_TERMS_VERSION } from '../../server/booking.ts';
import { calculatePrice, defaultSelection, PRICING_VERSION, type BookingSelection } from '../../src/booking/pricing.ts';
import type { Locale } from '../../integrations/invoices-test/shared/invoice.js';

export interface ConfirmedTestBookingOptions {
  selection?: BookingSelection; locale?: Locale;
  billingPeriod?: { start: string; end: string; visits: number };
  approvedTotalCents?: number;
  now?: number;
  requestedDate?: string;
}

/** Local QA only. Exercises the real request/confirmation service with an in-memory
 * store, a fixed clock and no payment/email provider. Nothing is written remotely.
 * The returned record is a genuine guest booking; it does not invent Firebase users. */
export async function createConfirmedTestBookingFixture(options: ConfirmedTestBookingOptions = {}) {
  const records = new Map<string, any>(), outbox = new Map<string, any>();
  const clone = <T>(value: T): T => structuredClone(value);
  const mutate = async (id: string, work: (record: any) => any, jobs?: (record: any) => any) => {
    const value = work(clone(records.get(id))); records.set(id, clone(value));
    const made = jobs?.(value);
    for (const job of (Array.isArray(made) ? made : [made]).filter(Boolean)) if (!outbox.has(job.id)) outbox.set(job.id, clone(job));
    return clone(value);
  };
  const store: any = {
    get: async (id: string) => clone(records.get(id)), mutate,
    mutateWithMail: mutate,
    create: async (_key: string, _fingerprint: string, record: any, mail: any) => {
      records.set(record.bookingId, clone(record)); if (mail) outbox.set(mail.id, clone(mail)); return clone(record);
    },
  };
  const now = options.now ?? Date.parse('2026-11-29T10:00:00.000Z');
  const selection = options.selection || defaultSelection('endOfTenancy'), locale = options.locale || 'de';
  const service = createBookingService({ store, mode: 'test', origin: 'https://invoice-test.example.invalid',
    tokenSecret: 'local-fixture-only-not-a-production-credential-32', clock: () => now });
  const created = await service.create({ selection, pricingVersion: PRICING_VERSION, acceptedTotalCents: calculatePrice(selection).totalCents,
    termsAccepted: true, termsVersion: BOOKING_TERMS_VERSION, language: locale,
    customer: { name: 'TEST Musterkunde', email: 'invoice-qa@example.test', phone: '+41770000000', address: 'Testweg 1', postalCode: '8203', city: 'Schaffhausen' },
    requestedDate: options.requestedDate ?? '2026-12-10', requestedTime: '10:00', idempotencyKey: 'local_invoice_fixture_request_123' });
  const requested = clone(records.get(created.bookingId));
  if (options.approvedTotalCents !== undefined) await service.approveManualQuote(created.bookingId, {
    expectedRevision: requested.revision, operatorId: 'TEST-local-owner', totalCents: options.approvedTotalCents,
    scopeNotes: 'TEST explicitly approved service scope', scopeLanguage: locale,
  });
  await service.confirmAppointment(created.bookingId, { operatorId: 'TEST-local-owner', expectedRevision: records.get(created.bookingId).revision,
    ...(options.billingPeriod ? { billingPeriod: options.billingPeriod } : {}) });
  return { record: clone(records.get(created.bookingId)), requested, outbox: clone([...outbox.values()]) };
}
