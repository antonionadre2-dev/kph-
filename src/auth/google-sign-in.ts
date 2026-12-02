import googleAuthConfig from '../../google-auth-config.json';

const SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const SCRIPT_ID = 'kraken-google-identity-services';
const authError = (code: string) => Object.assign(new Error('Google sign-in could not be completed.'), { code });
type Timer = unknown;
type Clock = {
  schedule?: (callback: () => void, milliseconds: number) => Timer;
  unschedule?: (timer: Timer) => void;
};
export type GoogleTokenResponse = { access_token?: string; error?: string };
export type GoogleOAuth2 = {
  initTokenClient(options: {
    client_id: string; scope: string; include_granted_scopes: false;
    callback(response: GoogleTokenResponse): void;
    error_callback(error: { type?: string }): void;
  }): { requestAccessToken(options: { prompt: 'select_account' }): void };
};
const schedule = (callback: () => void, milliseconds: number) => setTimeout(callback, milliseconds);
const unschedule = (timer: Timer) => clearTimeout(timer as ReturnType<typeof setTimeout>);

/** The only third-party script is Google's hosted SDK. Failed loads can be retried. */
export function createGoogleIdentityLoader(options: Clock & {
  document: Document; read: () => GoogleOAuth2 | undefined; timeoutMs?: number;
}) {
  let loading: Promise<GoogleOAuth2> | null = null;
  return function load(): Promise<GoogleOAuth2> {
    const ready = options.read();
    if (ready) return Promise.resolve(ready);
    if (loading) return loading;
    const existing = options.document.getElementById(SCRIPT_ID) as HTMLScriptElement | null;
    if (existing && existing.src !== SCRIPT_URL) return Promise.reject(authError('auth/operation-not-allowed'));
    const script = existing || options.document.createElement('script');
    const task = new Promise<GoogleOAuth2>((resolve, reject) => {
      let finished = false;
      const finish = (error?: Error) => {
        if (finished) return;
        finished = true;
        (options.unschedule || unschedule)(timer);
        script.removeEventListener('load', loaded);
        script.removeEventListener('error', failed);
        const api = options.read();
        if (!error && api) resolve(api);
        else { script.remove(); reject(error || authError('auth/network-request-failed')); }
      };
      const loaded = () => finish();
      const failed = () => finish(authError('auth/network-request-failed'));
      const timer = (options.schedule || schedule)(failed, options.timeoutMs ?? 15000);
      script.addEventListener('load', loaded);
      script.addEventListener('error', failed);
      if (!existing) {
        script.id = SCRIPT_ID; script.src = SCRIPT_URL; script.async = true; script.defer = true;
        // Auth pages keep their stricter page policy; this request sends only its origin.
        script.referrerPolicy = 'strict-origin-when-cross-origin';
        try { options.document.head.appendChild(script); } catch { failed(); }
      }
    });
    loading = task;
    void task.catch(() => { if (loading === task) loading = null; });
    return task;
  };
}

/** Request must be called from the click, without awaiting preparation first. */
export function createGoogleTokenFlow(options: Clock & {
  clientId: string; load: () => Promise<GoogleOAuth2>; timeoutMs?: number;
}) {
  let api: GoogleOAuth2 | null = null, preparing: Promise<void> | null = null;
  let pending = false;
  function prepare(): Promise<void> {
    if (!/^\d+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(options.clientId)) return Promise.reject(authError('auth/configuration-not-found'));
    if (api) return Promise.resolve();
    if (!preparing) {
      const task = options.load().then(ready => { api = ready; });
      preparing = task;
      void task.catch(() => { if (preparing === task) preparing = null; });
    }
    return preparing;
  }
  function request({ signal }: { signal?: AbortSignal } = {}): Promise<string> {
    if (signal?.aborted) return Promise.reject(authError('auth/operation-cancelled'));
    if (!api) return Promise.reject(authError('auth/network-request-failed'));
    if (pending) return Promise.reject(authError('auth/cancelled-popup-request'));
    pending = true;
    return new Promise((resolve, reject) => {
      let finished = false;
      const finish = (error?: Error, token?: string) => {
        if (finished) return;
        finished = true; pending = false;
        (options.unschedule || unschedule)(timer);
        signal?.removeEventListener('abort', aborted);
        if (error) reject(error); else resolve(token!);
      };
      const aborted = () => finish(authError('auth/operation-cancelled'));
      const timer = (options.schedule || schedule)(() => finish(authError('auth/network-request-failed')), options.timeoutMs ?? 120000);
      signal?.addEventListener('abort', aborted, { once: true });
      try {
        const client = api!.initTokenClient({
          client_id: options.clientId, scope: 'openid email profile', include_granted_scopes: false,
          callback(response) {
            if (response.error) { finish(authError(response.error === 'access_denied' ? 'auth/popup-closed-by-user' : 'auth/operation-not-allowed')); return; }
            const token = response.access_token;
            if (typeof token !== 'string' || !token.trim() || token.length > 16384) { finish(authError('auth/invalid-credential')); return; }
            finish(undefined, token);
          },
          error_callback(error) {
            finish(authError(error.type === 'popup_closed' ? 'auth/popup-closed-by-user' : error.type === 'popup_failed_to_open' ? 'auth/popup-blocked' : 'auth/network-request-failed'));
          },
        });
        // Intentionally synchronous: the browser's transient click activation is still present.
        client.requestAccessToken({ prompt: 'select_account' });
      } catch { finish(authError('auth/popup-blocked')); }
    });
  }
  return { prepare, request };
}

const clientId = googleAuthConfig.clientId.trim();
let browserLoader: ReturnType<typeof createGoogleIdentityLoader> | null = null;
function loadBrowserSdk(): Promise<GoogleOAuth2> {
  if (typeof window === 'undefined') return Promise.reject(authError('auth/network-request-failed'));
  if (!browserLoader) browserLoader = createGoogleIdentityLoader({ document, read: () => (window as Window & { google?: { accounts?: { oauth2?: GoogleOAuth2 } } }).google?.accounts?.oauth2 });
  return browserLoader();
}
const browserFlow = createGoogleTokenFlow({ clientId, load: loadBrowserSdk });
export type GoogleSignInRolloutConfig = { clientId?: unknown; enabled?: unknown; previewEnabled?: unknown };
/** This selects an OAuth client only. Firebase and server identity checks are unchanged. */
export function shouldUseDedicatedGoogleSignIn(config: GoogleSignInRolloutConfig, search: string): boolean {
  if (typeof config?.clientId !== 'string' || !config.clientId.trim()) return false;
  if (config.enabled === true) return true;
  if (config.previewEnabled !== true || typeof search !== 'string') return false;
  return new URLSearchParams(search).get('kraken-google-preview') === '1';
}
export const dedicatedGoogleSignInConfigured = () => typeof window !== 'undefined' && shouldUseDedicatedGoogleSignIn(googleAuthConfig, window.location.search);
export const prepareGoogleSignIn = () => dedicatedGoogleSignInConfigured() ? browserFlow.prepare() : Promise.resolve();
export const requestGoogleAccessToken = (options?: { signal?: AbortSignal }) => dedicatedGoogleSignInConfigured() ? browserFlow.request(options) : Promise.reject(authError('auth/configuration-not-found'));
