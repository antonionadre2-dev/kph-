/** Pure work windows. Calendar adapters and booking persistence belong outside this module. */
export const WORK_TIME_ZONE = 'Europe/Zurich';

export type Zone = 'ZH' | 'WI' | 'SH';
export type NightShift = {date: string; startsAt: string; endsAt: string};
export type DayWindow = {
  date: string;
  dayType: 'postNight' | 'freeDayWithShift' | 'freeDay';
  startsAt: string | null;
  endsAt: string | null;
  unavailableReason?: 'rest_limit';
};

/** One immutable source for the agreed Phase A rules; these are not contact hours. */
export const AVAILABILITY_RULES = Object.freeze({
  timeZone: WORK_TIME_ZONE,
  shiftStart: '22:15',
  shiftEnd: '07:15',
  eveningWindow: Object.freeze({start: '17:00', end: '21:00'}),
  freeDayWindow: Object.freeze({start: '08:00', end: '18:00'}),
  preShiftBufferMin: Object.freeze({ZH: 60, WI: 90, SH: 120}),
  interJobBufferMin: Object.freeze({same: 30, 'SH-WI': 45, 'WI-ZH': 45, 'SH-ZH': 60}),
  maxConsecutiveNightsBeforeEveningBlock: 3,
} as const);

type WallClock = {year: number; month: number; day: number; hour: number; minute: number; second: number};
const zurichClock = new Intl.DateTimeFormat('en-CA-u-ca-gregory-nu-latn', {
  timeZone: WORK_TIME_ZONE, calendar: 'gregory', numberingSystem: 'latn',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  hourCycle: 'h23',
});

/** Date.UTC remaps years 0–99; setting the full year preserves the supplied calendar year. */
function utcCalendarInstant(year: number, month: number, day: number, hour = 0, minute = 0, second = 0): Date {
  const instant = new Date(0);
  instant.setUTCFullYear(year, month - 1, day);
  instant.setUTCHours(hour, minute, second, 0);
  return instant;
}

export function isCalendarDate(date: unknown): date is string {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const [year, month, day] = date.split('-').map(Number);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const instant = utcCalendarInstant(year, month, day);
  return instant.getUTCFullYear() === year && instant.getUTCMonth() + 1 === month && instant.getUTCDate() === day;
}

function requireCalendarDate(date: unknown): asserts date is string {
  if (!isCalendarDate(date)) throw new RangeError('INVALID_CALENDAR_DATE');
}

export function addCalendarDays(date: string, delta: number): string {
  requireCalendarDate(date);
  if (!Number.isSafeInteger(delta)) throw new RangeError('INVALID_DAY_OFFSET');
  const [year, month, day] = date.split('-').map(Number);
  const instant = utcCalendarInstant(year, month, day);
  // This advances the Gregorian date, not a Zurich instant by a fixed elapsed duration.
  instant.setUTCDate(instant.getUTCDate() + delta);
  if (!Number.isFinite(instant.getTime()) || instant.getUTCFullYear() < 1 || instant.getUTCFullYear() > 9999) {
    throw new RangeError('CALENDAR_DATE_OUT_OF_RANGE');
  }
  return instant.toISOString().slice(0, 10);
}

function wallClock(instant: Date): WallClock {
  const parts = Object.fromEntries(zurichClock.formatToParts(instant).map(part => [part.type, part.value]));
  return {year: Number(parts.year), month: Number(parts.month), day: Number(parts.day),
    hour: Number(parts.hour), minute: Number(parts.minute), second: Number(parts.second)};
}

/**
 * Resolve a Zurich wall-clock minute using the time-zone database, never a fixed CET offset.
 * Nonexistent and repeated DST minutes are rejected rather than silently selecting an instant.
 */
