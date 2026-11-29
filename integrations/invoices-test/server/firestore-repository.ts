import type { Collection, Filter, InvoiceRepository, InvoiceTransaction } from './repository.js';

/** Structural Admin SDK port. Pass the existing firebase-admin getFirestore() instance.
 * No client SDK, credentials, service account JSON or client-side permission fallback.
 * An isolated TEST Firebase project is required for this deliverable. */
interface DocumentSnapshot { exists: boolean; data(): unknown; }
interface DocumentReference { get(): Promise<DocumentSnapshot>; }
interface Query {
  where(field: string, operation: '==', value: string | boolean | number): Query;
  get(): Promise<{ docs: Array<{ data(): unknown }> }>;
}
interface CollectionReference extends Query { doc(id: string): DocumentReference; }
export interface FirestoreAdminPort {
  collection(path: string): CollectionReference;
  runTransaction<T>(work: (transaction: {
    get(reference: DocumentReference): Promise<DocumentSnapshot>;
    create(reference: DocumentReference, value: unknown): unknown;
    set(reference: DocumentReference, value: unknown): unknown;
  }) => Promise<T>): Promise<T>;
}
const safeId = (id: string) => {
  if (!id || id.includes('/') || id.length > 300) throw new Error('Invalid document identifier');
  return id;
};
export class FirestoreInvoiceRepository implements InvoiceRepository {
  readonly durability = 'firestore' as const;
  constructor(private db: FirestoreAdminPort, private prefix = 'kraken_test_') {
    if (!/^kraken_test_[a-z0-9_]*$/.test(prefix)) throw new Error('This deliverable only accepts an isolated TEST collection prefix');
  }
  private collection(collection: Collection) { return this.db.collection(`${this.prefix}${collection}`); }
  async get<T>(collection: Collection, id: string): Promise<T | undefined> {
    const snapshot = await this.collection(collection).doc(safeId(id)).get();
    return snapshot.exists ? snapshot.data() as T : undefined;
  }
  async list<T>(collection: Collection, filters: Filter[] = []): Promise<T[]> {
    let query: Query = this.collection(collection);
    for (const filter of filters) query = query.where(filter.field, '==', filter.value);
    return (await query.get()).docs.map(doc => doc.data() as T);
  }
  runTransaction<T>(work: (transaction: InvoiceTransaction) => Promise<T>): Promise<T> {
    return this.db.runTransaction(async firestoreTransaction => work({
      get: async <V>(collection: Collection, id: string) => {
        const snapshot = await firestoreTransaction.get(this.collection(collection).doc(safeId(id)));
        return snapshot.exists ? snapshot.data() as V : undefined;
      },
      create: (collection, id, value) => { firestoreTransaction.create(this.collection(collection).doc(safeId(id)), value); },
      set: (collection, id, value) => { firestoreTransaction.set(this.collection(collection).doc(safeId(id)), value); },
    }));
  }
}
