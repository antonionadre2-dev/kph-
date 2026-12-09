import assert from 'node:assert/strict';
import test from 'node:test';
import { createAvailabilityAdmin, type AvailabilityDayRecord, type AvailabilityRepository } from '../server/availability-admin.ts';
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
