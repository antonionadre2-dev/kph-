import test from 'node:test';
import assert from 'node:assert/strict';
import { createInvoicePaymentAccess, InvoicePaymentAccessError, INVOICE_PAYMENT_GUEST_TTL_MS, INVOICE_PAYMENT_LOCATOR_TTL_MS,
  INVOICE_PAYMENT_OTP_TTL_MS, type InvoicePaymentAccessStore, type InvoicePaymentBinding, type InvoicePaymentChallenge } from '../server/invoice-payment-access.ts';

const secret = 'synthetic-invoice-access-key-with-more-than-32-characters';
const start = Date.parse('2026-12-06T18:00:00Z');
const binding: InvoicePaymentBinding = { invoiceId: 'TEST-R-2026-0001', agreementHash: 'a'.repeat(64), version: 1, mode: 'test', email: 'customer-b@example.test', status: 'open' };
const identity = { uid: 'synthetic_customer_b', email: binding.email, verified: true };
const source = 'synthetic-client-source';
const denied = (error: unknown) => error instanceof InvoicePaymentAccessError && error.code === 'INVOICE_PAYMENT_ACCESS_UNAVAILABLE' && error.status === 404;
const pair = (cookie: string) => cookie.split(';', 1)[0];

function fixture(options: { sendFailure?: boolean; secret?: string } = {}) {
  let now = start, queue = Promise.resolve();
  const challenges = new Map<string, InvoicePaymentChallenge>(), sends: any[] = [], rates = new Map<string, { start: number; count: number }>();
  const store: InvoicePaymentAccessStore = {
    async consumeRate(key, instant, windowMs, limit) {
      const previous = rates.get(key), value = previous && instant - previous.start < windowMs ? { ...previous, count: previous.count + 1 } : { start: instant, count: 1 };
      rates.set(key, value); return value.count <= limit;
    },
    async createChallenge(record) { assert.equal(challenges.has(record.id), false); challenges.set(record.id, structuredClone(record)); },
    async transactChallenge<T>(id: string, change: (record: InvoicePaymentChallenge | null) => { next: InvoicePaymentChallenge | null; result: T }): Promise<T> {
      let unlock!: () => void; const previous = queue; queue = new Promise<void>(resolve => { unlock = resolve; }); await previous;
      try { const { next, result } = change(structuredClone(challenges.get(id) || null)); if (next) challenges.set(id, structuredClone(next)); else challenges.delete(id); return result; }
      finally { unlock(); }
    },
  };
  const service = createInvoicePaymentAccess({ secret: options.secret ?? secret, store, clock: () => now,
    async sendCode(message) { sends.push(structuredClone(message)); if (options.sendFailure) throw new Error('synthetic delivery failure'); } });
  return { service, challenges, sends, rates, store, advance(ms: number) { now += ms; }, now: () => now };
}
async function verifiedGuest(f = fixture(), subject = binding) {
  const locator = f.service.issueLocator(subject), challenge = await f.service.beginGuestVerification({ locator, binding: subject, rateKey: source });
  const proof = await f.service.verifyGuestCode({ locator, binding: subject, challengeId: challenge.challengeId, code: f.sends[0].code, rateKey: source });
  return { f, locator, challenge, proof };
}

test('locator is opaque lowercase authenticated encryption, bounded to sixty days and never contains contact or invoice identifiers', () => {
  const f = fixture(), locator = f.service.issueLocator(binding, INVOICE_PAYMENT_LOCATOR_TTL_MS * 2);
  assert.match(locator, /^[a-f0-9]+$/); assert.equal(locator.toLowerCase(), locator);
  assert.doesNotMatch(locator, /customer-b|TEST-R|example/);
  assert.doesNotMatch(Buffer.from(locator, 'hex').toString('utf8'), /customer-b|TEST-R|example/);
  assert.deepEqual(f.service.inspectLocator(locator), { invoiceId: binding.invoiceId, agreementHash: binding.agreementHash, version: 1, mode: 'test', ownerUid: null, issuedAt: start, expiresAt: start + INVOICE_PAYMENT_LOCATOR_TTL_MS });
  assert.equal(f.service.authorize({ locator, binding, identity }).verifiedBy, 'account');
  f.advance(INVOICE_PAYMENT_LOCATOR_TTL_MS);
  assert.throws(() => f.service.inspectLocator(locator), denied);
  assert.throws(() => f.service.authorize({ locator, binding, identity }), denied);
});

