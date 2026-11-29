type PublicConfiguration = Record<string, any>;
const loopback = (host: string) => ['127.0.0.1', 'localhost', '[::1]'].includes(host);
const productionHost = (host: string) => host === 'krakenpfm.ch' || host.endsWith('.krakenpfm.ch');
const domain = (value: unknown): value is string => typeof value === 'string' && value.length <= 253 && /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/.test(value);

function isolatedConfiguration(production: PublicConfiguration, env: PublicConfiguration, hostname: string, protocol: string) {
  if (env.VITE_FIREBASE_AUTH_EMULATOR_URL || env.VITE_FIREBASE_FIRESTORE_EMULATOR_HOST) throw Error('ACCOUNT_TEST_MODES_CONFLICT');
  const expectedHost = env.VITE_ACCOUNT_TEST_HOSTNAME;
  if (typeof expectedHost !== 'string' || (!domain(expectedHost) && !loopback(expectedHost)) || hostname !== expectedHost || productionHost(hostname)) throw Error('ACCOUNT_TEST_HOST_MISMATCH');
  if (protocol !== 'https:' && !(protocol === 'http:' && loopback(hostname))) throw Error('ACCOUNT_TEST_REQUIRES_HTTPS');
  // Compare against the actual production public configuration, never an empty placeholder.
  if (typeof production.projectId !== 'string' || typeof production.authDomain !== 'string') throw Error('ACCOUNT_TEST_REQUIRES_PRODUCTION_BOUNDARY');
  let input: PublicConfiguration;
  try { input = JSON.parse(env.VITE_FIREBASE_TEST_CLIENT_CONFIG); } catch { throw Error('ACCOUNT_TEST_REQUIRES_PUBLIC_CONFIG'); }
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('ACCOUNT_TEST_REQUIRES_PUBLIC_CONFIG');
  const allowed = ['projectId', 'appId', 'apiKey', 'authDomain', 'firestoreDatabaseId', 'storageBucket', 'messagingSenderId', 'measurementId', 'oAuthClientId', 'recaptchaSiteKey'];
  if (Object.keys(input).some(key => !allowed.includes(key))) throw Error('ACCOUNT_TEST_CONFIG_PUBLIC_KEYS_ONLY');
  if (typeof input.projectId !== 'string' || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(input.projectId) || input.projectId.startsWith('demo-') || input.projectId === production.projectId) throw Error('ACCOUNT_TEST_REQUIRES_ISOLATED_PROJECT');
  if (!domain(input.authDomain) || input.authDomain !== input.projectId + '.firebaseapp.com' || input.authDomain === production.authDomain || productionHost(input.authDomain)) throw Error('ACCOUNT_TEST_REQUIRES_ISOLATED_AUTH_DOMAIN');
  if (typeof input.apiKey !== 'string' || !/^AIza[A-Za-z0-9_-]{35}$/.test(input.apiKey) || typeof input.appId !== 'string' || !/^\d+:\d+:web:[a-f0-9]+$/i.test(input.appId)) throw Error('ACCOUNT_TEST_REQUIRES_PUBLIC_CONFIG');
  if (input.apiKey === production.apiKey || input.appId === production.appId) throw Error('ACCOUNT_TEST_REQUIRES_ISOLATED_PROJECT');
  const optional: Record<string, RegExp> = {
    firestoreDatabaseId: /^(?:\(default\)|[a-z][a-z0-9-]{2,61}[a-z0-9])$/,
    messagingSenderId: /^\d{1,30}$/,
    measurementId: /^G-[A-Z0-9]{4,20}$/,
    oAuthClientId: /^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/,
    recaptchaSiteKey: /^[A-Za-z0-9_-]{20,100}$/,
  };
  for (const [key, pattern] of Object.entries(optional)) if (input[key] !== undefined && (typeof input[key] !== 'string' || !pattern.test(input[key]))) throw Error('ACCOUNT_TEST_REQUIRES_PUBLIC_CONFIG');
  if (input.storageBucket !== undefined && input.storageBucket !== input.projectId + '.appspot.com' && input.storageBucket !== input.projectId + '.firebasestorage.app') throw Error('ACCOUNT_TEST_REQUIRES_ISOLATED_STORAGE');
  const config: PublicConfiguration = {};
  for (const key of allowed) if (input[key] !== undefined) config[key] = input[key];
  return { config, authEmulator: null as string | null, firestoreEmulator: null as { host: string; port: number } | null, testMode: true };
}

/** Both TEST modes fail closed and can never fall back to production. */
export function resolveAccountFirebaseConfiguration(production: PublicConfiguration, env: PublicConfiguration, hostname: string, protocol = 'https:') {
  const emulator = env.VITE_ACCOUNT_SECURITY_TEST_MODE === 'true';
  const isolated = env.VITE_ACCOUNT_ISOLATED_TEST === 'true';
  if (emulator && isolated) throw Error('ACCOUNT_TEST_MODES_CONFLICT');
  if (isolated) return isolatedConfiguration(production, env, hostname, protocol);
  if (!emulator) return { config: production, authEmulator: null as string | null, firestoreEmulator: null as { host: string; port: number } | null, testMode: false };
  if (!loopback(hostname)) throw Error('ACCOUNT_TEST_REQUIRES_LOOPBACK');
  const projectId = env.VITE_FIREBASE_TEST_PROJECT_ID, authURL = env.VITE_FIREBASE_AUTH_EMULATOR_URL, firestore = env.VITE_FIREBASE_FIRESTORE_EMULATOR_HOST;
  if (typeof projectId !== 'string' || !/^demo-[a-z0-9-]+$/.test(projectId)) throw Error('ACCOUNT_TEST_REQUIRES_DEMO_PROJECT');
  let parsed: URL; try { parsed = new URL(authURL); } catch { throw Error('ACCOUNT_TEST_REQUIRES_AUTH_EMULATOR'); }
  if (parsed.protocol !== 'http:' || !loopback(parsed.hostname) || !parsed.port || parsed.pathname !== '/' || parsed.username || parsed.password || parsed.search || parsed.hash) throw Error('ACCOUNT_TEST_REQUIRES_AUTH_EMULATOR');
  if (typeof firestore !== 'string' || !/^(?:127\.0\.0\.1|localhost):\d+$/.test(firestore)) throw Error('ACCOUNT_TEST_REQUIRES_FIRESTORE_EMULATOR');
  const [host, port] = firestore.split(':');
  if (+port < 1 || +port > 65535) throw Error('ACCOUNT_TEST_REQUIRES_FIRESTORE_EMULATOR');
  return { config: { apiKey: 'demo-local-only', authDomain: projectId + '.firebaseapp.com', projectId, storageBucket: projectId + '.invalid', appId: 'demo-local-only', firestoreDatabaseId: env.VITE_FIREBASE_TEST_DATABASE_ID || '(default)' }, authEmulator: parsed.origin, firestoreEmulator: { host, port: Number(port) }, testMode: true };
}

export function accountSecurityTestMode(env: PublicConfiguration, hostname: string, production: PublicConfiguration = {}, protocol = 'https:'): boolean {
  if (env.VITE_ACCOUNT_SECURITY_TEST_MODE !== 'true' && env.VITE_ACCOUNT_ISOLATED_TEST !== 'true') return false;
  return resolveAccountFirebaseConfiguration(production, env, hostname, protocol).testMode;
}
