import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { brandedAuthActionUrl, createAuthEmailHandlers, createAuthEmailService } from '../server/auth-email.ts';
import { renderAuthEmail } from '../server/auth-email-template.ts';
import { createFirestoreAuthEmailStore, type AuthEmailJob, type AuthEmailStore, type AuthEmailStatus } from '../server/auth-email-store.ts';
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };

const start = Date.parse('2026-11-29T11:00:00Z'), secret = 'synthetic-auth-mail-secret-'.repeat(3), email = 'customer@example.test';
const code = 'synthetic-private-action-code-0123456789';
const providerLink = (purpose: 'reset' | 'verify' = 'reset') => `https://${firebaseConfig.authDomain}/__/auth/action?apiKey=${firebaseConfig.apiKey}&mode=${purpose === 'reset' ? 'resetPassword' : 'verifyEmail'}&oobCode=${code}&continueUrl=https%3A%2F%2Funtrusted.invalid%2Fshould-never-appear`;
function memoryStore() {
  const jobs = new Map<string, AuthEmailJob>(), rates = new Map<string, { count: number; expiresAt: number }>();
  const store: AuthEmailStore = {
    async enqueue(job, limits) {
      const previous = jobs.get(job.id); if (previous) return previous.fingerprint === job.fingerprint ? 'duplicate' : 'conflict';
      let ip = false, recipient = false;
      for (const limit of limits) { const old = rates.get(limit.id), row = old && old.expiresAt > job.createdAt ? { ...old, count: old.count + 1 } : { count: 1, expiresAt: job.createdAt + limit.windowMs }; rates.set(limit.id, row); if (row.count > limit.limit) { if (limit.scope === 'ip') ip = true; else recipient = true; } }
      if (ip) return 'ip_limited'; if (recipient) return 'recipient_limited'; jobs.set(job.id, structuredClone(job)); return 'queued';
    },
    async get(id) { return structuredClone(jobs.get(id) || null); },
    async claim(id, now, claim) { const old = jobs.get(id); if (!old) return null;
      if (['preparing', 'sending'].includes(old.status) && old.leaseUntil! <= now) { old.status = old.status === 'sending' ? 'delivery_unknown' : old.expiresAt <= now ? 'expired' : old.attempts < 3 ? 'queued' : 'preparation_failed'; old.dueAt = now; }
      if (old.status !== 'queued' || old.dueAt > now) return null; if (old.expiresAt <= now) { old.status = 'expired'; return null; } const next = { ...old, status: 'preparing' as const, attempts: old.attempts + 1, claim, leaseUntil: now + 120_000 }; jobs.set(id, next); return structuredClone(next); },
    async sending(id, claim, now) { const row = jobs.get(id); if (row?.status !== 'preparing' || row.claim !== claim || row.expiresAt <= now) return false; jobs.set(id, { ...row, status: 'sending', leaseUntil: now + 60_000 }); return true; },
    async finish(id, claim, status, fields = {}) { const row = jobs.get(id); if (!row || !['preparing', 'sending'].includes(row.status) || row.claim !== claim) return; const next = { ...row, ...fields, status }; delete next.claim; delete next.leaseUntil; jobs.set(id, next); },
    async due(now, limit) { for (const row of jobs.values()) if (['preparing', 'sending'].includes(row.status) && row.leaseUntil! <= now) { row.status = row.status === 'sending' ? 'delivery_unknown' : row.expiresAt <= now ? 'expired' : row.attempts < 3 ? 'queued' : 'preparation_failed'; row.dueAt = now; } return [...jobs.values()].filter(row => row.status === 'queued' && row.dueAt <= now).slice(0, limit); },
  };
  return { store, jobs, rates };
}
function fixture(extra: { state?: 'missing' | 'disabled' | 'verified' | 'suppressed' | 'moved'; send?: (message: any) => Promise<any>; link?: string; flag?: string; schedule?: boolean; capture?: boolean } = {}) {
  let now = start, responded = false;
  const memory = memoryStore(), sent: any[] = [], generated: any[] = [], lookups: string[] = [], verified: any[] = [], background: Promise<unknown>[] = [];
  const provider = { app: { options: { projectId: firebaseConfig.projectId } },
    async verifyIdToken(token: string, revoked: boolean) { verified.push([token, revoked]); return { uid: 'customer-uid', email, firebase: { sign_in_provider: 'password' } }; },
    async getUserByEmail(address: string) { assert.equal(responded, true, 'account lookup must follow neutral HTTP acknowledgement'); lookups.push(address); if (extra.state === 'missing') throw { code: 'auth/user-not-found' }; return { uid: extra.state === 'moved' ? 'different-uid' : 'customer-uid', email: address, disabled: extra.state === 'disabled', emailVerified: extra.state === 'verified' }; },
    async generatePasswordResetLink(address: string, settings: any) { generated.push({ purpose: 'reset', address, settings }); return extra.link || providerLink(); },
    async generateEmailVerificationLink(address: string, settings: any) { generated.push({ purpose: 'verify', address, settings }); return extra.link || providerLink('verify'); },
  };
  const sendEmail = async (message: any) => { sent.push(message); return extra.send ? extra.send(message) : { id: 'synthetic-provider-id' }; };
  const runtime = { origin: 'https://krakenpfm.ch', emailReady: true, secret, sendEmail, store: { isEmailSuppressed: async () => extra.state === 'suppressed' } };
  const options = { env: { AUTH_BRANDED_EMAILS_ENABLED: extra.flag ?? 'true' }, getRuntime: async () => runtime, getAuth: async () => provider, store: memory.store, validCapture: () => extra.capture !== false,
    schedule: extra.schedule === false ? undefined : (work: Promise<unknown>) => { background.push(work); return true; }, clock: () => now, wait: async (delay: number) => { now += delay; } };
  const handlers = createAuthEmailHandlers(options);
  async function invoke(path = 'reset', body: any = { email, language: 'es' }, overrides: Record<string, string> = {}, key: string = randomUUID(), method = 'POST') {
    responded = false;
    const values: Record<string, string> = { origin: runtime.origin, 'content-type': 'application/json', 'idempotency-key': key, authorization: 'Bearer synthetic.firebase.token.long-enough', ...overrides };
    const res: any = { code: 200, headers: {}, set(value: any, second?: any) { if (typeof value === 'string') this.headers[value] = second; else Object.assign(this.headers, value); return this; }, status(value: number) { this.code = value; return this; }, json(value: any) { responded = true; this.body = value; return this; } };
    await handlers.middleware({ path: '/api/account/auth-email/' + path, method, body, socket: { remoteAddress: '127.0.0.1' }, get: (name: string) => values[name.toLowerCase()], is: (type: string) => type === values['content-type'] } as any, res, () => { throw Error('Unexpected fallthrough'); });
    return res;
  }
  return { ...memory, options, handlers, invoke, provider, sent, generated, lookups, verified, background, runtime, setTime(value: number) { now = value; }, responded() { responded = true; }, async finish() { await Promise.all(background); } };
}

