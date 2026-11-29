import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { useAuth } from '../Auth';
import { useTranslation } from '../../i18n';
import { publicHref } from '../../src/routing/site-paths';
import { createConnectedDashboardGateway } from '../../src/dashboard/connected';
import { configureAccountPersistence } from '../../src/auth/account-persistence';
import { requestAccountEmailVerification, requestAccountPasswordReset, signInErrorKey, signInHelpText } from '../../src/auth/sign-in-help';
import type { Locale } from '../../src/dashboard/types';
import { Brand, ErrorText, FormField, Icon } from './ui';
import { accountLocale, accountText, type AccountKey } from './copy';
import './dashboard.css';

type AccessMode = 'login' | 'register' | 'customer-access';
type Props = { mode: AccessMode; onNavigate(path: string): void; returnTo?: '/dashboard' | '/admin' };
const locales: Locale[] = ['de', 'en', 'es', 'fr', 'it', 'pt'];
const localeNames: Record<Locale, string> = { de: 'Deutsch', en: 'English', es: 'Español', fr: 'Français', it: 'Italiano', pt: 'Português' };

/** A caller cannot turn an authentication return path into an external redirect. */
export function accountReturnPath(value: unknown): '/dashboard' | '/admin' { return value === '/admin' ? '/admin' : '/dashboard'; }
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
  const { login, register, loginWithGoogle, loginWithEmailLink, logout, loading } = useAuth();
  const t = (key: AccountKey) => accountText(language, key);
  const [name, setName] = useState(''), [email, setEmail] = useState(''), [password, setPassword] = useState('');
  const [locale, setLocale] = useState<Locale>(() => accountLocale(language)), [localeEdited, setLocaleEdited] = useState(false);
  const [busy, setBusy] = useState(false), [errorKey, setErrorKey] = useState<AccountKey | null>(null), [noticeKey, setNoticeKey] = useState<AccountKey | null>(null);
  const [passwordReset, setPasswordReset] = useState(false), [resetSent, setResetSent] = useState(false);
  const [authFailure, setAuthFailure] = useState<ReturnType<typeof signInErrorKey> | null>(null);
  const [checkingAccess, setCheckingAccess] = useState(mode === 'customer-access');
  const [accessEnabled, setAccessEnabled] = useState(false), [hasAccessLink, setHasAccessLink] = useState(false);
  const alive = useRef(true), generation = useRef(0), requestController = useRef<AbortController | null>(null);
  const operationPending = useRef(false);
  const accessLink = useRef('');
  const accessAttempt = useRef<{ fingerprint: string; key: string } | null>(null);
  const destination = accountReturnPath(returnTo);
  const href = (path: string) => publicHref(path, language);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; generation.current++; requestController.current?.abort(); accessLink.current = ''; };
  }, []);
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
          const [{ auth }, sdk] = await Promise.all([import('../firebase'), import('firebase/auth')]);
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
    const { auth } = await import('../firebase');
    if (auth.currentUser?.uid !== uid) throw new Error('SESSION_CHANGED');
    const gateway = createConnectedDashboardGateway({ uid, currentIdentity: () => auth.currentUser, signOut: logout, origin: window.location.origin, allowLoopbackHttp: isLoopback(window.location.origin) });
    await gateway.updateProfile({ name: personName, phone: '', locale });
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
    const [{ auth }, sdk] = await Promise.all([import('../firebase'), import('firebase/auth')]);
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
        const [{ auth }, sdk] = await Promise.all([import('../firebase'), import('firebase/auth')]);
        await requestAccountPasswordReset({ auth, sdk, email: address, language: accountLocale(language), continueUrl: new URL(href('/login'), window.location.origin).href });
        if (alive.current && ticket === generation.current) { setPassword(''); setResetSent(true); }
        return;
      }
      if (mode === 'customer-access') {
        if (hasAccessLink) { await finishAccessLink(address); if (alive.current && ticket === generation.current) { setPassword(''); onNavigate(href(destination)); } }
        else { await requestEmailAccess(address); if (alive.current && ticket === generation.current) setNoticeKey('neutralAccess'); }
        return;
      }
      const [{auth},sdk]=await Promise.all([import('../firebase'),import('firebase/auth')]);
      await configureAccountPersistence(auth,sdk);
      if (mode === 'register') {
        const created = await register(name.trim(), address, password, locale);
        let profilePending = false;
        // Creating the identity is already successful if its separate profile write fails.
        try { if (!created.uid) throw new Error('UID_REQUIRED'); await persistInitialProfile(created.uid, name.trim()); } catch { profilePending = true; }
        if (alive.current && ticket === generation.current) {
          const query = new URLSearchParams({ verification: created.verificationEmail });
          if (profilePending) query.set('profile', 'pending');
          setPassword(''); onNavigate(href('/dashboard?' + query));
        }
      } else {
        await login(address, password);
        if (alive.current && ticket === generation.current) { setPassword(''); onNavigate(href(destination)); }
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
    operationPending.current = true;
    const ticket = generation.current; setBusy(true); setErrorKey(null); setAuthFailure(null); setNoticeKey(null);
    try { const [{auth},sdk]=await Promise.all([import('../firebase'),import('firebase/auth')]);await configureAccountPersistence(auth,sdk);await loginWithGoogle(); if (alive.current && ticket === generation.current) { setPassword(''); onNavigate(href(destination)); } }
    catch { if (alive.current && ticket === generation.current) setErrorKey('authError'); }
    finally { operationPending.current = false; if (alive.current) setBusy(false); }
  }
  return <AccountAuthView mode={mode} onNavigate={onNavigate} name={name} email={email} password={password} locale={locale} busy={busy} loading={loading} checkingAccess={checkingAccess} accessEnabled={accessEnabled} hasAccessLink={hasAccessLink} passwordReset={passwordReset} onPasswordResetChange={value => { if (!busy && !operationPending.current) { setPasswordReset(value); setPassword(''); } }} error={authFailure ? signInHelpText(language, authFailure) : errorKey ? t(errorKey) : ''} notice={resetSent ? signInHelpText(language, 'resetNotice') : noticeKey ? t(noticeKey) : ''} onNameChange={setName} onEmailChange={setEmail} onPasswordChange={setPassword} onLocaleChange={value => { setLocaleEdited(true); setLocale(value); }} onSubmit={submit} onGoogleLogin={googleLogin}/>;
}

