import test from 'node:test';
import assert from 'node:assert/strict';
import {AvailabilityGoogleError, createGoogleShiftCalendar, parseShiftDates, ShiftDateImportError, type GoogleCalendarRequest} from '../server/availability-google.ts';
import {createNightShift} from '../src/availability/rules.ts';

const credentials = {type: 'service_account', client_email: 'availability-reader@synthetic-test.iam.gserviceaccount.com', private_key: '-----BEGIN PRIVATE KEY-----\nSYNTHETIC_NOT_A_REAL_KEY\n-----END PRIVATE KEY-----'};
const env = {AVAILABILITY_GOOGLE_CALENDAR_ID: 'synthetic-dedicated@group.calendar.google.com', AVAILABILITY_GOOGLE_SERVICE_ACCOUNT_JSON: JSON.stringify(credentials)};
const event = (date: string, properties = {}) => {
  const shift = createNightShift(date);
  return {id: `manual-${date}`, status: 'confirmed', start: {dateTime: shift.startsAt}, end: {dateTime: shift.endsAt}, ...properties};
};
function fixture(responses: Array<unknown | ((request: GoogleCalendarRequest) => unknown)>) {
  const requests: GoogleCalendarRequest[] = [];
  const calendar = createGoogleShiftCalendar(env, {request: async request => {
    requests.push(structuredClone(request));
    assert.ok(responses.length, 'unexpected external request');
    const next = responses.shift();
    return {data: typeof next === 'function' ? await next(request) : next};
  }})!;
  return {calendar, requests};
}
const unavailable = {code: 'AVAILABILITY_GOOGLE_UNAVAILABLE'};
const invalidEvent = {code: 'AVAILABILITY_GOOGLE_INVALID_EVENT'};
const conflict = {code: 'AVAILABILITY_GOOGLE_EVENT_CONFLICT'};

test('Google availability is disabled without dedicated configuration and never borrows Firebase/ADC', () => {
  assert.equal(createGoogleShiftCalendar({}), null);
  assert.equal(createGoogleShiftCalendar({FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify(credentials), GOOGLE_APPLICATION_CREDENTIALS: '/private/key.json'}), null);
  for (const config of [{AVAILABILITY_GOOGLE_CALENDAR_ID: env.AVAILABILITY_GOOGLE_CALENDAR_ID}, {...env, AVAILABILITY_GOOGLE_CALENDAR_ID: 'primary'}, {...env, AVAILABILITY_GOOGLE_CALENDAR_ID: 'https://another-calendar.example.test/path'}]) assert.throws(() => createGoogleShiftCalendar(config), {code: 'AVAILABILITY_GOOGLE_CONFIG_INVALID'});
});

test('malformed/conflicting credentials fail with sanitized configuration errors', () => {
  for (const changed of [{AVAILABILITY_GOOGLE_SERVICE_ACCOUNT_JSON: 'SECRET_PRIVATE_KEY_CANARY'}, {AVAILABILITY_GOOGLE_SERVICE_ACCOUNT_JSON: 'null'}, {AVAILABILITY_GOOGLE_SERVICE_ACCOUNT_JSON: JSON.stringify({...credentials, type: 'authorized_user'})}, {AVAILABILITY_GOOGLE_CLIENT_EMAIL: credentials.client_email}]) {
    let error: unknown;
    try { createGoogleShiftCalendar({...env, ...changed}); } catch (value) { error = value; }
    assert.ok(error instanceof AvailabilityGoogleError);
    assert.equal(error.code, 'AVAILABILITY_GOOGLE_CONFIG_INVALID');
    assert.doesNotMatch(String(error), /CANARY|synthetic|PRIVATE KEY|@/);
  }
});

