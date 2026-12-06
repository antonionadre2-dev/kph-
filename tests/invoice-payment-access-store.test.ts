import test from 'node:test';
import assert from 'node:assert/strict';
import { createFirestoreInvoicePaymentAccessStore } from '../server/invoice-payment-access-store.ts';
import { createInvoicePaymentAccess, INVOICE_PAYMENT_OTP_TTL_MS } from '../server/invoice-payment-access.ts';

const clone = <T>(value: T): T => structuredClone(value);
function fakeFirestore() {
  const rows = new Map<string, any>(); let tail = Promise.resolve();
  const doc = (path: string) => ({ path });
  const db: any = {
    collection(name: string) {
      const query = (where?: { field: string; until: Date }, maximum = 50): any => ({
        doc: (id: string) => doc(name + '/' + id),
        where(field: string, op: string, until: Date) { assert.equal(op, '<='); return query({ field, until }, maximum); },
        limit(value: number) { return query(where, value); },
        async get() { return { docs: [...rows].filter(([key, row]) => key.startsWith(name + '/') && (!where || row[where.field] <= where.until)).slice(0, maximum).map(([path, value]) => ({ ref: doc(path), data: () => clone(value) })) }; },
      });
      return query();
    },
    runTransaction<T>(action: (tx: any) => Promise<T>): Promise<T> {
      const result = tail.then(async () => {
        const writes = new Map<string, any>();
        const tx = {
          async get(ref: { path: string }) { const value = rows.get(ref.path); return { exists: value !== undefined, data: () => value === undefined ? undefined : clone(value) }; },
          set(ref: { path: string }, value: any) { writes.set(ref.path, clone(value)); },
          create(ref: { path: string }, value: any) { assert.equal(rows.has(ref.path), false); writes.set(ref.path, clone(value)); },
          delete(ref: { path: string }) { writes.set(ref.path, null); },
        };
        const value = await action(tx);
        for (const [path, next] of writes) { if (next === null) rows.delete(path); else rows.set(path, next); }
        return value;
      });
      tail = result.then(() => undefined, () => undefined); return result;
    },
  };
  return { db, rows };
}
const now = Date.parse('2026-12-06T12:00:00Z');
const challenge = () => ({ id: 'a'.repeat(48), bindingHash: 'b'.repeat(64), codeHash: 'c'.repeat(64), issuedAt: now, expiresAt: now + INVOICE_PAYMENT_OTP_TTL_MS, attempts: 0, state: 'pending' as const });

test('private challenges are mode isolated, contain only HMAC facts and cannot overwrite an existing challenge', async () => {
  const f = fakeFirestore(), live = createFirestoreInvoicePaymentAccessStore(f.db, 'live'), isolated = createFirestoreInvoicePaymentAccessStore(f.db, 'test');
  await live.createChallenge(challenge()); await isolated.createChallenge(challenge());
  assert.equal(f.rows.size, 2);
  assert.ok([...f.rows.keys()].every(key => /^kraken_(?:test_)?invoice_payment_challenges\/[a-f0-9]{48}$/.test(key)));
  for (const value of f.rows.values()) {
    assert.deepEqual(Object.keys(value).sort(), ['attempts', 'bindingHash', 'codeHash', 'deleteAfter', 'expiresAt', 'id', 'issuedAt', 'mode', 'state'].sort());
    assert.ok(value.deleteAfter instanceof Date); assert.equal(value.deleteAfter.getTime(), value.expiresAt);
  }
  await assert.rejects(live.createChallenge(challenge()), { code: 'INVOICE_PAYMENT_ACCESS_STORE_UNAVAILABLE' });
  await assert.rejects(live.createChallenge({ ...challenge(), id: 'b'.repeat(48), codeHash: '123456' }), { code: 'INVOICE_PAYMENT_ACCESS_STORE_UNAVAILABLE' });
});

test('fixed rate windows are atomic, hash raw keys, cap counts and do not extend rejected windows', async () => {
  const f = fakeFirestore(), store = createFirestoreInvoicePaymentAccessStore(f.db, 'test'), key = 'source:203.0.113.8:user@example.test';
  const outcomes = await Promise.all(Array.from({ length: 12 }, () => store.consumeRate(key, now, 600_000, 3)));
  assert.equal(outcomes.filter(Boolean).length, 3);
  assert.equal(f.rows.size, 1);
  const [path, row] = [...f.rows][0];
  assert.match(path, /^kraken_test_invoice_payment_rates\/[a-f0-9]{64}$/); assert.ok(!path.includes('203.0.113.8'));
  assert.equal(row.count, 4); assert.equal(row.expiresAt, now + 600_000); assert.ok(!JSON.stringify(row).includes('user@example.test'));
  assert.equal(await store.consumeRate(key, now + 1, 600_000, 3), false); assert.equal(f.rows.get(path).expiresAt, row.expiresAt);
  assert.equal(await store.consumeRate(key, now + 600_000, 600_000, 3), true); assert.equal(f.rows.get(path).count, 1);
});

