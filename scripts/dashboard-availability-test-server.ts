/** Explicit-start, loopback-only Phase A visual fixture. No provider or credential is constructed. */
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createPhase5ReviewServer} from './dashboard-phase5-test-server.ts';
import {createPhase5ReviewRuntime, PHASE5_REVIEW_CLOCK} from '../tests/helpers/dashboard-phase5-review-runtime.ts';
import {createAvailabilityAdmin, type AvailabilityDayRecord, type AvailabilityRepository} from '../server/availability-admin.ts';
import {addCalendarDays, createNightShift, WORK_TIME_ZONE, zurichDateTime} from '../src/availability/rules.ts';
import {DashboardError} from '../server/dashboard-domain.ts';

const clone = <T>(value: T): T => structuredClone(value);
const baseDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: WORK_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date(PHASE5_REVIEW_CLOCK));
const relativeDate = (days: number) => addCalendarDays(baseDate, days);

export async function createAvailabilityReviewRuntime(origin: string) {
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) throw new Error('LOOPBACK_REVIEW_ONLY');
  const base = await createPhase5ReviewRuntime(origin);
  const shifts = new Set([7, 8, 9, 10].map(relativeDate));
  const days = new Map<string, AvailabilityDayRecord>();
  const counts = {calendarReads: 0, shiftsCreated: 0, shiftsReused: 0, capacityWrites: 0};
  const seedSlot = (date: string, zone: 'SH' | 'WI' | 'ZH', start: string, end: string, label: string) => {
    days.set(date, {blocked: false, slots: [{
      id: 'availability-review-' + date, zone, startsAt: zurichDateTime(date, start),
      endsAt: zurichDateTime(date, end), postalCodes: zone === 'SH' ? ['8200','8203'] : ['8001'],
      scope: label, closed: false,
    }]});
  };
  seedSlot(relativeDate(4), 'SH', '09:00', '12:00', 'TEST · Ventana de mañana, día libre');
  seedSlot(relativeDate(6), 'ZH', '14:00', '16:00', 'TEST · Ventana de Zúrich');
  seedSlot(relativeDate(8), 'SH', '17:00', '19:00', 'TEST · Ventana después de turno nocturno');
  days.set(relativeDate(12), {blocked: true, slots: []});

  // A real-shaped synthetic confirmed record is visible in both the existing
  // agenda and the import conflict list. Importing day +14 affects this job.
  const original = [...base.memory.values.entries()].find(([key, row]) => key.startsWith('kraken_bookings/')
    && row.status === 'confirmed' && row.confirmedAt && row.ownerUid === 'phase4-anna-main');
  if (!original) throw new Error('LOCAL_CONFIRMED_FIXTURE_REQUIRED');
  const record = clone(original[1]), date = relativeDate(15), id = 'availability-review-confirmed';
  record.bookingId = id; record.reference = 'K-TEST-AVAILABILITY'; record.mode = 'test'; record.isTest = true;
  record.status = 'confirmed'; record.scheduling = {status: 'confirmed', date, time: '10:00', timeZone: WORK_TIME_ZONE};
  record.dashboard = {...record.dashboard, requestedStart: zurichDateTime(date, '10:00'), isTest: true};
  record.payment = {...record.payment, checkoutAvailableUntil: zurichDateTime(date, '10:00')};
  base.memory.values.set('kraken_bookings/' + id, record);

  const confirmed = (from: string, to: string) => [...base.memory.values.entries()]
    .filter(([key, row]) => key.startsWith('kraken_bookings/') && row.mode === 'test'
      && (['confirmed','in_progress','completed'].includes(row.status)
        || row.status === 'date_proposed' && Boolean(row.confirmedAt))
      && typeof row.scheduling?.date === 'string' && row.scheduling.date >= from && row.scheduling.date <= to)
    .map(([, row]) => ({date: row.scheduling.date as string, reference: row.reference as string}));
  let queue = Promise.resolve();
  const repository: AvailabilityRepository = {
    async days(dates) { return new Map(dates.map(date => [date, clone(days.get(date) ?? {blocked: false, slots: []})])); },
    async confirmed(from, to) { return confirmed(from, to); },
    update(date, _actorUid, change, requireNoConfirmed = false) {
      const operation = queue.then(() => {
        if (requireNoConfirmed && confirmed(date, date).length) throw new DashboardError('AVAILABILITY_BOOKING_CONFLICT', 409);
        const current = clone(days.get(date) ?? {blocked: false, slots: []});
        const next = change(current);
        days.set(date, clone(next)); counts.capacityWrites++;
      });
      queue = operation.catch(() => {});
      return operation;
    },
  };
  const calendar = {
    async listShiftDates(from: string, to: string) {
      counts.calendarReads++;
      return [...shifts].filter(date => date >= from && date <= to).sort();
    },
    async ensureShift(date: string): Promise<'created' | 'existing'> {
      createNightShift(date);
      if (shifts.has(date)) { counts.shiftsReused++; return 'existing'; }
      shifts.add(date); counts.shiftsCreated++; return 'created';
    },
  };
  const availability = createAvailabilityAdmin({calendar, repository, mode: 'test',
    secret: 'availability-local-test-memory-signature-only-not-a-production-secret', clock: () => PHASE5_REVIEW_CLOCK});
  return {...base, runtime: {...base.runtime, availability}, state: () => ({...base.state(),
    availability: {testOnly: true, source: 'TEST memory only', month: baseDate.slice(0,7),
      shiftDates: [...shifts].sort(), days: [...days.entries()].map(([date, day]) => ({date, ...clone(day)})),
      confirmedConflict: {date, reference: record.reference, importNightDate: relativeDate(14)}, counts: {...counts},
      externalProviders: 0, googleWrites: 0, firestoreWrites: 0},
  })};
}

export function createAvailabilityReviewServer(port = 4431) {
  return createPhase5ReviewServer(port, {createRuntime: createAvailabilityReviewRuntime});
}

if (path.resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  if (!process.argv.includes('--start')) {
    console.log('Prepared only. Explicit start: node --import tsx scripts/dashboard-availability-test-server.ts --start --port 4431');
  } else {
    const index = process.argv.indexOf('--port'), port = index < 0 ? 4431 : Number(process.argv[index + 1]);
    const preview = await createAvailabilityReviewServer(port), server = await preview.listen();
    console.log(JSON.stringify({testOnly: true, externalProviders: 0,
      owner: preview.origin + '/es/admin?role=owner&lang=es&tab=agenda',
      customer: preview.origin + '/es/dashboard?role=customer&lang=es&tab=home',
      state: preview.origin + '/__phase5/state', clock: new Date(PHASE5_REVIEW_CLOCK).toISOString()}));
    const stop = () => {server.close(); void preview.close().then(() => process.exit(0));};
    process.once('SIGINT', stop); process.once('SIGTERM', stop);
  }
}
