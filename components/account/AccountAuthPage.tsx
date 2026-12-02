import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { useAuth } from '../Auth';
import { useTranslation } from '../../i18n';
import { publicHref } from '../../src/routing/site-paths';
import {LOCALE_LOCATION_EVENT} from '../../src/locale';
import { createConnectedDashboardGateway } from '../../src/dashboard/connected';
import { configureAccountPersistence } from '../../src/auth/account-persistence';
import { requestAccountEmailVerification, requestAccountPasswordReset, signInErrorKey, signInHelpText } from '../../src/auth/sign-in-help';
import type { Locale } from '../../src/dashboard/types';
import { ErrorText, Icon } from './ui';
import { accountLocale, accountText, type AccountKey } from './copy';
import { AccountScene } from './experience/AccountScene';
import { authCopy } from './experience/auth.copy';
import { readRegistrationDraft } from '../../src/account/registration-draft';
import { currentGooglePreviewProofAllowed, finishGoogleLogin, type GooglePreviewProof } from '../../src/auth/google-preview-proof';
import './dashboard.css';
import './experience/auth.css';
import './experience/connected-auth.css';

type AccessMode = 'login' | 'register' | 'customer-access';
type Props = { mode: AccessMode; onNavigate(path: string): void; returnTo?: '/dashboard' | '/admin' };
const locales: Locale[] = ['de', 'en', 'es', 'fr', 'it', 'pt'];
const localeNames: Record<Locale, string> = { de: 'Deutsch', en: 'English', es: 'Español', fr: 'Français', it: 'Italiano', pt: 'Português' };

/** A caller cannot turn an authentication return path into an external redirect. */
export function accountReturnPath(value: unknown): '/dashboard' | '/admin' { return value === '/admin' ? '/admin' : '/dashboard'; }
/** A completed provider operation uses the current UI language, not its start-time snapshot. */
export function createAccountReturnNavigation(currentLanguage: { readonly current: string }, onNavigate: (path: string) => void) {
  return (path: '/dashboard' | '/admin', query?: URLSearchParams) => onNavigate(publicHref(accountReturnPath(path) + (query?.size ? '?' + query.toString() : ''), currentLanguage.current));
}
/** Remove consumed Firebase capabilities before any dashboard load or subsequent navigation. */
export function cleanAccountAccessUrl(href: string): string {
  const url = new URL(href);
  for (const key of ['apiKey', 'oobCode', 'mode', 'continueUrl', 'languageCode', 'tenantId', 'link', 'deep_link_id']) url.searchParams.delete(key);
  return url.pathname + url.search + url.hash;
}
const validEmail = (value: string) => value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const isLoopback = (origin: string) => { const url = new URL(origin); return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname); };
/** Origin-only referrers preserve first-party Origin checks in older browsers without exposing link parameters. */
export function fetchAccountAccess(path: '/api/kraken-dashboard/access/config' | '/api/booking/config' | '/api/kraken-dashboard/access-requests', options: RequestInit = {}) {
  return fetch(path, { ...options, credentials: 'same-origin', cache: 'no-store', redirect: 'error', referrerPolicy: 'strict-origin' });
}

