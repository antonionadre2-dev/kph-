import type { Firestore } from 'firebase-admin/firestore';
import type { AvailabilityDayRecord, AvailabilityRepository } from './availability-admin.ts';
import { isTestBookingRecord } from './booking-classification.ts';
import { DashboardError } from './dashboard-domain.ts';
import { AVAILABILITY_DAY_COLLECTION } from './booking-capacity.ts';

const asDay = (data: Partial<AvailabilityDayRecord> | undefined): AvailabilityDayRecord => ({
  blocked: data?.blocked === true,
  slots: Array.isArray(data?.slots) ? data.slots : [],
});

export function createAvailabilityStore(db: Firestore, mode: 'live' | 'test'): AvailabilityRepository {
  const days = db.collection(AVAILABILITY_DAY_COLLECTION);
  const ref = (date: string) => days.doc(mode + '_' + date);
  const agenda = (from: string, to: string) => db.collection('kraken_bookings')
    .where('scheduling.date', '>=', from).where('scheduling.date', '<=', to)
    .select('reference', 'status', 'scheduling.date', 'scheduling.status', 'confirmedAt', 'mode', 'isTest', 'capacityRelease.state',
      'dashboard.isTest', 'customer.name', 'customer.email',
      'intakeSnapshot.customer.name', 'intakeSnapshot.customer.email')
    .limit(251);
  function confirmedRows(rows: FirebaseFirestore.QuerySnapshot) {
    if (rows.size > 250) throw new DashboardError('AVAILABILITY_BOOKINGS_UNAVAILABLE', 503);
    return rows.docs.flatMap(row => {
      const record = row.data();
      if (mode === 'test' ? record.mode !== 'test' : isTestBookingRecord(record)) return [];
      if (!['confirmed', 'in_progress', 'completed'].includes(record.status) &&
        !(record.status === 'cancelled' && record.capacityRelease?.state === 'review') &&
        !(record.status === 'date_proposed' && record.confirmedAt && record.scheduling?.status === 'confirmed')) return [];
      const date = record.scheduling?.date;
      if (typeof date !== 'string') return [];
      const reference = typeof record.reference === 'string' && /^[A-Z0-9-]{3,80}$/i.test(record.reference)
        ? record.reference : row.id;
      return [{ date, reference, bookingId: row.id }];
    });
  }
  return {
    async days(dates) {
      if (!dates.length) return new Map();
      const rows = await db.getAll(...dates.map(ref));
      return new Map(rows.map((row, index) => [dates[index], asDay(row.data())]));
    },
    async confirmed(from, to) {
      return confirmedRows(await agenda(from, to).get());
    },
    async update(date, actorUid, change, requireNoConfirmed) {
      // An operator has one schedule. All zones contend on the same day row,
      // so parallel capacity edits cannot each succeed against a stale version.
      const row = ref(date);
      await db.runTransaction(async transaction => {
        const current = asDay((await transaction.get(row)).data());
        const next = change(current);
        if (current === next) return;
        if (requireNoConfirmed && confirmedRows(await transaction.get(agenda(date, date))).length) {
          throw new DashboardError('AVAILABILITY_BOOKING_CONFLICT', 409);
        }
        transaction.set(row, { ...next, date, mode, updatedBy: actorUid, updatedAt: Date.now() });
      });
    },
  };
}