test('branded mail defaults off and cannot expose server configuration or enable without ready dependencies', async () => {
  for (const flags of [{ flag: 'false' }, { flag: '' }, { schedule: false }]) { const f = fixture(flags); const response = await f.invoke('config', undefined, {}, undefined, 'GET'); assert.deepEqual(response.body, { enabled: false, provider: null }); assert.equal(f.lookups.length, 0); assert.equal((await f.invoke()).code, 503); }
  const f = fixture(); f.runtime.emailReady = false; assert.equal((await f.invoke('config', undefined, {}, undefined, 'GET')).body.enabled, false);
  const g = fixture(), config = await g.invoke('config', undefined, {}, undefined, 'GET'); assert.deepEqual(config.body, { enabled: true, provider: 'resend' }); assert.doesNotMatch(JSON.stringify(config.body), /secret|firebase|API|customer|uid|noreply/i); assert.match(config.headers['Cache-Control'], /no-store/);
});

test('Origin, booking CSRF capture, JSON/schema, email types and idempotency key are checked before account lookup or queue mutation', async () => {
  const f = fixture();
  for (const headers of [{ origin: 'https://outside.invalid' }, { origin: '' }, { 'content-type': 'text/plain' }]) assert.ok([403, 415].includes((await f.invoke('reset', { email, language: 'es' }, headers)).code));
  for (const value of [null, {}, { email: 123, language: 'es' }, { email: {}, language: 'es' }, { email, language: 'unknown' }, { email: 'invalid', language: 'es' }, { email, language: 'es', continueUrl: 'https://outside.invalid' }]) assert.equal((await f.invoke('reset', value)).code, 400);
  assert.equal((await f.invoke('reset', { email, language: 'es' }, {}, 'short')).code, 400);
  assert.equal((await fixture({ capture: false }).invoke()).code, 403); assert.equal(f.jobs.size, 0); assert.equal(f.lookups.length, 0);
});

