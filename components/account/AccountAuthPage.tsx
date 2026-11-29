import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { useAuth } from '../Auth';
import { useTranslation } from '../../i18n';
import { publicHref } from '../../src/routing/site-paths';
import { createConnectedDashboardGateway } from '../../src/dashboard/connected';
import { configureAccountPersistence } from '../../src/auth/account-persistence';
import type { Locale } from '../../src/dashboard/types';
import { Brand, ErrorText, FormField, Icon } from './ui';
import { accountLocale, accountText, type AccountKey } from './copy';
import './dashboard.css';
import './account-security.css';
import { accountAuthRequest, getAccountSecurityConfig } from '../../src/auth/account-auth-client';
import { securityText, securityError } from './account-security.copy';
import { TotpChallenge, TotpEnrollment } from './AccountTotp';
import { consumeGuestHandoff } from '../../src/auth/guest-handoff';
import { Eye, EyeOff } from 'lucide-react';

type AccessMode = 'login' | 'register' | 'customer-access';
type Props = { mode: AccessMode; onNavigate(path: string): void; returnTo?: '/dashboard' | '/admin'; requireTotp?: boolean };
const locales: Locale[] = ['de', 'en', 'es', 'fr', 'it', 'pt'];
const localeNames: Record<Locale, string> = { de: 'Deutsch', en: 'English', es: 'Español', fr: 'Français', it: 'Italiano', pt: 'Português' };

/** A caller cannot turn an authentication return path into an external redirect. */
export function accountReturnPath(value: unknown): '/dashboard' | '/admin' { return value === '/admin' ? '/admin' : '/dashboard'; }
export function accountAfterLoginPath(value:unknown,search:string):string {const target=accountReturnPath(value);return target==='/dashboard'&&new URLSearchParams(search).get('next')==='property-request'?'/dashboard?tab=properties&request=1':target;}
/** Remove consumed Firebase capabilities before any dashboard load or subsequent navigation. */
export function cleanAccountAccessUrl(href: string): string {
  const url = new URL(href);
  for (const key of ['apiKey', 'oobCode', 'mode', 'continueUrl', 'languageCode', 'tenantId', 'link', 'deep_link_id']) url.searchParams.delete(key);
  return url.pathname + url.search + url.hash;
}
const validEmail = (value: string) => value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const isLoopback = (origin: string) => { const url = new URL(origin); return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname); };

