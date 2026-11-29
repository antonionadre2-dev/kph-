import type { Auth, User } from 'firebase/auth';

const languages = ['de', 'en', 'es', 'pt', 'it', 'fr'] as const;
type SignInLanguage = typeof languages[number];
export const SIGN_IN_HELP_COPY = {
  forgot: ['Passwort vergessen?', 'Forgot your password?', '¿Ha olvidado su contraseña?', 'Esqueceu-se da palavra-passe?', 'Ha dimenticato la password?', 'Mot de passe oublié ?'],
  resetTitle: ['Passwort zurücksetzen', 'Reset your password', 'Restablecer su contraseña', 'Repor a sua palavra-passe', 'Reimpostare la password', 'Réinitialiser votre mot de passe'],
  resetIntro: ['Geben Sie Ihre E-Mail-Adresse ein, um einen Link zum Zurücksetzen anzufordern.', 'Enter your email address to request a password reset link.', 'Introduzca su correo para solicitar un enlace de restablecimiento.', 'Introduza o seu e-mail para pedir uma ligação de reposição.', 'Inserisca la sua e-mail per richiedere un link di reimpostazione.', 'Saisissez votre adresse e-mail pour demander un lien de réinitialisation.'],
  resetSubmit: ['Link anfordern', 'Request reset link', 'Solicitar enlace', 'Pedir ligação', 'Richiedere il link', 'Demander le lien'],
  resetNotice: ['Falls für diese Adresse ein Konto besteht, erhalten Sie eine E-Mail zum Zurücksetzen.', 'If an account exists for this address, you will receive an email to reset your password.', 'Si existe una cuenta con esta dirección, recibirá un correo para restablecer su contraseña.', 'Se existir uma conta com este endereço, receberá um e-mail para repor a palavra-passe.', 'Se esiste un account con questo indirizzo, riceverà un’e-mail per reimpostare la password.', 'Si un compte existe pour cette adresse, vous recevrez un e-mail pour réinitialiser votre mot de passe.'],
  emailInboxHelp: ['Prüfen Sie auch den Spamordner und ob die eingegebene E-Mail-Adresse stimmt.', 'Also check your spam folder and that the email address is correct.', 'Revise también la carpeta de correo no deseado y que la dirección sea correcta.', 'Verifique também o correio indesejado e se o endereço de e-mail está correto.', 'Controlli anche la posta indesiderata e che l’indirizzo e-mail sia corretto.', 'Vérifiez aussi les courriers indésirables et que l’adresse e-mail est correcte.'],
  verificationPending: ['Ihr Konto wurde erstellt. Die Bestätigungs-E-Mail konnte noch nicht gesendet werden. Fordern Sie sie hier erneut an.', 'Your account was created. The verification email could not be sent yet. Request it again here.', 'Su cuenta se ha creado. Todavía no se ha podido enviar el correo de verificación. Puede solicitarlo de nuevo aquí.', 'A sua conta foi criada. Ainda não foi possível enviar o e-mail de verificação. Pode pedi-lo novamente aqui.', 'Il suo account è stato creato. Non è stato ancora possibile inviare l’e-mail di verifica. Può richiederla di nuovo qui.', 'Votre compte a été créé. L’e-mail de vérification n’a pas encore pu être envoyé. Vous pouvez le redemander ici.'],
  backToLogin: ['Zur Anmeldung', 'Back to sign in', 'Volver al acceso', 'Voltar ao início de sessão', 'Tornare all’accesso', 'Retour à la connexion'],
  invalidCredentials: ['Die Anmeldung ist nicht möglich. Prüfen Sie Ihre Angaben oder setzen Sie Ihr Passwort zurück.', 'Unable to sign in. Check your details or reset your password.', 'No se puede iniciar sesión. Revise sus datos o restablezca su contraseña.', 'Não foi possível iniciar sessão. Verifique os dados ou reponha a palavra-passe.', 'Impossibile accedere. Verifichi i dati o reimposti la password.', 'Connexion impossible. Vérifiez vos informations ou réinitialisez votre mot de passe.'],
  emailInUse: ['Wenn Sie bereits ein Konto haben, melden Sie sich an oder setzen Sie Ihr Passwort zurück.', 'If you already have an account, sign in or reset your password.', 'Si ya tiene una cuenta, inicie sesión o restablezca su contraseña.', 'Se já tiver uma conta, inicie sessão ou reponha a palavra-passe.', 'Se ha già un account, acceda o reimposti la password.', 'Si vous avez déjà un compte, connectez-vous ou réinitialisez votre mot de passe.'],
  unavailable: ['Dieser Vorgang ist derzeit nicht verfügbar. Bitte versuchen Sie es später erneut.', 'This action is currently unavailable. Please try again later.', 'Esta operación no está disponible ahora. Inténtelo más tarde.', 'Esta operação não está disponível agora. Tente novamente mais tarde.', 'Questa operazione non è disponibile al momento. Riprovi più tardi.', 'Cette opération est indisponible pour le moment. Veuillez réessayer plus tard.'],
  network: ['Die Verbindung ist fehlgeschlagen. Prüfen Sie Ihre Internetverbindung und versuchen Sie es erneut.', 'The connection failed. Check your internet connection and try again.', 'Ha fallado la conexión. Revise su conexión a Internet y vuelva a intentarlo.', 'A ligação falhou. Verifique a ligação à Internet e tente novamente.', 'La connessione non è riuscita. Verifichi la connessione a Internet e riprovi.', 'La connexion a échoué. Vérifiez votre connexion Internet et réessayez.'],
  tooMany: ['Zu viele Versuche. Bitte warten Sie, bevor Sie es erneut versuchen.', 'Too many attempts. Please wait before trying again.', 'Demasiados intentos. Espere antes de volver a intentarlo.', 'Demasiadas tentativas. Aguarde antes de tentar novamente.', 'Troppi tentativi. Attenda prima di riprovare.', 'Trop de tentatives. Veuillez patienter avant de réessayer.'],
  weakPassword: ['Wählen Sie ein stärkeres Passwort.', 'Choose a stronger password.', 'Elija una contraseña más segura.', 'Escolha uma palavra-passe mais segura.', 'Scelga una password più sicura.', 'Choisissez un mot de passe plus sûr.'],
  show: ['Passwort anzeigen', 'Show password', 'Mostrar contraseña', 'Mostrar palavra-passe', 'Mostrare la password', 'Afficher le mot de passe'],
  hide: ['Passwort verbergen', 'Hide password', 'Ocultar contraseña', 'Ocultar palavra-passe', 'Nascondere la password', 'Masquer le mot de passe'],
} as const satisfies Record<string, readonly [string, string, string, string, string, string]>;

export type SignInHelpKey = keyof typeof SIGN_IN_HELP_COPY;
export type SignInErrorKey = 'invalidCredentials' | 'emailInUse' | 'unavailable' | 'network' | 'tooMany' | 'weakPassword';
const locale = (value: string): SignInLanguage => languages.includes(value as SignInLanguage) ? value as SignInLanguage : 'de';

export function signInHelpText(language: string, key: SignInHelpKey): string {
  return SIGN_IN_HELP_COPY[key][languages.indexOf(locale(language))];
}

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