test('reset responses are identical for existing, missing, disabled and suppressed recipients; lookup starts only after202', async () => {
  const responses = [];
  for (const state of [undefined, 'missing', 'disabled', 'suppressed'] as const) {
    const f = fixture({ state }), result = await f.invoke(); responses.push({ code: result.code, body: result.body }); await f.finish();
    assert.equal(f.lookups.length, 1); assert.equal(f.sent.length, state ? 0 : 1); assert.equal(f.jobs.size, 1);
    assert.equal([...f.jobs.values()][0].status, state ? 'ignored' : 'sent');
    assert.doesNotMatch(JSON.stringify([...f.jobs.values()]), /oobCode|synthetic-private-action|\/auth\/action|html|password/i);
  }
  assert.ok(responses.every(value => JSON.stringify(value) === JSON.stringify(responses[0]))); assert.deepEqual(responses[0], { code: 202, body: { accepted: true } });
});

test('verification accepts no recipient override and only sends to the revoked-token-checked identity that still owns that email', async () => {
  const f = fixture(); assert.equal((await f.invoke('verify', { language: 'es', email: 'other@example.test' })).code, 400);
  assert.equal((await f.invoke('verify', { language: 'es' }, { authorization: '' })).code, 401);
  const result = await f.invoke('verify', { language: 'fr' }); assert.equal(result.code, 202); await f.finish();
  assert.equal(f.sent.length, 1); assert.equal(f.sent[0].to, email); assert.equal(f.sent[0].headers['Content-Language'], 'fr'); assert.equal(f.generated[0].purpose, 'verify'); assert.equal(f.verified[0][1], true);
  for (const state of ['verified', 'moved'] as const) { const g = fixture({ state }); assert.equal((await g.invoke('verify', { language: 'es' })).code, 202); await g.finish(); assert.equal(g.sent.length, 0); assert.equal(g.generated.length, 0); }
});

test('durable idempotency across requests sends once; content conflicts cannot silently select another locale', async () => {
  const f = fixture(), key = randomUUID();
  const first = await f.invoke('reset', { email, language: 'es' }, {}, key); const replay = await f.invoke('reset', { email, language: 'es' }, {}, key); await f.finish();
  assert.deepEqual(replay.body, first.body); assert.equal(f.sent.length, 1); assert.equal(f.jobs.size, 1); assert.equal(f.lookups.length, 1);
  assert.equal((await f.invoke('reset', { email, language: 'de' }, {}, key)).code, 409);
});

test('recipient limits remain neutral and IP limits stop enumeration/spam before lookup', async () => {
  const f = fixture(); for (let i = 0; i < 5; i++) { assert.equal((await f.invoke()).code, 202); await f.finish(); } assert.equal(f.sent.length, 3); assert.equal(f.lookups.length, 3);
  const g = fixture(); for (let i = 0; i < 10; i++) { assert.equal((await g.invoke('reset', { email: `client-${i}@example.test`, language: 'de' })).code, 202); await g.finish(); }
  const rejected = await g.invoke('reset', { email: 'client-new@example.test', language: 'de' }); assert.equal(rejected.code, 429); assert.equal(g.jobs.size, 10); assert.equal(g.lookups.length, 10); assert.equal(rejected.headers['Retry-After'], '3600');
});