export default function AccountAuthPage({ mode, onNavigate, returnTo, requireTotp=false }: Props) {
  const {language}=useTranslation(),auth=useAuth(),destination=accountAfterLoginPath(returnTo,typeof window==='undefined'?'':window.location.search),admin=destination==='/admin';
  const [name,setName]=useState(''),[email,setEmail]=useState(''),[phone,setPhone]=useState(''),[password,setPassword]=useState('');
  const [locale,setLocale]=useState<Locale>(()=>accountLocale(language)),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [accessEnabled,setAccessEnabled]=useState(false),[resetEnabled,setResetEnabled]=useState(false),[checking,setChecking]=useState(true),[hasLink,setHasLink]=useState(false),[setup,setSetup]=useState(requireTotp);
  const [resetMode,setResetMode]=useState<'request'|'complete'|null>(null);const resetToken=useRef(''),emailToken=useRef(''),alive=useRef(true),pending=useRef(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  useEffect(()=>{let active=true;setChecking(true);void getAccountSecurityConfig().then(config=>{if(active){setAccessEnabled(config.enabled&&config.emailLink);setResetEnabled(config.enabled&&config.passwordReset);}}).catch(()=>{}).finally(()=>{if(active)setChecking(false);});return()=>{active=false;};},[mode]);
  useEffect(()=>{const url=new URL(window.location.href),fragment=new URLSearchParams(url.hash.slice(1)),reset=fragment.get('reset'),emailLink=fragment.get('email');if(reset&&/^[A-Za-z0-9_-]{43}$/.test(reset)){resetToken.current=reset;setResetMode('complete');fragment.delete('reset');}if(emailLink&&/^[A-Za-z0-9_-]{43}$/.test(emailLink)){emailToken.current=emailLink;setHasLink(true);fragment.delete('email');}url.hash=fragment.toString();window.history.replaceState(window.history.state,'',cleanAccountAccessUrl(url.href));if(mode==='register'){const prefill=consumeGuestHandoff(url.searchParams.get('claim')||undefined);if(prefill){setName(prefill.name);setEmail(prefill.email);setPhone(prefill.phone);}}},[mode]);
  async function submit(event:FormEvent){event.preventDefault();if(pending.current||busy)return;pending.current=true;setBusy(true);setError('');setNotice('');try{
    if(resetMode){if(resetMode==='request'){await accountAuthRequest('reset-request',{email,language:accountLocale(language)});setNotice(securityText(language,'resetNeutral'));}else{await accountAuthRequest('reset-complete',{token:resetToken.current,password});resetToken.current='';setPassword('');setResetMode(null);setNotice(securityText(language,'resetDone'));}return;}
    if(mode==='customer-access'){if(hasLink){await auth.finishEmailAccess(email,emailToken.current,accountLocale(language));emailToken.current='';if(alive.current)onNavigate(publicHref(destination,language));}else{await accountAuthRequest('email-link-request',{email,language:accountLocale(language)});setNotice(accountText(language,'neutralAccess'));}return;}
    const [{auth:firebase,accountFirebaseTestMode},sdk]=await Promise.all([import('../firebase'),import('firebase/auth')]);await configureAccountPersistence(firebase,sdk);
    if(mode==='register'){
      if(!/^\+?[0-9 ()-]{7,40}$/.test(phone))throw Object.assign(new Error('INVALID_PHONE'),{code:'INVALID_PHONE'});
      const created=await auth.register(name.trim(),email.trim(),password);const gateway=createConnectedDashboardGateway({uid:created.uid!,currentIdentity:()=>firebase.currentUser,signOut:auth.logout,origin:window.location.origin,allowLoopbackHttp:isLoopback(window.location.origin),allowTestMode:accountFirebaseTestMode,getLanguage:()=>language});await gateway.updateProfile({name:name.trim(),phone,locale});
    }else await auth.login(email.trim(),password,accountLocale(language));
    setPassword('');if(alive.current)onNavigate(publicHref(destination,language));
   }catch(cause:any){if(cause?.code==='TOTP_REQUIRED')setSetup(true);else if(alive.current)setError(securityError(language,cause));}finally{pending.current=false;if(alive.current)setBusy(false);}}
  async function googleLogin(){if(pending.current)return;pending.current=true;setBusy(true);setError('');try{const [{auth:firebase},sdk]=await Promise.all([import('../firebase'),import('firebase/auth')]);await configureAccountPersistence(firebase,sdk);await auth.loginWithGoogle(accountLocale(language));if(alive.current)onNavigate(publicHref(destination,language));}catch(cause:any){if(cause?.code==='TOTP_REQUIRED')setSetup(true);else if(alive.current)setError(securityError(language,cause));}finally{pending.current=false;if(alive.current)setBusy(false);}}
  if(auth.pendingTotp||setup||resetMode)return <div className="kr-account"><main id="main" className="auth-layout admin-auth"><section className="auth-panel"><div className="auth-form-card">{auth.pendingTotp?<TotpChallenge/>:setup?<TotpEnrollment/>:<><h1>{securityText(language,'resetTitle')}</h1><form className="stack" onSubmit={submit}>{resetMode==='request'?<FormField label={accountText(language,'email')}><input type="email" value={email} required maxLength={254} autoComplete="email" onChange={event=>setEmail(event.target.value)}/></FormField>:<FormField label={securityText(language,'newPassword')}><input type="password" value={password} minLength={8} maxLength={4096} required autoComplete="new-password" onChange={event=>setPassword(event.target.value)}/></FormField>}{error&&<ErrorText error={error}/>}<button className="button" disabled={busy}>{securityText(language,resetMode==='request'?'resetRequest':'changePassword')}</button></form>{notice&&<p role="status">{notice}</p>}</>}<button type="button" className="button secondary" onClick={()=>{auth.cancelTotp();setSetup(false);setResetMode(null);setPassword('');}}>{securityText(language,'back')}</button></div></section></main></div>;
  return <AccountAuthView mode={mode} admin={admin} onNavigate={onNavigate} name={name} email={email} phone={phone} password={password} locale={locale} busy={busy} loading={auth.loading} checkingAccess={checking} accessEnabled={accessEnabled} hasAccessLink={hasLink} error={error} notice={notice} resetEnabled={resetEnabled} onReset={()=>{setError('');setNotice('');setResetMode('request');}} onNameChange={setName} onEmailChange={setEmail} onPhoneChange={setPhone} onPasswordChange={setPassword} onLocaleChange={setLocale} onSubmit={submit} onGoogleLogin={googleLogin}/>;
}

export type AccountAuthViewProps = {
  mode: AccessMode; onNavigate(path: string): void;
  name?: string; email?: string; phone?: string; password?: string; locale?: Locale; admin?: boolean; resetEnabled?: boolean; onReset?():void; onPhoneChange?(value:string):void;
  busy?: boolean; loading?: boolean; checkingAccess?: boolean; accessEnabled?: boolean; hasAccessLink?: boolean;
  error?: string; notice?: string;
  onNameChange?(value: string): void; onEmailChange?(value: string): void; onPasswordChange?(value: string): void; onLocaleChange?(value: Locale): void;
  onSubmit?(event: FormEvent): void; onGoogleLogin?(): Promise<void>;
};
/** Presentational entry point for isolated visual QA; it has no business or authentication effects. */
export function AccountAuthView(props: AccountAuthViewProps) {
  const { language, setLanguage } = useTranslation();
  const t = (key: AccountKey) => accountText(language, key);
  const [showPassword,setShowPassword]=useState(false);
  const { mode, admin=false, onNavigate, name = '', email = '', phone = '', password = '', locale = accountLocale(language), busy = false, loading = false, checkingAccess = false, accessEnabled = false, hasAccessLink = false, error = '', notice = '' } = props;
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
  const Heading=admin?'h1':'h2';
  const blocked = busy || loading || checkingAccess || (mode === 'customer-access' && !hasAccessLink && !accessEnabled);
  return <div className="kr-account" lang={accountLocale(language)}><main className={`auth-layout ${admin?'admin-auth':''}`} id="main">
    {!admin&&<section className="auth-story"><Brand light href={href('/')}/><div className="auth-story-copy"><span className="eyebrow">{admin?securityText(language,'adminTitle'):t('space')}</span><h1>{t('prepared')}</h1><p>{t('intro')}</p><div className="auth-benefits"><span><Icon name="home"/>{t('benefitHome')}</span><span><Icon name="calendar"/>{t('benefitStatus')}</span><span><Icon name="shield"/>{t('benefitPay')}</span></div></div><img className="auth-kai" src="/dashboard-approved/kai.webp" width="1254" height="1254" style={{height: 'auto'}} alt={t('kaiAlt')}/></section>}
    <section className="auth-panel"><div className="auth-error-actions"><a className="back-link" href={href('/')} onClick={e => link(e, '/')}>{t('website')}</a><select className="account-language" aria-label={t('interfaceLanguage')} value={accountLocale(language)} onChange={e => setLanguage(e.target.value as Locale)}>{locales.map(value => <option value={value} key={value}>{localeNames[value]}</option>)}</select></div>
      <div className="auth-form-card"><span className="icon-tile"><Icon name="user" size={30}/></span><Heading>{admin?securityText(language,'adminTitle'):t(title)}</Heading><p className="muted">{admin?securityText(language,'adminIntro'):hasAccessLink?t('confirmEmail'):t(intro)}</p>
        {mode === 'customer-access' && checkingAccess && <p role="status" className="info-note">{t('accessChecking')}</p>}
        {mode === 'customer-access' && !checkingAccess && !accessEnabled && !hasAccessLink && <p className="info-note">{t('accessDisabled')}</p>}
        <form onSubmit={submit} className="stack" aria-busy={busy}>
          {mode === 'register' && <FormField label={t('name')}><input value={name} onChange={e => setName(e.target.value)} required minLength={1} maxLength={120} autoComplete="name" disabled={busy}/></FormField>}
          <FormField label={t('email')}><input type="email" value={email} onChange={e => setEmail(e.target.value)} required maxLength={254} autoComplete="email" disabled={busy || (mode === 'customer-access' && !hasAccessLink && !accessEnabled)}/></FormField>
          {mode === 'register' && <FormField label={securityText(language,'phone')}><input type="tel" value={phone} onChange={event=>props.onPhoneChange?.(event.target.value)} required maxLength={40} autoComplete="tel" disabled={busy}/></FormField>}
          {mode !== 'customer-access' && <FormField label={t('password')}><div className="account-password"><input type={showPassword?'text':'password'} value={password} onChange={e => setPassword(e.target.value)} required minLength={mode === 'register' ? 8 : undefined} maxLength={4096} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} disabled={busy}/><button type="button" className="account-password-toggle" aria-label={securityText(language,showPassword?'hide':'show')} aria-pressed={showPassword} disabled={busy} onClick={()=>setShowPassword(value=>!value)}>{showPassword?<EyeOff size={20} aria-hidden="true"/>:<Eye size={20} aria-hidden="true"/>}</button></div>{mode==='register'&&<span className="account-password-hint">{securityText(language,'minimum')}</span>}</FormField>}
          {mode === 'register' && <FormField label={t('language')}><select value={locale} onChange={e => setLocale(e.target.value as Locale)} disabled={busy}>{locales.map(value => <option value={value} key={value}>{localeNames[value]}</option>)}</select></FormField>}
          <ErrorText error={error}/>{notice && <p role="status" className="info-note">{notice}</p>}
          <button type="submit" className="button full-width" disabled={blocked}>{busy ? <Icon name="loading" className="spinner"/> : null}{busy || loading ? t('authWorking') : mode === 'register' ? t('register') : mode === 'customer-access' ? hasAccessLink ? t('confirmAccess') : t('receiveAccess') : t('access')}</button>
          {mode==='register'&&<p className="account-privacy">{securityText(language,'privacy')} <a href={href('/gdpr')} target="_blank" rel="noopener noreferrer">{securityText(language,'privacyLink')}</a></p>}
          {mode !== 'customer-access' && <button type="button" className="button secondary full-width" disabled={busy || loading} onClick={() => void googleLogin()}>{t('googleSignIn')}</button>}
        </form>
        <nav className="auth-links">{mode !== 'login' && <a href={href('/login')} onClick={e => link(e, '/login')}>{t('haveAccount')}</a>}{!admin && mode !== 'register' && <a href={href('/register')} onClick={e => link(e, '/register')}>{t('register')}</a>}{props.accessEnabled && !admin && mode !== 'customer-access' && <a href={href('/customer-access')} onClick={e => link(e, '/customer-access')}>{t('recover')}</a>}{mode==='login'&&props.resetEnabled&&<button className="back-link" type="button" onClick={props.onReset}>{securityText(language,'forgot')}</button>}</nav>
        {!admin&&<p className="auth-guest">{t('guest')}<a href={href('/offerte')} onClick={e => link(e, '/offerte')}>{t('request')}</a></p>}
      </div><p className="auth-fineprint">Kraken Properties &amp; Facilities Management</p>
    </section>
  </main></div>;
}

