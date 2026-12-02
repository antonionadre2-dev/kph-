import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from '../../i18n';
import firebaseConfig from '../../firebase-applet-config.json';
import { publicHref, routeLanguage } from '../../src/routing/site-paths';
import { cleanKrakenEmailActionUrl, completeKrakenEmailAction, emailActionErrorKey, inspectKrakenEmailAction, parseKrakenEmailAction, passwordActionError, type EmailActionError, type EmailActionMode } from '../../src/auth/email-action';
import { emailActionText, type EmailActionCopyKey } from '../../src/auth/email-action-copy';
import { Brand, ErrorText, FormField, Icon } from './ui';
import './dashboard.css';
import './auth-action.css';

const languages = [{ id: 'de', label: 'Deutsch' }, { id: 'en', label: 'English' }, { id: 'es', label: 'Español' }, { id: 'pt', label: 'Português' }, { id: 'it', label: 'Italiano' }, { id: 'fr', label: 'Français' }] as const;
type Props = { onNavigate?(path: string): void };

/** A public email action is independent of whichever account is signed in elsewhere. */
export default function KrakenAuthActionPage(_props: Props) {
  const { language } = useTranslation();
  const [action] = useState(() => typeof window === 'undefined' ? null : parseKrakenEmailAction(window.location.href, firebaseConfig.apiKey, language));
  const [email, setEmail] = useState(''), [loading, setLoading] = useState(Boolean(action)), [ready, setReady] = useState(false), [busy, setBusy] = useState(false), [done, setDone] = useState(false);
  const [password, setPassword] = useState(''), [confirmation, setConfirmation] = useState(''), [error, setError] = useState<EmailActionError | null>(action ? null : 'invalidLink');
  const [attempt, setAttempt] = useState(0), pending = useRef(false), alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    // Capture first, clean after commit. StrictMode may run state initializers twice.
    // Neither the code nor an untrusted continuation is stored or passed to navigation.
    window.history.replaceState(window.history.state, '', cleanKrakenEmailActionUrl(window.location.href, action?.language || language));
    return () => { alive.current = false; };
  }, []);
  useEffect(() => {
    if (!action || done) return;
    let current = true;
    setLoading(true); setReady(false); setError(null);
    void (async () => {
      try {
        const [{ auth }, sdk] = await Promise.all([import('../../src/auth/firebase-client'), import('firebase/auth')]);
        const result = await inspectKrakenEmailAction(auth, sdk, action);
        if (current) { setEmail(result.email); setReady(true); }
      } catch (cause) { if (current) setError(emailActionErrorKey(cause)); }
      finally { if (current) setLoading(false); }
    })();
    return () => { current = false; };
  }, [action, attempt, done]);
  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!action || !ready || pending.current || busy || done) return;
    if (action.mode === 'resetPassword') {
      const problem = passwordActionError(password, confirmation);
      if (problem) { setError(problem); return; }
    }
    pending.current = true; setBusy(true); setError(null);
    try {
      const [{ auth }, sdk] = await Promise.all([import('../../src/auth/firebase-client'), import('firebase/auth')]);
      await completeKrakenEmailAction(auth, sdk, action, password, confirmation);
      if (alive.current) { setPassword(''); setConfirmation(''); setDone(true); setReady(false); }
    } catch (cause) {
      if (alive.current) setError(emailActionErrorKey(cause));
    } finally { pending.current = false; if (alive.current) setBusy(false); }
  }
  return <KrakenAuthActionView mode={action?.mode || 'resetPassword'} email={email} loading={loading} ready={ready} busy={busy} done={done} error={error} password={password} confirmation={confirmation}
    onPasswordChange={value => { setPassword(value); if (error === 'weakPassword' || error === 'passwordMismatch') setError(null); }}
    onConfirmationChange={value => { setConfirmation(value); if (error === 'passwordMismatch') setError(null); }}
    onSubmit={submit} onRetry={() => { if (!pending.current) setAttempt(value => value + 1); }}/>
}