test('separate email/private-key configuration supports escaped newlines', async () => {
  const calendar = createGoogleShiftCalendar({AVAILABILITY_GOOGLE_CALENDAR_ID: env.AVAILABILITY_GOOGLE_CALENDAR_ID, AVAILABILITY_GOOGLE_CLIENT_EMAIL: credentials.client_email, AVAILABILITY_GOOGLE_PRIVATE_KEY: credentials.private_key.replace(/\n/g, '\\n')}, {request: async () => ({data: {items: []}})})!;
  assert.deepEqual(await calendar.listShiftDates('2026-12-01', '2026-12-01'), []);
});

test('list uses exact calendar, expands recurrences, paginates and deduplicates dates', async () => {
  const f = fixture([{items: [event('2026-12-03'), event('2026-12-01')], nextPageToken: 'synthetic-page-2'}, {items: [event('2026-12-01', {recurringEventId: 'manual-recurring'}), {status: 'cancelled'}]}]);
  assert.deepEqual(await f.calendar.listShiftDates('2026-12-01', '2026-12-03'), ['2026-12-01', '2026-12-03']);
  assert.equal(f.requests.length, 2);
  for (const request of f.requests) {
    assert.equal(request.url, 'https://www.googleapis.com/calendar/v3/calendars/synthetic-dedicated%40group.calendar.google.com/events');
    assert.equal(request.method, 'GET');
    assert.equal(request.params?.singleEvents, true);
    assert.equal(request.params?.showDeleted, false);
    assert.equal(request.params?.timeZone, 'Europe/Zurich');
    assert.equal(request.params?.timeMin, '2026-11-30T23:00:00.000Z');
    assert.equal(request.params?.timeMax, '2026-12-03T23:00:00.000Z');
    assert.equal(request.params?.q, undefined);
    assert.equal(request.params?.privateExtendedProperty, undefined);
    assert.equal(request.retry, false);
    assert.equal(request.timeout, 10_000);
  }
  assert.equal(f.requests[1].params?.pageToken, 'synthetic-page-2');
});

test('inclusive boundaries follow Zurich dates across spring DST', async () => {
  const f = fixture([{items: [event('2026-03-28'), event('2026-03-29'), event('2026-03-30')]}]);
  assert.deepEqual(await f.calendar.listShiftDates('2026-03-29', '2026-03-30'), ['2026-03-29', '2026-03-30']);
  assert.equal(f.requests[0].params?.timeMin, '2026-03-28T23:00:00.000Z');
  assert.equal(f.requests[0].params?.timeMax, '2026-03-30T22:00:00.000Z');
});

test('offset-equivalent instants match exact shifts across autumn DST', async () => {
  const f = fixture([{items: [{id: 'recurring-instance', start: {dateTime: '2026-10-24T22:15:00+02:00'}, end: {dateTime: '2026-10-25T07:15:00+01:00'}}]}]);
  assert.deepEqual(await f.calendar.listShiftDates('2026-10-24', '2026-10-24'), ['2026-10-24']);
});

test('unrecognized active events fail closed instead of implying free days', async () => {
  for (const bad of [{}, null, {start: {date: '2026-12-01'}, end: {date: '2026-12-02'}}, event('2026-12-01', {start: {dateTime: '2026-12-01T22:16:00+01:00'}}), event('2026-12-01', {start: {dateTime: '2026-12-01T22:15:00'}}), event('2026-12-01', {end: {dateTime: '2026-12-02T07:16:00+01:00'}}), event('2026-12-01', {extendedProperties: {private: {krakenAvailability: 'night-shift-v1', krakenShiftDate: '2026-12-02'}}})]) {
    const f = fixture([{items: [bad]}]);
    await assert.rejects(f.calendar.listShiftDates('2026-12-01', '2026-12-01'), invalidEvent);
  }
});

test('cancelled events are ignored and invalid date ranges never invoke Google', async () => {
  const f = fixture([{items: [{status: 'cancelled', start: {date: '2026-12-01'}}]}]);
  assert.deepEqual(await f.calendar.listShiftDates('2026-12-01', '2026-12-01'), []);
  for (const [from, to] of [['2026-02-30', '2026-03-01'], ['2026-12-03', '2026-12-02'], ['9999-12-31', '9999-12-31']]) await assert.rejects(f.calendar.listShiftDates(from, to), invalidEvent);
  assert.equal(f.requests.length, 1);
});