export type AccountAuthViewProps = {
  mode: AccessMode; onNavigate(path: string): void;
  name?: string; email?: string; password?: string; locale?: Locale;
  busy?: boolean; loading?: boolean; checkingAccess?: boolean; accessEnabled?: boolean; hasAccessLink?: boolean;
  error?: string; notice?: string;
  passwordReset?: boolean; onPasswordResetChange?(value: boolean): void;
  onNameChange?(value: string): void; onEmailChange?(value: string): void; onPasswordChange?(value: string): void; onLocaleChange?(value: Locale): void;
  onSubmit?(event: FormEvent): void; onGoogleLogin?(): Promise<void>;
};
/** Presentational entry point for isolated visual QA; it has no business or authentication effects. */
export function AccountAuthView(props: AccountAuthViewProps) {
  const { language, setLanguage } = useTranslation();
  const t = (key: AccountKey) => accountText(language, key);
  const { mode, onNavigate, name = '', email = '', password = '', locale = accountLocale(language), busy = false, loading = false, checkingAccess = false, accessEnabled = false, hasAccessLink = false, error = '', notice = '' } = props;
  const passwordReset = mode === 'login' && props.passwordReset === true;
  const [showPassword, setShowPassword] = useState(false);
  const formHeading = useRef<HTMLHeadingElement | null>(null), previousReset = useRef(passwordReset);
  useEffect(() => {
    if (previousReset.current === passwordReset) return;
    previousReset.current = passwordReset;
    // Announce the new form and keep its first field in view after the shorter recovery panel replaces sign-in.
    formHeading.current?.focus();
  }, [passwordReset]);
  const help = (key: Parameters<typeof signInHelpText>[1]) => signInHelpText(language, key);
  const setName = props.onNameChange || (() => {}), setEmail = props.onEmailChange || (() => {}), setPassword = props.onPasswordChange || (() => {}), setLocale = props.onLocaleChange || (() => {});
  const submit = props.onSubmit || ((event: FormEvent) => event.preventDefault());
  const googleLogin = props.onGoogleLogin || (async () => {});
  const href = (path: string) => publicHref(path, language);
  function link(event: MouseEvent<HTMLAnchorElement>, path: string) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault(); onNavigate(href(path));
  }
  const title = mode === 'register' ? 'registerTitle' : mode === 'customer-access' ? 'recoverTitle' : 'loginTitle';
  const intro = mode === 'register' ? 'registerIntro' : mode === 'customer-access' ? 'recoverIntro' : 'loginIntro';
  const blocked = busy || loading || checkingAccess || (mode === 'customer-access' && !hasAccessLink && !accessEnabled);
  return <div className="kr-account" lang={accountLocale(language)}><main className="auth-layout" id="main">
    <section className="auth-story"><Brand light href={href('/')}/><div className="auth-story-copy"><span className="eyebrow">{t('space')}</span><h1>{t('prepared')}</h1><p>{t('intro')}</p><div className="auth-benefits"><span><Icon name="home"/>{t('benefitHome')}</span><span><Icon name="calendar"/>{t('benefitStatus')}</span><span><Icon name="shield"/>{t('benefitPay')}</span></div></div><img className="auth-kai" src="/dashboard-approved/kai.webp" width="1254" height="1254" style={{height: 'auto'}} alt={t('kaiAlt')}/></section>
    <section className="auth-panel"><div className="auth-error-actions"><a className="back-link" href={href('/')} onClick={e => link(e, '/')}>{t('website')}</a><select className="account-language" aria-label={t('interfaceLanguage')} value={accountLocale(language)} onChange={e => setLanguage(e.target.value as Locale)}>{locales.map(value => <option value={value} key={value}>{localeNames[value]}</option>)}</select></div>
      <div className="auth-form-card"><span className="icon-tile"><Icon name="user" size={30}/></span><h2 ref={formHeading} tabIndex={-1}>{passwordReset ? help('resetTitle') : t(title)}</h2><p className="muted">{passwordReset ? help('resetIntro') : hasAccessLink ? t('confirmEmail') : t(intro)}</p>
        {mode === 'customer-access' && checkingAccess && <p role="status" className="info-note">{t('accessChecking')}</p>}
        {mode === 'customer-access' && !checkingAccess && !accessEnabled && !hasAccessLink && <p className="info-note">{t('accessDisabled')}</p>}
        <form onSubmit={submit} className="stack" aria-busy={busy}>
          {mode === 'register' && <FormField label={t('name')}><input value={name} onChange={e => setName(e.target.value)} required minLength={1} maxLength={120} autoComplete="name" disabled={busy}/></FormField>}
          <FormField label={t('email')}><input type="email" value={email} onChange={e => setEmail(e.target.value)} required maxLength={254} autoComplete="email" disabled={busy || (mode === 'customer-access' && !hasAccessLink && !accessEnabled)}/></FormField>
          {mode !== 'customer-access' && !passwordReset && <div className="auth-password-field"><FormField label={t('password')}><input type={showPassword ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)} required minLength={mode === 'register' ? 8 : undefined} maxLength={4096} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} disabled={busy}/></FormField><button type="button" className="auth-reset-link" aria-pressed={showPassword} disabled={busy} onClick={() => setShowPassword(value => !value)}>{help(showPassword ? 'hide' : 'show')}</button></div>}
          {mode === 'register' && <FormField label={t('language')}><select value={locale} onChange={e => setLocale(e.target.value as Locale)} disabled={busy}>{locales.map(value => <option value={value} key={value}>{localeNames[value]}</option>)}</select></FormField>}
          <ErrorText error={error}/>{notice && <p role="status" className="info-note">{notice}{passwordReset && <> {help('emailInboxHelp')}</>}</p>}
          <button type="submit" className="button full-width" disabled={blocked}>{busy ? <Icon name="loading" className="spinner"/> : null}{busy || loading ? t('authWorking') : passwordReset ? help('resetSubmit') : mode === 'register' ? t('register') : mode === 'customer-access' ? hasAccessLink ? t('confirmAccess') : t('receiveAccess') : t('access')}</button>
          {mode !== 'customer-access' && !passwordReset && <button type="button" className="button secondary full-width" disabled={busy || loading} onClick={() => void googleLogin()}>{t('googleSignIn')}</button>}
        </form>
        <nav className="auth-links">{mode === 'login' && <button type="button" className="auth-reset-link" disabled={busy || loading} onClick={() => props.onPasswordResetChange?.(!passwordReset)}>{help(passwordReset ? 'backToLogin' : 'forgot')}</button>}{mode !== 'login' && <a href={href('/login')} onClick={e => link(e, '/login')}>{t('haveAccount')}</a>}{mode !== 'register' && !passwordReset && <a href={href('/register')} onClick={e => link(e, '/register')}>{t('register')}</a>}{mode !== 'customer-access' && !passwordReset && accessEnabled && <a href={href('/customer-access')} onClick={e => link(e, '/customer-access')}>{t('recover')}</a>}</nav>
        <p className="auth-guest">{t('guest')}<a href={href('/offerte')} onClick={e => link(e, '/offerte')}>{t('request')}</a></p>
      </div><p className="auth-fineprint">Kraken Properties &amp; Facilities Management</p>
    </section>
  </main></div>;
}