test('locator alone has no data authority; an unverified or different account cannot use it', () => {
  const f = fixture(), locator = f.service.issueLocator(binding);
  assert.throws(() => f.service.authorize({ locator, binding }), denied);
  assert.throws(() => f.service.authorize({ locator, binding, identity: { ...identity, verified: false } }), denied);
  assert.throws(() => f.service.authorize({ locator, binding, identity: { ...identity, email: 'customer-a@example.test' } }), denied);
  assert.equal(f.service.authorize({ locator, binding, identity: { ...identity, email: ' CUSTOMER-B@EXAMPLE.TEST ' } }).verifiedBy, 'account');
});

test('tampering, purpose/key changes, wrong invoice/version/agreement/mode and terminal invoice state fail closed', async () => {
  const { f, locator, proof } = await verifiedGuest();
  const corrupt = locator.slice(0, -1) + (locator.endsWith('a') ? 'b' : 'a');
  for (const value of ['', corrupt, locator.toUpperCase(), pair(proof.cookie).split('=')[1], 'z'.repeat(120), 'a'.repeat(5000)]) {
    assert.throws(() => f.service.authorize({ locator: value, binding, identity }), denied);
  }
  const other = fixture({ secret: 'another-synthetic-invoice-key-over-32-characters' });
  assert.throws(() => other.service.authorize({ locator, binding, identity }), denied);
  for (const change of [{ invoiceId: 'TEST-R-2026-0002' }, { version: 2 }, { agreementHash: 'b'.repeat(64) }, { mode: 'live' as const }, { status: 'paid' }, { status: 'void' }, { status: 'refunded' }]) {
    assert.throws(() => f.service.authorize({ locator, binding: { ...binding, ...change }, identity }), denied);
  }
});

test('guest verification stores only a code HMAC and releases an invoice-scoped secure thirty-minute cookie', async () => {
  const { f, locator, challenge, proof } = await verifiedGuest();
  assert.equal(challenge.status, 'accepted'); assert.equal(challenge.expiresAt, start + INVOICE_PAYMENT_OTP_TTL_MS);
  assert.equal(f.sends.length, 1); assert.match(f.sends[0].code, /^\d{6}$/); assert.equal(f.sends[0].email, binding.email);
  const record = f.challenges.get(challenge.challengeId)!;
  assert.match(record.codeHash, /^[a-f0-9]{64}$/); assert.notEqual(record.codeHash, f.sends[0].code); assert.equal(record.state, 'consumed');
  assert.doesNotMatch(JSON.stringify([...f.challenges.values()]), /customer-b|example|TEST-R/);
  assert.doesNotMatch(JSON.stringify([...f.rates.keys()]), /customer-b|example|synthetic-client-source/);
  for (const attribute of ['Max-Age=1800', 'Path=/api/booking/invoice-payment', 'HttpOnly', 'Secure', 'SameSite=Strict']) assert.ok(proof.cookie.includes(attribute));
  assert.equal(proof.expiresAt, start + INVOICE_PAYMENT_GUEST_TTL_MS);
  assert.equal(f.service.authorize({ locator, binding, cookieHeader: pair(proof.cookie) }).verifiedBy, 'mailbox');
  assert.throws(() => f.service.authorize({ locator, binding, identity: { ...identity, email: 'customer-a@example.test' }, cookieHeader: pair(proof.cookie) }), denied);
  assert.throws(() => f.service.authorize({ locator, binding: { ...binding, email: 'other@example.test' }, cookieHeader: pair(proof.cookie) }), denied);
});

