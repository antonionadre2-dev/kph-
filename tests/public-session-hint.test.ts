import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthSession } from '../src/auth/session';
import { clearPublicSessionHint, hasPublicSessionHint, shouldStartAuthSession, syncPublicSessionHint, PUBLIC_SESSION_HINT_KEY as key, PUBLIC_SESSION_HINT_TTL as ttl } from '../src/auth/public-session-hint';
const memory = () => { const values = new Map<string, string>(); return { getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => { values.set(key, value); }, removeItem: (key: string) => { values.delete(key); } }; };
const flush = () => new Promise<void>(resolve => setImmediate(resolve));

test('a public visitor has no hint or SDK requirement; a real session publishes only a bounded technical marker', () => {
  const store = memory();
  for (const path of ['/', '/es/', '/en/leistungen', '/fr/kontakt']) assert.equal(shouldStartAuthSession(path, store, 100), false);
  assert.equal(shouldStartAuthSession('/es/dashboard', store, 100), true);
  syncPublicSessionHint({ loading: true } as any, store, 100); assert.equal(store.getItem(key), null);
  syncPublicSessionHint({ user: { uid: 'never-store-this-uid', email: 'private@example.test', token: 'never-store-token' } }, store, 100);
  assert.deepEqual(JSON.parse(store.getItem(key)!), { version: 1, active: true, savedAt: 100, expiresAt: 100 + ttl });
  assert.equal(shouldStartAuthSession('/es/', store, 101), true);
  const original = store.getItem(key); assert.equal(hasPublicSessionHint(store, 200), true); assert.equal(store.getItem(key), original);
  assert.equal(hasPublicSessionHint(store, 100 + ttl), false); assert.equal(store.getItem(key), null);
});

test('null/logout, corrupt, future, identity-bearing and blocked hints fail closed without breaking private login', () => {
  const store = memory();
  syncPublicSessionHint({ user: { uid: 'real-user' } }, store, 100); syncPublicSessionHint({ user: null }, store, 101); assert.equal(store.getItem(key), null);
  syncPublicSessionHint({ user: { uid: 'real-user' } }, store, 100); clearPublicSessionHint(store); assert.equal(store.getItem(key), null);
  for (const raw of ['true', '{}', 'null', JSON.stringify({ version: 1, active: true, savedAt: 101, expiresAt: 101 + ttl }),
    JSON.stringify({ version: 1, active: true, savedAt: 100, expiresAt: 100 + ttl, uid: 'not-accepted' })]) {
    store.setItem(key, raw); assert.equal(hasPublicSessionHint(store, 100), false); assert.equal(store.getItem(key), null);
  }
  const blocked = { getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); }, removeItem() { throw Error('blocked'); } };
  assert.doesNotThrow(() => syncPublicSessionHint({ user: {} }, blocked)); assert.doesNotThrow(() => clearPublicSessionHint(blocked));
  assert.equal(shouldStartAuthSession('/', blocked), false); assert.equal(shouldStartAuthSession('/login', blocked), true);
  assert.equal(shouldStartAuthSession('/', null), false);
});

test('a hard public navigation restores only the SDK-confirmed identity; a forged hint cannot authenticate anybody', async () => {
  const store = memory(); let sdkLoads = 0, person: { uid: string } | null = null;
  const make = () => { const states: any[] = []; const controller = createAuthSession({
    load: async () => { sdkLoads++; return {}; }, current: () => person, resolve: async user => user,
    subscribe: (_sdk, receive) => { receive(person); return () => {}; }, signOut: async () => { person = null; },
    changed: state => { syncPublicSessionHint(state, store, 100); states.push(state); },
  }); controller.mount(); return { controller, states }; };
  const guest = make(); if (shouldStartAuthSession('/', store, 100)) await guest.controller.start();
  assert.equal(sdkLoads, 0); assert.deepEqual(guest.states, []);
  await guest.controller.authenticate(async () => { person = { uid: 'sdk-confirmed' }; return person; }); await flush();
  assert.equal(hasPublicSessionHint(store, 101), true); guest.controller.unmount();
  const restored = make(); assert.deepEqual(restored.states, []); // Neutral SSR/client state before the mounted check.
  if (shouldStartAuthSession('/es/', store, 101)) await restored.controller.start(); await flush();
  assert.equal(restored.states.filter(state => 'user' in state).at(-1).user.uid, 'sdk-confirmed'); restored.controller.unmount();
  person = null; const forged = make(); if (shouldStartAuthSession('/', store, 101)) await forged.controller.start(); await flush();
  assert.equal(forged.states.filter(state => 'user' in state).at(-1).user, null);
  assert.equal(hasPublicSessionHint(store, 101), false); forged.controller.unmount();
});
