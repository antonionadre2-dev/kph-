import type { Auth } from 'firebase/auth';

const languages = ['de', 'en', 'es', 'pt', 'it', 'fr'] as const;
type SignInLanguage = typeof languages[number];
export const SIGN_IN_HELP_COPY = {
  forgot: ['Passwort vergessen?', 'Forgot your password?', '¿Ha olvidado su contraseña?', 'Esqueceu-se da palavra-passe?', 'Ha dimenticato la password?', 'Mot de passe oublié ?'],
  resetTitle: ['Passwort zurücksetzen', 'Reset your password', 'Restablecer su contraseña', 'Repor a sua palavra-passe', 'Reimpostare la password', 'Réinitialiser votre mot de passe'],
  resetIntro: ['Geben Sie Ihre E-Mail-Adresse ein, um einen Link zum Zurücksetzen anzufordern.', 'Enter your email address to request a password reset link.', 'Introduzca su correo para solicitar un enlace de restablecimiento.', 'Introduza o seu e-mail para pedir uma ligação de reposição.', 'Inserisca la sua e-mail per richiedere un link di reimpostazione.', 'Saisissez votre adresse e-mail pour demander un lien de réinitialisation.'],
  resetSubmit: ['Link anfordern', 'Request reset link', 'Solicitar enlace', 'Pedir ligação', 'Richiedere il link', 'Demander le lien'],
  resetNotice: ['Falls für diese Adresse ein Konto besteht, erhalten Sie eine E-Mail zum Zurücksetzen.', 'If an account exists for this address, you will receive an email to reset your password.', 'Si existe una cuenta con esta dirección, recibirá un correo para restablecer su contraseña.', 'Se existir uma conta com este endereço, receberá um e-mail para repor a palavra-passe.', 'Se esiste un account con questo indirizzo, riceverà un’e-mail per reimpostare la password.', 'Si un compte existe pour cette adresse, vous recevrez un e-mail pour réinitialiser votre mot de passe.'],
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
type PasswordResetOptions = { auth: Auth; sdk: PasswordResetSdk; email: string; language: string; continueUrl: string };
const accepted = Object.freeze({ accepted: true as const });
const resetError = (code: string) => Object.assign(new Error('Password reset request could not be completed.'), { code });

/** Restrict the return destination to Kraken login or an explicit local development login. */
function resetContinueUrl(value: string, language: SignInLanguage): string {
  let url: URL;
  try { url = new URL(value); } catch { throw resetError('auth/invalid-continue-uri'); }
  const production = ['krakenpfm.ch', 'www.krakenpfm.ch'].includes(url.hostname) && url.protocol === 'https:' && !url.port;
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && ['http:', 'https:'].includes(url.protocol);
  if ((!production && !loopback) || url.username || url.password || url.hash || !/^\/(?:(?:de|en|es|pt|it|fr)\/)?login\/?$/.test(url.pathname)
    || [...url.searchParams.keys()].some(key => key !== 'lang') || url.searchParams.getAll('lang').length > 1) throw resetError('auth/invalid-continue-uri');
  url.searchParams.set('lang', language);
  return url.href;
}

/** Firebase delivers and validates the reset; this helper never changes a password or grants a role. */
export async function requestAccountPasswordReset({ auth, sdk, email, language, continueUrl }: PasswordResetOptions): Promise<typeof accepted> {
  const selected = locale(language), address = email.trim();
  const url = resetContinueUrl(continueUrl, selected);
  if (address.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(address)) throw resetError('auth/invalid-email');
  auth.languageCode = selected;
  try {
    await sdk.sendPasswordResetEmail(auth, address, { url, handleCodeInApp: false });
    return accepted;
  } catch (error) {
    const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
    if (code === 'auth/user-not-found' || code === 'auth/user-disabled') return accepted;
    throw error;
  }
}
