import crypto from 'node:crypto';

export const INVOICE_PAYMENT_LOCATOR_TTL_MS = 60 * 24 * 60 * 60 * 1000;
export const INVOICE_PAYMENT_OTP_TTL_MS = 10 * 60 * 1000;
export const INVOICE_PAYMENT_GUEST_TTL_MS = 30 * 60 * 1000;
const cookiePath = '/api/booking/invoice-payment';
const maximumAttempts = 5;

/** This binding must come from the current authoritative invoice projection, never the
 * browser. A settled status requires canonical verified payment evidence upstream;
 * an access grant is not proof of payment and cannot make a receipt ready. */
export interface InvoicePaymentBinding {
  invoiceId: string;
  agreementHash: string;
  version: number;
  mode: 'live' | 'test';
  /** A current account-owned invoice also requires this exact verified UID. */
  ownerUid?: string | null;
  email: string;
  status: string;
}
export interface InvoicePaymentIdentity { uid: string; email: string; verified: boolean; }
export interface InvoicePaymentChallenge {
  id: string;
  bindingHash: string;
  codeHash: string;
  issuedAt: number;
  expiresAt: number;
  attempts: number;
  state: 'pending' | 'ready' | 'consumed' | 'failed';
}
/** Implementations must apply each challenge transition atomically in private server storage. */
export interface InvoicePaymentAccessStore {
  consumeRate(key: string, now: number, windowMs: number, limit: number): Promise<boolean>;
  createChallenge(record: InvoicePaymentChallenge): Promise<void>;
  transactChallenge<T>(id: string, change: (record: InvoicePaymentChallenge | null) => { next: InvoicePaymentChallenge | null; result: T }): Promise<T>;
}
export class InvoicePaymentAccessError extends Error {
  constructor(public code = 'INVOICE_PAYMENT_ACCESS_UNAVAILABLE', public status = 404) { super(code); }
}
interface LocatorClaims { v: 1; invoiceId: string; agreementHash: string; version: number; mode: 'live' | 'test'; ownerUid: string | null; issuedAt: number; expiresAt: number; }
interface GuestClaims { v: 1; bindingHash: string; issuedAt: number; expiresAt: number; }
type AccessInput = { locator: string; binding: InvoicePaymentBinding };
const unavailable = (): never => { throw new InvoicePaymentAccessError(); };
const equal = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const email = (value: unknown) => typeof value === 'string' && value.length <= 254 && /^[^\s@<>(),;]+@[^\s@<>(),;]+\.[^\s@<>(),;]+$/.test(value.trim()) ? value.trim().toLowerCase() : null;
const keys = (value: object, expected: string[]) => Object.keys(value).sort().join(',') === [...expected].sort().join(',');

/** A URL is a locator only. A verified account or mailbox proof is still required.
 * Encrypted lowercase hex survives the site's legacy lowercasing router and reveals no IDs.
 * No Firebase, provider, email or database operation is performed except injected callbacks.
 */
