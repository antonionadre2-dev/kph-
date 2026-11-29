import type { Firestore } from 'firebase-admin/firestore';

export type SecurityRecord = Record<string, any>;
export interface AccountAuthStore {
 get(key: string): Promise<SecurityRecord | null>;
 transact<T>(keys: string[], work: (rows: Record<string, SecurityRecord | null>) => { result: T; writes?: Record<string, SecurityRecord | null> }): Promise<T>;
 queuedMail(limit: number): Promise<Array<{ key: string; value: SecurityRecord }>>;
}

/** Admin SDK only. These collections must remain unavailable to browser SDKs. */
export function createFirestoreAccountAuthStore(db: Firestore): AccountAuthStore {
 const ref = (key: string) => {
  if (!/^(?:rate|session|cap|user|device|mail):[A-Za-z0-9_-]{1,180}$/.test(key)) throw Error('INVALID_SECURITY_KEY');
  return db.collection(key.startsWith('mail:') ? 'kraken_account_auth_outbox' : 'kraken_account_security').doc(key.replace(':', '_'));
 };
 return {
  async get(key) { const row = await ref(key).get(); return row.exists ? row.data()! : null; },
  async transact(keys, work) {
   const unique = [...new Set(keys)];
   return db.runTransaction(async tx => {
    const snapshots = await Promise.all(unique.map(key => tx.get(ref(key))));
    const rows = Object.fromEntries(unique.map((key, i) => [key, snapshots[i].exists ? snapshots[i].data()! : null]));
    const value = work(rows);
    for (const [key, data] of Object.entries(value.writes || {})) {
     if (!unique.includes(key)) throw Error('UNREAD_SECURITY_WRITE');
     data === null ? tx.delete(ref(key)) : tx.set(ref(key), JSON.parse(JSON.stringify(data)));
    }
    return value.result;
   });
  },
  async queuedMail(limit) {
   return (await db.collection('kraken_account_auth_outbox').where('status', '==', 'queued').limit(Math.max(1, Math.min(20, limit))).get()).docs.map(row => ({ key: row.id.replace(/^mail_/, 'mail:'), value: row.data() }));
  },
 };
}
