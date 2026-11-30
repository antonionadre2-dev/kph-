import { needsAuthSession } from './access';

export const PUBLIC_SESSION_HINT_KEY = 'kraken.auth.session-hint.v1';
export const PUBLIC_SESSION_HINT_TTL = 12 * 60 * 60 * 1000;
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
function storage(): Store | null { try { return typeof window === 'undefined' ? null : window.sessionStorage; } catch { return null; } }
export function clearPublicSessionHint(store: Store | null = storage()): void {
  try { store?.removeItem(PUBLIC_SESSION_HINT_KEY); } catch { /* A blocked store cannot change authentication. */ }
}
/** Called only with a state published by the Firebase-backed session controller.
 * The hint contains no identity or credentials and never represents authentication. */
export function syncPublicSessionHint(state: { user?: unknown }, store: Store | null = storage(), now = Date.now()): void {
  if (!Object.hasOwn(state, 'user')) return;
  if (!state.user) { clearPublicSessionHint(store); return; }
  try { store?.setItem(PUBLIC_SESSION_HINT_KEY, JSON.stringify({ version: 1, active: true, savedAt: now, expiresAt: now + PUBLIC_SESSION_HINT_TTL })); }
  catch { /* Restoring the public UI is optional; private authentication still works. */ }
}
export function hasPublicSessionHint(store: Store | null = storage(), now = Date.now()): boolean {
  try {
    const raw = store?.getItem(PUBLIC_SESSION_HINT_KEY); if (!raw) return false;
    if (raw.length > 300) throw Error('INVALID');
    const value = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !['version', 'active', 'savedAt', 'expiresAt'].includes(key))
      || value.version !== 1 || value.active !== true || !Number.isFinite(value.savedAt) || !Number.isFinite(value.expiresAt)
      || value.savedAt > now || value.expiresAt <= now || value.expiresAt - value.savedAt !== PUBLIC_SESSION_HINT_TTL) throw Error('INVALID');
    return true;
  } catch { clearPublicSessionHint(store); return false; }
}
/** Only a decision to load the SDK, never a user/role/permission decision.
 * Call after hydration: first-time public visitors do not load Firebase. */
export function shouldStartAuthSession(pathname: string, store: Store | null = storage(), now = Date.now()): boolean {
  return needsAuthSession(pathname) || hasPublicSessionHint(store, now);
}
