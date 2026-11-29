/** Repository contract used by both Firestore and isolated TEST fixtures.
 * Never run external API calls, mail sends or PDF generation inside runTransaction:
 * Firestore may rerun the callback. Always read all documents before writing. */
export type Collection = 'invoices' | 'invoiceCounters' | 'bookingInvoiceHeads' | 'paymentEvents' |
  'alerts' | 'audit' | 'outbox' | 'gatewayBindings';
export interface Filter { field: string; value: string | boolean | number; }
export interface InvoiceTransaction {
  get<T>(collection: Collection, id: string): Promise<T | undefined>;
  create<T>(collection: Collection, id: string, value: T): void;
  set<T>(collection: Collection, id: string, value: T): void;
}
export interface InvoiceRepository {
  readonly durability: 'memory-test' | 'firestore';
  runTransaction<T>(work: (transaction: InvoiceTransaction) => Promise<T>): Promise<T>;
  get<T>(collection: Collection, id: string): Promise<T | undefined>;
  list<T>(collection: Collection, filters?: Filter[]): Promise<T[]>;
}

/** A process-local TEST repository. It is intentionally unsuitable for Vercel production. */
export class MemoryInvoiceRepository implements InvoiceRepository {
  readonly durability = 'memory-test' as const;
  private data = new Map<string, unknown>();
  private tail: Promise<void> = Promise.resolve();
  constructor(options: { testOnly: true }) {
    if (options?.testOnly !== true) throw new Error('Memory repository requires explicit TEST mode');
  }
  async runTransaction<T>(work: (transaction: InvoiceTransaction) => Promise<T>): Promise<T> {
    let release!: () => void;
    const previous = this.tail;
    this.tail = new Promise<void>(resolve => { release = resolve; });
    await previous;
    const draft = structuredClone(this.data);
    let writing = false;
    const key = (collection: Collection, id: string) => `${collection}/${id}`;
    try {
      const result = await work({
        get: async <V>(collection: Collection, id: string) => {
          if (writing) throw new Error('Read after write: incompatible with Firestore transactions');
          return structuredClone(draft.get(key(collection, id))) as V | undefined;
        },
        create: (collection, id, value) => {
          writing = true;
          if (draft.has(key(collection, id))) throw new Error('Document already exists');
          draft.set(key(collection, id), structuredClone(value));
        },
        set: (collection, id, value) => {
          writing = true;
          draft.set(key(collection, id), structuredClone(value));
        },
      });
      this.data = draft;
      return structuredClone(result);
    } finally { release(); }
  }
  async get<T>(collection: Collection, id: string): Promise<T | undefined> {
    return structuredClone(this.data.get(`${collection}/${id}`)) as T | undefined;
  }
  async list<T>(collection: Collection, filters: Filter[] = []): Promise<T[]> {
    return [...this.data.entries()].filter(([key, value]) => key.startsWith(`${collection}/`) &&
      filters.every(filter => (value as Record<string, unknown>)[filter.field] === filter.value))
      .map(([, value]) => structuredClone(value) as T);
  }
}
