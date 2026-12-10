import {createHash} from 'node:crypto';
import {GoogleAuth} from 'google-auth-library';
import {addCalendarDays, createNightShift, isCalendarDate, zurichDateTime} from '../src/availability/rules.ts';

const TIME_ZONE = 'Europe/Zurich';
const API_ROOT = 'https://www.googleapis.com/calendar/v3/calendars/';
const SHIFT_MARKER = 'night-shift-v1';
const MAX_PAGES = 100;
const MAX_IMPORT_LENGTH = 12_000;

export type AvailabilityGoogleErrorCode =
  | 'AVAILABILITY_GOOGLE_CONFIG_INVALID'
  | 'AVAILABILITY_GOOGLE_UNAVAILABLE'
  | 'AVAILABILITY_GOOGLE_INVALID_EVENT'
  | 'AVAILABILITY_GOOGLE_EVENT_CONFLICT';

/** Deliberately excludes provider messages, calendar identifiers and credentials. */
export class AvailabilityGoogleError extends Error {
  constructor(public readonly code: AvailabilityGoogleErrorCode) {
    super(code);
    this.name = 'AvailabilityGoogleError';
  }
}

export type ShiftImportIssueCode = 'INVALID_MONTH' | 'EMPTY_INPUT' | 'INPUT_TOO_LONG'
  | 'INVALID_DATE' | 'DATE_OUTSIDE_MONTH' | 'AMBIGUOUS_DATE' | 'NO_EXPLICIT_DATES';
export type ShiftImportIssue = {code: ShiftImportIssueCode; position?: number};

export class ShiftDateImportError extends Error {
  readonly code = 'AVAILABILITY_SHIFT_IMPORT_INVALID';
  constructor(public readonly issues: readonly ShiftImportIssue[]) {
    super('AVAILABILITY_SHIFT_IMPORT_INVALID');
    this.name = 'ShiftDateImportError';
  }
}

type Environment = Record<string, string | undefined>;
export type GoogleCalendarRequest = {
  url: string;
  method: 'GET' | 'POST';
  params?: Record<string, string | number | boolean>;
  data?: Record<string, unknown>;
  timeout: number;
  retry: false;
};
export type GoogleCalendarDependencies = {
  /** Test seam; normal runtime always uses the separate configured service account. */
  request?: (options: GoogleCalendarRequest) => Promise<{data: unknown}>;
};
type CalendarEvent = {
  id?: unknown;
  status?: unknown;
  start?: {dateTime?: unknown; date?: unknown; timeZone?: unknown};
  end?: {dateTime?: unknown; date?: unknown; timeZone?: unknown};
  extendedProperties?: {private?: Record<string, unknown>};
};

export type GoogleShiftCalendar = {
  listShiftDates(from: string, to: string): Promise<string[]>;
  ensureShift(date: string): Promise<'created' | 'existing'>;
};

function invalidConfiguration(): never {
  throw new AvailabilityGoogleError('AVAILABILITY_GOOGLE_CONFIG_INVALID');
}

function readConfiguration(env: Environment) {
  const calendarId = env.AVAILABILITY_GOOGLE_CALENDAR_ID?.trim();
  const json = env.AVAILABILITY_GOOGLE_SERVICE_ACCOUNT_JSON;
  const email = env.AVAILABILITY_GOOGLE_CLIENT_EMAIL;
  const key = env.AVAILABILITY_GOOGLE_PRIVATE_KEY;
  if (!calendarId && !json && !email && !key) return null;
  // Never fall back to `primary`, ADC, Firebase credentials or another calendar.
  if (!calendarId || calendarId === 'primary' || !/^[A-Za-z0-9_.@+\-]{3,512}$/.test(calendarId)) invalidConfiguration();
  let credentials: {type?: unknown; client_email?: unknown; private_key?: unknown};
  if (json) {
    if (email || key) invalidConfiguration();
    try { credentials = JSON.parse(json); } catch { invalidConfiguration(); }
    if (!credentials || typeof credentials !== 'object' || credentials.type !== 'service_account') invalidConfiguration();
  } else {
    credentials = {type: 'service_account', client_email: email, private_key: key};
  }
  if (typeof credentials.client_email !== 'string'
    || !/^[A-Za-z0-9_.+\-]+@[A-Za-z0-9.\-]+\.iam\.gserviceaccount\.com$/.test(credentials.client_email)
    || typeof credentials.private_key !== 'string') invalidConfiguration();
  const privateKey = credentials.private_key.replace(/\\n/g, '\n').trim();
  if (!/^-----BEGIN PRIVATE KEY-----\n[\s\S]+\n-----END PRIVATE KEY-----$/.test(privateKey)) invalidConfiguration();
  return {calendarId, credentials: {type: 'service_account', client_email: credentials.client_email, private_key: privateKey}};
}

function providerStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const response = (error as {response?: {status?: unknown}}).response;
  return typeof response?.status === 'number' ? response.status : undefined;
}

function calendarDateAt(epoch: number): string {
  const parts = new Intl.DateTimeFormat('en', {timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit'})
    .formatToParts(new Date(epoch));
  return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type)?.value).join('-');
}

function eventInstant(value: unknown): number {
  // Google returns RFC3339 with an explicit offset; never parse a server-local time.
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) {
    throw new AvailabilityGoogleError('AVAILABILITY_GOOGLE_INVALID_EVENT');
  }
  const epoch = Date.parse(value);
  if (!Number.isFinite(epoch) || !isCalendarDate(value.slice(0, 10))) {
    throw new AvailabilityGoogleError('AVAILABILITY_GOOGLE_INVALID_EVENT');
  }
  return epoch;
}

function shiftDate(event: CalendarEvent): string | null {
  if (event?.status === 'cancelled') return null;
  if (!event || typeof event !== 'object' || event.start?.date || event.end?.date) {
    throw new AvailabilityGoogleError('AVAILABILITY_GOOGLE_INVALID_EVENT');
  }
  const start = eventInstant(event.start?.dateTime);
  const end = eventInstant(event.end?.dateTime);
  const date = calendarDateAt(start);
  let expected: ReturnType<typeof createNightShift>;
  try { expected = createNightShift(date); } catch { throw new AvailabilityGoogleError('AVAILABILITY_GOOGLE_INVALID_EVENT'); }
  if (start !== Date.parse(expected.startsAt) || end !== Date.parse(expected.endsAt)) {
    throw new AvailabilityGoogleError('AVAILABILITY_GOOGLE_INVALID_EVENT');
  }
  const properties = event.extendedProperties?.private;
  if (properties?.krakenAvailability === SHIFT_MARKER && properties.krakenShiftDate !== date) {
    throw new AvailabilityGoogleError('AVAILABILITY_GOOGLE_INVALID_EVENT');
  }
  if (event.id === eventId(date) && (properties?.krakenAvailability !== SHIFT_MARKER || properties.krakenShiftDate !== date)) {
    throw new AvailabilityGoogleError('AVAILABILITY_GOOGLE_INVALID_EVENT');
  }
  return date;
}

function eventId(date: string): string {
  // Hex is a subset of Google's base32hex event-ID alphabet (a-v and 0-9).
  return `kraken${createHash('sha256').update(`kraken-availability:${SHIFT_MARKER}:${date}`).digest('hex')}`;
}

function assertDateRange(from: string, to: string): void {
  if (!isCalendarDate(from) || !isCalendarDate(to) || from > to) {
    throw new AvailabilityGoogleError('AVAILABILITY_GOOGLE_INVALID_EVENT');
  }
}

