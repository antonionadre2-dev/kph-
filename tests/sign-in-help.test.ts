import test from 'node:test';
import assert from 'node:assert/strict';
import type { Auth, User } from 'firebase/auth';
import { SIGN_IN_HELP_COPY, signInHelpText, signInErrorKey, requestAccountPasswordReset, requestAccountEmailVerification, registerAccountWithVerification, type PasswordResetSdk, type RegistrationSdk } from '../src/auth/sign-in-help.ts';

const languages = ['de', 'en', 'es', 'pt', 'it', 'fr'];
const auth = () => ({ languageCode: null }) as Auth;
const failure = (code: string) => Object.assign(new Error('PRIVATE_PROVIDER_DETAIL unknown@example.test'), { code });

await import('./helpers/load-account-locales.mjs');

test('sign-in help has six complete languages, German fallback and no invented reset-link lifetime', () => {
  for (const key of Object.keys(SIGN_IN_HELP_COPY) as Array<keyof typeof SIGN_IN_HELP_COPY>) {
    assert.equal(SIGN_IN_HELP_COPY[key].length, 6);
    for (const language of languages) assert.ok(signInHelpText(language, key).trim().length > 0, language + ':' + key);
    assert.equal(signInHelpText('unknown', key), signInHelpText('de', key));
  }
  assert.equal(signInHelpText('de', 'resetNotice'), 'Falls für diese Adresse ein Konto besteht, erhalten Sie eine E-Mail zum Zurücksetzen.');
  assert.match(signInHelpText('es', 'emailInUse'), /^Si ya tiene una cuenta/);
  assert.doesNotMatch(JSON.stringify(SIGN_IN_HELP_COPY), /60\s*(?:min|Minuten|minutes)|24\s*(?:h|hours)/i);
});

test('credential failures share neutral copy and only fixed provider codes select operational messages', () => {
  for (const code of ['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found', 'auth/user-disabled']) assert.equal(signInErrorKey(failure(code)), 'invalidCredentials');
  assert.equal(signInErrorKey(failure('auth/email-already-in-use')), 'emailInUse');
  assert.equal(signInErrorKey(failure('auth/network-request-failed')), 'network');
  for (const code of ['auth/too-many-requests', 'auth/quota-exceeded']) assert.equal(signInErrorKey(failure(code)), 'tooMany');
  for (const code of ['auth/operation-not-allowed', 'auth/configuration-not-found', 'auth/invalid-api-key', 'auth/app-not-authorized', 'auth/unauthorized-continue-uri', 'auth/internal-error']) assert.equal(signInErrorKey(failure(code)), 'unavailable');
  assert.equal(signInErrorKey(failure('auth/weak-password')), 'weakPassword');
  for (const error of [null, undefined, 'PRIVATE_PROVIDER_DETAIL', new Error('auth/network-request-failed'), { code: 400 }, { code: 'unrecognized' }]) assert.equal(signInErrorKey(error), 'invalidCredentials');
  assert.doesNotMatch(signInHelpText('es', signInErrorKey(failure('auth/invalid-credential'))), /PRIVATE_PROVIDER_DETAIL|unknown@example/);
});

test('reset uses the injected standard SDK in the active language with the canonical login destination', async () => {
  for (const language of languages) {
    const client = auth(), calls: any[] = [], sdk: PasswordResetSdk = { async sendPasswordResetEmail(...args) { calls.push(args); } };
    const result = await requestAccountPasswordReset({ auth: client, sdk, email: ' client@example.test ', language, continueUrl: 'https://krakenpfm.ch/login?lang=de' });
    assert.deepEqual(result, { accepted: true }); assert.equal(client.languageCode, language); assert.equal(calls.length, 1);
    assert.equal(calls[0][0], client); assert.equal(calls[0][1], 'client@example.test'); assert.deepEqual(calls[0][2], { url: 'https://krakenpfm.ch/login?lang=' + language, handleCodeInApp: false });
  }
});