export function VerificationPanel({ onNavigate }: { onNavigate(path: string): void }) {
  const { language } = useTranslation(); const t = (key: AccountKey) => accountText(language, key);
  const { user, logout } = useAuth(); const alive = useRef(true), operationPending = useRef(false);
  const [busy, setBusy] = useState(false), [errorKey, setErrorKey] = useState<AccountKey | null>(null), [noticeKey, setNoticeKey] = useState<AccountKey | null>(null);
  const [registrationMail, setRegistrationMail] = useState(() => typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('verification') : null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  async function verify(send: boolean) {
    if (operationPending.current || busy || !user?.uid) return; operationPending.current = true; setBusy(true); setErrorKey(null); setNoticeKey(null); setRegistrationMail(null);
    try {
      const [{ auth }, sdk] = await Promise.all([import('../firebase'), import('firebase/auth')]);
      const person = auth.currentUser;
      if (!person || person.isAnonymous || person.uid !== user.uid) throw new Error('SESSION_CHANGED');
      if (send) {
        await requestAccountEmailVerification({ auth, sdk, person, language: accountLocale(language), continueUrl: new URL(publicHref('/dashboard', language), window.location.origin).href });
        if (alive.current && auth.currentUser?.uid === person.uid) { setRegistrationMail(null); setNoticeKey('verifySent'); }
      } else {
        await person.reload(); await person.getIdToken(true);
        if (alive.current && auth.currentUser?.uid === person.uid) { if (person.emailVerified) onNavigate(publicHref('/dashboard', language)); else setNoticeKey('verifyNotYet'); }
      }
    } catch { if (alive.current) setErrorKey('verifyError'); }
    finally { operationPending.current = false; if (alive.current) setBusy(false); }
  }
  async function signOut() {
    if (operationPending.current || busy) return; operationPending.current = true; setBusy(true); setErrorKey(null);
    try { await logout(); if (alive.current) onNavigate(publicHref('/login', language)); }
    catch { if (alive.current) setErrorKey('logoutError'); }
    finally { operationPending.current = false; if (alive.current) setBusy(false); }
  }
  return <main id="main" className="loading-screen"><span className="icon-tile"><Icon name="shield" size={30}/></span><h1>{t('verifyTitle')}</h1><p>{t('verifyBody')}</p>{user?.email && <p>{user.email}</p>}<ErrorText error={errorKey ? t(errorKey) : ''}/>{(noticeKey || registrationMail === 'sent' || registrationMail === 'pending') && <p role="status" className="info-note">{noticeKey ? t(noticeKey) : registrationMail === 'pending' ? signInHelpText(language, 'verificationPending') : t('verifySent')}</p>}<p>{signInHelpText(language, 'emailInboxHelp')}</p><div className="auth-error-actions"><button type="button" className="button" disabled={busy || !user?.uid} onClick={() => void verify(true)}>{t('verifySend')}</button><button type="button" className="button secondary" disabled={busy || !user?.uid} onClick={() => void verify(false)}>{t('verifyRefresh')}</button><button type="button" className="button secondary" disabled={busy} onClick={() => void signOut()}>{t('logout')}</button></div></main>;
}