export function VerificationPanel({ onNavigate }: { onNavigate(path: string): void }) {
  const { language } = useTranslation(); const t = (key: AccountKey) => accountText(language, key);
  const { user, logout } = useAuth(); const alive = useRef(true), operationPending = useRef(false);
  const [busy, setBusy] = useState(false), [errorKey, setErrorKey] = useState<AccountKey | null>(null), [noticeKey, setNoticeKey] = useState<AccountKey | null>(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  async function verify(send: boolean) {
    if (operationPending.current || busy || !user?.uid) return; operationPending.current = true; setBusy(true); setErrorKey(null); setNoticeKey(null);
    try {
      const [{ auth }, sdk] = await Promise.all([import('../firebase'), import('firebase/auth')]);
      const person = auth.currentUser;
      if (!person || person.isAnonymous || person.uid !== user.uid) throw new Error('SESSION_CHANGED');
      if (send) {
        auth.languageCode = accountLocale(language);
        await sdk.sendEmailVerification(person, { url: new URL(publicHref('/dashboard', language), window.location.origin).href });
        if (alive.current && auth.currentUser?.uid === person.uid) setNoticeKey('verifySent');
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
  return <main id="main" className="loading-screen"><span className="icon-tile"><Icon name="shield" size={30}/></span><h1>{t('verifyTitle')}</h1><p>{t('verifyBody')}</p><ErrorText error={errorKey ? t(errorKey) : ''}/>{noticeKey && <p role="status" className="info-note">{t(noticeKey)}</p>}<div className="auth-error-actions"><button type="button" className="button" disabled={busy || !user?.uid} onClick={() => void verify(true)}>{t('verifySend')}</button><button type="button" className="button secondary" disabled={busy || !user?.uid} onClick={() => void verify(false)}>{t('verifyRefresh')}</button><button type="button" className="button secondary" disabled={busy} onClick={() => void signOut()}>{t('logout')}</button></div></main>;
}