type ViewProps = {
  mode?: EmailActionMode; email?: string; loading?: boolean; ready?: boolean; busy?: boolean; done?: boolean; error?: EmailActionError | null;
  password?: string; confirmation?: string; onPasswordChange?(value: string): void; onConfirmationChange?(value: string): void; onSubmit?(event?: FormEvent): void; onRetry?(): void;
};
/** Isolated presentation for six-language and responsive QA; rendering never consumes a code. */
export function KrakenAuthActionView({ mode = 'resetPassword', email = '', loading = false, ready = false, busy = false, done = false, error = null, password = '', confirmation = '', onPasswordChange, onConfirmationChange, onSubmit, onRetry }: ViewProps) {
  const { language, setLanguage } = useTranslation(), locale = routeLanguage(language) || 'de';
  const t = (key: EmailActionCopyKey) => emailActionText(locale, key), href = (path: string) => publicHref(path, locale);
  const [show, setShow] = useState(false), heading = useRef<HTMLHeadingElement | null>(null);
  const invalid = error === 'invalidLink', reset = mode === 'resetPassword';
  const title = invalid ? 'invalidTitle' : done ? reset ? 'resetDone' : mode === 'verifyEmail' ? 'verifyDone' : 'recoverDone' : reset ? 'resetTitle' : mode === 'verifyEmail' ? 'verifyTitle' : 'recoverTitle';
  const intro = done ? 'next' : reset ? 'resetIntro' : mode === 'verifyEmail' ? 'verifyIntro' : 'recoverIntro';
  useEffect(() => { if (done || invalid) heading.current?.focus(); }, [done, invalid]);
  return <div className="kr-account kr-email-action" lang={locale}>
    <div className="auth-action-shell">
      <header className="auth-action-header"><Brand compact href={href('/')}/><select className="account-language" aria-label={t('language')} value={locale} onChange={e => setLanguage(e.target.value as typeof locale)}>{languages.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></header>
      <main id="main" className="auth-action-main">
        <section className="auth-action-card" aria-labelledby="auth-action-title" aria-busy={loading || busy}>
          <span className={`icon-tile ${done ? 'auth-action-success' : ''}`}><Icon name={done ? 'check' : invalid ? 'warning' : 'shield'} size={30}/></span>
          <p className="eyebrow">{t('eyebrow')}</p>
          <h1 id="auth-action-title" tabIndex={-1} ref={heading}>{t(title)}</h1>
          {!invalid && <p className="muted">{t(intro)}</p>}
          {email && !invalid && !done && <p className="auth-action-address">{email}</p>}
          {loading && <p className="auth-action-loading" role="status"><Icon name="loading" className="spinner"/>{t('loading')}</p>}
          {done && <div role="status" className="auth-action-done"><a className="button full-width" href={href('/login')}>{t('login')}<Icon name="arrow"/></a></div>}
          {ready && !done && !invalid && (reset ? <form className="stack" onSubmit={event => { event.preventDefault(); onSubmit?.(event); }} aria-busy={busy}>
            <FormField label={t('password')} hint={t('hint')}><input type={show ? 'text' : 'password'} autoComplete="new-password" minLength={8} maxLength={4096} required disabled={busy} value={password} aria-invalid={error === 'weakPassword'} onChange={e => onPasswordChange?.(e.target.value)}/></FormField>
            <FormField label={t('confirm')}><input type={show ? 'text' : 'password'} autoComplete="new-password" minLength={8} maxLength={4096} required disabled={busy} value={confirmation} aria-invalid={error === 'passwordMismatch'} aria-describedby={error ? 'auth-action-error' : undefined} onChange={e => onConfirmationChange?.(e.target.value)}/></FormField>
            <button type="button" className="auth-reset-link auth-action-show" aria-pressed={show} disabled={busy} onClick={() => setShow(value => !value)}>{t(show ? 'hide' : 'show')}</button>
            {error && <div id="auth-action-error"><ErrorText error={t(error)}/></div>}
            <button className="button full-width" type="submit" disabled={busy}>{busy && <Icon name="loading" className="spinner"/>}{t(busy ? 'working' : 'save')}</button>
          </form> : <div className="stack">{error && <ErrorText error={t(error)}/>}<button type="button" className="button full-width" disabled={busy} onClick={() => onSubmit?.()}>{busy && <Icon name="loading" className="spinner"/>}{t(busy ? 'working' : mode === 'verifyEmail' ? 'verify' : 'recover')}</button></div>)}
          {(!ready || invalid) && !done && error && <ErrorText error={t(error)}/> }
          {!ready && !loading && !done && error && !invalid && <button type="button" className="button secondary full-width" onClick={onRetry}>{t('retry')}</button>}
          {!done && <nav className="auth-action-links"><a href={href('/login')}>{t('login')}</a><a href={href('/')}>{t('website')}</a></nav>}
        </section>
      </main>
      <footer className="auth-action-footer"><span>Kraken Properties &amp; Facilities Management</span><a href={href('/gdpr')}>{t('privacy')}</a></footer>
    </div>
  </div>;
}
