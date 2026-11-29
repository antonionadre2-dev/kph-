import { createHmac, randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import type { Request, RequestHandler } from 'express';
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };
import { createFirestoreAuthEmailStore, type AuthEmailJob, type AuthEmailPurpose, type AuthEmailStore } from './auth-email-store.ts';
import { isAuthEmailLanguage, renderAuthEmail, type AuthEmailLanguage } from './auth-email-template.ts';
import type { PaymentEmailScheduler } from './booking-lifecycle.ts';

const base = '/api/account/auth-email', origin = 'https://krakenpfm.ch';
const accepted = Object.freeze({ accepted: true });
const header = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff' };
const validEmail = (value: unknown): value is string => typeof value === 'string' && value.length <= 254 && /^[^\s@<>(),;]+@[^\s@<>(),;]+\.[^\s@<>(),;]+$/.test(value);
const validUid = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
class AuthEmailError extends Error { constructor(public code: string, public status = 400) { super(code); } }
type Provider = {
  verifyIdToken(token: string, revoked: boolean): Promise<any>;
  getUserByEmail(email: string): Promise<any>;
  generatePasswordResetLink(email: string, settings: any): Promise<string>;
  generateEmailVerificationLink(email: string, settings: any): Promise<string>;
  app?: { options?: { projectId?: string } };
};
type Transport = (message: ReturnType<typeof renderAuthEmail>) => Promise<{ id: string }>;
async function boundedPreparation<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  try { return await Promise.race([work, new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(Object.assign(new Error('Auth mail preparation timed out.'), { code: 'auth/network-request-failed' })), 10_000); })]); }
  finally { clearTimeout(timer!); }
}

/** Discard every provider continuation and reconstruct one fixed first-party action destination. */
export function brandedAuthActionUrl(raw: string, purpose: AuthEmailPurpose, language: AuthEmailLanguage, authDomain = firebaseConfig.authDomain, apiKey = firebaseConfig.apiKey) {
  const url = new URL(raw), params = url.searchParams, mode = purpose === 'reset' ? 'resetPassword' : 'verifyEmail';
  const provider = url.hostname === authDomain && url.pathname === '/__/auth/action';
  const own = url.hostname === 'krakenpfm.ch' && url.pathname === '/auth/action';
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash || (!provider && !own)
    || params.getAll('mode').length !== 1 || params.get('mode') !== mode || params.getAll('apiKey').length !== 1 || params.get('apiKey') !== apiKey
    || params.getAll('oobCode').length !== 1 || !/^[A-Za-z0-9_-]{16,2048}$/.test(params.get('oobCode') || '')
    || [...params.keys()].some(key => !['mode', 'apiKey', 'oobCode', 'continueUrl', 'lang'].includes(key))) throw new AuthEmailError('AUTH_EMAIL_PREPARATION_FAILED', 503);
  const result = new URL('/auth/action', origin);
  result.searchParams.set('mode', mode); result.searchParams.set('oobCode', params.get('oobCode')!);
  result.searchParams.set('apiKey', apiKey); result.searchParams.set('lang', language);
  return result.href;
}

