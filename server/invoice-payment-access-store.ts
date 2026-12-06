import { createHash } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { INVOICE_PAYMENT_OTP_TTL_MS, InvoicePaymentAccessError, type InvoicePaymentAccessStore, type InvoicePaymentChallenge } from './invoice-payment-access.ts';

type Mode = 'live' | 'test';
const states = ['pending', 'ready', 'consumed', 'failed'];
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const copy = <T>(value: T): T => structuredClone(value);
const invalid = (): never => { throw new InvoicePaymentAccessError('INVOICE_PAYMENT_ACCESS_STORE_UNAVAILABLE', 503); };
const idValid = (id: unknown): id is string => typeof id === 'string' && /^[a-f0-9]{48}$/.test(id);
function challengeValid(value: any): value is InvoicePaymentChallenge {
  return value && idValid(value.id) && /^[a-f0-9]{64}$/.test(value.bindingHash) && /^[a-f0-9]{64}$/.test(value.codeHash)
    && Number.isSafeInteger(value.issuedAt) && Number.isSafeInteger(value.expiresAt) && value.issuedAt >= 0
    && value.expiresAt > value.issuedAt && value.expiresAt - value.issuedAt <= INVOICE_PAYMENT_OTP_TTL_MS
    && Number.isSafeInteger(value.attempts) && value.attempts >= 0 && value.attempts <= 5 && states.includes(value.state);
}
function projection(value: InvoicePaymentChallenge): InvoicePaymentChallenge {
  return { id: value.id, bindingHash: value.bindingHash, codeHash: value.codeHash, issuedAt: value.issuedAt,
    expiresAt: value.expiresAt, attempts: value.attempts, state: value.state };
}
function preservesChallenge(previous: InvoicePaymentChallenge, next: InvoicePaymentChallenge) {
  const same = ['id', 'bindingHash', 'codeHash', 'issuedAt', 'expiresAt'].every(key => previous[key] === next[key]);
  const allowed = previous.state === 'pending' ? ['pending', 'ready', 'failed']
    : previous.state === 'ready' ? ['ready', 'consumed', 'failed'] : [previous.state];
  return same && next.attempts >= previous.attempts && allowed.includes(next.state)
    && (!['consumed', 'failed'].includes(previous.state) || next.attempts === previous.attempts);
}

/** Admin SDK only: no client token, OTP plaintext, email or locator is stored.
 * TEST and LIVE collections are isolated. Existing catch-all-deny client rules
 * must remain in force; this factory does not create rules, indexes or TTL policies. */
export function createFirestoreInvoicePaymentAccessStore(db: Firestore, mode: Mode): InvoicePaymentAccessStore & {
  cleanupExpired(now: number, limit?: number): Promise<number>;
} {
  if (!['live', 'test'].includes(mode)) return invalid();
  const prefix = mode === 'test' ? 'kraken_test_invoice_payment' : 'kraken_invoice_payment';
  const challenges = db.collection(prefix + '_challenges'), rates = db.collection(prefix + '_rates');
  return {
    async consumeRate(key, now, windowMs, limit) {
      if (typeof key !== 'string' || !key.length || key.length > 2048 || !Number.isSafeInteger(now) || now < 0
        || !Number.isSafeInteger(windowMs) || windowMs < 1000 || windowMs > 86_400_000 || !Number.isSafeInteger(limit) || limit < 1 || limit > 1000) return invalid();
      const ref = rates.doc(hash(key));
      return db.runTransaction(async tx => {
        const previous = (await tx.get(ref)).data();
        if (previous && (previous.mode !== mode || !Number.isSafeInteger(previous.count) || previous.count < 1
          || !Number.isSafeInteger(previous.expiresAt) || !Number.isSafeInteger(previous.windowMs) || previous.windowMs !== windowMs)) return invalid();
        const active = previous && previous.expiresAt > now;
        const count = active ? Math.min(previous.count + 1, limit + 1) : 1, expiresAt = active ? previous.expiresAt : now + windowMs;
        tx.set(ref, { mode, count, windowMs, expiresAt, deleteAfter: new Date(expiresAt) });
        return count <= limit;
      });
    },
    async createChallenge(value) {
      if (!challengeValid(value) || value.state !== 'pending' || value.attempts !== 0) return invalid();
      const record = projection(value), ref = challenges.doc(record.id);
      await db.runTransaction(async tx => {
        if ((await tx.get(ref)).exists) return invalid();
        tx.create(ref, { ...record, mode, deleteAfter: new Date(record.expiresAt) });
      });
    },
    async transactChallenge(id, change) {
      if (!idValid(id) || typeof change !== 'function') return invalid();
      const ref = challenges.doc(id);
      return db.runTransaction(async tx => {
        const stored = (await tx.get(ref)).data();
        if (stored && (stored.mode !== mode || !challengeValid(stored) || stored.id !== id)) return invalid();
        const current = stored ? projection(stored as InvoicePaymentChallenge) : null;
        const changed = change(current ? copy(current) : null);
        if (!changed || !Object.hasOwn(changed, 'next') || !Object.hasOwn(changed, 'result')) return invalid();
        const next = changed.next;
        if (next !== null && (!current || !challengeValid(next) || !preservesChallenge(current, next))) return invalid();
        if (next === null) { if (current) tx.delete(ref); }
        else if (JSON.stringify(next) !== JSON.stringify(current)) tx.set(ref, { ...projection(next), mode, deleteAfter: new Date(next.expiresAt) });
        return changed.result;
      });
    },
    async cleanupExpired(now, limit = 20) {
      if (!Number.isSafeInteger(now) || now < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 50) return invalid();
      let removed = 0;
      for (const collection of [challenges, rates]) {
        const expired = await collection.where('deleteAfter', '<=', new Date(now)).limit(limit).get();
        for (const row of expired.docs) {
          removed += await db.runTransaction(async tx => {
            const current = (await tx.get(row.ref)).data();
            if (!current || current.mode !== mode || !Number.isSafeInteger(current.expiresAt) || current.expiresAt > now) return 0;
            tx.delete(row.ref); return 1;
          });
        }
      }
      return removed;
    },
  };
}
