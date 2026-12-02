import type { Auth, User } from 'firebase/auth';

const languages = ['de', 'en', 'es', 'pt', 'it', 'fr'] as const;
type SignInLanguage = typeof languages[number];
import {accountLocaleRows,getAccountCatalog} from '../../components/account/account-locale';
import {signInHelpKeys} from '../../components/account/account-locale-keys';
export const SIGN_IN_HELP_COPY=accountLocaleRows('signInHelp',signInHelpKeys);
export type SignInHelpKey=typeof signInHelpKeys[number];
export type SignInErrorKey='invalidCredentials'|'emailInUse'|'unavailable'|'network'|'tooMany'|'weakPassword';
const locale=(value:string):SignInLanguage=>languages.includes(value as SignInLanguage)?value as SignInLanguage:'de';
export function signInHelpText(language:string,key:SignInHelpKey):string{return getAccountCatalog(locale(language)).signInHelp[key];}

/** Only fixed error codes select customer copy. Provider messages are never displayed. */
export function signInErrorKey(error: unknown): SignInErrorKey {
  const code = typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string' ? error.code : '';
  if (code === 'auth/email-already-in-use') return 'emailInUse';
  if (code === 'auth/network-request-failed') return 'network';
  if (code === 'auth/too-many-requests' || code === 'auth/quota-exceeded') return 'tooMany';
  if (code === 'auth/weak-password') return 'weakPassword';
  if (new Set(['auth/operation-not-allowed', 'auth/configuration-not-found', 'auth/invalid-api-key', 'auth/api-key-not-valid.-please-pass-a-valid-api-key.', 'auth/app-not-authorized', 'auth/invalid-app-id', 'auth/invalid-app-credential', 'auth/unauthorized-domain', 'auth/unauthorized-continue-uri', 'auth/invalid-continue-uri', 'auth/missing-continue-uri', 'auth/invalid-tenant-id', 'auth/tenant-id-mismatch', 'auth/project-not-found', 'auth/web-storage-unsupported', 'auth/internal-error']).has(code)) return 'unavailable';
  return 'invalidCredentials';
}

export type PasswordResetSdk = Pick<typeof import('firebase/auth'), 'sendPasswordResetEmail'>;
export type VerificationSdk = Pick<typeof import('firebase/auth'), 'sendEmailVerification'>;
export type RegistrationSdk = VerificationSdk & Pick<typeof import('firebase/auth'), 'createUserWithEmailAndPassword' | 'updateProfile'>;
export type VerificationEmailStatus = 'sent' | 'pending' | 'not-needed';
export type AuthEmailTransportOptions = { fetcher?: typeof fetch; newRequestId?: () => string };
type PasswordResetOptions = AuthEmailTransportOptions & { auth: Auth; sdk: PasswordResetSdk; email: string; language: string; continueUrl: string };
const accepted = Object.freeze({ accepted: true as const });
const resetError = (code: string) => Object.assign(new Error('Password reset request could not be completed.'), { code });
const authEmailIntents = new Map<string, string>();
const authEmailIntent = (kind: 'reset' | 'verify', identity: string, body: object) => JSON.stringify([kind, identity, body]);
const emailFetchOptions = { credentials: 'same-origin', cache: 'no-store', redirect: 'error', referrerPolicy: 'strict-origin' } as const;

/** A disabled or unavailable rollout config preserves the existing Firebase sender.
 * Once a branded POST begins, its outcome can be uncertain: never send a second
 * email through Firebase as a fallback. No secret or action code enters storage.
 */
async function brandedEmailTransport(options: AuthEmailTransportOptions, intent: string): Promise<typeof fetch | null> {
  const fetcher = options.fetcher || (typeof window === 'undefined' ? null : globalThis.fetch);
  // A response lost after POST may already have sent a message. A later rollout
  // config failure must not switch that same intent to another provider.
  if (authEmailIntents.has(intent)) {
    if (!fetcher) throw resetError('auth/internal-error');
    return fetcher;
  }
  if (!fetcher) return null;
  try {
    const response = await fetcher('/api/account/auth-email/config', { ...emailFetchOptions, signal: AbortSignal.timeout(5000) });
    const config = response.ok ? await response.json().catch(() => null) : null;
    return config?.enabled === true ? fetcher : null;
  } catch { return null; }
}