test('successful, missing-account and disabled-account reset requests return the exact same neutral result', async () => {
  const results = [];
  for (const code of [undefined, 'auth/user-not-found', 'auth/user-disabled']) {
    let calls = 0; const sdk: PasswordResetSdk = { async sendPasswordResetEmail() { calls++; if (code) throw failure(code); } };
    results.push(await requestAccountPasswordReset({ auth: auth(), sdk, email: 'client@example.test', language: 'es', continueUrl: 'https://krakenpfm.ch/es/login' }));
    assert.equal(calls, 1);
  }
  assert.deepEqual(results[0], results[1]); assert.deepEqual(results[1], results[2]);
});

test('network, quota and configuration failures cannot be reported as a successful reset request', async () => {
  for (const code of ['auth/network-request-failed', 'auth/too-many-requests', 'auth/operation-not-allowed', 'auth/invalid-api-key']) {
    const error = failure(code), sdk: PasswordResetSdk = { async sendPasswordResetEmail() { throw error; } };
    await assert.rejects(requestAccountPasswordReset({ auth: auth(), sdk, email: 'client@example.test', language: 'fr', continueUrl: 'https://krakenpfm.ch/fr/login' }), issue => issue === error);
  }
});

test('unsafe return destinations and invalid addresses fail before invoking the SDK', async () => {
  let calls = 0; const sdk: PasswordResetSdk = { async sendPasswordResetEmail() { calls++; } };
  for (const continueUrl of ['https://evil.example/login', 'https://krakenpfm.ch.evil.example/login', 'https://user:password@krakenpfm.ch/login', 'http://krakenpfm.ch/login', 'https://krakenpfm.ch:8443/login', 'javascript:alert(1)', '//krakenpfm.ch/login', '/login', 'https://krakenpfm.ch/login#private-token', 'https://krakenpfm.ch/login?next=https://evil.example', 'https://krakenpfm.ch/login?lang=es&lang=de', 'https://krakenpfm.ch/services', 'http://127.0.0.1.evil.example:3074/login']) {
    await assert.rejects(requestAccountPasswordReset({ auth: auth(), sdk, email: 'client@example.test', language: 'de', continueUrl }), { code: 'auth/invalid-continue-uri' });
  }
  await assert.rejects(requestAccountPasswordReset({ auth: auth(), sdk, email: 'not an email', language: 'de', continueUrl: 'https://krakenpfm.ch/login' }), { code: 'auth/invalid-email' });
  assert.equal(calls, 0);
});

test('explicit local login destinations work in tests and an unsupported language falls back to German', async () => {
  for (const continueUrl of ['http://127.0.0.1:3074/login', 'http://localhost:3074/es/login', 'http://[::1]:3074/login', 'https://www.krakenpfm.ch/login']) {
    const client = auth(); let settings: any;
    const sdk: PasswordResetSdk = { async sendPasswordResetEmail(_auth, _email, value) { settings = value; } };
    await requestAccountPasswordReset({ auth: client, sdk, email: 'client@example.test', language: 'unknown', continueUrl });
    assert.equal(client.languageCode, 'de'); assert.equal(new URL(settings.url).searchParams.get('lang'), 'de');
  }
});

function registrationFixture({ createError, profileError, verificationError, verified = false }: { createError?: Error; profileError?: Error; verificationError?: Error; verified?: boolean } = {}) {
  const calls: Array<{ kind: string; args: any[] }> = [];
  const person = { uid: 'new-customer', email: 'client@example.test', emailVerified: verified, isAnonymous: false } as User;
  const client = { languageCode: null, currentUser: null } as unknown as Auth;
  const sdk: RegistrationSdk = {
    async createUserWithEmailAndPassword(...args) {
      calls.push({ kind: 'create', args }); if (createError) throw createError;
      Object.assign(client, { currentUser: person }); return { user: person } as any;
    },
    async updateProfile(...args) { calls.push({ kind: 'profile', args }); if (profileError) throw profileError; },
    async sendEmailVerification(...args) { calls.push({ kind: 'verification', args }); if (verificationError) throw verificationError; },
  };
  return { calls, person, client, sdk };
}

