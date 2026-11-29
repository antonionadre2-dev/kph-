import type { Auth } from 'firebase/auth';
import { pathLanguage, publicHref, routeLanguage, type RouteLanguage } from '../routing/site-paths';

export type EmailActionMode = 'resetPassword' | 'verifyEmail' | 'recoverEmail';
export type KrakenEmailAction = Readonly<{ mode: EmailActionMode; code: string; language: RouteLanguage }>;
export type EmailActionError = 'invalidLink' | 'network' | 'tooMany' | 'weakPassword' | 'passwordMismatch' | 'unavailable';
export type EmailActionSdk = Pick<typeof import('firebase/auth'), 'verifyPasswordResetCode' | 'checkActionCode' | 'confirmPasswordReset' | 'applyActionCode'>;
const modes: readonly string[] = ['resetPassword', 'verifyEmail', 'recoverEmail'];
const actionFailure = () => Object.assign(new Error('Invalid email action'), { code: 'auth/invalid-action-code' });

/** The code stays in component memory; continuation URLs never select a destination. */
export function parseKrakenEmailAction(href: string, expectedApiKey: string, fallbackLanguage = 'de'): KrakenEmailAction | null {
  try {
    const url = new URL(href), params = url.searchParams;
    if (params.getAll('mode').length !== 1 || params.getAll('oobCode').length !== 1 || params.getAll('apiKey').length > 1 || params.has('tenantId')) return null;
    const mode = params.get('mode'), code = params.get('oobCode') || '';
    if (!modes.includes(mode || '') || !/^[A-Za-z0-9_-]{16,2048}$/.test(code)) return null;
    if (params.has('apiKey') && params.get('apiKey') !== expectedApiKey) return null;
    const language = routeLanguage(params.get('lang')) || pathLanguage(url.href) || routeLanguage(fallbackLanguage) || 'de';
    return Object.freeze({ mode: mode as EmailActionMode, code, language });
  } catch { return null; }
}

/** Drop every query and fragment apart from a normalized language. Never persist a capability. */
export function cleanKrakenEmailActionUrl(href: string, language: string): string {
  return publicHref('/auth/action', routeLanguage(language) || pathLanguage(href) || 'de');
}

export function emailActionErrorKey(error: unknown): EmailActionError {
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : '';
  if (['auth/invalid-action-code', 'auth/expired-action-code', 'auth/user-not-found', 'auth/user-disabled', 'auth/invalid-api-key'].includes(String(code))) return 'invalidLink';
  if (code === 'auth/network-request-failed') return 'network';
  if (code === 'auth/too-many-requests' || code === 'auth/quota-exceeded') return 'tooMany';
  if (code === 'auth/weak-password' || code === 'auth/password-does-not-meet-requirements') return 'weakPassword';
  return 'unavailable';
}

export function passwordActionError(password: string, confirmation: string): EmailActionError | null {
  if (password.length < 8 || password.length > 4096) return 'weakPassword';
  return password !== confirmation ? 'passwordMismatch' : null;
}

/** Inspection is read-only: scanners and initial renders cannot verify or recover an account. */
export async function inspectKrakenEmailAction(auth: Auth, sdk: EmailActionSdk, action: KrakenEmailAction): Promise<{ email: string }> {
  if (action.mode === 'resetPassword') return { email: await sdk.verifyPasswordResetCode(auth, action.code) };
  const details = await sdk.checkActionCode(auth, action.code);
  if (details.operation !== (action.mode === 'verifyEmail' ? 'VERIFY_EMAIL' : 'RECOVER_EMAIL') || !details.data.email) throw actionFailure();
  return { email: details.data.email };
}

/** Call only from an explicit user submission, never from a mounting effect. */
export async function completeKrakenEmailAction(auth: Auth, sdk: EmailActionSdk, action: KrakenEmailAction, password?: string, confirmation?: string): Promise<void> {
  if (action.mode === 'resetPassword') {
    const problem = passwordActionError(password || '', confirmation || '');
    if (problem) throw Object.assign(new Error('Invalid password input'), { actionError: problem });
    await sdk.confirmPasswordReset(auth, action.code, password!);
  } else {
    // Recheck the action kind before consuming it, even after an earlier preview.
    await inspectKrakenEmailAction(auth, sdk, action);
    await sdk.applyActionCode(auth, action.code);
  }
}
