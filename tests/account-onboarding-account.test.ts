import test from 'node:test';
import assert from 'node:assert/strict';
import { createDashboardOnboardingPersistence } from '../src/dashboard/onboarding.ts';
import { createHttpGateway } from '../src/dashboard/http.ts';
import { createDashboardHandler } from '../server/dashboard.ts';
import { createDashboardService, type DashboardActor } from '../server/dashboard-service.ts';
import { createDashboardStore, DASHBOARD_COLLECTIONS as C } from '../server/dashboard-store.ts';
import { createFirestoreBookingStore } from '../server/booking-store.ts';
import { customerTestDatabase } from './helpers/dashboard-customer-runtime.ts';
import { shouldAutoWelcome } from '../components/account/onboarding/KrakenOnboarding.tsx';
import type { DashboardData } from '../src/dashboard/types.ts';

const origin = 'https://tour-account.example.test';
const now = Date.parse('2026-12-05T10:00:00.000Z');
const a: DashboardActor = { uid: 'tour-customer-a', email: 'a@example.test', name: 'Customer A', verified: true, admin: false, locale: 'en' };
const b: DashboardActor = { uid: 'tour-customer-b', email: 'b@example.test', name: 'Customer B', verified: true, admin: false, locale: 'en' };
const token = (person: DashboardActor) => person.uid + '-local-test-token-only';

/** Real HTTP envelope, server validation and serialized store; no external providers. */
function fixture() {
  const memory = customerTestDatabase();
  const store = createDashboardStore(memory.db), bookingStore = createFirestoreBookingStore(memory.db);
  const external = () => assert.fail('A tour preference must never invoke an external provider');
  const service = createDashboardService({ store, bookingStore, bookingService: {}, origin, mode: 'test',
    paymentReady: false, emailReady: false, emailReplies: false, allowedCheckoutOrigins: [],
    validateAppointment: external, clock: () => now });
  for (const person of [a, b]) memory.values.set(C.profiles + '/' + person.uid, {
    id: person.uid, email: person.email, name: person.name, phone: '+41770000000', locale: person.locale,
    onboarding: { version: 1, eligible: true, status: null }, revision: 1, isTest: true,
  });
  const requests: Array<{ person: string; path: string; method: string; key: string | null }> = [];
  const auth = {
    verifyIdToken: async (credential: string, revoked: boolean) => {
      assert.equal(revoked, true);
      const person = [a, b].find(person => token(person) === credential);
      if (!person) throw Object.assign(Error('Invalid local token'), { code: 'auth/invalid-id-token' });
      return { uid: person.uid, email: person.email, name: person.name, email_verified: true, locale: person.locale };
    },
    getUser: external,
  };
  const handler = createDashboardHandler({ getRuntime: async () => ({ dashboard: service, store: bookingStore, origin }),
    getAuth: async () => auth, validCapture: () => true, clock: () => now });
  const transport = (person: DashboardActor): typeof fetch => async (input, options) => {
    const headers = new Headers(options?.headers), path = new URL(String(input)).pathname;
    headers.set('Origin', origin);
    requests.push({ person: person.uid, path, method: options?.method || 'GET', key: headers.get('Idempotency-Key') });
    const response: any = { statusCode: 200, headers: {} as Record<string, string>,
      set(name: unknown, value?: unknown) { if (typeof name === 'string') this.headers[name] = value; else Object.assign(this.headers, name); return this; },
      status(status: number) { this.statusCode = status; return this; },
      json(body: unknown) { this.body = body; return this; },
    };
    await handler({ path, method: options?.method || 'GET', body: options?.body ? JSON.parse(String(options.body)) : {},
      get: (name: string) => headers.get(name), is: () => headers.get('Content-Type') === 'application/json' } as any,
    response, () => assert.fail('Unexpected HTTP route fallthrough'));
    return Response.json(response.body, { status: response.statusCode, headers: response.headers });
  };
  const browser = (person: DashboardActor, fetchImpl = transport(person)) => {
    let current: DashboardData | null = null;
    const gateway = createHttpGateway({ origin, expectedUid: person.uid, expectedIsTest: true,
      getIdToken: async () => token(person), signOut: async () => {}, fetchImpl });
    const persistence = createDashboardOnboardingPersistence({ uid: person.uid, currentUid: () => person.uid,
      gateway, getSnapshot: () => current, onSnapshot: value => { current = value; } });
    return { gateway, persistence, snapshot: () => current };
  };
  return { ...memory, store, service, browser, transport, requests };
}

for (const status of ['completed', 'dismissed'] as const) {
  test(status + ' is stored on the account and suppresses a welcome in an independent browser session', async () => {
    const f = fixture(), first = f.browser(a);
    assert.equal(await first.persistence.read(a.uid, 1), null);
    const firstSnapshot = first.snapshot()!;
    assert.equal(shouldAutoWelcome({ userId: a.uid, readiness: 'ready', eligible: firstSnapshot.onboarding?.eligible === true,
      persisted: { uid: a.uid, state: 'ready', status: null }, seenInSession: false }), true);
    await first.persistence.write(a.uid, 1, status);
    assert.equal((await f.store.get(C.profiles, a.uid)).onboarding.status, status);
    const second = f.browser(a);
    assert.equal(second.snapshot(), null);
    assert.equal(await second.persistence.read(a.uid, 1), status);
    assert.equal(shouldAutoWelcome({ userId: a.uid, readiness: 'ready', eligible: second.snapshot()?.onboarding?.eligible === true,
      persisted: { uid: a.uid, state: 'ready', status }, seenInSession: false }), false);
    const other = f.browser(b);
    assert.equal(await other.persistence.read(b.uid, 1), null);
    assert.equal(other.snapshot()?.session.uid, b.uid);
    assert.equal(JSON.stringify(other.snapshot()).includes(a.uid), false);
    assert.equal((await f.store.get(C.profiles, a.uid)).phone, '+41770000000');
  });
}