test('registration automatically requests one verification email in the selected language before returning the account', async () => {
  for (const language of languages) {
    const { client, sdk, calls, person } = registrationFixture();
    const result = await registerAccountWithVerification({ auth: client, sdk, name: 'Customer', email: ' client@example.test ', password: 'not-a-real-password', language, continueUrl: 'https://krakenpfm.ch/dashboard' });
    assert.equal(result.person, person); assert.equal(result.verificationEmail, 'sent');
    assert.deepEqual(calls.map(value => value.kind), ['create', 'profile', 'verification']);
    assert.equal(calls[0].args[1], 'client@example.test'); assert.equal(client.languageCode, language);
    assert.deepEqual(calls[2].args, [person, { url: 'https://krakenpfm.ch/dashboard?lang=' + language, handleCodeInApp: false }]);
    assert.equal('password' in result, false);
  }
});

test('failed email delivery or display-name update cannot report an already-created account as a registration failure', async () => {
  for (const issue of ['profile', 'verification'] as const) {
    const { client, sdk, calls, person } = registrationFixture({ [issue + 'Error']: failure('auth/network-request-failed') });
    const result = await registerAccountWithVerification({ auth: client, sdk, name: 'Customer', email: 'client@example.test', password: 'not-a-real-password', language: 'es', continueUrl: 'https://krakenpfm.ch/es/dashboard' });
    assert.equal(result.person, person); assert.equal(result.verificationEmail, issue === 'verification' ? 'pending' : 'sent');
    assert.equal(calls.filter(value => value.kind === 'create').length, 1);
    assert.equal(calls.filter(value => value.kind === 'verification').length, 1);
    if (issue === 'verification') {
      let retries = 0;
      await requestAccountEmailVerification({ auth: client, sdk: { async sendEmailVerification() { retries++; } }, person, language: 'es', continueUrl: 'https://krakenpfm.ch/es/dashboard' });
      assert.equal(retries, 1); assert.equal(calls.filter(value => value.kind === 'create').length, 1);
    }
  }
});

test('a failed account creation sends no email, and unsafe verification URLs fail before identity creation', async () => {
  const issue = failure('auth/email-already-in-use'), fixture = registrationFixture({ createError: issue });
  await assert.rejects(registerAccountWithVerification({ auth: fixture.client, sdk: fixture.sdk, name: 'Customer', email: 'client@example.test', password: 'not-a-real-password', language: 'en', continueUrl: 'https://krakenpfm.ch/dashboard' }), error => error === issue);
  assert.deepEqual(fixture.calls.map(value => value.kind), ['create']);
  const unsafe = registrationFixture();
  for (const continueUrl of ['https://evil.example/dashboard', 'https://krakenpfm.ch/login', 'https://krakenpfm.ch/dashboard?next=https://evil.example', 'https://krakenpfm.ch/dashboard#private-token']) {
    await assert.rejects(registerAccountWithVerification({ auth: unsafe.client, sdk: unsafe.sdk, name: 'Customer', email: 'client@example.test', password: 'not-a-real-password', language: 'en', continueUrl }), { code: 'auth/invalid-continue-uri' });
  }
  assert.equal(unsafe.calls.length, 0);
});

