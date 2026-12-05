import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthSession, type SessionState } from '../src/auth/session.ts';
import { isStaffIdentity, needsAuthSession } from '../src/auth/access.ts';
import { createEmailLinkLogin } from '../components/Auth.tsx';

type Person = { uid: string };
const deferred = <T>() => { let resolve!: (value: T) => void; let reject!: (error: unknown) => void; const promise = new Promise<T>((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const flush = () => new Promise<void>(resolve => setImmediate(resolve));
function harness(resolve: (person: Person) => Promise<Person> = async person => person, load?: () => Promise<void>, signOut?: () => Promise<void>) {
  const states: SessionState<Person>[] = [], observers = new Set<(person: Person | null) => void>();
  const sdk = { person: null as Person | null };
  let loads = 0, subscriptions = 0, signsOut = 0;
  const emit = (person: Person | null) => { sdk.person = person; observers.forEach(receive => receive(person)); };
  const session = createAuthSession({
    load: async () => { loads++; await load?.(); return sdk; },
    current: sdk => sdk.person,
    resolve,
    subscribe: (_sdk, receive) => { subscriptions++; observers.add(receive); receive(sdk.person); return () => observers.delete(receive); },
    signOut: async () => { signsOut++; await signOut?.(); emit(null); },
    changed: state => states.push(state),
  });
  return { session, sdk, states, emit, observers, get loads() { return loads; }, get subscriptions() { return subscriptions; }, get signsOut() { return signsOut; } };
}

test('staff access requires a verified exact owner or a verified boolean admin claim', () => {
  assert.equal(isStaffIdentity(null), false);
  for (const email of ['staff@krakenpfm.ch', 'someone@krakenpfm.ch', 'kai+test@krakenpfm.ch', 'kai@krakenpfm.ch.other.example']) assert.equal(isStaffIdentity({ email, emailVerified: true }), false);
  assert.equal(isStaffIdentity({ email: 'kai@krakenpfm.ch', emailVerified: false, admin: true }), false);
  assert.equal(isStaffIdentity({ email: 'KAI@KRAKENPFM.CH', emailVerified: true }), true);
  assert.equal(isStaffIdentity({ email: 'customer@example.test', emailVerified: true, admin: true }), true);
  assert.equal(isStaffIdentity({ email: 'customer@example.test', emailVerified: true, admin: 'true' }), false);
  for (const path of ['/', '/es/', '/umzugsreinigung/zuerich', '/en/offerte', '/fr/ueber-uns']) assert.equal(needsAuthSession(path), false);
  for (const path of ['/login', '/es/register', '/fr/dashboard', '/pt/admin']) assert.equal(needsAuthSession(path), true);
});

test('a public mount loads no SDK and StrictMode cleanup cannot create duplicate subscriptions', async () => {
  const gate = deferred<void>(), h = harness(undefined, () => gate.promise);
  h.session.mount(); assert.equal(h.loads, 0);
  const first = h.session.start(); h.session.unmount(); h.session.mount(); const second = h.session.start();
  gate.resolve(); await Promise.all([first, second]);
  assert.equal(h.subscriptions, 1); assert.equal(h.observers.size, 1);
  h.session.unmount(); assert.equal(h.observers.size, 0);
});

test('a late token read cannot restore a signed-out or superseded identity', async () => {
  const first = deferred<Person>(), second = deferred<Person>();
  const h = harness(person => person.uid === 'first' ? first.promise : second.promise);
  h.session.mount(); await h.session.start();
  h.emit({ uid: 'first' }); h.emit({ uid: 'second' }); second.resolve({ uid: 'second' }); await flush();
  first.resolve({ uid: 'first' }); await flush();
  assert.equal(h.states.filter(state => 'user' in state).at(-1)?.user?.uid, 'second');
  h.emit({ uid: 'first' }); await h.session.logout(); await flush();
  assert.equal(h.states.filter(state => 'user' in state).at(-1)?.user, null);
  h.session.unmount();
});

test('an already restored public user can resolve without waiting for the first token observer',async()=>{
 let person:Person|null={uid:'restored'},observer:((person:Person|null)=>void)|undefined;
 const states:SessionState<Person>[]=[],session=createAuthSession({load:async()=>({}),current:()=>person,resolve:async person=>person,
  subscribe:(_sdk,receive)=>{observer=receive;return()=>{};},signOut:async()=>{person=null;observer?.(null);},changed:state=>states.push(state)});
 session.mount();await session.start();await flush();
 assert.equal(states.filter(state=>'user' in state).at(-1)?.user?.uid,'restored');
 person=null;observer?.(null);await flush();assert.equal(states.filter(state=>'user' in state).at(-1)?.user,null);
 await session.logout();session.unmount();
 let published=false;
 const cold=createAuthSession({load:async()=>({}),current:()=>null,resolve:async(person:Person)=>person,
  subscribe:()=>()=>{},signOut:async()=>{},changed:state=>{if('user' in state)published=true;}});
 cold.mount();await cold.start();await flush();assert.equal(published,false);cold.unmount();
});

test('logout serializes behind an in-flight login and suppresses its stale completion', async () => {
  const login = deferred<Person>(), h = harness();
  h.session.mount(); await h.session.start();
  const request = h.session.authenticate(async () => login.promise);
  const cancelled = assert.rejects(request, { code: 'auth/operation-cancelled' });
  await flush(); const logout = h.session.logout();
  h.emit({ uid: 'late-login' }); login.resolve({ uid: 'late-login' });
  await Promise.all([cancelled, logout]); await flush();
  assert.equal(h.sdk.person, null); assert.equal(h.signsOut, 1);
  assert.equal(h.states.filter(state => 'user' in state).at(-1)?.user, null);
  assert.equal(h.states.some(state => state.user?.uid === 'late-login'), false);
  h.session.unmount();
});

test('a failed sign-out keeps the confirmed identity mounted and permits a later retry', async () => {
  const gate = deferred<void>(); let fail = true;
  const h = harness(undefined, undefined, async () => { if (fail) { await gate.promise; throw Error('offline'); } });
  h.session.mount(); await h.session.start(); h.emit({ uid: 'customer' }); await flush();
  const before = h.states.length, logout = h.session.logout(), rejected = assert.rejects(logout, /offline/);
  await flush();
  assert.equal(h.states.slice(before).some(state => state.user === null || state.loading === true), false);
  gate.resolve(); await rejected; await flush();
  assert.equal(h.sdk.person?.uid, 'customer');
  assert.equal(h.states.filter(state => 'user' in state).at(-1)?.user?.uid, 'customer');
  assert.equal(h.states.slice(before).some(state => state.user === null), false);
  assert.equal(h.states.at(-1)?.loading, false);
  fail = false; await h.session.logout(); await flush();
  assert.equal(h.sdk.person, null); assert.equal(h.states.filter(state => 'user' in state).at(-1)?.user, null);
  h.session.unmount();
});

test('failure loading sign-out preserves the existing identity and token observer', async () => {
  let fail = false;
  const h = harness(undefined, async () => { if (fail) throw Error('load unavailable'); });
  h.session.mount(); await h.session.start(); h.emit({ uid: 'customer' }); await flush();
  fail = true; await assert.rejects(h.session.logout(), /load unavailable/); await flush();
  assert.equal(h.sdk.person?.uid, 'customer');
  assert.equal(h.states.filter(state => 'user' in state).at(-1)?.user?.uid, 'customer');
  fail = false; h.emit({ uid: 'other-customer' }); await flush();
  assert.equal(h.states.filter(state => 'user' in state).at(-1)?.user?.uid, 'other-customer');
  h.session.unmount();
});

test('if a rejecting sign-out did clear the SDK session, the UI reconciles that actual state', async () => {
  let rejectSignOut!: () => Promise<void>;
  const h = harness(undefined, undefined, () => rejectSignOut());
  rejectSignOut = async () => { h.emit(null); throw Error('persistence unavailable'); };
  h.session.mount(); await h.session.start(); h.emit({ uid: 'customer' }); await flush();
  await assert.rejects(h.session.logout(), /persistence unavailable/); await flush();
  assert.equal(h.sdk.person, null); assert.equal(h.states.filter(state => 'user' in state).at(-1)?.user, null);
  h.session.unmount();
});

test('an unmount rejects pending UI completion and a failed SDK load can be retried', async () => {
  const claim = deferred<Person>(), h = harness(() => claim.promise);
  h.session.mount(); await h.session.start();
  const request = h.session.authenticate(async sdk => { sdk.person = { uid: 'pending' }; return sdk.person; });
  const cancelled = assert.rejects(request, { code: 'auth/operation-cancelled' });
  await flush(); h.session.unmount(); const count = h.states.length;
  claim.resolve({ uid: 'pending' }); await cancelled; await flush(); assert.equal(h.states.length, count);
  let failed = true;
  const retry = harness(undefined, async () => { if (failed) { failed = false; throw Error('offline'); } });
  retry.session.mount(); await retry.session.start(); await retry.session.start();
  assert.equal(retry.subscriptions, 1); retry.session.unmount();
});

test('email-link sign-in after logout publishes the identity through the actual Auth method', async () => {
  const h = harness(), calls: string[] = [];
  const person = { uid: 'synthetic-email-link', async getIdToken(force: boolean) { assert.equal(force, true); calls.push('fresh-token'); return 'synthetic-token'; } };
  const persistence = { type: 'SESSION' }, sdk = Object.assign(h.sdk, {
    auth: {}, browserSessionPersistence: persistence,
    async setPersistence(auth: unknown, value: unknown) { assert.equal(auth, sdk.auth); assert.equal(value, persistence); calls.push('persistence'); },
    async signInWithEmailLink(auth: unknown, email: string, link: string) { assert.equal(auth, sdk.auth); assert.equal(email, 'fixture@example.test'); assert.equal(link, 'synthetic-email-link'); calls.push('sign-in'); h.emit(person); return { user: person }; },
  });
  h.session.mount(); await h.session.start(); await h.session.logout();
  // This is the old page's direct SDK path: Firebase signs in, but the signed-out app stays blocked.
  await sdk.signInWithEmailLink(sdk.auth, 'fixture@example.test', 'synthetic-email-link'); await flush();
  assert.equal(h.sdk.person?.uid, person.uid);
  assert.equal(h.states.filter(state => 'user' in state).at(-1)?.user, null);
  calls.length = 0;
  const loginWithEmailLink = createEmailLinkLogin(h.session as any);
  const user = await loginWithEmailLink('fixture@example.test', 'synthetic-email-link'); await flush();
  assert.equal(user.uid, person.uid);
  assert.equal(h.states.filter(state => 'user' in state).at(-1)?.user?.uid, person.uid);
  assert.deepEqual(calls, ['persistence', 'sign-in', 'fresh-token']);
  assert.equal(h.states.filter(state => 'loading' in state).at(-1)?.loading, false);
  h.session.unmount();
});

test('logout during email-link token refresh suppresses the superseded Auth method completion', async () => {
  const h = harness(), refresh = deferred<string>();
  const person = { uid: 'synthetic-stale-link', getIdToken: () => refresh.promise };
  Object.assign(h.sdk, { auth: {}, browserSessionPersistence: {}, setPersistence: async () => {}, signInWithEmailLink: async () => { h.emit(person); return { user: person }; } });
  h.session.mount(); await h.session.start(); await h.session.logout();
  const login = createEmailLinkLogin(h.session as any)('fixture@example.test', 'synthetic-email-link');
  const cancelled = assert.rejects(login, { code: 'auth/operation-cancelled' });
  await flush(); const logout = h.session.logout(); refresh.resolve('synthetic-token');
  await Promise.all([cancelled, logout]); await flush();
  assert.equal(h.sdk.person, null);
  assert.equal(h.states.some(state => state.user?.uid === person.uid), false);
  h.session.unmount();
});