test('provider and pagination errors are sanitized and cannot return partial availability', async () => {
  const failure = fixture([() => { throw {response: {status: 403}, message: 'SECRET_CALENDAR_OR_CLIENT_CANARY', config: {Authorization: 'PRIVATE_TOKEN'}}; }]);
  await assert.rejects(failure.calendar.listShiftDates('2026-12-01', '2026-12-31'), error => {
    assert.equal((error as AvailabilityGoogleError).code, unavailable.code);
    assert.doesNotMatch(JSON.stringify(error) + String(error), /CANARY|TOKEN|Authorization|403/);
    return true;
  });
  const repeated = fixture([{items: [event('2026-12-01')], nextPageToken: 'repeat'}, {items: [], nextPageToken: 'repeat'}]);
  await assert.rejects(repeated.calendar.listShiftDates('2026-12-01', '2026-12-31'), unavailable);
  for (const response of [null, 'not-json', {items: {}}, {items: [], nextPageToken: 123}]) {
    const f = fixture([response]);
    await assert.rejects(f.calendar.listShiftDates('2026-12-01', '2026-12-31'), unavailable);
  }
});

test('ensureShift detects manual/recurring shifts before insert and never modifies them', async () => {
  const f = fixture([{items: [event('2026-12-01', {recurringEventId: 'synthetic-series'})]}]);
  assert.equal(await f.calendar.ensureShift('2026-12-01'), 'existing');
  assert.deepEqual(f.requests.map(request => request.method), ['GET']);
});

test('ensureShift inserts deterministic private event metadata without customer fields', async () => {
  const f = fixture([{items: []}, request => request.data]);
  assert.equal(await f.calendar.ensureShift('2026-12-01'), 'created');
  const insert = f.requests[1];
  assert.equal(insert.method, 'POST');
  assert.match(String(insert.data?.id), /^[a-v0-9]{5,1024}$/);
  assert.equal(insert.data?.summary, 'Nachtschicht');
  assert.deepEqual(insert.data?.start, {dateTime: '2026-12-01T21:15:00.000Z', timeZone: 'Europe/Zurich'});
  assert.deepEqual(insert.data?.end, {dateTime: '2026-12-02T06:15:00.000Z', timeZone: 'Europe/Zurich'});
  assert.deepEqual(insert.data?.extendedProperties, {private: {krakenAvailability: 'night-shift-v1', krakenShiftDate: '2026-12-01'}});
  assert.equal(insert.data?.visibility, 'private');
  assert.deepEqual(insert.params, {sendUpdates: 'none'});
  assert.deepEqual(insert.data?.reminders, {useDefault: false});
  for (const key of ['attendees', 'description', 'location']) assert.equal(insert.data?.[key], undefined);
  const again = fixture([{items: []}, request => request.data]);
  await again.calendar.ensureShift('2026-12-01');
  assert.equal(again.requests[1].data?.id, insert.data?.id);
});

test('concurrent imports re-read a 409 collision and verify the persisted event', async () => {
  let payload: Record<string, unknown>;
  const f = fixture([{items: []}, request => {payload = request.data!; throw {response: {status: 409}, message: 'PRIVATE_CANARY'};}, () => ({...payload, start: {dateTime: '2026-12-01T22:15:00+01:00'}, end: {dateTime: '2026-12-02T07:15:00+01:00'}})]);
  assert.equal(await f.calendar.ensureShift('2026-12-01'), 'existing');
  assert.deepEqual(f.requests.map(request => request.method), ['GET', 'POST', 'GET']);
  assert.ok(f.requests[2].url.endsWith('/' + f.requests[1].data?.id));
});

