import assert from 'node:assert/strict';
import test from 'node:test';
import { createAvailabilityAdmin, type AvailabilityDayRecord, type AvailabilityRepository } from '../server/availability-admin.ts';
import { createAvailabilityStore } from '../server/availability-store.ts';
import { customerTestDatabase } from './helpers/dashboard-customer-runtime.ts';
import { zurichDateTime } from '../src/availability/rules.ts';

const date = '2026-12-15';
const slot = { action: 'publish', date, zone: 'SH', start: '17:15', end: '20:15',
  postalCodes: ['8201', '8200', '8201'], scope: 'Reinigung' };

function fixture() {
  const rows = new Map<string, AvailabilityDayRecord>();
  const bookings: { date: string; reference: string }[] = [];
  const shifts = new Set(['2026-12-14', date]);
  let writes = 0, outage = false, serial = Promise.resolve();
  let onInsert = () => {};
  const repository: AvailabilityRepository = {
    days: async dates => new Map([...rows].filter(([day]) => dates.includes(day))),
    confirmed: async (from, to) => bookings.filter(row => from <= row.date && row.date <= to),
    update(day, _actor, change) {
      const next = serial.then(() => { rows.set(day, change(rows.get(day) ?? { blocked: false, slots: [] })); });
      serial = next.catch(() => {});
      return next;
    },
  };
  const service = createAvailabilityAdmin({
    repository, mode: 'test', secret: 'x'.repeat(40),
    clock: () => Date.parse('2026-12-09T09:00:00Z'),
    calendar: {
      async listShiftDates(from, to) {
        if (outage) throw new Error('provider temporarily unavailable');
        return [...shifts].filter(day => from <= day && day <= to);
      },
      async ensureShift(day) {
        if (shifts.has(day)) return 'existing';
        shifts.add(day);
        writes++;
        onInsert();
        return 'created';
      },
    },
  });
  return {
    service, rows, bookings, shifts, writes: () => writes, outage: () => { outage = true; },
    onInsert: (callback: () => void) => { onInsert = callback; },
    write: (input: Record<string, unknown>) => service.write('owner', input),
  };
}

test('publication enforces the Schaffhausen cut-off and rejects night-time capacity', async () => {
  const f = fixture();
  await assert.rejects(f.write({ ...slot, start: '23:00', end: '23:45' }),
    { code: 'AVAILABILITY_OUTSIDE_WINDOW', status: 409 });
  await assert.rejects(f.write({ ...slot, end: '20:16' }), { code: 'AVAILABILITY_OUTSIDE_WINDOW' });
  assert.equal(f.rows.size, 0);
  await f.write(slot);
  const { days } = await f.service.read({ month: '2026-12', zone: 'SH' });
  const day = days.find(row => row.date === date)!;
  assert.equal(day.dayType, 'postNight');
  assert.equal(day.endsAt, zurichDateTime(date, '20:15'));
  assert.equal(day.slots[0].usable, true);
  assert.deepEqual(day.slots[0].postalCodes, ['8200', '8201']);
});