test('only validated provider capabilities are rebuilt on the fixed Kraken action page and no provider continuation survives', () => {
  const result = new URL(brandedAuthActionUrl(providerLink(), 'reset', 'es')); assert.equal(result.origin, 'https://krakenpfm.ch'); assert.equal(result.pathname, '/auth/action'); assert.equal(result.searchParams.get('lang'), 'es'); assert.equal(result.searchParams.get('oobCode'), code); assert.equal(result.searchParams.has('continueUrl'), false);
  for (const raw of [providerLink().replace('https:', 'http:'), providerLink().replace(firebaseConfig.authDomain, firebaseConfig.authDomain + '.evil.invalid'), providerLink().replace('/__/auth/action', '/arbitrary'), providerLink().replace(firebaseConfig.apiKey, 'wrong-project'), providerLink().replace('resetPassword', 'signIn'), providerLink() + '&mode=resetPassword', providerLink() + '&oobCode=another-private-code', providerLink() + '&tenantId=foreign', providerLink().replace(code, 'short'), providerLink() + '#private', providerLink().replace('https://', 'https://user:password@')]) assert.throws(() => brandedAuthActionUrl(raw, 'reset', 'es'));
});

test('all twelve auth templates use Kraken branding, ReplyKai, native script language and fixed safe links without invented expiry', () => {
  for (const language of ['de', 'en', 'es', 'pt', 'it', 'fr'] as const) for (const purpose of ['reset', 'verify'] as const) {
    const url = brandedAuthActionUrl(providerLink(purpose), purpose, language), rendered = renderAuthEmail({ purpose, language, email, url, idempotencyKey: 'synthetic-safe-key' });
    assert.equal(rendered.from, 'Kraken PFM <noreply@krakenpfm.ch>'); assert.equal(rendered.replyTo, 'kai@krakenpfm.ch'); assert.equal(rendered.headers['Content-Language'], language); assert.match(rendered.html, new RegExp('<html lang="' + language + '"')); assert.ok(rendered.text.includes(url));
    assert.doesNotMatch(rendered.subject + rendered.text, /vivid-kite|Firebase|untrusted.invalid|24 hours|60 minutes|15 Minuten|15 minutos/); assert.match(rendered.text, /09:00–19:00/);
    assert.throws(() => renderAuthEmail({ purpose, language, email, url: url.replace('krakenpfm.ch', 'evil.invalid'), idempotencyKey: 'test' }));
  }
});

test('definitively rejected transient transport retries safely with newly generated code and a fresh attempt key; unknown delivery never retries', async () => {
  let count = 0; const f = fixture({ send: async () => { if (++count === 1) throw { definitelyNotSent: true, retryable: true, retryAfterMs: 1 }; return { id: 'accepted-after-known-rejection' }; } });
  await f.invoke(); await f.finish(); assert.equal(f.sent.length, 2); assert.equal(f.generated.length, 2); assert.notEqual(f.sent[0].idempotencyKey, f.sent[1].idempotencyKey); assert.equal([...f.jobs.values()][0].status, 'sent');
  const g = fixture({ send: async () => { throw Error('Private token/provider details must not persist'); } }); await g.invoke(); await g.finish(); await g.handlers.runDue();
  assert.equal(g.sent.length, 1); assert.equal([...g.jobs.values()][0].status, 'delivery_unknown'); assert.equal([...g.jobs.values()][0].failure, 'PROVIDER_OUTCOME_UNKNOWN'); assert.doesNotMatch(JSON.stringify([...g.jobs.values()]), /Private token/);
});

test('IAM/link preparation failures remain safe, expire queued intents, and cannot invent successful delivery', async () => {
  const f = fixture(); f.provider.generatePasswordResetLink = async () => { throw { code: 'auth/insufficient-permission', message: 'PRIVATE PROVIDER DETAILS' }; }; assert.equal((await f.invoke()).code, 202); await f.finish();
  assert.equal([...f.jobs.values()][0].status, 'preparation_failed'); assert.equal(f.sent.length, 0); assert.doesNotMatch(JSON.stringify([...f.jobs.values()]), /PRIVATE PROVIDER/);
  const g = fixture({ link: providerLink().replace(firebaseConfig.apiKey, 'foreign-project') }); await g.invoke(); await g.finish(); assert.equal(g.sent.length, 0); assert.equal([...g.jobs.values()][0].status, 'preparation_failed');
  const h = fixture(); h.responded(); const service = createAuthEmailService({ store: h.store, provider: h.provider, secret, sendEmail: async () => { throw Error('Should not send an expired intent'); }, clock: () => start + 16 * 60_000 });
  const id = randomUUID(); h.jobs.set(id, { id, purpose: 'reset', email, language: 'es', fingerprint: 'synthetic', status: 'queued', attempts: 0, createdAt: start, dueAt: start, expiresAt: start + 15 * 60_000 }); await service.dispatch(id); assert.equal(h.jobs.get(id)?.status, 'expired'); assert.equal(h.lookups.length, 0);
});

