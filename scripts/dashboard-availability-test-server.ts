/** Explicit-start, loopback-only manual availability review. */
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createPhase5ReviewServer} from './dashboard-phase5-test-server.ts';
import {createPhase5ReviewRuntime, PHASE5_REVIEW_CLOCK} from '../tests/helpers/dashboard-phase5-review-runtime.ts';
import {createAvailabilityAdmin} from '../server/availability-admin.ts';
import {createAvailabilityStore} from '../server/availability-store.ts';
import {AVAILABILITY_DAY_COLLECTION} from '../server/booking-capacity.ts';
import {addCalendarDays, WORK_TIME_ZONE, zurichDateTime} from '../src/availability/rules.ts';

const clone = <T>(value: T): T => structuredClone(value);
const baseDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: WORK_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date(PHASE5_REVIEW_CLOCK));
const relativeDate = (days: number) => addCalendarDays(baseDate, days);

export async function createAvailabilityReviewRuntime(origin: string) {
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) throw new Error('LOOPBACK_REVIEW_ONLY');
  const base = await createPhase5ReviewRuntime(origin, {availabilityEnabled: true});
  const dayPrefix = AVAILABILITY_DAY_COLLECTION + '/test_';
  const seedSlot = (date: string, zone: 'SH' | 'WI' | 'ZH', start: string, end: string, label: string, blocked = false) => {
    base.memory.values.set(dayPrefix + date, {date, mode: 'test', blocked, slots: [{
      id: 'availability-review-' + date, zone, startsAt: zurichDateTime(date, start),
      endsAt: zurichDateTime(date, end), postalCodes: zone === 'SH' ? ['8200','8203'] : ['8001'],
      scope: label, closed: false,
      ...(blocked ? {moveoutTierRooms: 3.5} : {}),
    }]});
  };
  seedSlot(relativeDate(4), 'SH', '09:00', '12:00', 'TEST · Franja de mañana');
  seedSlot(relativeDate(6), 'ZH', '14:00', '16:00', 'TEST · Ventana de Zúrich');
  seedSlot(relativeDate(12), 'ZH', '09:00', '15:00', 'TEST · Franja de Zúrich en fecha bloqueada', true);

  // This synthetic booking stays visible when the same date is blocked.
  const original = [...base.memory.values.entries()].find(([key, row]) => key.startsWith('kraken_bookings/')
    && row.status === 'confirmed' && row.confirmedAt && row.ownerUid === 'phase4-anna-main');
  if (!original) throw new Error('LOCAL_CONFIRMED_FIXTURE_REQUIRED');
  const record = clone(original[1]), date = relativeDate(15), id = 'availability-review-confirmed';
  record.bookingId = id; record.reference = 'K-TEST-AVAILABILITY'; record.mode = 'test'; record.isTest = true;
  record.status = 'confirmed'; record.scheduling = {status: 'confirmed', date, time: '10:00', timeZone: WORK_TIME_ZONE};
  record.dashboard = {...record.dashboard, requestedStart: zurichDateTime(date, '10:00'), isTest: true};
  record.payment = {...record.payment, checkoutAvailableUntil: zurichDateTime(date, '10:00')};
  base.memory.values.set('kraken_bookings/' + id, record);

  const repository = createAvailabilityStore(base.memory.db, 'test');
  const availability = createAvailabilityAdmin({repository, mode: 'test', clock: () => PHASE5_REVIEW_CLOCK});
  return {...base, runtime: {...base.runtime, availability}, state: () => ({...base.state(),
    availability: {testOnly: true, source: 'manual', month: baseDate.slice(0,7),
      days: [...base.memory.values].filter(([key]) => key.startsWith(dayPrefix)).map(([, day]) => clone(day)),
      confirmedBooking: {date, reference: record.reference}, externalProviders: 0},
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