test('overlapping capacity across zones conflicts and a retry preserves one slot', async () => {
  const f = fixture();
  const other = { ...slot, zone: 'WI', start: '18:00', end: '20:30' };
  const results = await Promise.allSettled([f.write(slot), f.write(other)]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  const rejected = results.find(result => result.status === 'rejected') as PromiseRejectedResult;
  assert.equal(rejected.reason.code, 'AVAILABILITY_SLOT_CONFLICT');
  await f.write(results[0].status === 'fulfilled' ? slot : other);
  assert.equal(f.rows.get(date)!.slots.length, 1);
});

test('changed shifts invalidate saved capacity and prevent reopening', async () => {
  const f = fixture();
  await f.write(slot);
  await f.write({ action: 'set_day_blocked', date, blocked: true });
  for (const day of ['2026-12-11', '2026-12-12', '2026-12-13']) f.shifts.add(day);
  const result = await f.service.read({ month: '2026-12', zone: 'SH' });
  const day = result.days.find(row => row.date === date)!;
  assert.equal(day.unavailableReason, 'rest_limit');
  assert.equal(day.slots[0].usable, false);
  await assert.rejects(f.write({ action: 'set_day_blocked', date, blocked: false }), { code: 'AVAILABILITY_REST_LIMIT' });
  await f.write({ action: 'set_slot_closed', date, id: day.slots[0].id, closed: true });
  await f.write({ action: 'set_day_blocked', date, blocked: false });
  await assert.rejects(f.write({ action: 'set_slot_closed', date, id: day.slots[0].id, closed: false }),
    { code: 'AVAILABILITY_REST_LIMIT' });
});

test('outage blocks new availability but still allows closing capacity', async () => {
  const f = fixture();
  await f.write(slot);
  f.outage();
  await assert.rejects(f.service.read({ month: '2026-12', zone: 'SH' }), {
    code: 'AVAILABILITY_GOOGLE_UNAVAILABLE', status: 503,
  });
  await assert.rejects(f.write(slot), { code: 'AVAILABILITY_GOOGLE_UNAVAILABLE' });
  await f.write({ action: 'set_slot_closed', date, id: f.rows.get(date)!.slots[0].id, closed: true });
  assert.equal(f.rows.get(date)!.slots[0].closed, true);
});

test('approved import lists new conflicts, preserves confirmed bookings and remains idempotent', async () => {
  const f = fixture();
  const booking = { date: '2026-12-20', reference: 'K-TEST-20' };
  f.bookings.push(booking);
  const input = { month: '2026-12', text: '19.12.2026' };
  const preview = await f.write({ action: 'preview_import', ...input });
  assert.ok('confirmation' in preview);
  assert.deepEqual(preview.conflicts, [booking]);
  assert.equal(f.writes(), 0);
  const approved = { action: 'confirm_import', ...input, confirmation: preview.confirmation };
  await assert.rejects(f.service.write('other', approved), { code: 'AVAILABILITY_IMPORT_STALE' });
  await assert.rejects(f.write({ ...approved, text: '20.12.2026' }), { code: 'AVAILABILITY_IMPORT_STALE' });
  const late = { date: booking.date, reference: 'K-TEST-21' };
  f.onInsert(() => f.bookings.push(late));
  assert.deepEqual(await f.write(approved), { created: 1, existing: 0, conflicts: [booking, late] });
  assert.equal((await f.write(approved) as { created: number }).created, 0);
  assert.deepEqual(f.bookings, [booking, late]);
  assert.equal(f.writes(), 1);
});

test('Friday 10:00 handover offers only whole fitting slots from Tuesday at 10:00', async () => {
  const f = fixture();
  f.shifts.clear();
  const at = zurichDateTime('2026-12-18', '10:00');
  for (const [date, start, end] of [
    ['2026-12-14', '10:00', '16:00'],
    ['2026-12-15', '09:00', '15:00'],
    ['2026-12-16', '10:00', '16:00'],
    ['2026-12-18', '08:00', '12:00'],
  ]) await f.write({ ...slot, date, start, end, moveoutTierRooms: 3.5 });
  const query = { at, postalCode: '8200', rooms: 3.5, areaM2: 85, bathrooms: 1, extras: false };
  const result = await f.service.handoverSlots(query);
  assert.equal(result.reason, null);
  assert.deepEqual(result.slots.map(row => row.date + ' ' + row.time), ['2026-12-16 10:00']);
  const rejected = await f.service.handoverSlots({...query, extras: true});
  assert.equal(rejected.reason, 'service_does_not_fit');
  assert.deepEqual(rejected.slots, []);
  f.bookings.push({ date: '2026-12-16', reference: 'K-TEST-BUSY' });
  assert.deepEqual((await f.service.handoverSlots(query)).slots, []);
});

test('short evening shifts cannot be published as an 85 m² move-out slot', async () => {
  const f = fixture();
  f.shifts.add('2026-12-16');
  f.shifts.add('2026-12-17');
  for (const date of ['2026-12-15', '2026-12-16', '2026-12-17']) {
    await assert.rejects(f.write({ ...slot, date, moveoutTierRooms: 3.5 }),
      { code: 'AVAILABILITY_MOVEOUT_WINDOW' });
    await f.write({ ...slot, date });
  }
  assert.deepEqual(await f.service.handoverSlots({
    at: zurichDateTime('2026-12-18','10:00'), postalCode:'8200', rooms:3.5,
    areaM2:85, bathrooms:1, extras:false,
  }), {slots:[], reason:'service_does_not_fit'});
});

test('manual day blocks persist across zones and restore only explicitly published eligible slots', async () => {
  const { db, values } = customerTestDatabase();
  let now = Date.parse('2026-12-09T09:00:00Z');
  const makeService = () => createAvailabilityAdmin({ repository: createAvailabilityStore(db, 'test'), mode: 'test', clock: () => now });
  const manual = makeService();
  const date = '2026-12-16';
  const write = (input: Record<string, unknown>) => manual.write('owner', input);
  const blocked = (blocked: boolean) => write({ action: 'set_day_blocked', date, blocked });
  const query = {
    at: zurichDateTime('2026-12-18', '10:00'), postalCode: '8001',
    rooms: 3.5, areaM2: 85, bathrooms: 1, extras: false,
  };
  const readDay = async (zone: string) => {
    const result = await makeService().read({ month: '2026-12', zone });
    assert.equal(result.source, 'manual');
    return result.days.find(day => day.date === date)!;
  };

  await blocked(true);
  assert.equal((await readDay('ZH')).blocked, true);
  assert.equal((await readDay('SH')).blocked, true);
  await blocked(false);
  assert.deepEqual((await manual.handoverSlots(query)).slots, []);
  assert.equal((await readDay('ZH')).startsAt, zurichDateTime(date, '08:00'));
  await write({ ...slot, date, zone: 'ZH', start: '09:00', end: '15:00', postalCodes: ['8001'], moveoutTierRooms: 3.5 });
  await write({ ...slot, date, start: '16:00', end: '18:00' });
  const open = (await manual.handoverSlots(query)).slots;
  assert.equal(open.length, 1);
  const closed = (await readDay('SH')).slots[0];
  await write({ action: 'set_slot_closed', date, id: closed.id, closed: true });

  await blocked(true);
  assert.equal((await readDay('ZH')).slots[0].usable, false);
  assert.deepEqual((await manual.handoverSlots(query)).slots, []);
  await blocked(false);
  assert.deepEqual((await makeService().handoverSlots(query)).slots, open);
  assert.deepEqual((await readDay('SH')).slots[0], { ...closed, closed: true, usable: false });
  const live = createAvailabilityAdmin({ repository: createAvailabilityStore(db, 'live'), mode: 'live', clock: () => now });
  assert.deepEqual((await live.handoverSlots(query)).slots, []);

  const confirmed = { reference: 'K-TEST-EXISTING', mode: 'test', status: 'confirmed', scheduling: { date } };
  values.set('kraken_bookings/existing', confirmed);
  await blocked(true);
  await blocked(false);
  assert.equal((await readDay('ZH')).booked, true);
  assert.deepEqual((await manual.handoverSlots(query)).slots, []);
  assert.deepEqual(values.get('kraken_bookings/existing'), confirmed);
  now = Date.parse('2026-12-17T09:00:00Z');
  await blocked(true);
  await blocked(false);
  assert.equal((await readDay('ZH')).slots[0].usable, false);
  await assert.rejects(write({ action: 'preview_import', month: '2026-12', text: '14' }),
    { code: 'AVAILABILITY_IMPORT_UNAVAILABLE', status: 409 });
});