test('lost in-flight transport becomes unknown while pre-transport interruption can recover without replaying a sent email', async () => {
  const f = fixture(); f.responded();
  for (const [id, status] of [['pre', 'preparing'], ['post', 'sending']] as Array<[string, AuthEmailStatus]>) f.jobs.set(id, { id, purpose: 'reset', email, language: 'es', fingerprint: 'synthetic', status, attempts: 1, createdAt: start, dueAt: start, expiresAt: start + 15 * 60_000, leaseUntil: start - 1, claim: 'old-claim' });
  await f.handlers.runDue(); assert.equal(f.jobs.get('pre')?.status, 'sent'); assert.equal(f.jobs.get('post')?.status, 'delivery_unknown'); assert.equal(f.sent.length, 1);
});

test('targeted retry itself recovers only an expired pre-transport lease and rejects a resumed obsolete worker', async () => {
  const f = fixture(); f.responded(); const id = randomUUID();
  f.jobs.set(id, { id, purpose: 'reset', email, language: 'es', fingerprint: 'synthetic', status: 'preparing', attempts: 1, createdAt: start, dueAt: start, expiresAt: start + 15 * 60_000, leaseUntil: start - 1, claim: 'obsolete-worker' });
  const service = createAuthEmailService({ store: f.store, provider: f.provider, secret, sendEmail: async message => { f.sent.push(message); return { id: 'accepted' }; }, clock: () => start });
  await service.drain(id); assert.equal(f.jobs.get(id)?.status, 'sent'); assert.equal(f.sent.length, 1); assert.equal(await f.store.sending(id, 'obsolete-worker', start), false);
  f.jobs.set('uncertain', { ...f.jobs.get(id)!, id: 'uncertain', status: 'sending', leaseUntil: start - 1, claim: 'lost-provider-attempt' });
  await service.drain('uncertain'); assert.equal(f.jobs.get('uncertain')?.status, 'delivery_unknown'); assert.equal(f.sent.length, 1);
});

/** Execute the real store adapter against transactional document/query semantics,
 * not a second AuthEmailStore implementation. This is not a cloud emulator test. */
function transactionalFirestore() {
  const rows = new Map<string, any>(); let tail: Promise<any> = Promise.resolve();
  let onQuery: ((collection: string, filters: any[]) => void) | null = null;
  const ref = (path: string): any => ({ path, id: path.split('/').at(-1), async get() { return snapshot(path); } });
  const snapshot = (path: string) => ({ ref: ref(path), id: path.split('/').at(-1), data: () => structuredClone(rows.get(path)) });
  function write(path: string, value: any, merge = false) {
    const target = merge ? { ...rows.get(path) } : {};
    for (const [key, item] of Object.entries(value)) {
      if (item && typeof (item as any).isEqual === 'function' && (item as any).isEqual(FieldValue.delete())) delete target[key];
      else target[key] = structuredClone(item);
    }
    rows.set(path, target);
  }
  function query(collection: string, filters: any[] = [], maximum = Infinity, ordering = ''): any {
    return { doc: (id: string) => ref(collection + '/' + id), where: (field: string, op: string, value: any) => query(collection, [...filters, [field, op, value]], maximum, ordering),
      limit: (value: number) => query(collection, filters, value, ordering), orderBy: (field: string) => query(collection, filters, maximum, field),
      async get() {
        let selected = [...rows.entries()].filter(([path, row]) => path.startsWith(collection + '/') && filters.every(([field, op, value]) => op === '==' ? row[field] === value : row[field] !== undefined && row[field] <= value));
        if (ordering) selected.sort((a, b) => a[1][ordering] - b[1][ordering]);
        const result = { docs: selected.slice(0, maximum).map(([path]) => snapshot(path)) }; onQuery?.(collection, filters); return result;
      } };
  }
  const db: any = { collection: (name: string) => query(name), runTransaction(work: any) {
    const run = tail.then(() => work({ get: async (doc: any) => snapshot(doc.path), set: (doc: any, value: any) => write(doc.path, value), update: (doc: any, value: any) => write(doc.path, value, true),
      create: (doc: any, value: any) => { assert.equal(rows.has(doc.path), false); write(doc.path, value); }, delete: (doc: any) => rows.delete(doc.path) }));
    tail = run.catch(() => undefined); return run;
  } };
  return { db, rows, onQuery(value: typeof onQuery) { onQuery = value; } };
}
const storedJob = (id: string): AuthEmailJob => ({ id, purpose: 'reset', email, language: 'es', fingerprint: 'synthetic-fingerprint', status: 'queued', attempts: 0, createdAt: start, dueAt: start, expiresAt: start + 15 * 60_000 });