export function createInvoicePaymentAccess({ secret, store, sendCode, clock = Date.now }: {
  secret: string;
  store: InvoicePaymentAccessStore;
  sendCode(message: { email: string; code: string; challengeId: string; expiresAt: number; invoiceId: string; mode: 'live' | 'test' }): Promise<void>;
  clock?: () => number;
}) {
  if (typeof secret !== 'string' || secret.length < 32) throw new InvoicePaymentAccessError('INVOICE_PAYMENT_ACCESS_NOT_CONFIGURED', 503);
  const keyed = (purpose: string, value: string) => crypto.createHmac('sha256', secret).update(`kraken-invoice-payment-v1:${purpose}:${value}`).digest('hex');
  const encryptionKey = (purpose: string) => Buffer.from(keyed('encryption', purpose), 'hex');
  function seal(value: object, purpose: 'locator' | 'guest') {
    const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(purpose), iv);
    cipher.setAAD(Buffer.from(`kraken-invoice-payment-v1:${purpose}`));
    const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('hex');
  }
  function open(value: unknown, purpose: 'locator' | 'guest'): any {
    if (typeof value !== 'string' || value.length < 80 || value.length > 4096 || !/^(?:[a-f0-9]{2})+$/.test(value)) return null;
    try {
      const packed = Buffer.from(value, 'hex'), decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(purpose), packed.subarray(0, 12));
      decipher.setAAD(Buffer.from(`kraken-invoice-payment-v1:${purpose}`)); decipher.setAuthTag(packed.subarray(12, 28));
      const result = JSON.parse(Buffer.concat([decipher.update(packed.subarray(28)), decipher.final()]).toString('utf8'));
      return result && typeof result === 'object' && !Array.isArray(result) ? result : null;
    } catch { return null; }
  }
  function timeValid(value: { issuedAt: number; expiresAt: number }, maximum: number, now: number) {
    return Number.isSafeInteger(now) && Number.isSafeInteger(value.issuedAt) && Number.isSafeInteger(value.expiresAt)
      && value.issuedAt <= now && value.expiresAt > now && value.expiresAt > value.issuedAt && value.expiresAt - value.issuedAt <= maximum;
  }
  function bindingValid(binding: InvoicePaymentBinding, purpose: 'payment' | 'receipt' = 'payment') {
    return binding && /^[A-Za-z0-9_-]{1,160}$/.test(binding.invoiceId) && /^[A-Za-z0-9_-]{16,128}$/.test(binding.agreementHash)
      && Number.isSafeInteger(binding.version) && binding.version > 0 && ['live', 'test'].includes(binding.mode)
      && (binding.ownerUid === undefined || binding.ownerUid === null || typeof binding.ownerUid === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(binding.ownerUid))
      && email(binding.email) !== null && (purpose === 'receipt' ? ['paid', 'partially_refunded', 'refunded'] : ['open', 'overdue']).includes(binding.status);
  }
  function bindingHash(binding: InvoicePaymentBinding) {
    return keyed('binding', JSON.stringify([binding.invoiceId, binding.agreementHash, binding.version, binding.mode, binding.ownerUid ?? null, email(binding.email)]));
  }
  function locatorClaims({ locator, binding }: AccessInput, now = clock(), purpose: 'payment' | 'receipt' = 'payment'): LocatorClaims {
    if (!bindingValid(binding, purpose)) return unavailable();
    const claims = open(locator, 'locator');
    if (!claims || !keys(claims, ['v', 'invoiceId', 'agreementHash', 'version', 'mode', 'ownerUid', 'issuedAt', 'expiresAt']) || claims.v !== 1
      || claims.invoiceId !== binding.invoiceId || claims.agreementHash !== binding.agreementHash || claims.version !== binding.version || claims.mode !== binding.mode
      || claims.ownerUid !== (binding.ownerUid ?? null)
      || !timeValid(claims, INVOICE_PAYMENT_LOCATOR_TTL_MS, now)) return unavailable();
    return claims;
  }
  const cookieName = (binding: InvoicePaymentBinding) => `__Secure-kraken_invoice_payment_${bindingHash(binding).slice(0, 16)}`;
  function readGuestCookie(cookieHeader: unknown, binding: InvoicePaymentBinding, now: number) {
    if (typeof cookieHeader !== 'string' || cookieHeader.length > 16384) return null;
    const prefix = cookieName(binding) + '=', matches = cookieHeader.split(';').map(part => part.trim()).filter(part => part.startsWith(prefix));
    if (matches.length !== 1) return null;
    const claims = open(matches[0].slice(prefix.length), 'guest');
    return claims && keys(claims, ['v', 'bindingHash', 'issuedAt', 'expiresAt']) && claims.v === 1
      && equal(claims.bindingHash || '', bindingHash(binding)) && timeValid(claims, INVOICE_PAYMENT_GUEST_TTL_MS, now) ? claims as GuestClaims : null;
  }
  function validateRateKey(rateKey: string) {
    if (typeof rateKey !== 'string' || rateKey.length < 8 || rateKey.length > 512) throw new InvoicePaymentAccessError('INVALID_VERIFICATION_REQUEST', 400);
  }
  return {
    issueLocator(binding: InvoicePaymentBinding, ttlMs = INVOICE_PAYMENT_LOCATOR_TTL_MS) {
      if (!bindingValid(binding) || !Number.isSafeInteger(ttlMs) || ttlMs < 1000) return unavailable();
      const now = clock(); if (!Number.isSafeInteger(now)) return unavailable();
      return seal({ v: 1, invoiceId: binding.invoiceId, agreementHash: binding.agreementHash, version: binding.version, mode: binding.mode,
        ownerUid: binding.ownerUid ?? null,
        issuedAt: now, expiresAt: now + Math.min(ttlMs, INVOICE_PAYMENT_LOCATOR_TTL_MS) } satisfies LocatorClaims, 'locator');
    },
    /** Parsing locates the record internally; this is never an authorization grant. */
    inspectLocator(locator: string): Omit<LocatorClaims, 'v'> {
      const claims = open(locator, 'locator'), now = clock();
      if (!claims || !keys(claims, ['v', 'invoiceId', 'agreementHash', 'version', 'mode', 'ownerUid', 'issuedAt', 'expiresAt']) || claims.v !== 1
        || !/^[A-Za-z0-9_-]{1,160}$/.test(claims.invoiceId) || !/^[A-Za-z0-9_-]{16,128}$/.test(claims.agreementHash)
        || !Number.isSafeInteger(claims.version) || claims.version < 1 || !['live', 'test'].includes(claims.mode)
        || claims.ownerUid !== null && (typeof claims.ownerUid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(claims.ownerUid))
        || !timeValid(claims, INVOICE_PAYMENT_LOCATOR_TTL_MS, now)) return unavailable();
      const { v: _version, ...result } = claims; return result;
    },
    /** Payment authority ends when settled. A previously verified recipient can
     * independently read the resulting receipt, but cannot start another payment.
     * No fresh guest challenge or locator may be issued once the invoice is settled. */
    authorize(input: AccessInput & { identity?: InvoicePaymentIdentity | null; cookieHeader?: string; purpose?: 'payment' | 'receipt' }) {
      const now = clock(), purpose = input.purpose ?? 'payment';
      if (purpose !== 'payment' && purpose !== 'receipt') return unavailable();
      const locator = locatorClaims(input, now, purpose);
      // An authenticated different customer may not fall back to a borrowed guest cookie.
      if (input.identity !== undefined && input.identity !== null) {
        if (!input.identity.uid || input.identity.verified !== true || !email(input.identity.email) || email(input.identity.email) !== email(input.binding.email)
          || input.binding.ownerUid != null && input.identity.uid !== input.binding.ownerUid) return unavailable();
        return { invoiceId: input.binding.invoiceId, version: input.binding.version, mode: input.binding.mode, purpose, verifiedBy: 'account' as const, expiresAt: locator.expiresAt };
      }
      if (input.binding.ownerUid != null) return unavailable();
      const guest = readGuestCookie(input.cookieHeader, input.binding, now); if (!guest) return unavailable();
      return { invoiceId: input.binding.invoiceId, version: input.binding.version, mode: input.binding.mode, purpose, verifiedBy: 'mailbox' as const, expiresAt: Math.min(locator.expiresAt, guest.expiresAt) };
    },
    async beginGuestVerification(input: AccessInput & { rateKey: string }) {
      const now = clock(), locator = locatorClaims(input, now); validateRateKey(input.rateKey);
      if (input.binding.ownerUid != null) return unavailable();
      const permitted = await Promise.all([
        store.consumeRate(`invoice-payment-mail:${bindingHash(input.binding)}`, now, INVOICE_PAYMENT_OTP_TTL_MS, 3),
        store.consumeRate(`invoice-payment-source:${keyed('source', input.rateKey)}`, now, 60 * 60 * 1000, 10),
      ]);
      if (permitted.some(result => !result)) throw new InvoicePaymentAccessError('TOO_MANY_REQUESTS', 429);
      const id = crypto.randomBytes(24).toString('hex'), code = crypto.randomInt(1_000_000).toString().padStart(6, '0');
      const challenge: InvoicePaymentChallenge = { id, bindingHash: bindingHash(input.binding), codeHash: keyed('otp', `${id}:${code}`), issuedAt: now,
        expiresAt: Math.min(now + INVOICE_PAYMENT_OTP_TTL_MS, locator.expiresAt), attempts: 0, state: 'pending' };
      await store.createChallenge(challenge);
      let sent = false;
      try { await sendCode({ email: email(input.binding.email)!, code, challengeId: id, expiresAt: challenge.expiresAt, invoiceId: input.binding.invoiceId, mode: input.binding.mode }); sent = true; }
      catch { /* An uncertain send grants no usable code. A fresh user request is required. */ }
      await store.transactChallenge(id, current => ({ next: current?.state === 'pending' ? { ...current, state: sent && clock() < current.expiresAt ? 'ready' : 'failed' } : current, result: undefined }));
      // Delivery failure does not disclose mailbox state or change the response shape.
      return { status: 'accepted' as const, challengeId: id, expiresAt: challenge.expiresAt };
    },
    async verifyGuestCode(input: AccessInput & { challengeId: string; code: string; rateKey: string }) {
      const now = clock(), locator = locatorClaims(input, now); validateRateKey(input.rateKey);
      if (input.binding.ownerUid != null) return unavailable();
      if (!/^[a-f0-9]{48}$/.test(input.challengeId) || !/^\d{6}$/.test(input.code)) return unavailable();
      if (!await store.consumeRate(`invoice-payment-verify:${keyed('source', input.rateKey)}`, now, INVOICE_PAYMENT_OTP_TTL_MS, 30)) throw new InvoicePaymentAccessError('TOO_MANY_REQUESTS', 429);
      const verified = await store.transactChallenge(input.challengeId, current => {
        if (!current || current.id !== input.challengeId || current.state !== 'ready' || !equal(current.bindingHash, bindingHash(input.binding))
          || !timeValid(current, INVOICE_PAYMENT_OTP_TTL_MS, now) || !Number.isSafeInteger(current.attempts) || current.attempts < 0 || current.attempts >= maximumAttempts) return { next: current, result: false };
        const attempts = current.attempts + 1, correct = equal(current.codeHash, keyed('otp', `${input.challengeId}:${input.code}`));
        return { next: { ...current, attempts, state: correct ? 'consumed' : attempts >= maximumAttempts ? 'failed' : 'ready' }, result: correct };
      });
      if (!verified) return unavailable();
      const expiresAt = Math.min(now + INVOICE_PAYMENT_GUEST_TTL_MS, locator.expiresAt), ttl = Math.floor((expiresAt - now) / 1000);
      if (ttl < 1) return unavailable();
      const proof = seal({ v: 1, bindingHash: bindingHash(input.binding), issuedAt: now, expiresAt } satisfies GuestClaims, 'guest');
      return { verified: true as const, expiresAt, cookie: `${cookieName(input.binding)}=${proof}; Max-Age=${ttl}; Expires=${new Date(expiresAt).toUTCString()}; Path=${cookiePath}; HttpOnly; Secure; SameSite=Strict` };
    },
  };
}
