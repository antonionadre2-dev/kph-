import googleAuthConfig from '../../google-auth-config.json';
import { toLegacyPath } from '../routing/site-paths';
import { shouldUseDedicatedGoogleSignIn, type GoogleSignInRolloutConfig } from './google-sign-in';

export type GooglePreviewProof = { uidHash: string; emailVerified: boolean };
type Identity = { uid?: string; emailVerified: boolean };
type Digest = (bytes: Uint8Array) => Promise<ArrayBuffer>;
const unavailable = () => Object.assign(new Error('Google preview proof is unavailable.'), { code: 'auth/internal-error' });

/** A preview proof may never replace the login embedded inside a private route. */
export function shouldShowGooglePreviewProof(config: GoogleSignInRolloutConfig, location: { pathname: string; search: string }): boolean {
  if (config?.previewEnabled !== true || typeof config.clientId !== 'string' || !/^\d+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(config.clientId.trim())) return false;
  if (typeof location.pathname !== 'string' || !location.pathname.startsWith('/') || location.pathname.startsWith('//') || /[?#]/.test(location.pathname)) return false;
  if (typeof location.search !== 'string' || !shouldUseDedicatedGoogleSignIn(config, location.search)) return false;
  const values = new URLSearchParams(location.search).getAll('kraken-google-preview');
  try { return values.length === 1 && values[0] === '1' && toLegacyPath(location.pathname) === '/login'; }
  catch { return false; }
}
export const currentGooglePreviewProofAllowed = () => typeof window !== 'undefined' && shouldShowGooglePreviewProof(googleAuthConfig, window.location);

/** Identity bytes and the resulting proof stay in memory; no token or network operation is used. */
export async function createGooglePreviewProof(identity: Identity, options: { isCurrent: () => boolean; digest?: Digest }): Promise<GooglePreviewProof | null> {
  if (!options.isCurrent()) return null;
  if (typeof identity.uid !== 'string' || !identity.uid || identity.uid.length > 128) throw unavailable();
  let bytes: Uint8Array | undefined, result: ArrayBuffer;
  try {
    bytes = new TextEncoder().encode(identity.uid);
    result = await (options.digest || (value => globalThis.crypto.subtle.digest('SHA-256', value)))(bytes);
  } catch { throw unavailable(); }
  finally { bytes?.fill(0); }
  if (!options.isCurrent()) return null;
  if (result.byteLength !== 32) throw unavailable();
  return { uidHash: [...new Uint8Array(result)].map(value => value.toString(16).padStart(2, '0')).join(''), emailVerified: identity.emailVerified === true };
}

/** Preview failure never falls through to a private route. Normal login keeps its existing return. */
export async function finishGoogleLogin(options: {
  previewProof: boolean; identity: Identity; isCurrent: () => boolean;
  showProof: (proof: GooglePreviewProof) => void; navigate: () => void; digest?: Digest;
}): Promise<void> {
  if (!options.isCurrent()) return;
  if (!options.previewProof) { options.navigate(); return; }
  const proof = await createGooglePreviewProof(options.identity, options);
  if (proof && options.isCurrent()) options.showProof(proof);
}
