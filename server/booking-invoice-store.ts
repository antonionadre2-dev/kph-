import type { Firestore } from 'firebase-admin/firestore';
import { createHash } from 'node:crypto';
import type { StoredBookingInvoice, BookingInvoiceHead } from './booking-invoices.ts';

export type BookingInvoiceMode = 'live' | 'test';
export const BOOKING_INVOICE_COLLECTIONS = {
  live: { invoices: 'kraken_invoices', heads: 'kraken_invoice_heads', counters: 'kraken_invoice_counters' },
  test: { invoices: 'kraken_test_invoices', heads: 'kraken_test_invoice_heads', counters: 'kraken_test_invoice_counters' },
} as const;
export interface BookingInvoiceTransaction {
  booking(id: string): Promise<any>;
  get<T>(mode: BookingInvoiceMode, kind: 'invoices' | 'heads' | 'counters', id: string): Promise<T | null>;
  create(mode: BookingInvoiceMode, kind: 'invoices' | 'heads' | 'counters', id: string, value: unknown): void;
  set(mode: BookingInvoiceMode, kind: 'invoices' | 'heads' | 'counters', id: string, value: unknown): void;
}
export interface BookingInvoiceStore {
  getBooking(id: string): Promise<any>;
  get(mode: BookingInvoiceMode, id: string): Promise<StoredBookingInvoice | null>;
  list(mode: BookingInvoiceMode, ownerUid?: string): Promise<StoredBookingInvoice[]>;
  listOwnedBookings(ownerUid: string): Promise<Array<{ bookingId: string }>>;
  listForBookings(mode: BookingInvoiceMode, bookingIds: string[]): Promise<StoredBookingInvoice[]>;
  transact<T>(work: (tx: BookingInvoiceTransaction) => Promise<T>): Promise<T>;
  listPending(limit?: number): Promise<Array<{ bookingId: string; revision: number }>>;
  markProcessed(bookingId: string, expectedRevision: number): Promise<boolean>;
  markDocumentReady(invoiceId: string, test: boolean, documentId: string, sourceHash: string): Promise<boolean>;
}
const clean = (value: unknown) => JSON.parse(JSON.stringify(value));

