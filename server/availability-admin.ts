import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  addCalendarDays, createNightShift, getDayWindow, interJobBufferMinutes,
  isCalendarDate, zurichDateTime,
  type DayWindow, type Zone,
} from '../src/availability/rules.ts';
import { DashboardError, only, text } from './dashboard-domain.ts';
import { END_OF_TENANCY_TIERS } from '../src/booking/pricing.ts';
import {
  earliestHandoverStart, fitsHandover, HANDOVER_HORIZON_DAYS, HANDOVER_LEAD_HOURS,
  zurichDateAndTime,
} from '../src/booking/handover.ts';

export type AvailabilitySlot = {
  id: string;
  zone: Zone;
  startsAt: string;
  endsAt: string;
  postalCodes: string[];
  scope: string;
  closed: boolean;
  moveoutTierRooms?: number;
};
export type AvailabilityDayRecord = { blocked: boolean; slots: AvailabilitySlot[] };
export type ConfirmedAppointment = { date: string; reference: string; bookingId?: string };
export interface AvailabilityRepository {
  days(dates: string[]): Promise<Map<string, AvailabilityDayRecord>>;
  confirmed(from: string, to: string): Promise<ConfirmedAppointment[]>;
  update(date: string, actorUid: string,
    change: (current: AvailabilityDayRecord) => AvailabilityDayRecord,
    requireNoConfirmed?: boolean): Promise<void>;
}
interface ShiftCalendar {
  listShiftDates(from: string, to: string): Promise<string[]>;
  ensureShift(date: string): Promise<'created' | 'existing'>;
}

const monthPattern = /^(?:20\d{2})-(?:0[1-9]|1[0-2])$/;
const instant = (value: string) => Date.parse(value);
const emptyDay = (): AvailabilityDayRecord => ({ blocked: false, slots: [] });
const invalid = (code: string, status = 400): never => { throw new DashboardError(code, status); };

function asDate(value: unknown): string {
  if (typeof value !== 'string' || !isCalendarDate(value)) return invalid('AVAILABILITY_INVALID_DATE');
  return value;
}
function asZone(value: unknown): Zone {
  if (value !== 'SH' && value !== 'WI' && value !== 'ZH') return invalid('AVAILABILITY_INVALID_ZONE');
  return value;
}
function asBoolean(value: unknown): boolean {
  if (typeof value !== 'boolean') return invalid('INVALID_INPUT');
  return value;
}
function timeOn(date: string, value: unknown): string {
  if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    return invalid('AVAILABILITY_INVALID_TIME');
  }
  try { return zurichDateTime(date, value); }
  catch { return invalid('AVAILABILITY_INVALID_TIME'); }
}
function monthDates(month: unknown) {
  if (typeof month !== 'string' || !monthPattern.test(month)) return invalid('AVAILABILITY_INVALID_MONTH');
  const first = month + '-01';
  const dates = [];
  for (let date = first; date.startsWith(month); date = addCalendarDays(date, 1)) dates.push(date);
  return dates;
}
function postalCodes(value: unknown): string[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 40 ||
    value.some(code => typeof code !== 'string' || !/^[1-9]\d{3}$/.test(code))) {
    return invalid('AVAILABILITY_INVALID_POSTAL_CODES');
  }
  return [...new Set(value)].sort();
}
function within(slot: AvailabilitySlot, day: DayWindow): boolean {
  return !!day.startsAt && !!day.endsAt &&
    instant(slot.startsAt) < instant(slot.endsAt) &&
    instant(slot.startsAt) >= instant(day.startsAt) &&
    instant(slot.endsAt) <= instant(day.endsAt);
}
const HOUR = 3_600_000;
function moveoutFitsWorkWindow(slot: AvailabilitySlot, day: DayWindow) {
  const hours = (instant(slot.endsAt) - instant(slot.startsAt)) / HOUR;
  return day.dayType !== 'postNight' && hours >= 4 && hours <= (day.dayType === 'freeDayWithShift' ? 6 : 8);
}
export type HandoverSlotQuery = {
  at: string; postalCode: string; rooms: number; areaM2: number; bathrooms: number; extras: boolean;
};
function separated(first: AvailabilitySlot, second: AvailabilitySlot): boolean {
  const buffer = interJobBufferMinutes(first.zone, second.zone) * 60_000;
  return instant(first.endsAt) + buffer <= instant(second.startsAt) ||
    instant(second.endsAt) + buffer <= instant(first.startsAt);
}
function providerError(cause: unknown): never {
  const code = (cause as { code?: unknown })?.code;
  switch (code) {
    case 'AVAILABILITY_SHIFT_IMPORT_INVALID': return invalid(code);
    case 'AVAILABILITY_GOOGLE_EVENT_CONFLICT': return invalid(code, 409);
    case 'AVAILABILITY_GOOGLE_CONFIG_INVALID':
    case 'AVAILABILITY_GOOGLE_INVALID_EVENT':
    case 'AVAILABILITY_GOOGLE_UNAVAILABLE': return invalid(code, 503);
    default: return invalid('AVAILABILITY_GOOGLE_UNAVAILABLE', 503);
  }
}