export function zurichDateTime(date: string, time: string): string {
  requireCalendarDate(date);
  if (typeof time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new RangeError('INVALID_LOCAL_TIME');
  const [year, month, day] = date.split('-').map(Number), [hour, minute] = time.split(':').map(Number);
  const requested = utcCalendarInstant(year, month, day, hour, minute);
  const offsets = new Set<number>();
  // Probe neighbouring UTC calendar dates to obtain both offsets around a transition.
  // These probes do not determine a shift's end or assume its elapsed duration.
  for (const delta of [-1, 0, 1]) {
    const probe = utcCalendarInstant(year, month, day + delta, hour, minute);
    if (probe.getUTCFullYear() < 1 || probe.getUTCFullYear() > 9999) continue;
    const observed = wallClock(probe);
    offsets.add(utcCalendarInstant(observed.year, observed.month, observed.day, observed.hour, observed.minute, observed.second).getTime() - probe.getTime());
  }
  const matches = [...offsets].map(offset => new Date(requested.getTime() - offset)).filter(instant => {
    const observed = wallClock(instant);
    return observed.year === year && observed.month === month && observed.day === day
      && observed.hour === hour && observed.minute === minute && observed.second === 0;
  });
  if (matches.length !== 1) throw new RangeError(matches.length ? 'AMBIGUOUS_ZURICH_TIME' : 'NONEXISTENT_ZURICH_TIME');
  return matches[0].toISOString();
}

export function createNightShift(date: string): NightShift {
  requireCalendarDate(date);
  return {date, startsAt: zurichDateTime(date, AVAILABILITY_RULES.shiftStart),
    endsAt: zurichDateTime(addCalendarDays(date, 1), AVAILABILITY_RULES.shiftEnd)};
}

function requireZone(zone: Zone): void {
  if (!Object.hasOwn(AVAILABILITY_RULES.preShiftBufferMin, zone)) throw new RangeError('INVALID_ZONE');
}

function clockMinutes(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

function clockLabel(minutes: number): string {
  return String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0');
}

export function getDayWindow(date: string, zone: Zone, nightShiftDates: ReadonlySet<string>): DayWindow {
  requireCalendarDate(date);
  requireZone(zone);
  for (const shiftDate of nightShiftDates) requireCalendarDate(shiftDate);
  const previous = date === '0001-01-01' ? null : addCalendarDays(date, -1);
  const afterNight = previous !== null && nightShiftDates.has(previous), shiftTonight = nightShiftDates.has(date);
  const dayType = afterNight ? 'postNight' : shiftTonight ? 'freeDayWithShift' : 'freeDay';
  if (afterNight) {
    let consecutiveNights = 0, cursor: string | null = previous;
    while (cursor !== null && nightShiftDates.has(cursor)) {
      consecutiveNights++;
      if (consecutiveNights > AVAILABILITY_RULES.maxConsecutiveNightsBeforeEveningBlock) {
        return {date, dayType, startsAt: null, endsAt: null, unavailableReason: 'rest_limit'};
      }
      cursor = cursor === '0001-01-01' ? null : addCalendarDays(cursor, -1);
    }
  }
  const start = afterNight ? AVAILABILITY_RULES.eveningWindow.start : AVAILABILITY_RULES.freeDayWindow.start;
  const shiftCutoff = clockMinutes(AVAILABILITY_RULES.shiftStart) - AVAILABILITY_RULES.preShiftBufferMin[zone];
  const end = afterNight
    ? clockLabel(shiftTonight ? Math.min(clockMinutes(AVAILABILITY_RULES.eveningWindow.end), shiftCutoff) : clockMinutes(AVAILABILITY_RULES.eveningWindow.end))
    : shiftTonight ? clockLabel(shiftCutoff) : AVAILABILITY_RULES.freeDayWindow.end;
  return {date, dayType, startsAt: zurichDateTime(date, start), endsAt: zurichDateTime(date, end)};
}

export function interJobBufferMinutes(first: Zone, second: Zone): number {
  requireZone(first); requireZone(second);
  if (first === second) return AVAILABILITY_RULES.interJobBufferMin.same;
  if ((first === 'SH' && second === 'ZH') || (first === 'ZH' && second === 'SH')) return AVAILABILITY_RULES.interJobBufferMin['SH-ZH'];
  if (first === 'SH' || second === 'SH') return AVAILABILITY_RULES.interJobBufferMin['SH-WI'];
  return AVAILABILITY_RULES.interJobBufferMin['WI-ZH'];
}