test('an existing account with no tour metadata gets a first welcome without a read-side write', async () => {
  const f = fixture();
  const profile = f.values.get(C.profiles + '/' + a.uid);
  delete profile.onboarding;
  const before = structuredClone([...f.values]);
  const first = f.browser(a);
  assert.equal(await first.persistence.read(a.uid, 1), null);
  assert.equal(first.snapshot()?.onboarding?.eligible, true);
  assert.deepEqual([...f.values], before);
  assert.equal(shouldAutoWelcome({ userId: a.uid, readiness: 'ready', eligible: true,
    persisted: { uid: a.uid, state: 'ready', status: null }, seenInSession: false }), true);
  await first.persistence.write(a.uid, 1, 'dismissed');
  assert.equal(await f.browser(a).persistence.read(a.uid, 1), 'dismissed');
  assert.equal(f.requests.filter(request => request.method === 'GET').length, 2);
  assert.equal(f.requests.filter(request => request.method === 'PATCH').length, 1);
});

test('explicit null and malformed stored tour preferences stay ineligible without read-side repair', async () => {
  for (const onboarding of [null, {}, [], { version: 2, eligible: true, status: null },
    { version: 1, eligible: 'true', status: null }, { version: 1, eligible: true, status: 'pending' }]) {
    const f = fixture();
    f.values.get(C.profiles + '/' + a.uid).onboarding = onboarding;
    const before = structuredClone([...f.values]), browser = f.browser(a);
    assert.equal(await browser.persistence.read(a.uid, 1), null);
    assert.deepEqual(browser.snapshot()?.onboarding, { version: 1, eligible: false, status: null });
    assert.deepEqual([...f.values], before);
  }
});

test('a lost write response stays unconfirmed locally, while a fresh account read finds the durable result', async () => {
  const f = fixture(), send = f.transport(a);
  let loseResponse = true;
  const first = f.browser(a, async (input, options) => {
    const response = await send(input, options);
    if (options?.method === 'PATCH' && loseResponse) { loseResponse = false; throw Error('Local simulated response loss'); }
    return response;
  });
  await first.persistence.read(a.uid, 1);
  await assert.rejects(first.persistence.write(a.uid, 1, 'completed'), { code: 'NETWORK_ERROR' });
  assert.equal(first.snapshot()?.onboarding?.status, null);
  const revision = (await f.store.get(C.profiles, a.uid)).revision;
  assert.equal(await f.browser(a).persistence.read(a.uid, 1), 'completed');
  await first.persistence.write(a.uid, 1, 'completed');
  const writes = f.requests.filter(request => request.method === 'PATCH');
  assert.equal(writes.length, 2);
  assert.equal(writes[0].key, writes[1].key);
  assert.equal((await f.store.get(C.profiles, a.uid)).revision, revision);
  assert.equal(first.snapshot()?.onboarding?.status, 'completed');
});

test('an explicit server failure does not report a saved completion or alter another account', async () => {
  const f = fixture(), send = f.transport(a);
  const first = f.browser(a, async (input, options) => options?.method === 'PATCH'
    ? Response.json({ error: { code: 'DASHBOARD_UNAVAILABLE' } }, { status: 503 }) : send(input, options));
  await first.persistence.read(a.uid, 1);
  const before = structuredClone([...f.values]);
  await assert.rejects(first.persistence.write(a.uid, 1, 'completed'), { code: 'DASHBOARD_UNAVAILABLE' });
  assert.equal(first.snapshot()?.onboarding?.status, null);
  assert.deepEqual([...f.values], before);
});

test('authenticated preference HTTP rejects another UID, owner field or nested profile route without changing customer B', async () => {
  const f = fixture(), send = f.transport(a), before = structuredClone(f.values.get(C.profiles + '/' + b.uid));
  for (const input of [
    { uid: b.uid, onboarding: { version: 1, status: 'completed' } },
    { onboarding: { version: 1, status: 'dismissed', ownerUid: b.uid } },
  ]) {
    const response = await send(origin + '/api/kraken-dashboard/profile', { method: 'PATCH',
      headers: { Authorization: 'Bearer ' + token(a), 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
      body: JSON.stringify({ input }) });
    assert.equal(response.status, 400);
  }
  const nested = await send(origin + '/api/kraken-dashboard/profile/' + b.uid, { method: 'PATCH',
    headers: { Authorization: 'Bearer ' + token(a), 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
    body: JSON.stringify({ input: { onboarding: { version: 1, status: 'completed' } } }) });
  assert.equal(nested.status, 404);
  assert.deepEqual(f.values.get(C.profiles + '/' + b.uid), before);
  assert.equal((await f.store.get(C.profiles, a.uid)).onboarding.status, null);
});