test('guest cookie rejects duplicate, tampered, expired and cross-invoice proofs', async () => {
  const { f, locator, proof } = await verifiedGuest(), cookie = pair(proof.cookie);
  const otherBinding = { ...binding, invoiceId: 'TEST-R-2026-0002' }, otherLocator = f.service.issueLocator(otherBinding);
  assert.throws(() => f.service.authorize({ locator: otherLocator, binding: otherBinding, cookieHeader: cookie }), denied);
  assert.throws(() => f.service.authorize({ locator, binding, cookieHeader: `${cookie}; ${cookie}` }), denied);
  assert.throws(() => f.service.authorize({ locator, binding, cookieHeader: cookie.slice(0, -1) + (cookie.endsWith('a') ? 'b' : 'a') }), denied);
  f.advance(INVOICE_PAYMENT_GUEST_TTL_MS);
  assert.throws(() => f.service.authorize({ locator, binding, cookieHeader: cookie }), denied);
});

test('one code can be consumed only once even for concurrent successful submissions', async () => {
  const f = fixture(), locator = f.service.issueLocator(binding), challenge = await f.service.beginGuestVerification({ locator, binding, rateKey: source });
  const request = { locator, binding, challengeId: challenge.challengeId, code: f.sends[0].code, rateKey: source };
  const outcomes = await Promise.allSettled([f.service.verifyGuestCode(request), f.service.verifyGuestCode(request)]);
  assert.equal(outcomes.filter(row => row.status === 'fulfilled').length, 1);
  assert.equal(outcomes.filter(row => row.status === 'rejected').length, 1);
  assert.equal(f.challenges.get(challenge.challengeId)!.state, 'consumed');
});

test('five wrong attempts lock the challenge and a later correct code cannot revive it', async () => {
  const f = fixture(), locator = f.service.issueLocator(binding), challenge = await f.service.beginGuestVerification({ locator, binding, rateKey: source });
  const wrong = f.sends[0].code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) await assert.rejects(f.service.verifyGuestCode({ locator, binding, challengeId: challenge.challengeId, code: wrong, rateKey: source }), denied);
  assert.equal(f.challenges.get(challenge.challengeId)!.attempts, 5); assert.equal(f.challenges.get(challenge.challengeId)!.state, 'failed');
  await assert.rejects(f.service.verifyGuestCode({ locator, binding, challengeId: challenge.challengeId, code: f.sends[0].code, rateKey: source }), denied);
});

test('code expires at ten minutes and challenges cannot be used for another binding', async () => {
  const f = fixture(), locator = f.service.issueLocator(binding), challenge = await f.service.beginGuestVerification({ locator, binding, rateKey: source });
  const otherBinding = { ...binding, invoiceId: 'TEST-R-2026-0002' }, otherLocator = f.service.issueLocator(otherBinding);
  await assert.rejects(f.service.verifyGuestCode({ locator: otherLocator, binding: otherBinding, challengeId: challenge.challengeId, code: f.sends[0].code, rateKey: source }), denied);
  assert.equal(f.challenges.get(challenge.challengeId)!.attempts, 0);
  f.advance(INVOICE_PAYMENT_OTP_TTL_MS);
  await assert.rejects(f.service.verifyGuestCode({ locator, binding, challengeId: challenge.challengeId, code: f.sends[0].code, rateKey: source }), denied);
});

test('uncertain send invalidates code without changing acknowledgement shape', async () => {
  const failed = fixture({ sendFailure: true }), good = fixture(), badLocator = failed.service.issueLocator(binding), locator = good.service.issueLocator(binding);
  const first = await failed.service.beginGuestVerification({ locator: badLocator, binding, rateKey: source }), second = await good.service.beginGuestVerification({ locator, binding, rateKey: source });
  assert.deepEqual(Object.keys(first), Object.keys(second)); assert.equal(first.status, second.status);
  assert.equal(failed.challenges.get(first.challengeId)!.state, 'failed');
  await assert.rejects(failed.service.verifyGuestCode({ locator: badLocator, binding, challengeId: first.challengeId, code: failed.sends[0].code, rateKey: source }), denied);
});