export default function AccountAuthPage({ mode, onNavigate, returnTo }: Props) {
  const { language } = useTranslation();
  const { user: currentSessionUser, login, register, loginWithGoogle, prepareGoogleLogin, dedicatedGoogleLogin, loginWithEmailLink, logout, loading } = useAuth();
  const t = (key: AccountKey) => accountText(language, key);
  const [name, setName] = useState(''), [email, setEmail] = useState(''), [password, setPassword] = useState('');
  useEffect(() => { if (mode !== 'register') return; const draft = readRegistrationDraft(); if (draft) { setName(draft.name); setEmail(draft.email); } }, [mode]);
  const [locale, setLocale] = useState<Locale>(() => accountLocale(language)), [localeEdited, setLocaleEdited] = useState(false);
  const [busy, setBusy] = useState(false), [errorKey, setErrorKey] = useState<AccountKey | null>(null), [noticeKey, setNoticeKey] = useState<AccountKey | null>(null);
  const [passwordReset, setPasswordReset] = useState(() => mode === 'login' && typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('reset') === '1'), [resetSent, setResetSent] = useState(false);
  const [authFailure, setAuthFailure] = useState<ReturnType<typeof signInErrorKey> | 'googleCancelled' | null>(null);
  const [googlePreparation, setGooglePreparation] = useState<'loading' | 'ready' | 'failed'>(dedicatedGoogleLogin ? 'loading' : 'ready');
  const [googleProof, setGoogleProof] = useState<GooglePreviewProof | null>(null);
  const [checkingAccess, setCheckingAccess] = useState(mode === 'customer-access');
  const [accessEnabled, setAccessEnabled] = useState(false), [hasAccessLink, setHasAccessLink] = useState(false);
  const alive = useRef(true), generation = useRef(0), requestController = useRef<AbortController | null>(null);
  const operationPending = useRef(false);
  const googleController = useRef<AbortController | null>(null);
  const googleProofSession = useRef<{ uid: string; matches: () => boolean; observe: (changed: () => void) => () => void } | null>(null);
  const accessLink = useRef('');
  const accessAttempt = useRef<{ fingerprint: string; key: string } | null>(null);
  const destination = accountReturnPath(returnTo);
  const href = (path: string) => publicHref(path, language);
  const currentLanguage = useRef(language); currentLanguage.current = language;
  const navigateReturn = createAccountReturnNavigation(currentLanguage, onNavigate);

  useEffect(() => {
    const sync = () => { if (!operationPending.current) setPasswordReset(mode === 'login' && new URLSearchParams(window.location.search).get('reset') === '1'); };
    window.addEventListener('popstate', sync); window.addEventListener(LOCALE_LOCATION_EVENT, sync);
    return () => { window.removeEventListener('popstate', sync); window.removeEventListener(LOCALE_LOCATION_EVENT, sync); };
  }, [mode]);
  const changePasswordReset = (value: boolean) => {
    if (busy || operationPending.current) return;
    const url = new URL(window.location.href);
    if (value) url.searchParams.set('reset', '1'); else url.searchParams.delete('reset');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    setPasswordReset(value); setPassword('');
  };

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; generation.current++; requestController.current?.abort(); googleController.current?.abort(); googleProofSession.current = null; accessLink.current = ''; };
  }, []);
  useEffect(() => {
    const identity = googleProofSession.current;
    if (!googleProof || !identity) return;
    const check = () => {
      if (googleProofSession.current === identity && !identity.matches()) { googleProofSession.current = null; setGoogleProof(null); }
    };
    check();
    return identity.observe(check);
  }, [googleProof]);
  useEffect(() => {
    if (googleProof && (mode !== 'login' || passwordReset || !currentGooglePreviewProofAllowed() || googleProofSession.current?.uid !== currentSessionUser?.uid || googleProof.emailVerified !== currentSessionUser?.emailVerified)) {
      googleProofSession.current = null; setGoogleProof(null);
    }
  }, [googleProof, currentSessionUser?.uid, currentSessionUser?.emailVerified, mode, passwordReset, dedicatedGoogleLogin]);
  useEffect(() => {
    let current = true;
    if (!dedicatedGoogleLogin || mode === 'customer-access' || passwordReset) { setGooglePreparation('ready'); return; }
    setGooglePreparation('loading');
    void prepareGoogleLogin().then(() => { if (current) setGooglePreparation('ready'); }).catch(error => {
      if (current) { setGooglePreparation('failed'); setAuthFailure(signInErrorKey(error)); }
    });
    return () => { current = false; googleController.current?.abort(); };
  }, [mode, passwordReset, dedicatedGoogleLogin, prepareGoogleLogin]);
  useEffect(() => { if (!localeEdited) setLocale(accountLocale(language)); }, [language, localeEdited]);
  useEffect(() => {
    const ticket = ++generation.current;
    requestController.current?.abort(); accessLink.current = ''; accessAttempt.current = null;
    setErrorKey(null); setAuthFailure(null); setNoticeKey(null); setResetSent(false); setBusy(operationPending.current); setHasAccessLink(false); setAccessEnabled(false);
    setCheckingAccess(mode === 'customer-access');
    const controller = new AbortController(); requestController.current = controller;
    const timer = window.setTimeout(() => controller.abort(), 15000);
    void (async () => {
      try {
        if (mode === 'customer-access') {
          const [{ auth }, sdk] = await Promise.all([import('../../src/auth/firebase-client'), import('firebase/auth')]);
          if (!alive.current || ticket !== generation.current || controller.signal.aborted) return;
          const currentLink = window.location.href;
          if (sdk.isSignInWithEmailLink(auth, currentLink)) { accessLink.current = currentLink; setHasAccessLink(true); return; }
        }
        const response = await fetchAccountAccess('/api/kraken-dashboard/access/config', { headers: { Accept: 'application/json' }, signal: controller.signal });
        const result = await response.json().catch(() => null);
        if (!response.ok || typeof result?.data?.enabled !== 'boolean') throw new Error('ACCESS_CONFIGURATION_UNAVAILABLE');
        if (alive.current && ticket === generation.current && !controller.signal.aborted) setAccessEnabled(result.data.enabled);
      } catch {
        if (alive.current && ticket === generation.current) { setAccessEnabled(false); if (mode === 'customer-access') setErrorKey('accessError'); }
      } finally {
        window.clearTimeout(timer);
        if (alive.current && ticket === generation.current) setCheckingAccess(false);
      }
    })();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [mode, passwordReset]);

  async function persistInitialProfile(uid: string, personName: string) {
    const { auth } = await import('../../src/auth/firebase-client');
    if (auth.currentUser?.uid !== uid) throw new Error('SESSION_CHANGED');
    const gateway = createConnectedDashboardGateway({ uid, currentIdentity: () => auth.currentUser, signOut: logout, origin: window.location.origin, allowLoopbackHttp: isLoopback(window.location.origin) });
    const draft = readRegistrationDraft();
    await gateway.updateProfile({ name: personName, phone: draft && auth.currentUser.email?.toLowerCase() === draft.email ? draft.phone : '', locale });
    // Only an actual successful registration reaches this function. The server
    // independently checks account age; an onboarding outage cannot undo signup.
    await gateway.markOnboardingEligible?.();
  }
  async function requestEmailAccess(address: string) {
    const fingerprint = JSON.stringify({ email: address, locale: accountLocale(language) });
    if (accessAttempt.current?.fingerprint !== fingerprint) accessAttempt.current = { fingerprint, key: crypto.randomUUID() };
    const controller = new AbortController(); requestController.current = controller;
    const timer = window.setTimeout(() => controller.abort(), 15000);
    try {
      const bootstrap = await fetchAccountAccess('/api/booking/config', { signal: controller.signal });
      if (!bootstrap.ok) throw new Error('ACCESS_UNAVAILABLE');
      const response = await fetchAccountAccess('/api/kraken-dashboard/access-requests', { method: 'POST', signal: controller.signal,
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'Idempotency-Key': accessAttempt.current!.key }, body: JSON.stringify({ email: address, locale: accountLocale(language) }) });
      if (!response.ok) throw new Error('ACCESS_UNAVAILABLE');
      accessAttempt.current = null;
    } finally { window.clearTimeout(timer); }
  }
  async function finishAccessLink(address: string) {
    const [{ auth }, sdk] = await Promise.all([import('../../src/auth/firebase-client'), import('firebase/auth')]);
    const capability = accessLink.current;
    if (!capability || !sdk.isSignInWithEmailLink(auth, capability)) throw new Error('ACCESS_LINK_INVALID');
    await loginWithEmailLink(address, capability);
    accessLink.current = '';
    window.history.replaceState(window.history.state, '', cleanAccountAccessUrl(window.location.href));
  }
  async function submit(event: FormEvent) {
    event.preventDefault(); if (operationPending.current || busy || loading || checkingAccess) return;
    const address = email.trim(); setErrorKey(null); setAuthFailure(null); setNoticeKey(null); setResetSent(false);
    if (!validEmail(address)) { setErrorKey('invalidEmail'); return; }
    if (mode === 'register' && (!name.trim() || name.trim().length > 120)) { setErrorKey('invalidName'); return; }
    if (mode === 'customer-access' && !hasAccessLink && !accessEnabled) { setErrorKey('accessDisabled'); return; }
    const ticket = generation.current;
    operationPending.current = true;
    setBusy(true);
    try {
      if (mode === 'login' && passwordReset) {
        const [{ auth }, sdk] = await Promise.all([import('../../src/auth/firebase-client'), import('firebase/auth')]);
        await requestAccountPasswordReset({ auth, sdk, email: address, language: accountLocale(language), continueUrl: new URL(href('/login'), window.location.origin).href });
        if (alive.current && ticket === generation.current) { setPassword(''); setResetSent(true); }
        return;
      }
      if (mode === 'customer-access') {
        if (hasAccessLink) { await finishAccessLink(address); if (alive.current && ticket === generation.current) { setPassword(''); navigateReturn(destination); } }
        else { await requestEmailAccess(address); if (alive.current && ticket === generation.current) setNoticeKey('neutralAccess'); }
        return;
      }
      const [{auth},sdk]=await Promise.all([import('../../src/auth/firebase-client'),import('firebase/auth')]);
      await configureAccountPersistence(auth,sdk);
      if (mode === 'register') {
        const created = await register(name.trim(), address, password, locale);
        let profilePending = false;
        // Creating the identity is already successful if its separate profile write fails.
        try { if (!created.uid) throw new Error('UID_REQUIRED'); await persistInitialProfile(created.uid, name.trim()); } catch { profilePending = true; }
        if (alive.current && ticket === generation.current) {
          const query = new URLSearchParams({ verification: created.verificationEmail });
          if (profilePending) query.set('profile', 'pending');
          setPassword(''); navigateReturn('/dashboard', query);
        }
      } else {
        await login(address, password);
        if (alive.current && ticket === generation.current) { setPassword(''); navigateReturn(destination); }
      }
    } catch (error) {
      if (alive.current && ticket === generation.current) {
        if (mode === 'customer-access') setErrorKey(hasAccessLink ? 'linkError' : 'accessError');
        else setAuthFailure(signInErrorKey(error));
      }
    } finally { operationPending.current = false; if (alive.current) setBusy(false); }
  }
  async function googleLogin() {
    if (operationPending.current || busy || loading) return;
    if (googlePreparation !== 'ready') {
      if (googlePreparation === 'loading') return;
      // Retrying preparation never opens a popup after an await. A fresh click starts Google.
      const ticket = generation.current;
      setGooglePreparation('loading'); setAuthFailure(null);
      try { await prepareGoogleLogin(); if (alive.current && ticket === generation.current) setGooglePreparation('ready'); }
      catch (error) { if (alive.current && ticket === generation.current) { setGooglePreparation('failed'); setAuthFailure(signInErrorKey(error)); } }
      return;
    }
    operationPending.current = true;
    const ticket = generation.current; setBusy(true); setErrorKey(null); setAuthFailure(null); setNoticeKey(null);
    const previewProof = mode === 'login' && currentGooglePreviewProofAllowed();
    const controller = new AbortController(); googleController.current = controller;
    try {
      const signedIn = await loginWithGoogle(controller.signal);
      if (!alive.current || ticket !== generation.current || controller.signal.aborted) return;
      setPassword('');
      let proofSession: typeof googleProofSession.current = null;
      if (previewProof) {
        const [{ auth }, sdk] = await Promise.all([import('../../src/auth/firebase-client'), import('firebase/auth')]);
        const uid = signedIn.uid || '', verified = auth.currentUser?.emailVerified === true;
        proofSession = { uid,
          matches: () => Boolean(uid && auth.currentUser?.uid === uid && !auth.currentUser.isAnonymous && auth.currentUser.emailVerified === verified),
          observe: changed => sdk.onIdTokenChanged(auth, () => changed()),
        };
      }
      await finishGoogleLogin({ previewProof, identity: { uid: signedIn.uid, emailVerified: signedIn.emailVerified },
        isCurrent: () => alive.current && ticket === generation.current && !controller.signal.aborted && (!previewProof || currentGooglePreviewProofAllowed() && proofSession?.matches() === true),
        showProof: proof => { googleProofSession.current = proofSession; setGoogleProof(proof); setEmail(''); setName(''); },
        navigate: () => navigateReturn(destination),
      });
    }
    catch (error) {
      if (alive.current && ticket === generation.current) {
        const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : '';
        setAuthFailure(['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/operation-cancelled'].includes(String(code)) ? 'googleCancelled' : code === 'auth/popup-blocked' ? 'unavailable' : signInErrorKey(error));
      }
    }
    finally { operationPending.current = false; if (alive.current) setBusy(false); }
  }
  const visibleProof = googleProof && mode === 'login' && currentGooglePreviewProofAllowed() && googleProofSession.current?.matches() && googleProofSession.current.uid === currentSessionUser?.uid && googleProof.emailVerified === currentSessionUser.emailVerified ? googleProof : null;
  return <AccountAuthView mode={mode} onNavigate={onNavigate} name={name} email={email} password={password} locale={locale} busy={busy} loading={loading} googlePreparing={googlePreparation === 'loading'} googlePrepareFailed={googlePreparation === 'failed'} googlePreviewProof={visibleProof} checkingAccess={checkingAccess} accessEnabled={accessEnabled} hasAccessLink={hasAccessLink} passwordReset={passwordReset} resetSent={resetSent} onPasswordResetChange={changePasswordReset} error={authFailure === 'googleCancelled' ? authCopy[accountLocale(language)].googleCancelled : authFailure ? signInHelpText(language, authFailure) : errorKey ? t(errorKey) : ''} notice={resetSent ? signInHelpText(language, 'resetNotice') : noticeKey ? t(noticeKey) : ''} onNameChange={setName} onEmailChange={setEmail} onPasswordChange={setPassword} onLocaleChange={value => { setLocaleEdited(true); setLocale(value); }} onSubmit={submit} onGoogleLogin={googleLogin}/>;
}

