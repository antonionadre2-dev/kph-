import type { Firestore } from 'firebase-admin/firestore';

export type AuthEmailPurpose = 'reset' | 'verify';
export type AuthEmailStatus = 'queued' | 'preparing' | 'sending' | 'sent' | 'ignored' | 'failed' | 'preparation_failed' | 'delivery_unknown' | 'expired';
/** Action codes, action URLs and message bodies are deliberately never persisted. */
export type AuthEmailJob = {
  id: string; purpose: AuthEmailPurpose; email: string; language: string; uid?: string;
  fingerprint: string; status: AuthEmailStatus; createdAt: number; dueAt: number; expiresAt: number;
  attempts: number; claim?: string; leaseUntil?: number; providerId?: string; failure?: string;
};
export type AuthEmailRate = { id: string; limit: number; windowMs: number; scope: 'ip' | 'recipient' };
export interface AuthEmailStore {
  enqueue(job: AuthEmailJob, rates: AuthEmailRate[]): Promise<'queued' | 'duplicate' | 'recipient_limited' | 'ip_limited' | 'conflict'>;
  get(id: string): Promise<AuthEmailJob | null>;
  claim(id: string, now: number, claim: string): Promise<AuthEmailJob | null>;
  sending(id: string, claim: string, now: number): Promise<boolean>;
  finish(id: string, claim: string, status: AuthEmailStatus, fields?: { dueAt?: number; providerId?: string; failure?: string }): Promise<void>;
  due(now: number, limit: number): Promise<AuthEmailJob[]>;
}

export function createFirestoreAuthEmailStore(db: Firestore): AuthEmailStore {
  const jobs = db.collection('kraken_auth_email_outbox'), rates = db.collection('kraken_auth_email_rates');
  const without = (value: Record<string, any>, ...keys: string[]) => { const next = { ...value }; for (const key of keys) delete next[key]; return next; };
  return {
    async enqueue(job, limits) {
      return db.runTransaction(async tx => {
        const ref = jobs.doc(job.id), previous = (await tx.get(ref)).data();
        if (previous) return previous.fingerprint === job.fingerprint ? 'duplicate' : 'conflict';
        const rows = await Promise.all(limits.map(async limit => ({ limit, ref: rates.doc(limit.id), value: (await tx.get(rates.doc(limit.id))).data() })));
        const counts = rows.map(({ limit, ref, value }) => ({ limit, ref, count: value && value.expiresAt > job.createdAt ? value.count + 1 : 1,
          expiresAt: value && value.expiresAt > job.createdAt ? value.expiresAt : job.createdAt + limit.windowMs }));
        // Consume the IP bucket for rejected recipient attempts too; neither lookup nor provider work has happened.
        const ipLimited = counts.some(row => row.limit.scope === 'ip' && row.count > row.limit.limit);
        const recipientLimited = counts.some(row => row.limit.scope === 'recipient' && row.count > row.limit.limit);
        for (const row of counts) tx.set(row.ref, { count: row.count, expiresAt: row.expiresAt, deleteAfter: new Date(row.expiresAt + 86_400_000) });
        if (ipLimited) return 'ip_limited';
        if (recipientLimited) return 'recipient_limited';
        tx.create(ref, { ...job, dispatchAt: job.dueAt, deleteAfter: new Date(job.createdAt + 7 * 86_400_000) });
        return 'queued';
      });
    },
    async get(id) { return (await jobs.doc(id).get()).data() as AuthEmailJob || null; },
    async claim(id, now, claim) {
      return db.runTransaction(async tx => {
        const ref = jobs.doc(id); let job = (await tx.get(ref)).data() as AuthEmailJob | undefined;
        if (!job) return null;
        // A repeated browser intent may recover pre-transport interruption
        // without waiting for maintenance. Transport uncertainty stays terminal.
        if (['preparing', 'sending'].includes(job.status) && job.leaseUntil! <= now) {
          const status = job.status === 'sending' ? 'delivery_unknown' : job.expiresAt <= now ? 'expired' : job.attempts < 3 ? 'queued' : 'preparation_failed';
          if (status !== 'queued') { tx.set(ref, without({ ...job, status }, 'claim', 'leaseUntil', 'dispatchAt')); return null; }
          job = { ...job, status: 'queued', dueAt: now };
        }
        if (job.status !== 'queued' || job.dueAt > now) return null;
        if (job.expiresAt <= now) { tx.set(ref, without({ ...job, status: 'expired' }, 'claim', 'leaseUntil', 'dispatchAt')); return null; }
        const next: AuthEmailJob = { ...job, status: 'preparing', claim, attempts: job.attempts + 1, leaseUntil: now + 120_000 };
        tx.set(ref, without(next, 'dispatchAt')); return next;
      });
    },
    async sending(id, claim, now) {
      return db.runTransaction(async tx => {
        const ref = jobs.doc(id), job = (await tx.get(ref)).data();
        if (job?.status !== 'preparing' || job.claim !== claim || job.expiresAt <= now) return false;
        tx.update(ref, { status: 'sending', leaseUntil: now + 60_000 }); return true;
      });
    },
    async finish(id, claim, status, fields = {}) {
      await db.runTransaction(async tx => {
        const ref = jobs.doc(id), job = (await tx.get(ref)).data();
        if (!job || !['preparing', 'sending'].includes(job.status) || job.claim !== claim) return;
        const next = without({ ...job, ...fields, status }, 'claim', 'leaseUntil', 'dispatchAt');
        if (status === 'queued') next.dispatchAt = fields.dueAt ?? job.dueAt;
        tx.set(ref, next);
      });
    },
    async due(now, limit) {
      // Bounded maintenance works without enabling Firestore TTL. The timestamp
      // makes records eligible for cleanup; a backlog can take several runs.
      const expired = await Promise.all([jobs, rates].map(collection => collection.where('deleteAfter', '<=', new Date(now)).limit(20).get()));
      for (const result of expired) for (const row of result.docs) await db.runTransaction(async tx => {
        const current = (await tx.get(row.ref)).data(), date = current?.deleteAfter;
        const until = typeof date?.toMillis === 'function' ? date.toMillis() : date instanceof Date ? date.getTime() : NaN;
        // A bucket may have been renewed since the query. Never delete its new window.
        if (Number.isFinite(until) && until <= now) tx.delete(row.ref);
      });
      for (const status of ['preparing', 'sending']) for (const row of (await jobs.where('status', '==', status).limit(20).get()).docs) {
        await db.runTransaction(async tx => {
          const job = (await tx.get(row.ref)).data(); if (job?.status !== status || job.leaseUntil > now) return;
          const next = status === 'sending' ? 'delivery_unknown' : job.expiresAt <= now ? 'expired' : job.attempts < 3 ? 'queued' : 'preparation_failed';
          tx.set(row.ref, without({ ...job, status: next, ...(next === 'queued' ? { dueAt: now, dispatchAt: now } : {}) }, 'claim', 'leaseUntil', ...(next === 'queued' ? [] : ['dispatchAt'])));
        });
      }
      // dispatchAt exists only on queued jobs, so this single-field query needs no new compound index.
      return (await jobs.where('dispatchAt', '<=', now).orderBy('dispatchAt').limit(Math.max(1, Math.min(20, limit))).get()).docs.map(row => row.data() as AuthEmailJob);
    },
  };
}