test('mail requests have private per-binding and per-source limits; invalid locators never send', async () => {
  const f = fixture(), locator = f.service.issueLocator(binding);
  for (let i = 0; i < 3; i++) await f.service.beginGuestVerification({ locator, binding, rateKey: source });
  await assert.rejects(f.service.beginGuestVerification({ locator, binding, rateKey: source }), error => error instanceof InvoicePaymentAccessError && error.status === 429);
  assert.equal(f.sends.length, 3);
  await assert.rejects(f.service.beginGuestVerification({ locator: 'invalid', binding, rateKey: source }), denied);
  assert.equal(f.sends.length, 3);
  f.advance(INVOICE_PAYMENT_OTP_TTL_MS);
  await f.service.beginGuestVerification({ locator, binding, rateKey: source }); assert.equal(f.sends.length, 4);
});

test('locator lifetime caps guest cookie and changing invoice eligibility prevents a code redemption', async () => {
  const f = fixture(), locator = f.service.issueLocator(binding, 2 * 60 * 1000), challenge = await f.service.beginGuestVerification({ locator, binding, rateKey: source });
  assert.equal(challenge.expiresAt, start + 2 * 60 * 1000);
  const proof = await f.service.verifyGuestCode({ locator, binding, challengeId: challenge.challengeId, code: f.sends[0].code, rateKey: source });
  assert.equal(proof.expiresAt, start + 2 * 60 * 1000); assert.ok(proof.cookie.includes('Max-Age=120'));
  assert.throws(() => f.service.authorize({ locator, binding: { ...binding, status: 'paid' }, cookieHeader: pair(proof.cookie) }), denied);
  f.advance(2 * 60 * 1000); assert.throws(() => f.service.authorize({ locator, binding, cookieHeader: pair(proof.cookie) }), denied);
});

test('missing configuration and malformed trusted bindings fail closed before any send', () => {
  assert.throws(() => fixture({ secret: 'short' }), error => error instanceof InvoicePaymentAccessError && error.status === 503);
  const f = fixture();
  for (const change of [{ invoiceId: '../other' }, { agreementHash: '' }, { version: 0 }, { email: 'invalid' }, { status: 'paid' }]) {
    assert.throws(() => f.service.issueLocator({ ...binding, ...change }), denied);
  }
  assert.throws(() => f.service.issueLocator(binding, 999), denied); assert.equal(f.sends.length, 0);
});

test('settlement revokes default/payment access while a previously verified viewer can request only a receipt grant', async () => {
  const { f, locator, proof } = await verifiedGuest(), cookie = pair(proof.cookie);
  for (const status of ['paid', 'partially_refunded', 'refunded']) {
    const settled = { ...binding, status };
    assert.throws(() => f.service.authorize({ locator, binding: settled, identity }), denied);
    assert.throws(() => f.service.authorize({ locator, binding: settled, identity, purpose: 'payment' }), denied);
    assert.throws(() => f.service.authorize({ locator, binding: settled, cookieHeader: cookie }), denied);
    assert.equal(f.service.authorize({ locator, binding: settled, identity, purpose: 'receipt' }).purpose, 'receipt');
    assert.equal(f.service.authorize({ locator, binding: settled, cookieHeader: cookie, purpose: 'receipt' }).verifiedBy, 'mailbox');
    assert.throws(() => f.service.authorize({ locator, binding: settled, purpose: 'receipt' }), denied);
    assert.throws(() => f.service.issueLocator(settled), denied);
    await assert.rejects(f.service.beginGuestVerification({ locator, binding: settled, rateKey: source }), denied);
  }
  assert.equal(f.sends.length, 1, 'settlement never triggers a fresh verification send');
});