export function createAuthEmailService({ store, provider, secret, sendEmail, isSuppressed = async () => false, clock = Date.now, wait = (delay: number) => new Promise<void>(resolve => setTimeout(resolve, delay)) }: {
  store: AuthEmailStore; provider: Provider; secret: string; sendEmail: Transport; isSuppressed?: (email: string) => Promise<boolean>;
  clock?: () => number; wait?: (delay: number) => Promise<void>;
}) {
  if (secret.length < 32) throw new AuthEmailError('AUTH_EMAIL_UNAVAILABLE', 503);
  const keyed = (purpose: string, value: string) => createHmac('sha256', secret).update('kraken-auth-email-v1\0' + purpose + '\0' + value).digest('hex');
  async function enqueue(purpose: AuthEmailPurpose, email: string, language: AuthEmailLanguage, requestKey: string, ip: string, uid?: string) {
    const now = clock(), id = keyed('job', `${purpose}\n${email}\n${requestKey}`);
    const job: AuthEmailJob = { id, purpose, email, language, ...(uid ? { uid } : {}), fingerprint: keyed('body', `${purpose}\n${email}\n${language}\n${uid || ''}`),
      status: 'queued', createdAt: now, dueAt: now, expiresAt: now + 15 * 60_000, attempts: 0 };
    const status = await store.enqueue(job, [
      { id: keyed('ip-hour', ip), limit: 10, windowMs: 3_600_000, scope: 'ip' },
      { id: keyed('recipient-hour', email), limit: 3, windowMs: 3_600_000, scope: 'recipient' },
      { id: keyed('recipient-day', email), limit: 5, windowMs: 86_400_000, scope: 'recipient' },
    ]);
    if (status === 'ip_limited') throw new AuthEmailError('AUTH_EMAIL_RATE_LIMITED', 429);
    if (status === 'conflict') throw new AuthEmailError('AUTH_EMAIL_IDEMPOTENCY_CONFLICT', 409);
    // Rate-limited recipients receive the same acknowledgement and no account lookup.
    return status === 'recipient_limited' ? null : id;
  }
  async function dispatch(id: string) {
    const job = await store.claim(id, clock(), randomUUID()); if (!job) return;
    let transportStarted = false;
    try {
      if (!isAuthEmailLanguage(job.language) || !['reset', 'verify'].includes(job.purpose)) throw new AuthEmailError('AUTH_EMAIL_PREPARATION_FAILED', 503);
      let person;
      try { person = await boundedPreparation(provider.getUserByEmail(job.email)); }
      catch (error: any) { if (error?.code !== 'auth/user-not-found') throw error; }
      if (!person || person.disabled || typeof person.email !== 'string' || person.email.toLowerCase() !== job.email || await isSuppressed(job.email) || job.purpose === 'verify' && (person.uid !== job.uid || person.emailVerified === true)) {
        await store.finish(id, job.claim!, 'ignored'); return;
      }
      // Returned-link generation sends no email. Neither the URL nor its capability is written to Firestore.
      const settings = { url: new URL(job.purpose === 'reset' ? '/login' : '/dashboard', origin).href, handleCodeInApp: false };
      const raw = await boundedPreparation(job.purpose === 'reset' ? provider.generatePasswordResetLink(job.email, settings) : provider.generateEmailVerificationLink(job.email, settings));
      const url = brandedAuthActionUrl(raw, job.purpose, job.language);
      const message = renderAuthEmail({ purpose: job.purpose, language: job.language as AuthEmailLanguage, email: job.email, url,
        idempotencyKey: `kraken-auth:${id}:${job.attempts}` });
      if (!await store.sending(id, job.claim!, clock())) return;
      transportStarted = true;
      const sent = await sendEmail(message);
      await store.finish(id, job.claim!, 'sent', { providerId: sent.id });
    } catch (error: any) {
      const definitelyNotSent = !transportStarted || error?.definitelyNotSent === true;
      const transientPreparation = !transportStarted && ['auth/network-request-failed', 'auth/internal-error', 'ECONNRESET', 'ETIMEDOUT'].includes(error?.code);
      const retryable = transientPreparation || transportStarted && error?.definitelyNotSent === true && error?.retryable === true;
      const delay = Number.isSafeInteger(error?.retryAfterMs) && error.retryAfterMs > 0 ? Math.max(60_000, error.retryAfterMs) : 60_000;
      const retry = definitelyNotSent && retryable && job.attempts < 3 && clock() + delay < job.expiresAt;
      await store.finish(id, job.claim!, retry ? 'queued' : transportStarted ? definitelyNotSent ? 'failed' : 'delivery_unknown' : 'preparation_failed', {
        ...(retry ? { dueAt: clock() + delay } : {}), failure: transportStarted ? definitelyNotSent ? 'PROVIDER_REJECTED' : 'PROVIDER_OUTCOME_UNKNOWN' : 'LINK_PREPARATION_FAILED',
      });
    }
  }
  return {
    enqueue, dispatch,
    async drain(id: string) {
      const started = clock();
      for (let attempt = 0; attempt < 3; attempt++) {
        await dispatch(id); const job = await store.get(id);
        if (!job || job.status !== 'queued' || job.attempts >= 3 || job.expiresAt <= clock() || clock() - started >= 150_000) break;
        const delay = Math.max(0, job.dueAt - clock()); if (delay > 60_000 || clock() - started + delay + 30_000 >= 150_000) break;
        await wait(delay);
      }
    },
    async runDue(limit = 5, deadlineAt = Infinity) {
      if (performance.now() + 30_000 >= deadlineAt) return;
      for (const job of await store.due(clock(), limit)) { if (performance.now() + 30_000 >= deadlineAt) break; await dispatch(job.id); }
    },
  };
}

type Options = { env?: NodeJS.ProcessEnv; getRuntime(): Promise<any>; getAuth(): Promise<Provider>;
  validCapture(req: Request, runtime: any): boolean; schedule?: PaymentEmailScheduler; clock?: () => number;
  store?: AuthEmailStore; wait?: (delay: number) => Promise<void> };
function clientAddress(req: Request, env: NodeJS.ProcessEnv) {
  const forwarded = env.VERCEL === '1' ? req.get('x-vercel-forwarded-for') || req.get('x-forwarded-for') : '';
  const value = forwarded?.split(',')[0]?.trim(); return value && isIP(value) ? value : req.socket?.remoteAddress || 'unknown';
}