/** Existing Admin SDK/database only. No credential initialization or provider I/O. */
export function createFirestoreBookingInvoiceStore(db: Firestore): BookingInvoiceStore {
  const reference = (mode: BookingInvoiceMode, kind: 'invoices' | 'heads' | 'counters', id: string) => db.collection(BOOKING_INVOICE_COLLECTIONS[mode][kind]).doc(id);
  return {
    async getBooking(id) { return (await db.collection('kraken_bookings').doc(id).get()).data() || null; },
    async get(mode, id) { return (await reference(mode, 'invoices', id).get()).data() as StoredBookingInvoice || null; },
    async list(mode, ownerUid) {
      const collection = db.collection(BOOKING_INVOICE_COLLECTIONS[mode].invoices);
      const query = ownerUid === undefined ? collection : collection.where('ownerUid', '==', ownerUid);
      const rows = (await query.limit(501).get()).docs;
      if (rows.length > 500) throw Object.assign(new Error('INVOICE_DATASET_LIMIT_REACHED'), { code: 'INVOICE_DATASET_LIMIT_REACHED', status: 503 });
      return rows.map(row => row.data() as StoredBookingInvoice);
    },
    async listOwnedBookings(ownerUid) {
      const rows = (await db.collection('kraken_bookings').where('ownerUid', '==', ownerUid).limit(501).get()).docs;
      if (rows.length > 500) throw Object.assign(new Error('INVOICE_DATASET_LIMIT_REACHED'), { code: 'INVOICE_DATASET_LIMIT_REACHED', status: 503 });
      return rows.map(row => ({ bookingId: row.id }));
    },
    async listForBookings(mode, bookingIds) {
      if (bookingIds.length > 500 || bookingIds.some(id => !/^[A-Za-z0-9_-]{1,128}$/.test(id))) throw new Error('INVALID_INVOICE_BOOKING_SCOPE');
      const unique = [...new Set(bookingIds)], groups: string[][] = [];
      for (let index = 0; index < unique.length; index += 30) groups.push(unique.slice(index, index + 30));
      const snapshots = await Promise.all(groups.map(ids => db.collection(BOOKING_INVOICE_COLLECTIONS[mode].invoices).where('invoice.bookingId', 'in', ids).limit(501).get()));
      const rows = snapshots.flatMap(result => result.docs);
      if (rows.length > 500) throw Object.assign(new Error('INVOICE_DATASET_LIMIT_REACHED'), { code: 'INVOICE_DATASET_LIMIT_REACHED', status: 503 });
      return rows.map(row => row.data() as StoredBookingInvoice);
    },
    transact(work) {
      return db.runTransaction(async native => {
        const writes: Array<{ ref: ReturnType<typeof reference>; value: unknown; create: boolean }> = [];
        const result = await work({
          booking: async id => (await native.get(db.collection('kraken_bookings').doc(id))).data() || null,
          get: async <T>(mode: BookingInvoiceMode, kind: 'invoices' | 'heads' | 'counters', id: string) => (await native.get(reference(mode, kind, id))).data() as T || null,
          create: (mode, kind, id, value) => { writes.push({ ref: reference(mode, kind, id), value: clean(value), create: true }); },
          set: (mode, kind, id, value) => { writes.push({ ref: reference(mode, kind, id), value: clean(value), create: false }); },
        });
        for (const write of writes) if (write.create) native.create(write.ref, write.value); else native.set(write.ref, write.value);
        return result;
      });
    },
    async listPending(limit = 6) {
      const bound = Math.max(1, Math.min(20, Number.isSafeInteger(limit) ? limit : 6));
      const rows = (await db.collection('kraken_bookings').where('invoiceDocumentPending', '==', true).limit(bound).get()).docs;
      return rows.map(row => ({ bookingId: row.id, revision: row.data().revision })).filter(row => /^[A-Za-z0-9_-]{1,128}$/.test(row.bookingId) && Number.isSafeInteger(row.revision) && row.revision > 0);
    },
    async markProcessed(bookingId, expectedRevision) {
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(bookingId) || !Number.isSafeInteger(expectedRevision) || expectedRevision < 1) return false;
      return db.runTransaction(async tx => {
        const ref = db.collection('kraken_bookings').doc(bookingId), booking = (await tx.get(ref)).data();
        if (!booking || booking.revision !== expectedRevision || booking.invoiceDocumentPending !== true || !['live', 'test'].includes(booking.mode)) return false;
        const head = (await tx.get(reference(booking.mode, 'heads', bookingId))).data() as BookingInvoiceHead | undefined;
        if (!head || head.captureRevision !== expectedRevision || !head.invoiceId) return false;
        const invoice = (await tx.get(reference(booking.mode, 'invoices', head.invoiceId))).data() as StoredBookingInvoice | undefined;
        if (!invoice || invoice.invoice.bookingId !== bookingId || invoice.agreementHash !== head.agreementHash) return false;
        tx.update(ref, { invoiceDocumentPending: false });
        return true;
      });
    },
    async markDocumentReady(invoiceId, test, documentId, sourceHash) {
      if (typeof test !== 'boolean' || !(test ? /^TEST-R-\d{4}-\d{4,}$/ : /^R-\d{4}-\d{4,}$/).test(invoiceId)
        || !/^[a-f0-9]{64}$/.test(documentId) || !/^[a-f0-9]{64}$/.test(sourceHash)) return false;
      const mode = test ? 'test' : 'live';
      return db.runTransaction(async tx => {
        const ref = reference(mode, 'invoices', invoiceId), invoice = (await tx.get(ref)).data() as StoredBookingInvoice | undefined;
        const archived = (await tx.get(db.collection(test ? 'kraken_test_invoice_documents' : 'kraken_invoice_documents').doc(documentId))).data();
        if (!invoice || !archived || invoice.mode !== mode || invoice.invoice.test !== test || archived.invoiceId !== invoiceId
          || archived.id !== documentId || archived.documentId !== documentId || archived.kind !== 'invoice' || archived.test !== test
          || archived.locale !== invoice.invoice.locale || archived.sourceHash !== sourceHash || !/^[a-f0-9]{64}$/.test(archived.sha256)
          || !Number.isSafeInteger(archived.size) || archived.size < 1 || archived.size > 768 * 1024
          || !(Buffer.isBuffer(archived.bytes) || archived.bytes instanceof Uint8Array)) return false;
        const bytes = Buffer.from(archived.bytes);
        if (bytes.length !== archived.size || bytes.subarray(0, 5).toString() !== '%PDF-' || !bytes.subarray(-1024).toString('latin1').includes('%%EOF')
          || createHash('sha256').update(bytes).digest('hex') !== archived.sha256) return false;
        tx.update(ref, { originalDocumentReady: true });
        return true;
      });
    },
  };
}