test('verification retries require the same non-anonymous signed-in identity and skip already-verified customers', async () => {
  const { client, sdk, person, calls } = registrationFixture();
  for (const currentUser of [null, { uid: 'different-customer' }, { uid: person.uid }]) {
    Object.assign(client, { currentUser });
    const candidate = currentUser?.uid === person.uid ? { ...person, isAnonymous: true } as User : person;
    await assert.rejects(requestAccountEmailVerification({ auth: client, sdk, person: candidate, language: 'es', continueUrl: 'https://krakenpfm.ch/es/dashboard' }), { code: 'auth/user-token-expired' });
  }
  Object.assign(client, { currentUser: person });
  await requestAccountEmailVerification({ auth: client, sdk, person: { ...person, emailVerified: true } as User, language: 'es', continueUrl: 'https://krakenpfm.ch/es/dashboard' });
  assert.equal(calls.length, 0);
  const issue = failure('auth/too-many-requests');
  await assert.rejects(requestAccountEmailVerification({ auth: client, sdk: { async sendEmailVerification() { throw issue; } }, person, language: 'es', continueUrl: 'https://krakenpfm.ch/es/dashboard' }), error => error === issue);
});

test('branded reset rollout primes same-origin capture and submits only validated email and locale', async () => {
  const calls: Array<{ path: string; options: RequestInit }> = []; let firebaseSends = 0;
  const fetcher = (async (path, options) => {
    calls.push({ path: String(path), options: options || {} });
    return Response.json(String(path).endsWith('/auth-email/config') ? { enabled: true } : String(path).endsWith('/booking/config') ? { available: true } : { accepted: true }, { status: String(path).endsWith('/reset') ? 202 : 200 });
  }) as typeof fetch;
  const result = await requestAccountPasswordReset({ auth: auth(), sdk: { async sendPasswordResetEmail() { firebaseSends++; } }, email: ' branded-reset@example.test ', language: 'es', continueUrl: 'https://krakenpfm.ch/es/login', fetcher, newRequestId: () => '10000000-0000-4000-8000-000000000001' });
  assert.deepEqual(result, { accepted: true }); assert.equal(firebaseSends, 0);
  assert.deepEqual(calls.map(row => row.path), ['/api/account/auth-email/config', '/api/booking/config', '/api/account/auth-email/reset']);
  for (const { options } of calls) { assert.equal(options.credentials, 'same-origin'); assert.equal(options.cache, 'no-store'); assert.equal(options.redirect, 'error'); assert.equal(options.referrerPolicy, 'strict-origin'); }
  assert.equal(calls[2].options.method, 'POST');
  assert.deepEqual(JSON.parse(String(calls[2].options.body)), { email: 'branded-reset@example.test', language: 'es' });
  assert.deepEqual(calls[2].options.headers, { 'Content-Type': 'application/json', 'Idempotency-Key': '10000000-0000-4000-8000-000000000001' });
});

test('disabled, missing or unavailable branded config preserves the standard Firebase sender', async () => {
  for (const configuration of [{ enabled: false }, { enabled: 'true' }, { available: true }, null, 'network']) {
    let firebaseSends = 0, reads = 0;
    const fetcher = (async path => { reads++; assert.equal(path, '/api/account/auth-email/config'); if (configuration === 'network') throw Error('Transport unavailable'); return Response.json(configuration); }) as typeof fetch;
    await requestAccountPasswordReset({ auth: auth(), sdk: { async sendPasswordResetEmail() { firebaseSends++; } }, email: 'fixture@example.test', language: 'en', continueUrl: 'https://krakenpfm.ch/en/login', fetcher });
    assert.equal(reads, 1); assert.equal(firebaseSends, 1);
  }
});

test('an uncertain branded POST retries the same intent and never also invokes Firebase', async () => {
  const ids: string[] = []; let sends = 0, firebaseSends = 0, generated = 0;
  const fetcher = (async (path, options) => {
    if (String(path).endsWith('/config')) return Response.json({ enabled: true });
    ids.push((options!.headers as Record<string, string>)['Idempotency-Key']);
    sends++; if (sends === 1) throw Error('Response lost after durable commit');
    return Response.json({ accepted: true }, { status: 202 });
  }) as typeof fetch;
  const request = () => requestAccountPasswordReset({ auth: auth(), sdk: { async sendPasswordResetEmail() { firebaseSends++; } }, email: 'retry-branded@example.test', language: 'fr', continueUrl: 'https://krakenpfm.ch/fr/login', fetcher, newRequestId: () => `20000000-0000-4000-8000-${String(++generated).padStart(12, '0')}` });
  await assert.rejects(request(), { code: 'auth/network-request-failed' });
  assert.deepEqual(await request(), { accepted: true });
  assert.equal(ids[0], ids[1]); assert.equal(generated, 1);
  await request(); assert.notEqual(ids[2], ids[1]); assert.equal(generated, 2); assert.equal(firebaseSends, 0);
});

