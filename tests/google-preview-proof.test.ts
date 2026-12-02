import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { createGooglePreviewProof, currentGooglePreviewProofAllowed, finishGoogleLogin, shouldShowGooglePreviewProof } from '../src/auth/google-preview-proof.ts';

const clientId = '123456789012-krakenpreview.apps.googleusercontent.com';
const config = { clientId, enabled: false, previewEnabled: true };
const location = { pathname: '/es/login', search: '?kraken-google-preview=1' };
const identity = { uid: 'synthetic-existing-firebase-uid', emailVerified: true };
const digest = (bytes: Uint8Array) => webcrypto.subtle.digest('SHA-256', bytes);
const deferred = <T>() => { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; };

test('proof requires the real normalized login route, an enabled preview and exactly one explicit opt-in', () => {
  for (const language of ['de', 'en', 'es', 'pt', 'it', 'fr']) {
    assert.equal(shouldShowGooglePreviewProof(config, { ...location, pathname: language === 'de' ? '/login' : '/' + language + '/login/' }), true);
  }
  for (const pathname of ['/', '/register', '/dashboard', '/es/dashboard', '/admin', '/login/nested', '//example.invalid/login', 'https://example.invalid/login', '/login?mode=preview', '/login#preview']) {
    assert.equal(shouldShowGooglePreviewProof(config, { ...location, pathname }), false, pathname);
  }
  for (const search of ['', '?kraken-google-preview=0', '?kraken-google-preview=true', '?kraken-google-preview=01', '?kraken-google-preview=1&kraken-google-preview=1', '?kraken-google-preview=1&kraken-google-preview=0', '?other=kraken-google-preview=1', '?access_token=synthetic-token', '?uid=synthetic-uid', '?kraken-google-preview=%']) {
    assert.equal(shouldShowGooglePreviewProof(config, { ...location, search }), false, search);
  }
  for (const change of [{ previewEnabled: false }, { previewEnabled: 'true' }, { clientId: '' }, { clientId: 'not-an-oauth-client' }, { enabled: true, previewEnabled: false }]) {
    assert.equal(shouldShowGooglePreviewProof({ ...config, ...change }, location), false);
  }
  assert.equal(currentGooglePreviewProofAllowed(), false, 'SSR never attempts a browser proof');
});

test('proof is a SHA-256 fingerprint and verification boolean, without the original UID', async () => {
  let retainedBytes: Uint8Array | undefined;
  const proof = await createGooglePreviewProof(identity, { isCurrent: () => true, digest: async bytes => { retainedBytes = bytes; return digest(bytes); } });
  assert.deepEqual(proof, { uidHash: createHash('sha256').update(identity.uid).digest('hex'), emailVerified: true });
  assert.match(proof!.uidHash, /^[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(proof).includes(identity.uid), false);
  assert.deepEqual(Object.keys(proof!), ['uidHash', 'emailVerified']);
  assert.ok(retainedBytes!.every(value => value === 0), 'temporary identity byte buffer is cleared');
  assert.equal((await createGooglePreviewProof({ ...identity, emailVerified: false }, { isCurrent: () => true, digest }))!.emailVerified, false);
});

test('identity changes, logout, abort and stale generations suppress proof before or after digest', async () => {
  let called = false;
  assert.equal(await createGooglePreviewProof(identity, { isCurrent: () => false, digest: async () => { called = true; return new ArrayBuffer(32); } }), null);
  assert.equal(called, false);
  for (const reason of ['identity changed', 'logged out', 'aborted', 'unmounted', 'generation changed']) {
    let current = true;
    const gate = deferred<ArrayBuffer>();
    const pending = createGooglePreviewProof(identity, { isCurrent: () => current, digest: () => gate.promise });
    current = false; gate.resolve(new ArrayBuffer(32));
    assert.equal(await pending, null, reason);
  }
});

test('hash errors return a fixed failure without exposing the identity', async () => {
  const failing = () => createGooglePreviewProof(identity, { isCurrent: () => true, digest: async () => { throw Error('synthetic provider detail: ' + identity.uid); } });
  await assert.rejects(failing(), error => { assert.equal((error as any).code, 'auth/internal-error'); assert.equal((error as Error).message, 'Google preview proof is unavailable.'); assert.ok(!(error as Error).message.includes(identity.uid)); return true; });
  await assert.rejects(createGooglePreviewProof(identity, { isCurrent: () => true, digest: async () => new ArrayBuffer(1) }), { code: 'auth/internal-error' });
  await assert.rejects(createGooglePreviewProof({ uid: '', emailVerified: true }, { isCurrent: () => true, digest }), { code: 'auth/internal-error' });
});

test('preview success shows evidence and never navigates to a private route', async () => {
  const proofs: unknown[] = [], navigations: string[] = [];
  await finishGoogleLogin({ previewProof: true, identity, isCurrent: () => true, digest, showProof: proof => proofs.push(proof), navigate: () => navigations.push('/dashboard') });
  assert.equal(proofs.length, 1); assert.deepEqual(navigations, []);
});

test('preview hash failure or a stale result cannot fall through to dashboard navigation', async () => {
  let shown = 0, navigated = 0;
  const options = { previewProof: true, identity, isCurrent: () => true, showProof: () => { shown++; }, navigate: () => { navigated++; } };
  await assert.rejects(finishGoogleLogin({ ...options, digest: async () => { throw Error('synthetic hashing failure'); } }), { code: 'auth/internal-error' });
  assert.equal(shown, 0); assert.equal(navigated, 0);
  await finishGoogleLogin({ ...options, isCurrent: () => false, digest });
  assert.equal(shown, 0); assert.equal(navigated, 0);
  let current = true;
  const gate = deferred<ArrayBuffer>();
  const pending = finishGoogleLogin({ ...options, isCurrent: () => current, digest: () => gate.promise });
  current = false; gate.resolve(new ArrayBuffer(32)); await pending;
  assert.equal(shown, 0); assert.equal(navigated, 0);
});

test('normal login retains the existing return destination without hashing or showing proof', async () => {
  for (const destination of ['/dashboard', '/admin']) {
    const navigations: string[] = [];
    await finishGoogleLogin({ previewProof: false, identity, isCurrent: () => true, digest: async () => { throw Error('normal login must not hash'); }, showProof: () => { throw Error('normal login must not show preview'); }, navigate: () => navigations.push(destination) });
    assert.deepEqual(navigations, [destination]);
  }
});