test('challenge transitions cannot reset attempts, change the binding or revive a terminal record', async () => {
  const f = fakeFirestore(), store = createFirestoreInvoicePaymentAccessStore(f.db, 'test'); await store.createChallenge(challenge());
  await store.transactChallenge(challenge().id, row => ({ next: { ...row!, state: 'ready', attempts: 1 }, result: true }));
  for (const change of [{ attempts: 0 }, { bindingHash: 'd'.repeat(64) }, { codeHash: 'e'.repeat(64) }, { state: 'pending' }, { expiresAt: now + 700_000 }])
    await assert.rejects(store.transactChallenge(challenge().id, row => ({ next: { ...row!, ...change } as any, result: true })), { code: 'INVOICE_PAYMENT_ACCESS_STORE_UNAVAILABLE' });
  await store.transactChallenge(challenge().id, row => ({ next: { ...row!, state: 'consumed', attempts: 2 }, result: true }));
  await assert.rejects(store.transactChallenge(challenge().id, row => ({ next: { ...row!, state: 'ready' }, result: true })), { code: 'INVOICE_PAYMENT_ACCESS_STORE_UNAVAILABLE' });
  assert.equal(await store.transactChallenge('f'.repeat(48), row => ({ next: row, result: row === null })), true);
});

test('persisted challenges preserve one-time consumption under concurrent valid code redemption', async () => {
  const f = fakeFirestore(), store = createFirestoreInvoicePaymentAccessStore(f.db, 'test'); let delivered: any;
  const access = createInvoicePaymentAccess({ store, secret: 'synthetic-private-invoice-test-secret-32chars', clock: () => now, sendCode: async message => { delivered = message; } });
  const binding = { invoiceId: 'TEST-R-2026-0001', agreementHash: 'b'.repeat(64), version: 1, mode: 'test' as const, email: 'customer@example.test', status: 'open' };
  const locator = access.issueLocator(binding), queued = await access.beginGuestVerification({ locator, binding, rateKey: 'synthetic-source-key' });
  const results = await Promise.allSettled([1, 2].map(() => access.verifyGuestCode({ locator, binding, rateKey: 'synthetic-source-key', challengeId: queued.challengeId, code: delivered.code })));
  assert.equal(results.filter(row => row.status === 'fulfilled').length, 1);
  assert.equal(results.filter(row => row.status === 'rejected').length, 1);
  assert.ok([...f.rows.values()].every(row => !Object.hasOwn(row, 'code') && !Object.hasOwn(row, 'email') && !Object.hasOwn(row, 'locator')));
});

test('bounded expiration cleanup does not remove active or subsequently renewed buckets', async () => {
  const f = fakeFirestore(), store = createFirestoreInvoicePaymentAccessStore(f.db, 'test');
  await store.createChallenge(challenge()); await store.consumeRate('synthetic-rate', now, 1000, 2);
  assert.equal(await store.cleanupExpired(now + 1000), 1); assert.equal(f.rows.size, 1);
  assert.equal(await store.cleanupExpired(now + INVOICE_PAYMENT_OTP_TTL_MS), 1); assert.equal(f.rows.size, 0);
  assert.equal(await store.cleanupExpired(now + INVOICE_PAYMENT_OTP_TTL_MS), 0);
});

test('cleanup rechecks a bucket renewed after the expiration query before deleting it',async()=>{
  const f=fakeFirestore(),store=createFirestoreInvoicePaymentAccessStore(f.db,'test');
  await store.consumeRate('synthetic-rate',now,1000,2);
  const [path]=[...f.rows.keys()],run=f.db.runTransaction.bind(f.db);let renewed=false;
  f.db.runTransaction=async action=>{
    if(!renewed){renewed=true;const row=f.rows.get(path);f.rows.set(path,{...row,expiresAt:now+5000,deleteAfter:new Date(now+5000)});}
    return run(action);
  };
  assert.equal(await store.cleanupExpired(now+1000),0);assert.equal(f.rows.size,1);
});

test('corrupt private records and invalid modes or rate parameters fail closed', async () => {
  const f = fakeFirestore(); assert.throws(() => createFirestoreInvoicePaymentAccessStore(f.db, 'invalid' as any), { code: 'INVOICE_PAYMENT_ACCESS_STORE_UNAVAILABLE' });
  const store = createFirestoreInvoicePaymentAccessStore(f.db, 'test');
  for (const params of [['', now, 1000, 1], ['key', now, 0, 1], ['key', now, 1000, 0], ['key', NaN, 1000, 1]])
    await assert.rejects(store.consumeRate(...params as [string, number, number, number]), { code: 'INVOICE_PAYMENT_ACCESS_STORE_UNAVAILABLE' });
  f.rows.set('kraken_test_invoice_payment_challenges/' + challenge().id, { ...challenge(), mode: 'live' });
  await assert.rejects(store.transactChallenge(challenge().id, row => ({ next: row, result: true })), { code: 'INVOICE_PAYMENT_ACCESS_STORE_UNAVAILABLE' });
});