/** Separate mail delivery only: no own sessions, role migration, password mutation or email-link login. */
export function createAuthEmailHandlers(options: Options) {
  const env = options.env || process.env, clock = options.clock || Date.now;
  let ready: Promise<{ runtime: any; provider: Provider; service: ReturnType<typeof createAuthEmailService> } | null> | null = null;
  async function dependencies() {
    if (env.AUTH_BRANDED_EMAILS_ENABLED !== 'true' || !options.schedule) return null;
    return ready ||= (async () => {
      const runtime = await options.getRuntime();
      if (runtime.origin !== origin || !runtime.emailReady || !runtime.sendEmail || !runtime.store || (!runtime.db && !options.store) || runtime.secret?.length < 32) return null;
      const provider = await options.getAuth();
      if (provider.app?.options?.projectId !== firebaseConfig.projectId || typeof provider.generatePasswordResetLink !== 'function' || typeof provider.generateEmailVerificationLink !== 'function') return null;
      const service = createAuthEmailService({ store: options.store || createFirestoreAuthEmailStore(runtime.db), provider, secret: runtime.secret, sendEmail: runtime.sendEmail,
        isSuppressed: email => runtime.store.isEmailSuppressed(email), clock, wait: options.wait });
      return { runtime, provider, service };
    })().catch(() => { ready = null; return null; });
  }
  const middleware: RequestHandler = async (req, res, next) => {
    if (!req.path.startsWith(base + '/')) return next();
    res.set(header);
    try {
      const deps = await dependencies();
      if (req.path === base + '/config' && req.method === 'GET') return res.json({ enabled: Boolean(deps), provider: deps ? 'resend' : null });
      if (!deps) throw new AuthEmailError('AUTH_EMAIL_UNAVAILABLE', 503);
      if (req.method !== 'POST') throw new AuthEmailError('METHOD_NOT_ALLOWED', 405);
      if (![base + '/reset', base + '/verify'].includes(req.path)) throw new AuthEmailError('NOT_FOUND', 404);
      if (req.get('Origin') !== origin || !options.validCapture(req, deps.runtime)) throw new AuthEmailError('CSRF_REQUIRED', 403);
      if (!req.is('application/json')) throw new AuthEmailError('JSON_REQUIRED', 415);
      const body = req.body, purpose = req.path.endsWith('/reset') ? 'reset' : 'verify';
      if (!body || typeof body !== 'object' || Array.isArray(body) || Buffer.byteLength(JSON.stringify(body), 'utf8') > 2048
        || Object.keys(body).some(key => !(purpose === 'reset' ? ['email', 'language'] : ['language']).includes(key)) || !isAuthEmailLanguage(body.language)) throw new AuthEmailError('INVALID_BODY');
      const key = req.get('Idempotency-Key') || ''; if (!/^[A-Za-z0-9_-]{16,128}$/.test(key)) throw new AuthEmailError('INVALID_IDEMPOTENCY_KEY');
      let email = '', uid: string | undefined;
      if (purpose === 'reset') { if (typeof body.email !== 'string' || !validEmail(body.email.trim())) throw new AuthEmailError('INVALID_EMAIL'); email = body.email.trim().toLowerCase(); }
      else {
        const token = /^Bearer ([A-Za-z0-9_.-]{20,8192})$/.exec(req.get('Authorization') || '')?.[1]; if (!token) throw new AuthEmailError('SESSION_REQUIRED', 401);
        let claims; try { claims = await deps.provider.verifyIdToken(token, true); } catch { throw new AuthEmailError('SESSION_REQUIRED', 401); }
        if (!validUid(claims?.uid) || !validEmail(claims?.email) || claims.firebase?.sign_in_provider === 'anonymous') throw new AuthEmailError('SESSION_REQUIRED', 401);
        email = claims.email.trim().toLowerCase(); uid = claims.uid;
      }
      // Reserve the serverless lifecycle before committing an intent. Provider lookup starts only after the neutral response.
      let release!: (id: string | null) => void;
      const gate = new Promise<string | null>(resolve => { release = resolve; });
      const work = gate.then(id => id ? deps.service.drain(id) : undefined).catch(() => undefined);
      let pinned = false; try { pinned = options.schedule?.(work) === true; } catch { /* No provider call has started. */ }
      if (!pinned) { release(null); await work; throw new AuthEmailError('AUTH_EMAIL_UNAVAILABLE', 503); }
      try {
        const id = await deps.service.enqueue(purpose, email, body.language, key, clientAddress(req, env), uid);
        res.status(202).json(accepted); release(id); return res;
      } catch (error) { release(null); throw error; }
    } catch (cause) {
      const error = cause instanceof AuthEmailError ? cause : new AuthEmailError('AUTH_EMAIL_UNAVAILABLE', 503);
      if (error.status === 429) res.set('Retry-After', '3600');
      return res.status(error.status).json({ error: { code: error.code } });
    }
  };
  return { middleware, async runDue(limit = 5, deadlineAt = Infinity) {
    // Keep errors isolated; callers run this after existing service/payment work.
    try { const deps = await dependencies(); if (deps) await deps.service.runDue(limit, deadlineAt); }
    catch { console.warn('[auth-email:maintenance]', { status: 'unavailable' }); }
  } };
}