test('receipt grants preserve cross-user, current-agreement and void-state isolation', async () => {
  const { f, locator, proof } = await verifiedGuest(), settled = { ...binding, status: 'paid' }, cookie = pair(proof.cookie);
  assert.throws(() => f.service.authorize({ locator, binding: settled, purpose: 'receipt', cookieHeader: cookie, identity: { ...identity, email: 'customer-a@example.test' } }), denied);
  assert.throws(() => f.service.authorize({ locator, binding: { ...settled, agreementHash: 'b'.repeat(64) }, purpose: 'receipt', identity }), denied);
  assert.throws(() => f.service.authorize({ locator, binding: { ...settled, version: 2 }, purpose: 'receipt', identity }), denied);
  assert.throws(() => f.service.authorize({ locator, binding: { ...settled, status: 'void' }, purpose: 'receipt', identity, cookieHeader: cookie }), denied);
  assert.throws(() => f.service.authorize({ locator, binding, purpose: 'receipt', identity, cookieHeader: cookie }), denied);
  assert.throws(() => f.service.authorize({ locator, binding: settled, purpose: 'other' as any, identity }), denied);
});

test('a settled guest receipt is unavailable after the prior mailbox proof expires', async () => {
  const { f, locator, proof } = await verifiedGuest(), settled = { ...binding, status: 'paid' }, cookie = pair(proof.cookie);
  f.advance(INVOICE_PAYMENT_GUEST_TTL_MS);
  assert.throws(() => f.service.authorize({ locator, binding: settled, purpose: 'receipt', cookieHeader: cookie }), denied);
  assert.equal(f.service.authorize({ locator, binding: settled, purpose: 'receipt', identity }).verifiedBy, 'account');
});

test('an account-owned invoice requires its exact verified UID as well as its email', async () => {
  const f = fixture(), owned = { ...binding, ownerUid: identity.uid }, locator = f.service.issueLocator(owned);
  assert.equal(f.service.authorize({ locator, binding: owned, identity }).verifiedBy, 'account');
  assert.throws(() => f.service.authorize({ locator, binding: owned, identity: { ...identity, uid: 'same_email_different_uid' } }), denied);
  assert.throws(() => f.service.authorize({ locator, binding: owned }), denied);
  assert.throws(() => f.service.authorize({ locator, binding: owned, identity: { ...identity, email: 'other@example.test' } }), denied);
  await assert.rejects(f.service.beginGuestVerification({ locator, binding: owned, rateKey: source }), denied);
  assert.equal(f.sends.length, 0);
  assert.equal(f.service.authorize({ locator, binding: { ...owned, status: 'paid' }, identity, purpose: 'receipt' }).purpose, 'receipt');
});

test('adopting a guest invoice into an account revokes its previous locator, challenge and guest cookie', async () => {
  const { f, locator, proof, challenge } = await verifiedGuest(), owned = { ...binding, ownerUid: identity.uid }, cookie = pair(proof.cookie);
  assert.throws(() => f.service.authorize({ locator, binding: owned, identity }), denied);
  assert.throws(() => f.service.authorize({ locator, binding: owned, cookieHeader: cookie }), denied);
  const newLocator = f.service.issueLocator(owned);
  assert.throws(() => f.service.authorize({ locator: newLocator, binding: owned, cookieHeader: cookie }), denied);
  assert.equal(f.service.authorize({ locator: newLocator, binding: owned, identity }).verifiedBy, 'account');
  await assert.rejects(f.service.verifyGuestCode({ locator: newLocator, binding: owned, challengeId: challenge.challengeId, code: f.sends[0].code, rateKey: source }), denied);
  assert.throws(() => f.service.authorize({ locator: newLocator, binding: { ...owned, ownerUid: 'another_owner_uid' }, identity }), denied);
});

test('missing and null ownership are equivalent only for genuine guest bindings', async () => {
  const { f, locator, proof } = await verifiedGuest(), guest = { ...binding, ownerUid: null };
  assert.equal(f.service.authorize({ locator, binding: guest, cookieHeader: pair(proof.cookie) }).verifiedBy, 'mailbox');
  assert.throws(() => f.service.issueLocator({ ...binding, ownerUid: '' }), denied);
  assert.throws(() => f.service.issueLocator({ ...binding, ownerUid: '../bad-owner' }), denied);
});