export type AccountAuthViewProps = {
  mode: AccessMode; onNavigate(path: string): void;
  name?: string; email?: string; password?: string; locale?: Locale;
  busy?: boolean; loading?: boolean; googlePreparing?: boolean; googlePrepareFailed?: boolean; checkingAccess?: boolean; accessEnabled?: boolean; hasAccessLink?: boolean;
  googlePreviewProof?: GooglePreviewProof | null;
  error?: string; notice?: string;
  passwordReset?: boolean; resetSent?: boolean; onPasswordResetChange?(value: boolean): void;
  onNameChange?(value: string): void; onEmailChange?(value: string): void; onPasswordChange?(value: string): void; onLocaleChange?(value: Locale): void;
  onSubmit?(event: FormEvent): void; onGoogleLogin?(): Promise<void>;
};
/** Presentational entry point for isolated visual QA; it has no business or authentication effects. */
export function AccountAuthView(props: AccountAuthViewProps) {
  const { language, setLanguage } = useTranslation();
  const selected = accountLocale(language), copy = authCopy[selected];
  const t = (key: AccountKey) => accountText(language, key);
  const { mode, onNavigate, name = '', email = '', password = '', locale = selected, busy = false, loading = false, checkingAccess = false, accessEnabled = false, hasAccessLink = false, error = '', notice = '' } = props;
  const passwordReset = mode === 'login' && props.passwordReset === true;
  const resetSent = passwordReset && props.resetSent === true;
  const [showPassword, setShowPassword] = useState(false);
  const formHeading = useRef<HTMLHeadingElement | null>(null), previousReset = useRef(passwordReset), previousAccepted = useRef(resetSent);
  useEffect(() => {
    setShowPassword(false);
    if (previousReset.current === passwordReset && previousAccepted.current === resetSent) return;
    previousReset.current = passwordReset;
    previousAccepted.current = resetSent;
    formHeading.current?.focus({ preventScroll: true });
  }, [mode, passwordReset, resetSent]);
  const help = (key: Parameters<typeof signInHelpText>[1]) => signInHelpText(language, key);
  const setName = props.onNameChange || (() => {}), setEmail = props.onEmailChange || (() => {}), setPassword = props.onPasswordChange || (() => {}), setLocale = props.onLocaleChange || (() => {});
  const submit = props.onSubmit || ((event: FormEvent) => event.preventDefault());
  const href = (path: string) => publicHref(path, language);
  function link(event: MouseEvent<HTMLAnchorElement>, path: string) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault(); onNavigate(href(path));
  }
  const title = mode === 'register' ? 'registerTitle' : mode === 'customer-access' ? 'recoverTitle' : 'loginTitle';
  const intro = mode === 'register' ? 'registerIntro' : mode === 'customer-access' ? 'recoverIntro' : 'loginIntro';
  const blocked = busy || loading || checkingAccess || (mode === 'customer-access' && !hasAccessLink && !accessEnabled);
  const scene = mode === 'register' ? 'register' : passwordReset || mode === 'customer-access' ? 'recovery' : 'login';
  if (props.googlePreviewProof) return <GooglePreviewProofView proof={props.googlePreviewProof} onNavigate={onNavigate}/>;
  return <div className="kr-account kr-account-experience" lang={selected}><main className="kraken-auth" id="main">
    <AccountScene kind={scene} locale={selected}/>
    <section className="ka-panel">
      <div className="ka-panel-top"><a href={href('/')} onClick={event => link(event, '/')}>{t('website')}</a><select className="account-language ka-language" aria-label={t('interfaceLanguage')} value={selected} onChange={event => setLanguage(event.target.value as Locale)}>{locales.map(value => <option value={value} key={value}>{localeNames[value]}</option>)}</select></div>
      <div className={`ka-form-card${resetSent ? ' ka-state-card' : ''}`}>
        <span className="ka-state-icon"><Icon name={resetSent ? 'mail' : passwordReset ? 'shield' : mode === 'register' ? 'home' : 'user'} size={27}/></span>
        <h1 ref={formHeading} tabIndex={-1}>{resetSent ? copy.screens['reset-sent'].title : passwordReset ? help('resetTitle') : t(title)}</h1>
        <p className="ka-description" role={resetSent ? 'status' : undefined}>{resetSent ? copy.screens['reset-sent'].description : passwordReset ? help('resetIntro') : hasAccessLink ? t('confirmEmail') : t(intro)}</p>
        {mode === 'customer-access' && checkingAccess && <p role="status" className="ka-message">{t('accessChecking')}</p>}
        {mode === 'customer-access' && !checkingAccess && !accessEnabled && !hasAccessLink && <p className="ka-message">{t('accessDisabled')}</p>}
        {!resetSent && <>
          {mode !== 'customer-access' && !passwordReset && props.onGoogleLogin && <><button type="button" className="ka-button ka-google" disabled={busy || loading || props.googlePreparing} aria-busy={props.googlePreparing || busy} onClick={() => void props.onGoogleLogin?.()}><span className="ka-google-letter" aria-hidden="true">G</span>{props.googlePrepareFailed ? t('retry') : t('googleSignIn')}</button><div className="ka-divider"><span>{copy.separator}</span></div></>}
          <form onSubmit={submit} className="ka-form" aria-busy={busy}>
            {mode === 'register' && <label className="ka-field"><span>{t('name')}</span><input name="name" value={name} onChange={event => setName(event.target.value)} required minLength={1} maxLength={120} autoComplete="name" disabled={busy}/></label>}
            <label className="ka-field"><span>{t('email')}</span><input name="email" type="email" inputMode="email" autoCapitalize="none" spellCheck={false} value={email} onChange={event => setEmail(event.target.value)} required maxLength={254} autoComplete="email" disabled={busy || (mode === 'customer-access' && !hasAccessLink && !accessEnabled)}/></label>
            {mode !== 'customer-access' && !passwordReset && <div className="ka-password-field"><label className="ka-field"><span>{t('password')}</span><input name="password" type={showPassword ? 'text' : 'password'} value={password} onChange={event => setPassword(event.target.value)} required minLength={mode === 'register' ? 8 : undefined} maxLength={4096} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} disabled={busy}/></label><div className="ka-password-tools"><button type="button" className="ka-link" aria-pressed={showPassword} disabled={busy} onClick={() => setShowPassword(value => !value)}>{help(showPassword ? 'hide' : 'show')}</button>{mode === 'login' && <button type="button" className="ka-link" disabled={busy || loading} onClick={() => props.onPasswordResetChange?.(true)}>{help('forgot')}</button>}</div></div>}
            {mode === 'register' && <label className="ka-field"><span>{t('language')}</span><select name="locale" value={locale} onChange={event => setLocale(event.target.value as Locale)} disabled={busy}>{locales.map(value => <option value={value} key={value}>{localeNames[value]}</option>)}</select></label>}
            <ErrorText error={error}/>{notice && <p role="status" className="ka-message">{notice}{passwordReset && <> {help('emailInboxHelp')}</>}</p>}
            <button type="submit" className="ka-button ka-primary" disabled={blocked}>{busy && <Icon name="loading" className="spinner"/>}{busy || loading ? t('authWorking') : passwordReset ? help('resetSubmit') : mode === 'register' ? t('register') : mode === 'customer-access' ? hasAccessLink ? t('confirmAccess') : t('receiveAccess') : t('access')}</button>
          </form>
          {mode === 'register' && <p className="ka-privacy">{copy.privacyPrefix} <a href={href('/gdpr')} onClick={event => link(event, '/gdpr')}>{copy.privacyLink}</a>.</p>}
        </>}
        {resetSent && <><p className="ka-recovery-hint">{help('emailInboxHelp')}</p><button type="button" className="ka-button ka-primary" disabled={busy || loading} onClick={() => props.onPasswordResetChange?.(false)}>{help('backToLogin')}</button></>}
        <nav className="ka-auth-switch">
          {passwordReset && !resetSent && <button type="button" className="ka-link" disabled={busy || loading} onClick={() => props.onPasswordResetChange?.(false)}>{help('backToLogin')}</button>}
          {mode !== 'login' && <a href={href('/login')} onClick={event => link(event, '/login')}>{t('haveAccount')}</a>}
          {mode !== 'register' && !passwordReset && <a href={href('/register')} onClick={event => link(event, '/register')}>{t('register')}</a>}
          {mode !== 'customer-access' && !passwordReset && accessEnabled && <a href={href('/customer-access')} onClick={event => link(event, '/customer-access')}>{t('recover')}</a>}
        </nav>
        <div className="ka-guest"><p>{t('guest')}</p><a href={href('/offerte')} onClick={event => link(event, '/offerte')}>{t('request')}</a></div>
      </div>
      <p className="ka-fineprint">Kraken Properties &amp; Facilities Management</p>
    </section>
  </main></div>;
}

