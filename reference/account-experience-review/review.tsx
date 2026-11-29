/** Local-only fixture. Not a production entry, auth adapter or persistence implementation. */
import React, { useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nProvider, useTranslation } from '../../i18n';
import { AccountAuthView, VerificationPanelView } from '../../components/account/AccountAuthPage';
import DashboardShell from '../../components/account/DashboardShell';
import { AccountButton } from '../../components/account/experience/AccountButton';
import ApprovedHeader from '../../components/home/ApprovedHeader';
import '../../components/home/approved-home.css';
import '../../components/home/responsive-fixes.css';
import '../../components/home/home-language.css';
import '../../components/home/device-fixes.css';
import '../../components/account/experience/auth.css';
import { KrakenOnboarding, getDefaultTourSteps } from '../../components/account/onboarding/KrakenOnboarding';
import { waitForTourTarget, onboardingPreferenceNotice } from '../../src/dashboard/onboarding';
import type { DashboardData, Gateway, Locale } from '../../src/dashboard/types';
import '../../src/styles/fonts.css';
import '../../components/account/onboarding/onboarding.css';

const languages: Locale[] = ['de', 'en', 'es', 'pt', 'it', 'fr'];
const parameters = new URLSearchParams(location.search);
const initialLanguage = languages.includes(parameters.get('lang') as Locale) ? parameters.get('lang') as Locale : 'es';
const styles = `body{font-family:Manrope,Arial,sans-serif;background:#f2f8fc;color:#082e50}.review-bar{display:flex;gap:12px;align-items:center;flex-wrap:wrap;padding:12px 20px;background:#fff;border-bottom:1px solid #d9e6ee;font-size:14px}.review-bar label{display:flex;align-items:center;gap:6px}.review-bar select,.review-bar button{font:inherit;min-height:40px;border:1px solid #c9dce4;border-radius:8px;background:white;color:#082e50;padding:8px}.review-note{padding:10px 20px;margin:0;background:#e7f8ef;font-size:14px}.review-notice{padding:15px 20px;background:#fff6dc;margin:0}.review-bar strong{margin-right:auto}`;
function Review() {
  const { language, setLanguage } = useTranslation();
  const locale = (languages.includes(language as Locale) ? language : 'de') as Locale;
  const [screen, setScreen] = useState(parameters.get('screen') || 'login');
  const [scenario, setScenario] = useState(parameters.get('scenario') || 'existing');
  const [accountStatus, setAccountStatus] = useState<'unresolved' | 'loading' | 'guest' | 'authenticated'>('guest');
  const [uid, setUid] = useState('qa-customer-a');
  const [tab, setTab] = useState('home');
  const [notice, setNotice] = useState('');
  const [reset, setReset] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [email, setEmail] = useState(''), [name, setName] = useState(''), [password, setPassword] = useState('');
  const preferences = useRef(new Map<string, 'completed' | 'dismissed'>());
  const currentUid = useRef(uid); currentUid.current = uid;
  const focusRef = useRef<HTMLElement | null>(null);
  const occupiedRef = useRef<HTMLDialogElement | null>(null);
  const data: DashboardData = { session: { uid, role: 'customer', name: uid.endsWith('-a') ? 'Sofía Ríos' : 'Marco Silva', email: 'demo@example.test', locale },
    customers: [{ id: uid, name: uid.endsWith('-a') ? 'Sofía Ríos' : 'Marco Silva', email: 'demo@example.test', phone: '', locale, isTest: true }],
    properties: [], bookings: [], messages: [], audit: [], onboarding: { version: 1, eligible: ['new', 'write-error', 'occupied'].includes(scenario), status: preferences.current.get(uid) || null } };
  const unavailable = async () => { throw new Error('This local review cannot write service data.'); };
  const gateway = useMemo(() => ({ mode: 'demo', load: async () => data, saveProperty: unavailable, archiveProperty: unavailable,
    quote: unavailable, requestBooking: unavailable, checkout: unavailable, acceptProposal: unavailable, sendMessage: unavailable,
    updateProfile: unavailable, adminAction: unavailable, signOut: unavailable } as Gateway), [uid, locale]);
  const persistence = useMemo(() => ({
    async read(person: string) {
      if (scenario === 'delayed') await new Promise(resolve => setTimeout(resolve, 1200));
      if (scenario === 'occupied') await new Promise(resolve => setTimeout(resolve, 3000));
      if (person !== currentUid.current || scenario === 'read-error') throw new Error('Synthetic preference read failure');
      return preferences.current.get(person) || null;
    },
    async write(person: string, _version: number, status: 'completed' | 'dismissed') {
      if (person !== currentUid.current || scenario === 'write-error') throw new Error('Synthetic preference write failure');
      preferences.current.set(person, status); setNotice('Preferencia simulada: ' + status);
    },
  }), [uid, scenario]);
  const steps = useMemo(() => getDefaultTourSteps(locale).map(step => ({ ...step,
    selector: scenario === 'missing' && step.id === 'homes' ? '[data-qa-missing-target]' : step.selector,
    prepare: async () => {
      if (scenario === 'slow' && step.id === 'homes') await new Promise(() => {});
      const destination = ({ overview: 'home', homes: 'properties', 'new-request': 'home', orders: 'bookings', account: 'account' } as Record<string, string>)[step.id];
      setTab(destination);
      await waitForTourTarget(scenario === 'missing' && step.id === 'homes' ? '[data-qa-missing-target]' : step.selector, { signal: new AbortController().signal });
    },
  })), [locale, scenario]);
  const guide = <KrakenOnboarding locale={locale} user={{ uid, name: data.session.name }} readiness="ready" eligible={data.onboarding!.eligible} persistence={persistence} steps={steps} welcomeImage="/account-experience/kai-welcome.webp" returnFocusRef={focusRef} onPersistenceError={() => setNotice(onboardingPreferenceNotice[locale])}/>;
  return <>
    <style>{styles}</style><div className="review-bar"><strong>Kraken · revisión local</strong>
      <label>Pantalla<select aria-label="Pantalla de revisión" value={screen} onChange={event => { setScreen(event.target.value); setReset(false); setNotice(''); }}><option value="login">Acceso</option><option value="register">Registro</option><option value="recovery">Recuperación</option><option value="verify">Verificación</option><option value="dashboard">Área de cliente</option><option value="header">Menú de cuenta</option><option value="header-public">Cabecera pública</option></select></label>
      <label>Idioma<select aria-label="Idioma de revisión" value={locale} onChange={event => setLanguage(event.target.value as Locale)}>{languages.map(value => <option key={value}>{value}</option>)}</select></label>
      {screen === 'dashboard' && <><label>Escenario<select aria-label="Escenario de revisión" value={scenario} onChange={event => { setScenario(event.target.value); setUid('qa-' + event.target.value + '-a'); }}><option value="existing">Cuenta existente</option><option value="new">Cuenta nueva</option><option value="read-error">Error de lectura</option><option value="write-error">Error de guardado</option><option value="delayed">Lectura tardía</option><option value="missing">Destino ausente</option><option value="slow">Preparación bloqueada</option><option value="occupied">Formulario abierto</option></select></label><button onClick={() => setUid(uid.endsWith('-a') ? 'qa-customer-b' : 'qa-customer-a')}>Cambiar cuenta simulada</button>{scenario === 'occupied' && <button onClick={() => occupiedRef.current?.showModal()}>Abrir formulario simulado</button>}</>}
      {screen === 'header' && <label>Sesión<select aria-label="Estado de sesión simulado" value={accountStatus} onChange={event => setAccountStatus(event.target.value as typeof accountStatus)}><option value="unresolved">Sin resolver</option><option value="loading">Cargando</option><option value="guest">Visitante</option><option value="authenticated">Con sesión</option></select></label>}
    </div><p className="review-note">Datos simulados. Esta revisión no crea cuentas, no envía correos y no solicita ni cobra servicios.</p>
    {notice && <p className="review-notice" role="status">{notice}</p>}
    {screen === 'header-public' ? <div className="kraken-home"><ApprovedHeader onNavigate={() => undefined}/></div>
      : screen === 'header' ? <div style={{ padding: 16, display: 'flex', justifyContent: 'flex-end' }}><AccountButton locale={locale} status={accountStatus} name="Sofía Ríos" loginHref="#login" registerHref="#register" dashboardHref="#dashboard" accountHref="#account" onSignOut={async () => setAccountStatus('guest')}/></div>
      : screen === 'dashboard' ? <><div className="kr-account"><DashboardShell data={data} gateway={gateway} tab={tab} admin={false} onNavigate={() => undefined} onSignOut={unavailable} refresh={async () => undefined} notify={setNotice} guide={guide} contentRef={focusRef}/></div><dialog ref={occupiedRef}><h2>Formulario simulado</h2><button onClick={() => occupiedRef.current?.close()}>Cerrar formulario</button></dialog></>
      : screen === 'verify' ? <VerificationPanelView onNavigate={() => setScreen('login')} email="demo@example.test" busy={false} canVerify onSend={() => setNotice('Envío simulado: no se ha enviado ningún correo.')} onRefresh={() => undefined} onSignOut={() => setScreen('login')}/>
      : <AccountAuthView mode={screen === 'register' ? 'register' : 'login'} onNavigate={path => { if (path.includes('register')) setScreen('register'); else setScreen('login'); setReset(false); }}
          email={email} name={name} password={password} locale={locale} busy={false} loading={false} checkingAccess={false} accessEnabled={false} passwordReset={screen === 'recovery' || reset}
          resetSent={resetSent} notice={resetSent ? ({de:'Falls ein Konto besteht, erhalten Sie eine E-Mail.',en:'If an account exists, you will receive an email.',es:'Si existe una cuenta, recibirá un correo.',pt:'Se existir uma conta, receberá um e-mail.',it:'Se esiste un account, riceverà un’e-mail.',fr:'Si un compte existe, vous recevrez un e-mail.'}[locale]) : ''}
          onPasswordResetChange={setReset} onEmailChange={setEmail} onNameChange={setName} onPasswordChange={setPassword} onLocaleChange={() => undefined}
          onSubmit={event => { event.preventDefault(); setResetSent(true); }} />}
  </>;
}
const reviewRoot = createRoot(document.getElementById('review-root')!);
reviewRoot.render(<React.StrictMode><I18nProvider initialLanguage={initialLanguage}><Review/></I18nProvider></React.StrictMode>);
const hotReload = (import.meta as ImportMeta & { hot?: { dispose(callback: () => void): void } }).hot;
hotReload?.dispose(() => reviewRoot.unmount());
