import { isCalendarDate, WORK_TIME_ZONE, zurichDateTime } from '../availability/rules.ts';
import { CURRENT_APPOINTMENT_POLICY } from './appointmentPolicy.ts';

export const HANDOVER_LIMIT_HOURS = CURRENT_APPOINTMENT_POLICY.handoverHours;
export const HANDOVER_LEAD_HOURS = 48;
export const HANDOVER_HORIZON_DAYS = 60;
const hour = 3_600_000;
export type HandoverPlan = { at: string | null; mode: 'selected' | 'flexible'; endsAt?: string; slotId?: string };
const local = new Intl.DateTimeFormat('sv-SE', {
  timeZone: WORK_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function zurichDateAndTime(instant: number | string) {
  const parts = local.formatToParts(new Date(instant));
  const at = (type: string) => parts.find(part => part.type === type)?.value;
  return { date: `${at('year')}-${at('month')}-${at('day')}`, time: `${at('hour')}:${at('minute')}` };
}

export function handoverInstant(date: unknown, time: unknown): string {
  if (!isCalendarDate(date) || typeof time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    throw new RangeError('INVALID_HANDOVER');
  }
  try { return zurichDateTime(date, time); }
  catch { throw new RangeError('INVALID_HANDOVER'); }
}

export function fitsHandover(startsAt: string, endsAt: string, handoverAt: string): boolean {
  const start = Date.parse(startsAt), end = Date.parse(endsAt), handover = Date.parse(handoverAt);
  return start < end && end >= handover - HANDOVER_LIMIT_HOURS * hour && end <= handover;
}

export function earliestHandoverStart(handoverAt: string) {
  return Date.parse(handoverAt) - HANDOVER_LIMIT_HOURS * hour;
}

export function handoverRequest(value: unknown, now: number): HandoverPlan {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new RangeError('INVALID_HANDOVER');
  const row = value as Record<string, unknown>;
  if (row.unknown === true && row.flexible === true && Object.keys(row).length === 2) {
    return { at: null, mode: 'flexible' };
  }
  if (Object.keys(row).some(key => !['date', 'time', 'flexible'].includes(key)) ||
      (row.flexible !== undefined && row.flexible !== true)) throw new RangeError('INVALID_HANDOVER');
  const at = handoverInstant(row.date, row.time);
  if (Date.parse(at) <= now || Date.parse(at) > now + 366 * 24 * hour) throw new RangeError('INVALID_HANDOVER');
  return { at, mode: row.flexible === true ? 'flexible' : 'selected' };
}