test('collisions with different times, markers, cancelled/inaccessible records never overwrite/delete', async () => {
  for (const change of [(data: any) => ({...data, start: {dateTime: '2026-12-01T22:14:00+01:00'}}), (data: any) => ({...data, extendedProperties: {private: {krakenShiftDate: '2026-12-01'}}}), (data: any) => ({...data, status: 'cancelled'}), () => {throw {response: {status: 404}};}]) {
    let payload: Record<string, unknown>;
    const f = fixture([{items: []}, request => {payload = request.data!; throw {response: {status: 409}};}, () => change(payload)]);
    await assert.rejects(f.calendar.ensureShift('2026-12-01'), conflict);
    assert.deepEqual(f.requests.map(request => request.method), ['GET', 'POST', 'GET']);
  }
});

test('unexpected insert responses and provider rejections cannot claim created', async () => {
  const invalid = fixture([{items: []}, {id: 'wrong'}]);
  await assert.rejects(invalid.calendar.ensureShift('2026-12-01'), conflict);
  const rejected = fixture([{items: []}, () => {throw {response: {status: 500}, message: 'SECRET'};}]);
  await assert.rejects(rejected.calendar.ensureShift('2026-12-01'), unavailable);
});

test('a deterministic-ID event with missing ownership metadata fails the fresh read', async () => {
  const created = fixture([{items: []}, request => request.data]);
  await created.calendar.ensureShift('2026-12-01');
  const existing = {...created.requests[1].data, extendedProperties: undefined};
  const reread = fixture([{items: [existing]}]);
  await assert.rejects(reread.calendar.ensureShift('2026-12-01'), invalidEvent);
  assert.deepEqual(reread.requests.map(request => request.method), ['GET']);
});

test('parser accepts explicit ISO/European dates and numeric day lists, deduplicated and sorted', () => {
  assert.deepEqual(parseShiftDates('2026-12', '2026-12-09\n02.12.2026; 9/12/2026; 05.12.'), ['2026-12-02', '2026-12-05', '2026-12-09']);
  assert.deepEqual(parseShiftDates('2026-12', 'Días: 9, 2 y 5; 9'), ['2026-12-02', '2026-12-05', '2026-12-09']);
  assert.deepEqual(parseShiftDates('2026-12', 'Schichten: 9, 2 und 5'), ['2026-12-02', '2026-12-05', '2026-12-09']);
  assert.deepEqual(parseShiftDates('2028-02', '29'), ['2028-02-29']);
});

test('parser rejects invalid dates, another month/year and ambiguous two-digit years', () => {
  for (const [month, text, code] of [['2026-02', '29.02.2026', 'INVALID_DATE'], ['2026-12', '32', 'INVALID_DATE'], ['2026-12', '2026-11-30', 'DATE_OUTSIDE_MONTH'], ['2026-12', '01.12.2027', 'DATE_OUTSIDE_MONTH'], ['2026-12', '02/12/26', 'AMBIGUOUS_DATE'], ['2026-13', '01', 'INVALID_MONTH']]) {
    assert.throws(() => parseShiftDates(month, text), error => {
      assert.ok(error instanceof ShiftDateImportError);
      assert.equal(error.code, 'AVAILABILITY_SHIFT_IMPORT_INVALID');
      assert.ok(error.issues.some(issue => issue.code === code));
      return true;
    });
  }
});

test('parser never infers named weekdays, ranges, times or numbers in arbitrary prose', () => {
  for (const text of ['lunes y viernes', 'Montag', '1–5', '1-5', '1 bis 5', '1 hasta 5', '21:00–07:00', '3:5', 'Client has 3 rooms', '2026-12-02 y todos los lunes', '02/12/26']) assert.throws(() => parseShiftDates('2026-12', text), {code: 'AVAILABILITY_SHIFT_IMPORT_INVALID'});
});

test('parser errors contain no raw text and reject empty/oversized input', () => {
  for (const text of ['', 'PRIVATE_CUSTOMER_CANARY', 'x'.repeat(12_001)]) assert.throws(() => parseShiftDates('2026-12', text), error => {
    assert.ok(error instanceof ShiftDateImportError);
    assert.doesNotMatch(String(error) + JSON.stringify(error), /CANARY|CUSTOMER|xxxxx/);
    return true;
  });
});