/** Temporary opt-in evidence contains a fingerprint, never the underlying identity or credentials. */
export function GooglePreviewProofView({ proof, onNavigate }: { proof: GooglePreviewProof; onNavigate(path: string): void }) {
  const { language, setLanguage } = useTranslation(), selected = accountLocale(language), copy = authCopy[selected];
  const title = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => { title.current?.focus({ preventScroll: true }); }, [proof.uidHash]);
  if (!/^[a-f0-9]{64}$/.test(proof.uidHash) || typeof proof.emailVerified !== 'boolean') return null;
  const home = publicHref('/', language);
  const back = (event: MouseEvent<HTMLAnchorElement>) => { if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) { event.preventDefault(); onNavigate(home); } };
  return <div className="kr-account kr-account-experience" lang={selected}><main className="kraken-auth" id="main">
    <AccountScene kind="login" locale={selected}/>
    <section className="ka-panel">
      <div className="ka-panel-top"><a href={home} onClick={back}>{copy.home}</a><select className="account-language ka-language" aria-label={accountText(language, 'interfaceLanguage')} value={selected} onChange={event => setLanguage(event.target.value as Locale)}>{locales.map(value => <option value={value} key={value}>{localeNames[value]}</option>)}</select></div>
      <section className="ka-form-card ka-state-card ka-google-proof" data-google-preview-proof="complete" aria-labelledby="google-preview-proof-title" aria-live="polite">
        <span className="ka-state-icon"><Icon name="shield" size={27}/></span>
        <h1 id="google-preview-proof-title" ref={title} tabIndex={-1}>{copy.googlePreviewProofTitle}</h1>
        <p className="ka-description">{copy.googlePreviewProofDescription}</p>
        <dl><div><dt>{copy.googlePreviewProofHashLabel}</dt><dd><code id="google-preview-uid-sha256">{proof.uidHash}</code></dd></div>
          <div><dt>{copy.googlePreviewProofVerifiedLabel}</dt><dd id="google-preview-email-verified" data-google-preview-email-verified={String(proof.emailVerified)}>{proof.emailVerified ? copy.googlePreviewProofYes : copy.googlePreviewProofNo}</dd></div></dl>
        <a className="ka-button ka-primary" href={home} onClick={back}>{copy.home}</a>
      </section>
      <p className="ka-fineprint">Kraken Properties &amp; Facilities Management</p>
    </section>
  </main></div>;
}

