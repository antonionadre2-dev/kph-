import test from 'node:test';
import assert from 'node:assert/strict';
import { createGoogleIdentityLoader, createGoogleTokenFlow, dedicatedGoogleSignInConfigured, shouldUseDedicatedGoogleSignIn, type GoogleOAuth2 } from '../src/auth/google-sign-in.ts';
import { createGoogleLogin } from '../components/Auth.tsx';
import { createAuthSession, type SessionState } from '../src/auth/session.ts';

const clientId = '123456789012-testclient.apps.googleusercontent.com';
const deferred = <T>() => { let resolve!: (value: T) => void; let reject!: (error: unknown) => void; const promise = new Promise<T>((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const flush = () => new Promise<void>(resolve => setImmediate(resolve));

test('dedicated Google rollout stays off by default and requires a configured public client', () => {
  for (const config of [{}, { clientId: '' }, { clientId: '   ', enabled: true }, { clientId, enabled: false, previewEnabled: false }, { clientId, enabled: 'true', previewEnabled: 'true' }]) {
    assert.equal(shouldUseDedicatedGoogleSignIn(config, '?kraken-google-preview=1'), false);
  }
  assert.equal(shouldUseDedicatedGoogleSignIn({ clientId, enabled: true, previewEnabled: false }, ''), true);
  assert.equal(shouldUseDedicatedGoogleSignIn({ clientId, enabled: true }, '?unrelated=secret-capability'), true);
  assert.equal(dedicatedGoogleSignInConfigured(), false, 'server render never activates or prepares browser Google SDK');
});

test('preview rollout accepts only the explicit opt-in and ignores all unrelated query data', () => {
  const config = { clientId, enabled: false, previewEnabled: true };
  assert.equal(shouldUseDedicatedGoogleSignIn(config, '?kraken-google-preview=1'), true);
  assert.equal(shouldUseDedicatedGoogleSignIn(config, '?lang=es&kraken-google-preview=1'), true);
  for (const query of ['', '?kraken-google-preview', '?kraken-google-preview=0', '?kraken-google-preview=true', '?kraken-google-preview=01', '?kraken-google-preview=1%00', '?kraken-google-preview=%', '?other=kraken-google-preview=1', '?access_token=synthetic-token', '?id_token=synthetic-token', '?mode=signIn&oobCode=synthetic-capability']) {
    assert.equal(shouldUseDedicatedGoogleSignIn(config, query), false, query);
  }
});
function clock() {
  let id = 0;
  const jobs = new Map<number, () => void>();
  return {
    schedule(callback: () => void) { jobs.set(++id, callback); return id; },
    unschedule(timer: unknown) { jobs.delete(timer as number); },
    fire() { for (const callback of [...jobs.values()]) callback(); },
    get size() { return jobs.size; },
  };
}
function google() {
  const callbacks: Parameters<GoogleOAuth2['initTokenClient']>[0][] = [], requests: unknown[] = [];
  const api: GoogleOAuth2 = { initTokenClient(options) { callbacks.push(options); return { requestAccessToken(options) { requests.push(options); } }; } };
  return { api, callbacks, requests };
}
function fakeDocument() {
  const scripts: Script[] = [];
  class Script extends EventTarget {
    id = ''; src = ''; async = false; defer = false; referrerPolicy = ''; removed = false;
    remove() { this.removed = true; }
  }
  const document = {
    getElementById(id: string) { return scripts.find(script => script.id === id && !script.removed) || null; },
    createElement(tag: string) { assert.equal(tag, 'script'); return new Script(); },
    head: { appendChild(script: Script) { scripts.push(script); } },
  } as unknown as Document;
  return { document, scripts };
}

test('GIS preparation is deduplicated and uses only the hosted Google script with an origin referrer', async () => {
  const dom = fakeDocument(), timer = clock(), provider = google();
  let api: GoogleOAuth2 | undefined;
  const load = createGoogleIdentityLoader({ document: dom.document, read: () => api, ...timer });
  const first = load(), second = load();
  assert.equal(first, second); assert.equal(dom.scripts.length, 1);
  const script = dom.scripts[0];
  assert.equal(script.src, 'https://accounts.google.com/gsi/client');
  assert.equal(script.referrerPolicy, 'strict-origin-when-cross-origin');
  assert.equal(script.async, true); assert.equal(script.defer, true);
  api = provider.api; script.dispatchEvent(new Event('load'));
  assert.equal(await first, provider.api); assert.equal(timer.size, 0);
  assert.equal(await load(), provider.api); assert.equal(dom.scripts.length, 1);
});

test('a failed or timed-out SDK script is removed, releases listeners and supports a fresh retry', async () => {
  for (const failure of ['error', 'timeout']) {
    const dom = fakeDocument(), timer = clock(), provider = google();
    let api: GoogleOAuth2 | undefined;
    const load = createGoogleIdentityLoader({ document: dom.document, read: () => api, ...timer });
    const first = load(), failed = assert.rejects(first, { code: 'auth/network-request-failed' });
    if (failure === 'error') dom.scripts[0].dispatchEvent(new Event('error')); else timer.fire();
    await failed; assert.equal(dom.scripts[0].removed, true); assert.equal(timer.size, 0);
    const retry = load(); assert.equal(dom.scripts.length, 2);
    api = provider.api;
    dom.scripts[0].dispatchEvent(new Event('load'));
    assert.equal(timer.size, 1, 'an obsolete load callback cannot complete the retry');
    dom.scripts[1].dispatchEvent(new Event('load'));
    assert.equal(await retry, provider.api); assert.equal(timer.size, 0);
  }
});

test('an unrelated script cannot impersonate the Google SDK loader', async () => {
  const dom = fakeDocument();
  const script = dom.document.createElement('script'); script.id = 'kraken-google-identity-services'; script.src = 'https://example.invalid/client'; dom.document.head.appendChild(script);
  const load = createGoogleIdentityLoader({ document: dom.document, read: () => undefined });
  await assert.rejects(load(), { code: 'auth/operation-not-allowed' }); assert.equal(dom.scripts.length, 1);
});

test('token popup starts synchronously during the request and asks only for standard identity scopes', async () => {
  const provider = google(), timer = clock();
  const flow = createGoogleTokenFlow({ clientId, load: async () => provider.api, ...timer });
  await assert.rejects(flow.request(), { code: 'auth/network-request-failed' });
  assert.equal(provider.requests.length, 0);
  await flow.prepare();
  const result = flow.request();
  assert.equal(provider.requests.length, 1, 'no asynchronous turn before the popup request');
  assert.deepEqual(provider.requests[0], { prompt: 'select_account' });
  assert.equal(provider.callbacks[0].client_id, clientId);
  assert.equal(provider.callbacks[0].scope, 'openid email profile');
  assert.equal(provider.callbacks[0].include_granted_scopes, false);
  provider.callbacks[0].callback({ access_token: 'synthetic-google-access-token' });
  assert.equal(await result, 'synthetic-google-access-token'); assert.equal(timer.size, 0);
});

test('SDK preparation can be retried and an invalid configured client never opens Google', async () => {
  const provider = google(); let attempts = 0;
  const flow = createGoogleTokenFlow({ clientId, load: async () => { if (++attempts === 1) throw new Error('offline fixture'); return provider.api; } });
  await assert.rejects(flow.prepare()); await flow.prepare(); assert.equal(attempts, 2);
  const invalid = createGoogleTokenFlow({ clientId: '', load: async () => { throw Error('must not load'); } });
  await assert.rejects(invalid.prepare(), { code: 'auth/configuration-not-found' });
  assert.equal(provider.requests.length, 0);
});

test('popup closure, blocked popup and consent refusal return fixed errors and release the pending guard', async () => {
  const cases = [
    { respond: (callback: ReturnType<typeof google>['callbacks'][number]) => callback.error_callback({ type: 'popup_closed' }), code: 'auth/popup-closed-by-user' },
    { respond: (callback: ReturnType<typeof google>['callbacks'][number]) => callback.error_callback({ type: 'popup_failed_to_open' }), code: 'auth/popup-blocked' },
    { respond: (callback: ReturnType<typeof google>['callbacks'][number]) => callback.callback({ error: 'access_denied' }), code: 'auth/popup-closed-by-user' },
    { respond: (callback: ReturnType<typeof google>['callbacks'][number]) => callback.callback({ error: 'provider-only-detail' }), code: 'auth/operation-not-allowed' },
  ];
  for (const scenario of cases) {
    const provider = google(), timer = clock(), flow = createGoogleTokenFlow({ clientId, load: async () => provider.api, ...timer });
    await flow.prepare(); const first = flow.request(), rejected = assert.rejects(first, { code: scenario.code, message: 'Google sign-in could not be completed.' });
    scenario.respond(provider.callbacks[0]); await rejected; assert.equal(timer.size, 0);
    const retry = flow.request(); provider.callbacks[0].callback({ access_token: 'obsolete-token' });
    assert.equal(timer.size, 1, 'a late callback cannot settle a later attempt');
    provider.callbacks[1].callback({ access_token: 'current-token' }); assert.equal(await retry, 'current-token');
  }
});

test('duplicate requests, aborts, empty responses and timeouts do not leave Google sign-in busy', async () => {
  const provider = google(), timer = clock(), flow = createGoogleTokenFlow({ clientId, load: async () => provider.api, ...timer });
  await flow.prepare();
  const controller = new AbortController(), first = flow.request({ signal: controller.signal });
  const cancelled = assert.rejects(first, { code: 'auth/operation-cancelled' });
  await assert.rejects(flow.request(), { code: 'auth/cancelled-popup-request' });
  assert.equal(provider.requests.length, 1);
  controller.abort(); await cancelled; assert.equal(timer.size, 0);
  provider.callbacks[0].callback({ access_token: 'ignored-after-unmount' });
  const timeout = flow.request(), timedOut = assert.rejects(timeout, { code: 'auth/network-request-failed' }); timer.fire(); await timedOut;
  const empty = flow.request(), invalid = assert.rejects(empty, { code: 'auth/invalid-credential' }); provider.callbacks[2].callback({}); await invalid;
  const retry = flow.request(); provider.callbacks[3].callback({ access_token: 'usable-token' }); assert.equal(await retry, 'usable-token'); assert.equal(timer.size, 0);
});

function sessionHarness() {
  const calls: unknown[] = [], states: SessionState<any>[] = [];
  const person = { uid: 'existing-firebase-uid', name: 'Synthetic fixture', email: 'fixture@example.test', emailVerified: true, staff: false };
  const sdk: any = {
    auth: { currentUser: null }, indexedDBLocalPersistence: { type: 'INDEXEDDB' }, browserSessionPersistence: { type: 'SESSION' },
    setPersistence: async (_auth: unknown, persistence: unknown) => { calls.push(['persistence', persistence]); },
    GoogleAuthProvider: class { static credential(idToken: unknown, accessToken: unknown) { calls.push(['credential', idToken, accessToken]); return { synthetic: true }; } },
    signInWithCredential: async (_auth: unknown, credential: unknown) => { calls.push(['exchange', credential]); sdk.auth.currentUser = person; return { user: person }; },
    signInWithPopup: async () => { calls.push(['legacy-popup']); sdk.auth.currentUser = person; return { user: person }; },
  };
  const session = createAuthSession({
    load: async () => sdk, subscribe: (_sdk, receive) => { receive(sdk.auth.currentUser); return () => {}; }, current: sdk => sdk.auth.currentUser,
    resolve: async (person: any) => person, signOut: async () => { calls.push(['sign-out']); sdk.auth.currentUser = null; }, changed: state => states.push(state),
  });
  session.mount();
  return { calls, states, sdk, session, person };
}

test('dedicated Google requests before session work and exchanges the token through the existing Firebase session', async () => {
  const h = sessionHarness(), grant = deferred<string>();
  const login = createGoogleLogin(h.session as any, { dedicated: true, requestToken: () => { h.calls.push(['new-google-popup']); return grant.promise; } });
  const result = login(); assert.deepEqual(h.calls, [['new-google-popup']]);
  grant.resolve('ephemeral-synthetic-token');
  assert.equal(await result, h.person); assert.equal(h.sdk.auth.currentUser.uid, 'existing-firebase-uid');
  assert.deepEqual(h.calls, [['new-google-popup'], ['persistence', h.sdk.indexedDBLocalPersistence], ['credential', null, 'ephemeral-synthetic-token'], ['exchange', { synthetic: true }]]);
  h.session.unmount();
});

test('logout while the Google popup is pending wins over its late success', async () => {
  const h = sessionHarness(), grant = deferred<string>();
  const login = createGoogleLogin(h.session as any, { dedicated: true, requestToken: () => grant.promise });
  const result = login(), cancelled = assert.rejects(result, { code: 'auth/operation-cancelled' });
  await flush(); const logout = h.session.logout(); grant.resolve('late-token');
  await Promise.all([cancelled, logout]); await flush();
  assert.equal(h.sdk.auth.currentUser, null); assert.deepEqual(h.calls.at(-1), ['sign-out']);
  assert.equal(h.states.some(state => state.user?.uid === h.person.uid), false); h.session.unmount();
});

test('unmount abort ignores a late Google grant without exchanging it or restoring a user', async () => {
  const h = sessionHarness(), provider = google(), timer = clock(), flow = createGoogleTokenFlow({ clientId, load: async () => provider.api, ...timer });
  await flow.prepare();
  const controller = new AbortController(), login = createGoogleLogin(h.session as any, { dedicated: true, requestToken: options => flow.request(options) });
  const result = login(controller.signal), cancelled = assert.rejects(result, { code: 'auth/operation-cancelled' });
  await flush(); controller.abort(); h.session.unmount(); provider.callbacks[0].callback({ access_token: 'late-ignored-token' });
  await cancelled; assert.deepEqual(h.calls, []); assert.equal(h.sdk.auth.currentUser, null); assert.equal(timer.size, 0);
});

test('a configured dedicated-client failure never silently falls back to the shared Firebase popup', async () => {
  const h = sessionHarness();
  const login = createGoogleLogin(h.session as any, { dedicated: true, requestToken: async () => { throw Object.assign(new Error('fixed fixture'), { code: 'auth/popup-blocked' }); } });
  await assert.rejects(login(), { code: 'auth/popup-blocked' }); assert.deepEqual(h.calls, []); h.session.unmount();
});

test('Firebase SDK failure aborts the outstanding Google request and releases its timer', async () => {
  const provider = google(), timer = clock(), flow = createGoogleTokenFlow({ clientId, load: async () => provider.api, ...timer });
  await flow.prepare();
  const session = createAuthSession({
    load: async () => { throw Object.assign(new Error('SDK fixture unavailable'), { code: 'auth/network-request-failed' }); },
    subscribe: () => () => {}, current: () => null, resolve: async (person: { uid: string }) => person, signOut: async () => {}, changed: () => {},
  });
  session.mount();
  const login = createGoogleLogin(session as any, { dedicated: true, requestToken: options => flow.request(options) });
  await assert.rejects(login(), { code: 'auth/network-request-failed' });
  assert.equal(timer.size, 0);
  provider.callbacks[0].callback({ access_token: 'ignored-after-sdk-failure' });
  const retry = flow.request(); provider.callbacks[1].callback({ access_token: 'fresh-retry' }); assert.equal(await retry, 'fresh-retry');
  session.unmount();
});

test('inactive dedicated configuration preserves the existing Google provider and safe persistence', async () => {
  const h = sessionHarness();
  const login = createGoogleLogin(h.session as any, { dedicated: false, requestToken: async () => { throw new Error('must not use dedicated client'); } });
  assert.equal(await login(), h.person); assert.deepEqual(h.calls, [['persistence', h.sdk.indexedDBLocalPersistence], ['legacy-popup']]); h.session.unmount();
});