test('branded operational errors, invalid acceptance and failed capture are not reported as success or resent through Firebase', async () => {
  for (const scenario of ['capture', 'quota', 'server', 'malformed']) {
    let firebaseSends = 0, posts = 0;
    const fetcher = (async (path, options) => {
      if (String(path).endsWith('/auth-email/config')) return Response.json({ enabled: true });
      if (String(path).endsWith('/booking/config')) return Response.json({}, { status: scenario === 'capture' ? 503 : 200 });
      posts++;
      return Response.json(scenario === 'malformed' ? { ok: true } : { accepted: false }, { status: scenario === 'quota' ? 429 : scenario === 'server' ? 503 : 202 });
    }) as typeof fetch;
    await assert.rejects(requestAccountPasswordReset({ auth: auth(), sdk: { async sendPasswordResetEmail() { firebaseSends++; } }, email: scenario + '-branded@example.test', language: 'es', continueUrl: 'https://krakenpfm.ch/es/login', fetcher, newRequestId: () => '30000000-0000-4000-8000-000000000001' }), { code: scenario === 'quota' ? 'auth/too-many-requests' : 'auth/internal-error' });
    assert.equal(posts, scenario === 'capture' ? 0 : 1); assert.equal(firebaseSends, 0);
  }
});

test('branded verification targets only the same signed-in user and never puts recipient or token in a URL/body', async () => {
  const { person, client, sdk, calls: sdkCalls } = registrationFixture();
  Object.assign(client, { currentUser: person });
  const token = 'synthetic-client-token-0123456789'; let tokenReads = 0;
  Object.assign(person, { async getIdToken() { tokenReads++; return token; } });
  const requests: Array<{ path: string; options: RequestInit }> = [];
  const fetcher = (async (path, options) => { requests.push({ path: String(path), options: options || {} }); return Response.json(String(path).endsWith('/config') ? { enabled: true } : { accepted: true }, { status: String(path).endsWith('/verify') ? 202 : 200 }); }) as typeof fetch;
  await requestAccountEmailVerification({ auth: client, sdk, person, language: 'pt', continueUrl: 'https://krakenpfm.ch/pt/dashboard', fetcher, newRequestId: () => '40000000-0000-4000-8000-000000000001' });
  assert.equal(tokenReads, 1); assert.equal(sdkCalls.length, 0);
  assert.deepEqual(requests.map(row => row.path), ['/api/account/auth-email/config', '/api/booking/config', '/api/account/auth-email/verify']);
  const last = requests[2];
  assert.deepEqual(JSON.parse(String(last.options.body)), { language: 'pt' });
  assert.equal((last.options.headers as Record<string, string>).Authorization, 'Bearer ' + token);
  assert.ok(!JSON.stringify(requests.map(row => ({ path: row.path, body: row.options.body }))).includes(token));
  assert.ok(!JSON.stringify(requests.map(row => ({ path: row.path, body: row.options.body }))).includes(person.email!));
});

test('switching accounts while preparing branded verification stops before token use or submission', async () => {
  const { person, client, sdk } = registrationFixture(); Object.assign(client, { currentUser: person });
  let tokenReads = 0, posts = 0;
  Object.assign(person, { async getIdToken() { tokenReads++; return 'synthetic-client-token-0123456789'; } });
  const fetcher = (async (path, options) => {
    if (String(path).endsWith('/booking/config')) Object.assign(client, { currentUser: { uid: 'another-account' } });
    if (options?.method === 'POST') posts++;
    return Response.json({ enabled: true });
  }) as typeof fetch;
  await assert.rejects(requestAccountEmailVerification({ auth: client, sdk, person, language: 'es', continueUrl: 'https://krakenpfm.ch/es/dashboard', fetcher }), { code: 'auth/user-token-expired' });
  assert.equal(posts, 0); assert.equal(tokenReads, 0);
});