export function createGoogleShiftCalendar(
  env: Environment = process.env,
  dependencies: GoogleCalendarDependencies = {},
): GoogleShiftCalendar | null {
  const configuration = readConfiguration(env);
  if (!configuration) return null;
  const auth = dependencies.request ? null : new GoogleAuth({
    credentials: configuration.credentials,
    scopes: ['https://www.googleapis.com/auth/calendar.events'],
  });
  const request = dependencies.request || ((options: GoogleCalendarRequest) => auth!.request(options));
  const eventsUrl = `${API_ROOT}${encodeURIComponent(configuration.calendarId)}/events`;

  async function call(options: Omit<GoogleCalendarRequest, 'timeout' | 'retry'>) {
    try { return (await request({...options, timeout: 10_000, retry: false})).data; }
    catch { throw new AvailabilityGoogleError('AVAILABILITY_GOOGLE_UNAVAILABLE'); }
  }

  async function listShiftDates(from: string, to: string): Promise<string[]> {
    assertDateRange(from, to);
    let timeMin: string, timeMax: string;
    try {
      timeMin = zurichDateTime(from, '00:00');
      timeMax = zurichDateTime(addCalendarDays(to, 1), '00:00');
    } catch { throw new AvailabilityGoogleError('AVAILABILITY_GOOGLE_INVALID_EVENT'); }
    const dates = new Set<string>();
    const tokens = new Set<string>();
    let pageToken: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const result = await call({url: eventsUrl, method: 'GET', params: {
        timeMin, timeMax,
        timeZone: TIME_ZONE, singleEvents: true, showDeleted: false, maxResults: 2500,
        ...(pageToken ? {pageToken} : {}),
      }});
      if (!result || typeof result !== 'object') throw new AvailabilityGoogleError('AVAILABILITY_GOOGLE_UNAVAILABLE');
      const {items, nextPageToken} = result as {items?: unknown; nextPageToken?: unknown};
      if (items !== undefined && !Array.isArray(items)) throw new AvailabilityGoogleError('AVAILABILITY_GOOGLE_UNAVAILABLE');
      for (const item of (items || []) as CalendarEvent[]) {
        const date = shiftDate(item);
        if (date && date >= from && date <= to) dates.add(date);
      }
      if (!nextPageToken) return [...dates].sort();
      if (typeof nextPageToken !== 'string' || nextPageToken.length > 2048 || tokens.has(nextPageToken)) {
        throw new AvailabilityGoogleError('AVAILABILITY_GOOGLE_UNAVAILABLE');
      }
      tokens.add(nextPageToken);
      pageToken = nextPageToken;
    }
    throw new AvailabilityGoogleError('AVAILABILITY_GOOGLE_UNAVAILABLE');
  }

  async function ensureShift(date: string): Promise<'created' | 'existing'> {
    assertDateRange(date, date);
    // Fresh, unfiltered read also finds manually entered events and recurrence instances.
    if ((await listShiftDates(date, date)).includes(date)) return 'existing';
    const shift = createNightShift(date);
    const id = eventId(date);
    const data = {
      id, summary: 'Nachtschicht', visibility: 'private', transparency: 'opaque',
      start: {dateTime: shift.startsAt, timeZone: TIME_ZONE},
      end: {dateTime: shift.endsAt, timeZone: TIME_ZONE},
      extendedProperties: {private: {krakenAvailability: SHIFT_MARKER, krakenShiftDate: date}},
      reminders: {useDefault: false},
    };
    let inserted: unknown;
    try {
      inserted = (await request({url: eventsUrl, method: 'POST', params: {sendUpdates: 'none'}, data, timeout: 10_000, retry: false})).data;
    } catch (error) {
      if (providerStatus(error) !== 409) throw new AvailabilityGoogleError('AVAILABILITY_GOOGLE_UNAVAILABLE');
      // Never treat a collision as success before checking the existing resource.
      let existing: unknown;
      try { existing = await call({url: `${eventsUrl}/${id}`, method: 'GET'}); }
      catch { throw new AvailabilityGoogleError('AVAILABILITY_GOOGLE_EVENT_CONFLICT'); }
      validateOwnedEvent(existing, id, date);
      return 'existing';
    }
    validateOwnedEvent(inserted, id, date);
    return 'created';
  }

  return {listShiftDates, ensureShift};
}