test('real Firestore adapter serializes duplicate enqueue/competing claims and rejects a resumed obsolete worker', async () => {
  const f = transactionalFirestore(), store = createFirestoreAuthEmailStore(f.db), job = storedJob('actual-store-job');
  const results = await Promise.all([store.enqueue(job, []), store.enqueue(job, [])]); assert.deepEqual(results.sort(), ['duplicate', 'queued']);
  const claims = await Promise.all([store.claim(job.id, start, 'worker-one'), store.claim(job.id, start, 'worker-two')]); assert.equal(claims.filter(Boolean).length, 1);
  const old = claims.find(Boolean)!, recovered = await store.claim(job.id, start + 121_000, 'recovered-worker'); assert.equal(recovered?.claim, 'recovered-worker'); assert.equal(recovered?.attempts, 2);
  assert.equal(await store.sending(job.id, old.claim!, start + 121_000), false); assert.equal(await store.sending(job.id, 'recovered-worker', start + 121_000), true);
  await store.finish(job.id, old.claim!, 'sent', { providerId: 'obsolete-result' }); assert.equal((await store.get(job.id))?.status, 'sending');
  await store.finish(job.id, 'recovered-worker', 'sent', { providerId: 'accepted-current' }); assert.equal((await store.get(job.id))?.providerId, 'accepted-current');
});

test('real Firestore adapter makes stale sending terminal unknown and does not consume a new claim or send again', async () => {
  const f = transactionalFirestore(), store = createFirestoreAuthEmailStore(f.db), job = storedJob('uncertain-real-store'); await store.enqueue(job, []);
  await store.claim(job.id, start, 'transport-worker'); await store.sending(job.id, 'transport-worker', start);
  assert.equal(await store.claim(job.id, start + 61_000, 'must-not-send'), null); assert.equal((await store.get(job.id))?.status, 'delivery_unknown');
  assert.equal((await store.due(start + 62_000, 5)).length, 0); await store.finish(job.id, 'transport-worker', 'sent', { providerId: 'late-result' }); assert.equal((await store.get(job.id))?.status, 'delivery_unknown');
});

test('real Firestore maintenance purges a bounded eligible batch and rechecks a renewed rate bucket before deletion', async () => {
  const f = transactionalFirestore(), store = createFirestoreAuthEmailStore(f.db);
  for (const collection of ['kraken_auth_email_outbox', 'kraken_auth_email_rates']) for (let i = 0; i < 25; i++) f.rows.set(collection + '/old-' + i, { status: 'sent', deleteAfter: new Date(start - 1000) });
  let renewed = false; f.onQuery((collection, filters) => {
    if (!renewed && collection === 'kraken_auth_email_rates' && filters.some(([key]) => key === 'deleteAfter')) { renewed = true; f.rows.set(collection + '/old-0', { count: 1, expiresAt: start + 3_600_000, deleteAfter: new Date(start + 86_400_000) }); }
  });
  await store.due(start, 5);
  assert.equal([...f.rows.keys()].filter(key => key.startsWith('kraken_auth_email_outbox/')).length, 5);
  assert.equal([...f.rows.keys()].filter(key => key.startsWith('kraken_auth_email_rates/')).length, 6);
  assert.equal(f.rows.get('kraken_auth_email_rates/old-0').expiresAt, start + 3_600_000);
  const job = storedJob('rate-test'); assert.equal(await store.enqueue(job, [{ id: 'actual-rate', limit: 1, windowMs: 3_600_000, scope: 'ip' }]), 'queued');
  assert.equal(await store.enqueue(storedJob('second-rate-test'), [{ id: 'actual-rate', limit: 1, windowMs: 3_600_000, scope: 'ip' }]), 'ip_limited');
});