export function VerificationPanel({ onNavigate }: { onNavigate(path: string): void }) {
  const { language } = useTranslation(); const t = (key: AccountKey) => accountText(language, key);
  const currentLanguage = useRef(language); currentLanguage.current = language;
  const { user, logout } = useAuth(); const alive = useRef(true), operationPending = useRef(false);
  const [busy, setBusy] = useState(false), [errorKey, setErrorKey] = useState<AccountKey | null>(null), [noticeKey, setNoticeKey] = useState<AccountKey | null>(null);
  const [registrationMail, setRegistrationMail] = useState(() => typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('verification') : null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  async function verify(send: boolean) {
    if (operationPending.current || busy || !user?.uid) return; operationPending.current = true; setBusy(true); setErrorKey(null); setNoticeKey(null); setRegistrationMail(null);
    try {
      const [{ auth }, sdk] = await Promise.all([import('../../src/auth/firebase-client'), import('firebase/auth')]);
      const person = auth.currentUser;
      if (!person || person.isAnonymous || person.uid !== user.uid) throw new Error('SESSION_CHANGED');
      if (send) {
        await requestAccountEmailVerification({ auth, sdk, person, language: accountLocale(language), continueUrl: new URL(publicHref('/dashboard', language), window.location.origin).href });
        if (alive.current && auth.currentUser?.uid === person.uid) { setRegistrationMail(null); setNoticeKey('verifySent'); }
      } else {
        await person.reload(); await person.getIdToken(true);
        if (alive.current && auth.currentUser?.uid === person.uid) { if (person.emailVerified) onNavigate(publicHref('/dashboard', currentLanguage.current)); else setNoticeKey('verifyNotYet'); }
      }
    } catch { if (alive.current) setErrorKey('verifyError'); }
    finally { operationPending.current = false; if (alive.current) setBusy(false); }
  }
  async function signOut() {
    if (operationPending.current || busy) return; operationPending.current = true; setBusy(true); setErrorKey(null);
    try { await logout(); if (alive.current) onNavigate(publicHref('/login', currentLanguage.current)); }
    catch { if (alive.current) setErrorKey('logoutError'); }
    finally { operationPending.current = false; if (alive.current) setBusy(false); }
  }
  return <VerificationPanelView onNavigate={onNavigate} email={user?.email} busy={busy} canVerify={Boolean(user?.uid)}
    error={errorKey ? t(errorKey) : ''}
    notice={noticeKey ? t(noticeKey) : registrationMail === 'pending' ? signInHelpText(language, 'verificationPending') : registrationMail === 'sent' ? t('verifySent') : ''}
    onSend={() => void verify(true)} onRefresh={() => void verify(false)} onSignOut={() => void signOut()}/>;
}

export type VerificationPanelViewProps = {
  onNavigate(path: string): void; email?: string; busy?: boolean; canVerify?: boolean;
  error?: string; notice?: string; onSend?(): void; onRefresh?(): void; onSignOut?(): void;
};
/** Provider state and actions are supplied by VerificationPanel; visual QA has no SDK side effects. */
export function VerificationPanelView({ onNavigate, email, busy = false, canVerify = false, error = '', notice = '', onSend, onRefresh, onSignOut }: VerificationPanelViewProps) {
  const { language, setLanguage } = useTranslation();
  const selected = accountLocale(language), t = (key: AccountKey) => accountText(language, key);
  const home = publicHref('/', language);
  return <div className="kr-account kr-account-experience" lang={selected}><main className="kraken-auth" id="main">
    <AccountScene kind="welcome" locale={selected}/>
    <section className="ka-panel">
      <div className="ka-panel-top"><a href={home} onClick={event => { if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) { event.preventDefault(); onNavigate(home); } }}>{t('website')}</a><select className="account-language ka-language" aria-label={t('interfaceLanguage')} value={selected} onChange={event => setLanguage(event.target.value as Locale)}>{locales.map(value => <option value={value} key={value}>{localeNames[value]}</option>)}</select></div>
      <div className="ka-form-card ka-state-card">
        <span className="ka-state-icon"><Icon name="mail" size={27}/></span><h1>{t('verifyTitle')}</h1><p className="ka-description">{t('verifyBody')}</p>
        {email && <p className="ka-email-address">{email}</p>}
        <ErrorText error={error}/>{notice && <p role="status" className="ka-message">{notice}</p>}
        <p className="ka-recovery-hint">{signInHelpText(language, 'emailInboxHelp')}</p>
        <div className="ka-verification-actions" aria-busy={busy}>
          {onSend && <button type="button" className="ka-button ka-primary" disabled={busy || !canVerify} onClick={onSend}>{busy && <Icon name="loading" className="spinner"/>}{t('verifySend')}</button>}
          {onRefresh && <button type="button" className="ka-button ka-google" disabled={busy || !canVerify} onClick={onRefresh}>{t('verifyRefresh')}</button>}
          {onSignOut && <button type="button" className="ka-link" disabled={busy} onClick={onSignOut}>{t('logout')}</button>}
        </div>
      </div>
      <p className="ka-fineprint">Kraken Properties &amp; Facilities Management</p>
    </section>
  </main></div>;
}