async function primeAuthEmailCapture(fetcher: typeof fetch): Promise<void> {
  try {
    const response = await fetcher('/api/booking/config', { ...emailFetchOptions, signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw resetError('auth/internal-error');
  } catch (cause) {
    if (typeof cause === 'object' && cause !== null && 'code' in cause) throw cause;
    throw resetError('auth/network-request-failed');
  }
}

async function postBrandedAuthEmail(fetcher: typeof fetch, kind: 'reset' | 'verify', identity: string, body: object, options: AuthEmailTransportOptions, token?: string): Promise<typeof accepted> {
  const intent = authEmailIntent(kind, identity, body);
  let requestId = authEmailIntents.get(intent);
  if (!requestId) {
    // Never evict an uncertain intent: doing so could later switch providers.
    if (authEmailIntents.size >= 20) throw resetError('auth/too-many-requests');
    requestId = (options.newRequestId || (() => globalThis.crypto.randomUUID()))();
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(requestId)) throw resetError('auth/internal-error');
    authEmailIntents.set(intent, requestId);
  }
  let response: Response;
  try {
    response = await fetcher('/api/account/auth-email/' + kind, { ...emailFetchOptions, method: 'POST', signal: AbortSignal.timeout(15000),
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': requestId, ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) });
  } catch { throw resetError('auth/network-request-failed'); }
  if (!response.ok) throw resetError(response.status === 429 ? 'auth/too-many-requests' : 'auth/internal-error');
  const result = await response.json().catch(() => null);
  if (result?.accepted !== true) throw resetError('auth/internal-error');
  authEmailIntents.delete(intent);
  return accepted;
}

/** Restrict the return destination to Kraken login or an explicit local development login. */
function accountContinueUrl(value: string, language: SignInLanguage, route: 'login' | 'dashboard'): string {
  let url: URL;
  try { url = new URL(value); } catch { throw resetError('auth/invalid-continue-uri'); }
  const production = ['krakenpfm.ch', 'www.krakenpfm.ch'].includes(url.hostname) && url.protocol === 'https:' && !url.port;
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && ['http:', 'https:'].includes(url.protocol);
  if ((!production && !loopback) || url.username || url.password || url.hash || !new RegExp('^/(?:(?:de|en|es|pt|it|fr)/)?' + route + '/?$').test(url.pathname)
    || [...url.searchParams.keys()].some(key => key !== 'lang') || url.searchParams.getAll('lang').length > 1) throw resetError('auth/invalid-continue-uri');
  url.searchParams.set('lang', language);
  return url.href;
}

/** Firebase delivers and validates the reset; this helper never changes a password or grants a role. */
export async function requestAccountPasswordReset({ auth, sdk, email, language, continueUrl, ...transportOptions }: PasswordResetOptions): Promise<typeof accepted> {
  const selected = locale(language), address = email.trim();
  const url = accountContinueUrl(continueUrl, selected, 'login');
  if (address.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(address)) throw resetError('auth/invalid-email');
  auth.languageCode = selected;
  const body = { email: address, language: selected };
  const branded = await brandedEmailTransport(transportOptions, authEmailIntent('reset', address.toLowerCase(), body));
  if (branded) {
    await primeAuthEmailCapture(branded);
    return postBrandedAuthEmail(branded, 'reset', address.toLowerCase(), body, transportOptions);
  }
  try {
    await sdk.sendPasswordResetEmail(auth, address, { url, handleCodeInApp: false });
    return accepted;
  } catch (error) {
    const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
    if (code === 'auth/user-not-found' || code === 'auth/user-disabled') return accepted;
    throw error;
  }
}

/** Standard Firebase verification, shared by registration and the explicit retry button. */
export async function requestAccountEmailVerification({ auth, sdk, person, language, continueUrl, ...transportOptions }: AuthEmailTransportOptions & {
  auth: Auth; sdk: VerificationSdk; person: User; language: string; continueUrl: string;
}): Promise<typeof accepted> {
  const selected = locale(language), url = accountContinueUrl(continueUrl, selected, 'dashboard');
  if (person.isAnonymous || !person.email || auth.currentUser?.uid !== person.uid) throw resetError('auth/user-token-expired');
  if (person.emailVerified) return accepted;
  auth.languageCode = selected;
  const body = { language: selected };
  const branded = await brandedEmailTransport(transportOptions, authEmailIntent('verify', person.uid, body));
  if (branded) {
    await primeAuthEmailCapture(branded);
    if (auth.currentUser?.uid !== person.uid) throw resetError('auth/user-token-expired');
    const token = await person.getIdToken();
    if (auth.currentUser?.uid !== person.uid || !/^[A-Za-z0-9_.-]{20,8192}$/.test(token)) throw resetError('auth/user-token-expired');
    return postBrandedAuthEmail(branded, 'verify', person.uid, body, transportOptions, token);
  }
  await sdk.sendEmailVerification(person, { url, handleCodeInApp: false });
  return accepted;
}

/** An email outage cannot turn an already-created account into a failed registration. */
export async function registerAccountWithVerification({ auth, sdk, name, email, password, language, continueUrl, ...transportOptions }: AuthEmailTransportOptions & {
  auth: Auth; sdk: RegistrationSdk; name: string; email: string; password: string; language: string; continueUrl: string;
}): Promise<{ person: User; verificationEmail: VerificationEmailStatus }> {
  // Validate the fixed return route before creating any identity.
  accountContinueUrl(continueUrl, locale(language), 'dashboard');
  const person = (await sdk.createUserWithEmailAndPassword(auth, email.trim(), password)).user;
  try { await sdk.updateProfile(person, { displayName: name }); } catch { /* Profile editing can be retried separately. */ }
  if (person.emailVerified) return { person, verificationEmail: 'not-needed' };
  try {
    await requestAccountEmailVerification({ auth, sdk, person, language, continueUrl, ...transportOptions });
    return { person, verificationEmail: 'sent' };
  } catch { return { person, verificationEmail: 'pending' }; }
}