/** Capacity controls only. Customer appointments are never written by this service. */
export function createAvailabilityAdmin({
  calendar, repository, secret, mode, clock = Date.now,
}: {
  calendar?: ShiftCalendar; repository: AvailabilityRepository; secret?: string;
  mode: 'live' | 'test'; clock?: () => number;
}) {
  if (calendar && (!secret || secret.length < 32)) throw new Error('AVAILABILITY_INVALID_SECRET');

  async function shifts(from: string, to: string): Promise<Set<string>> {
    if (!calendar) return new Set();
    try {
      // Up to four prior nights can change the rest rule on the first day shown.
      return new Set(await calendar.listShiftDates(addCalendarDays(from, -4), to));
    } catch (cause) { return providerError(cause); }
  }
  async function checkedImport(month: unknown, input: unknown) {
    monthDates(month);
    if (typeof input !== 'string' || input.length > 2500) return invalid('AVAILABILITY_SHIFT_IMPORT_INVALID');
    try {
      const { parseShiftDates } = await import('./availability-google.ts');
      return [...new Set(parseShiftDates(month as string, input))].sort();
    }
    catch (cause) { return providerError(cause); }
  }
  async function conflictsFor(dates: string[], baseline?: Set<string>) {
    const from = dates[0], to = addCalendarDays(dates[dates.length - 1], 4);
    const [current, bookings] = await Promise.all([baseline ?? shifts(from, to), repository.confirmed(from, to)]);
    const projected = new Set([...current, ...dates]);
    return bookings
      .filter(booking => {
        // The existing agenda often has only a start. Flag the confirmed job
        // for the owner whenever adding a shift changes that day's window.
        const before = getDayWindow(booking.date, 'SH', current);
        const after = getDayWindow(booking.date, 'SH', projected);
        return before.startsAt !== after.startsAt || before.endsAt !== after.endsAt ||
          before.dayType !== after.dayType;
      })
      .map(({ date, reference }) => ({ date, reference }))
      .sort((a, b) => a.date.localeCompare(b.date) || a.reference.localeCompare(b.reference));
  }
  function sign(actor: string, dates: string[], expires: number) {
    if (!secret) return invalid('AVAILABILITY_IMPORT_UNAVAILABLE', 409);
    return createHmac('sha256', secret)
      .update(JSON.stringify(['availability-import-v1', mode, actor, dates, expires]))
      .digest('base64url');
  }
  function approveImport(actor: string, dates: string[], token: unknown) {
    const match = typeof token === 'string' && /^(\d{13})\.([A-Za-z0-9_-]{43})$/.exec(token);
    if (!match) return invalid('AVAILABILITY_IMPORT_STALE', 409);
    const expires = Number(match[1]);
    if (expires <= clock() ||
      !timingSafeEqual(Buffer.from(match[2]), Buffer.from(sign(actor, dates, expires)))) {
      return invalid('AVAILABILITY_IMPORT_STALE', 409);
    }
  }
  async function safeWindow(date: string, zone: Zone, slot: AvailabilitySlot) {
    const [nightDates, confirmed] = await Promise.all([shifts(date, date), repository.confirmed(date, date)]);
    const window = getDayWindow(date, zone, nightDates);
    if (window.unavailableReason === 'rest_limit') return invalid('AVAILABILITY_REST_LIMIT', 409);
    if (!within(slot, window) || instant(slot.startsAt) <= clock()) return invalid('AVAILABILITY_OUTSIDE_WINDOW', 409);
    if (slot.moveoutTierRooms !== undefined && !moveoutFitsWorkWindow(slot, window)) {
      return invalid('AVAILABILITY_MOVEOUT_WINDOW', 409);
    }
    // No trustworthy end time exists for legacy confirmed bookings. Reserve
    // that whole day from new capacity until a reliable interval exists.
    if (confirmed.length) return invalid('AVAILABILITY_BOOKING_CONFLICT', 409);
  }
  function requireOpen(current: AvailabilityDayRecord, next: AvailabilitySlot) {
    if (current.blocked) return invalid('AVAILABILITY_DAY_BLOCKED', 409);
    if (current.slots.some(slot => slot.id !== next.id && !slot.closed && !separated(slot, next))) {
      return invalid('AVAILABILITY_SLOT_CONFLICT', 409);
    }
  }

  return {
    async handoverSlots(query: HandoverSlotQuery, exceptBookingId?: string) {
      const now = clock(), earliest = Math.max(earliestHandoverStart(query.at), now + (exceptBookingId ? 0 : HANDOVER_LEAD_HOURS * HOUR));
      if (instant(query.at) <= earliest || instant(query.at) > now + HANDOVER_HORIZON_DAYS * 24 * HOUR) {
        return { slots: [], reason: 'no_work_window' as const };
      }
      const from = zurichDateAndTime(earliest).date, to = zurichDateAndTime(query.at).date;
      const dates = [];
      for (let date = from; date <= to; date = addCalendarDays(date, 1)) dates.push(date);
      const [nightDates, saved, confirmed] = await Promise.all([
        shifts(from, to), repository.days(dates), repository.confirmed(from, to),
      ]);
      const busyDates = new Set(confirmed.filter(row => row.bookingId !== exceptBookingId || !exceptBookingId).map(row => row.date));
      const candidates = [];
      let hasWorkWindow = false;
      for (const date of dates) {
        const day = saved.get(date);
        if (day?.blocked || busyDates.has(date)) continue;
        // Only the owner's published slots can be offered for this address.
        for (const slot of day?.slots ?? []) {
          if (slot.closed || !slot.postalCodes.includes(query.postalCode)) continue;
          const window = getDayWindow(date, slot.zone, nightDates);
          if (!within(slot, window)) continue;
          if (Math.max(instant(slot.startsAt), earliest) >= Math.min(instant(slot.endsAt), instant(query.at))) continue;
          hasWorkWindow = true;
          const tier = END_OF_TENANCY_TIERS.find(row => row.rooms === slot.moveoutTierRooms);
          if (!tier || query.extras || query.bathrooms !== 1 || query.rooms > tier.rooms ||
              query.areaM2 > tier.maxAreaM2 || !moveoutFitsWorkWindow(slot, window) ||
              instant(slot.startsAt) < earliest || instant(slot.startsAt) <= now || !fitsHandover(slot.startsAt, slot.endsAt, query.at)) continue;
          candidates.push({ slotId: slot.id, ...zurichDateAndTime(slot.startsAt), startsAt: slot.startsAt, endsAt: slot.endsAt });
        }
      }
      candidates.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
      return { slots: candidates, reason: candidates.length ? null : hasWorkWindow ? 'service_does_not_fit' as const : 'no_work_window' as const };
    },
    async read(query: Record<string, unknown>) {
      only(query, ['month', 'zone']);
      const dates = monthDates(query.month), zone = asZone(query.zone);
      const [nightDates, saved, confirmed] = await Promise.all([
        shifts(dates[0], dates[dates.length - 1]), repository.days(dates),
        repository.confirmed(dates[0], dates[dates.length - 1]),
      ]);
      const busyDates = new Set(confirmed.map(row => row.date));
      return { month: query.month, zone, source: calendar ? 'google' as const : 'manual' as const, days: dates.map(date => {
        const day = saved.get(date) ?? emptyDay();
        return {
          ...getDayWindow(date, zone, nightDates), blocked: day.blocked,
          booked: busyDates.has(date),
          slots: day.slots.filter(slot => slot.zone === zone).map(slot => ({
            ...slot,
            usable: !slot.closed && !day.blocked && !busyDates.has(date) &&
              instant(slot.startsAt) > clock() && within(slot, getDayWindow(date, slot.zone, nightDates)) &&
              (slot.moveoutTierRooms === undefined || moveoutFitsWorkWindow(slot, getDayWindow(date, slot.zone, nightDates))),
          })),
        };
      }) };
    },

    async write(actorUid: string, input: Record<string, unknown>) {
      switch (input?.action) {
        case 'publish': {
          only(input, ['action', 'date', 'zone', 'start', 'end', 'postalCodes', 'scope', 'moveoutTierRooms']);
          const date = asDate(input.date), zone = asZone(input.zone);
          const moveoutTierRooms = input.moveoutTierRooms;
          if (moveoutTierRooms !== undefined && !END_OF_TENANCY_TIERS.some(row => row.rooms === moveoutTierRooms)) {
            return invalid('AVAILABILITY_INVALID_MOVEOUT_TIER');
          }
          const slot: AvailabilitySlot = {
            id: randomUUID(), zone, startsAt: timeOn(date, input.start), endsAt: timeOn(date, input.end),
            postalCodes: postalCodes(input.postalCodes), scope: text(input.scope, 240, 1), closed: false,
            ...(typeof moveoutTierRooms === 'number' ? { moveoutTierRooms } : {}),
          };
          await safeWindow(date, zone, slot);
          await repository.update(date, actorUid, current => {
            const duplicate = current.slots.find(row => !row.closed && row.zone === slot.zone &&
              row.startsAt === slot.startsAt && row.endsAt === slot.endsAt &&
              row.scope === slot.scope && row.moveoutTierRooms === slot.moveoutTierRooms &&
              row.postalCodes.join() === slot.postalCodes.join());
            if (duplicate && !current.blocked) return current;
            requireOpen(current, slot);
            if (current.slots.length >= 32) return invalid('AVAILABILITY_SLOT_LIMIT', 409);
            return { ...current, slots: [...current.slots, slot] };
          }, true);
          break;
        }
        case 'set_slot_closed': {
          only(input, ['action', 'date', 'id', 'closed']);
          const date = asDate(input.date), closed = asBoolean(input.closed);
          const match = (current: AvailabilityDayRecord) => {
            const slot = current.slots.find(item => item.id === input.id);
            return slot ?? invalid('AVAILABILITY_SLOT_NOT_FOUND', 404);
          };
          if (!closed) {
            const slot = match((await repository.days([date])).get(date) ?? emptyDay());
            await safeWindow(date, slot.zone, slot);
          }
          await repository.update(date, actorUid, current => {
            const slot = match(current);
            if (!closed) requireOpen(current, slot);
            if (slot.closed === closed) return current;
            return { ...current, slots: current.slots.map(item => item.id === slot.id ? { ...item, closed } : item) };
          }, !closed);
          break;
        }
        case 'set_day_blocked': {
          only(input, ['action', 'date', 'blocked']);
          const date = asDate(input.date), blocked = asBoolean(input.blocked);
          if (!calendar) {
            await repository.update(date, actorUid, current =>
              current.blocked === blocked ? current : { ...current, blocked });
            break;
          }
          const slots = blocked ? null : (await repository.days([date])).get(date)?.slots ?? [];
          if (slots) {
            // Reopening a whole day cannot implicitly reopen obsolete capacity.
            for (const slot of slots.filter(row => !row.closed)) await safeWindow(date, slot.zone, slot);
          }
          await repository.update(date, actorUid, current => {
            if (slots && JSON.stringify(slots) !== JSON.stringify(current.slots)) {
              return invalid('AVAILABILITY_DAY_CHANGED', 409);
            }
            return current.blocked === blocked ? current : { ...current, blocked };
          }, Boolean(slots?.some(slot => !slot.closed)));
          break;
        }
        case 'preview_import': {
          if (!calendar) return invalid('AVAILABILITY_IMPORT_UNAVAILABLE', 409);
          only(input, ['action', 'month', 'text']);
          const dates = await checkedImport(input.month, input.text);
          if (!dates.length) return invalid('AVAILABILITY_SHIFT_IMPORT_INVALID');
          const expires = clock() + 15 * 60_000;
          return {
            shifts: dates.map(createNightShift), conflicts: await conflictsFor(dates),
            confirmation: expires + '.' + sign(actorUid, dates, expires),
          };
        }
        case 'confirm_import': {
          if (!calendar) return invalid('AVAILABILITY_IMPORT_UNAVAILABLE', 409);
          only(input, ['action', 'month', 'text', 'confirmation']);
          const dates = await checkedImport(input.month, input.text);
          if (!dates.length) return invalid('AVAILABILITY_SHIFT_IMPORT_INVALID');
          approveImport(actorUid, dates, input.confirmation);
          const baseline = await shifts(dates[0], addCalendarDays(dates[dates.length - 1], 4));
          const before = await conflictsFor(dates, baseline);
          let created = 0, existing = 0;
          try {
            // Limit concurrent Google writes. Stable event IDs make a retry
            // safe after a partial provider failure.
            for (let index = 0; index < dates.length; index += 3) {
              const results = await Promise.all(dates.slice(index, index + 3).map(date => calendar.ensureShift(date)));
              for (const result of results) result === 'created' ? created++ : existing++;
            }
          } catch (cause) { return providerError(cause); }
          const after = await conflictsFor(dates, baseline);
          const conflicts = [...new Map([...before, ...after].map(row => [row.date + ':' + row.reference, row])).values()];
          return { created, existing, conflicts };
        }
        default: return invalid('INVALID_ACTION');
      }
      return { ok: true as const };
    },
  };
}

export type AvailabilityAdmin = ReturnType<typeof createAvailabilityAdmin>;