function validateOwnedEvent(value: unknown, id: string, date: string): void {
  const event = value as CalendarEvent | null;
  try {
    if (!event || event.id !== id || shiftDate(event) !== date
      || event.extendedProperties?.private?.krakenAvailability !== SHIFT_MARKER
      || event.extendedProperties.private.krakenShiftDate !== date) throw new Error('conflict');
  } catch { throw new AvailabilityGoogleError('AVAILABILITY_GOOGLE_EVENT_CONFLICT'); }
}

/** Explicit numeric dates only. The selected month supplies context for a plain day list. */
export function parseShiftDates(month: string, text: string): string[] {
  if (typeof month !== 'string' || !/^\d{4}-\d{2}$/.test(month) || !isCalendarDate(`${month}-01`)) {
    throw new ShiftDateImportError([{code: 'INVALID_MONTH'}]);
  }
  if (typeof text !== 'string' || !text.trim()) throw new ShiftDateImportError([{code: 'EMPTY_INPUT'}]);
  if (text.length > MAX_IMPORT_LENGTH) throw new ShiftDateImportError([{code: 'INPUT_TOO_LONG'}]);
  const dates = new Set<string>();
  const issues: ShiftImportIssue[] = [];
  // match.index counts UTF-16 code units, as does split(''); keep offsets aligned.
  const chars = text.split('');
  const consumed = new Set<number>();
  const add = (date: string, position: number) => {
    if (!isCalendarDate(date)) issues.push({code: 'INVALID_DATE', position});
    else if (!date.startsWith(month + '-')) issues.push({code: 'DATE_OUTSIDE_MONTH', position});
    else dates.add(date);
  };
  const consume = (start: number, length: number) => { for (let i = start; i < start + length; i++) consumed.add(i); };
  // Do not silently expand ranges or accept time-of-day values as day numbers.
  if (/\d\s*(?:[–—−]|\b(?:bis|to|hasta|até|au)\b)\s*\d|\d\s*:\s*\d/iu.test(text)) {
    throw new ShiftDateImportError([{code: 'AMBIGUOUS_DATE'}]);
  }
  const numericDate = /(?<![\d./-])(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?\.?)(?![\d./-])/g;
  for (const match of text.matchAll(numericDate)) {
    const token = match[0], position = match.index!;
    let date: string;
    if (token.includes('-')) {
      const [year, mm, day] = token.split('-');
      date = `${year}-${mm.padStart(2, '0')}-${day.padStart(2, '0')}`;
    } else {
      const [day, mm, year] = token.replace(/\.$/, '').split(/[./]/);
      if (year && year.length !== 4) {
        issues.push({code: 'AMBIGUOUS_DATE', position}); consume(position, token.length); continue;
      }
      date = `${year || month.slice(0, 4)}-${mm.padStart(2, '0')}-${day.padStart(2, '0')}`;
    }
    add(date, position); consume(position, token.length);
  }
  const rest = chars.map((character, index) => consumed.has(index) ? ' ' : character).join('');
  // Bare day numbers are accepted only in a date-list grammar, never in arbitrary prose.
  const listRest = rest.replace(/\b(?:d[ií]as?|fechas?|turnos?|days?|dates?|shifts?|tage?|daten|schichten|dias?|datas?|turni|giorni|date|jours?|nuits?)\b\s*:?/giu, '')
    .replace(/\b(?:y|e|and|und|et)\b/giu, '');
  if (/[^\d\s,;:•*()[\].]/u.test(listRest) || /\d\s*-\s*\d/.test(rest)) {
    issues.push({code: 'AMBIGUOUS_DATE'});
  } else {
    for (const match of rest.matchAll(/\d+/g)) {
      const token = match[0];
      if (token.length > 2) issues.push({code: 'AMBIGUOUS_DATE', position: match.index});
      else add(`${month}-${token.padStart(2, '0')}`, match.index!);
    }
  }
  if (!dates.size && !issues.length) issues.push({code: 'NO_EXPLICIT_DATES'});
  if (issues.length) throw new ShiftDateImportError(issues);
  return [...dates].sort();
}