test('an uncertain reset remains pinned to branded delivery across a disabled or unavailable config', async () => {
  for (const outage of ['disabled', 'unavailable']) {
    let configReads = 0, posts = 0, firebaseSends = 0, idsGenerated = 0;
    const ids: string[] = [];
    const fetcher = (async (path, options) => {
      if (String(path).endsWith('/auth-email/config')) {
        configReads++;
        if (configReads > 1 && outage === 'unavailable') throw Error('Config unavailable');
        return Response.json({ enabled: configReads === 1 });
      }
      if (String(path).endsWith('/booking/config')) return Response.json({ available: true });
      posts++; ids.push((options!.headers as Record<string, string>)['Idempotency-Key']);
      if (posts === 1) throw Error('Response lost after commit');
      return Response.json({ accepted: true }, { status: 202 });
    }) as typeof fetch;
    const request = () => requestAccountPasswordReset({ auth: auth(), sdk: { async sendPasswordResetEmail() { firebaseSends++; } }, email: 'pinned-reset-' + outage + '@example.test', language: 'es', continueUrl: 'https://krakenpfm.ch/es/login', fetcher, newRequestId: () => { idsGenerated++; return '50000000-0000-4000-8000-000000000001'; } });
    await assert.rejects(request(), { code: 'auth/network-request-failed' });
    assert.deepEqual(await request(), { accepted: true });
    assert.equal(configReads, 1, 'Pending intent bypasses config provider selection');
    assert.equal(posts, 2); assert.equal(ids[0], ids[1]); assert.equal(idsGenerated, 1); assert.equal(firebaseSends, 0);
    // Once accepted, a later explicit request may safely consult the rollout again.
    await request(); assert.equal(configReads, 2); assert.equal(firebaseSends, 1);
  }
});

test('an uncertain verification remains pinned to the same branded intent across config outage or disablement', async () => {
  for (const outage of ['disabled', 'unavailable']) {
    const { client, person } = registrationFixture(); Object.assign(client, { currentUser: person });
    Object.assign(person, { uid: 'pinned-verify-' + outage, async getIdToken() { return 'synthetic-client-token-0123456789'; } });
    let configReads = 0, posts = 0, firebaseSends = 0, idsGenerated = 0;
    const ids: string[] = [];
    const fetcher = (async (path, options) => {
      if (String(path).endsWith('/auth-email/config')) {
        configReads++;
        if (configReads > 1 && outage === 'unavailable') throw Error('Config unavailable');
        return Response.json({ enabled: configReads === 1 });
      }
      if (String(path).endsWith('/booking/config')) return Response.json({ available: true });
      posts++; ids.push((options!.headers as Record<string, string>)['Idempotency-Key']);
      if (posts === 1) throw Error('Response lost after commit');
      return Response.json({ accepted: true }, { status: 202 });
    }) as typeof fetch;
    const request = () => requestAccountEmailVerification({ auth: client, sdk: { async sendEmailVerification() { firebaseSends++; } }, person, language: 'es', continueUrl: 'https://krakenpfm.ch/es/dashboard', fetcher, newRequestId: () => { idsGenerated++; return '60000000-0000-4000-8000-000000000001'; } });
    await assert.rejects(request(), { code: 'auth/network-request-failed' });
    assert.deepEqual(await request(), { accepted: true });
    assert.equal(configReads, 1); assert.equal(posts, 2); assert.equal(ids[0], ids[1]); assert.equal(idsGenerated, 1); assert.equal(firebaseSends, 0);
    await request(); assert.equal(configReads, 2); assert.equal(firebaseSends, 1);
  }
});
