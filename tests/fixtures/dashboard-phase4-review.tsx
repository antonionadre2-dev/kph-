/** Actual account React tree; all API actions use the isolated TEST server. */
import React,{useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {I18nProvider} from '../../i18n';
import {ACCOUNT_LOCALES,loadAccountLocale} from '../../components/account/account-locale';
import AccountDashboard from '../../components/account/AccountDashboard';
import SignedOutNotice from '../../components/account/SignedOutNotice';
import {createChatClient} from '../../src/chat/client';
import {ChatProvider} from '../../components/account/chat/ChatProvider';
import type {DashboardData} from '../../src/dashboard/types';
import type {ChatClient} from '../../src/chat/types';
import {RegressionAuthContext} from './dashboard-auth-context';
import {app,auth,reviewIdentity} from './dashboard-phase4-review-auth';
import '../../src/styles/fonts.css';

if(location.hostname!=='127.0.0.1')throw Error('LOCAL_TEST_PREVIEW_REQUIRED');
const FIXED=Date.parse('2026-12-05T12:00:00Z'),NativeDate=Date;
// Keep timers real: only calendar/time presentation uses the fixed QA instant.
window.Date=new Proxy(NativeDate,{construct(target,args){return Reflect.construct(target,args.length?args:[FIXED]);},apply(){return new NativeDate(FIXED).toString();},get(target,key){return key==='now'?()=>FIXED:Reflect.get(target,key);}});
const nativeFetch=window.fetch.bind(window);
window.fetch=((input:any,init?:RequestInit)=>{const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url,location.origin);if(url.origin!==location.origin)throw Error('EXTERNAL_TEST_REQUEST_BLOCKED');return nativeFetch(input,init);}) as typeof fetch;
// External contact links remain visible for layout review but cannot navigate.
document.addEventListener('click',event=>{const link=(event.target as Element)?.closest('a');if(link&&new URL(link.href,location.origin).origin!==location.origin){event.preventDefault();document.dispatchEvent(new CustomEvent('phase4-test-link-blocked'));}},true);
const params=new URLSearchParams(location.search),role=params.get('role')==='customer'||!params.has('role')&&location.pathname.includes('/dashboard')?'customer':'owner',locale=(['de','en','es','fr','it','pt'].includes(params.get('lang')||'')?params.get('lang')!:(location.pathname.startsWith('/de/')?'de':'es')) as 'de'|'en'|'es'|'fr'|'it'|'pt',scenario=params.get('scenario')||'normal';
await Promise.all(ACCOUNT_LOCALES.map(loadAccountLocale));
function App(){
 const[ready,setReady]=useState(false),[chatData,setChatData]=useState<DashboardData|null>(null),[user,setUser]=useState<any>(()=>scenario==='login'?null:reviewIdentity(role)),[localNotice,setLocalNotice]=useState(''),[signedOut,setSignedOut]=useState(false),[state,setState]=useState<any>(null);
 const logoutAttempts=useRef(0);
 auth.currentUser=user;
 (window as any).__phase4SignOutHook=()=>{logoutAttempts.current++;if(scenario==='logout-fail'&&logoutAttempts.current===1)throw Object.assign(Error('LOCAL_SIGNOUT_RETRY'),{code:'auth/network-request-failed'});};
 useEffect(()=>{let active=true;void fetch('/__phase4/control',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({role,scenario})}).then(async response=>{if(!response.ok)throw Error('TEST_SETUP_FAILED');const token=await reviewIdentity(role).getIdToken();const loaded=await fetch('/api/kraken-dashboard/dashboard',{headers:{Authorization:'Bearer '+token},credentials:'same-origin'});if(!loaded.ok)throw Error('LOCAL_TEST_DASHBOARD_UNAVAILABLE');const envelope=await loaded.json();if(active){setChatData(envelope.data);setReady(true);}}).catch(()=>setLocalNotice('TEST setup unavailable'));return()=>{active=false;};},[]);
 useEffect(()=>{const timer=setInterval(()=>void fetch('/__phase4/state').then(response=>response.json()).then(setState).catch(()=>{}),1000);return()=>clearInterval(timer);},[]);
 function navigate(destination:string){const target=new URL(destination,location.origin);if(/^\/(?:es|de|en|fr|it|pt)?\/?$/.test(target.pathname)){history.pushState({},'',target.pathname);setSignedOut(true);return;}if(/\/(?:login|register)$/.test(target.pathname)){auth.currentUser=null;setUser(null);return;}const next=new URL(location.href);next.searchParams.set('tab',target.searchParams.get('tab')||(role==='owner'?'today':'home'));history.pushState({},'',next.pathname+next.search);window.dispatchEvent(new PopStateEvent('popstate'));}
 async function login(){const response=await fetch('/__phase4/sign-in',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({role})});if(!response.ok)throw Object.assign(Error('TEST network'),{code:'auth/network-request-failed'});const next=reviewIdentity(role);auth.currentUser=next;setUser(next);setSignedOut(false);}
 const fixtureClient=useMemo<ChatClient>(()=>{
  const base=createChatClient({uid:reviewIdentity(role).uid,identity:()=>auth.currentUser,origin:location.origin,app:app as any});
  return{...base,subscribe:(conversationId,onChange,onError)=>{let active=true;const update=()=>void base.load(conversationId||undefined).then(data=>{if(active)onChange({conversations:data.conversations,messages:conversationId?data.messages:undefined});}).catch(error=>{if(active)onError(error);});const timer=setInterval(update,1500);return()=>{active=false;clearInterval(timer);};}};
 },[role]);
 const logout=useCallback(async()=>{const sdk=await import('firebase/auth');await sdk.signOut(auth as any);auth.currentUser=null;setUser(null);setLocalNotice(locale==='de'?'TEST: lokal abgemeldet':'TEST: sesión local cerrada');},[]);
 const context={user,loading:false,resolved:true,logout,login,loginWithGoogle:login,prepareGoogleLogin:async()=>{},dedicatedGoogleLogin:false,register:async()=>{throw Error('LOCAL_REGISTRATION_DISABLED');}};
 Object.assign(window,{__phase4Review:{testOnly:true,role,locale,scenario,client:fixtureClient,clock:new NativeDate(FIXED).toISOString(),state:()=>fetch('/__phase4/state').then(response=>response.json()),logoutAttempts:()=>logoutAttempts.current,navigate}});
 const link=(nextRole:string,nextLocale:string,nextScenario='normal',tab=nextRole==='owner'?'today':'home')=>'/?role='+nextRole+'&lang='+nextLocale+'&scenario='+nextScenario+'&tab='+tab;
 return <I18nProvider initialLanguage={locale}><RegressionAuthContext.Provider value={context}>
  <header className="phase4-test-banner"><strong>TEST · Kraken · Phase 4</strong><span>{locale==='de'?'Nur synthetische Daten · keine echten E-Mails oder Zahlungen':'Sólo datos sintéticos · sin correos ni pagos reales'}</span><details className="phase4-test-controls"><summary>Controles TEST</summary><nav aria-label="TEST controls"><a href={link('customer',locale,'normal','home')}>Inicio</a><a href={link('customer',locale,'normal','properties')}>Viviendas + fotos</a><a href={link('customer',locale,'normal','bookings')}>Encargos / cancelar</a><a href={link('customer',locale,'normal','account')}>Cuenta</a><a href={link('customer',locale,'normal','account')+'&provider=google'}>Google TEST</a><a href={link('customer','es')}>ES</a><a href={link('customer','de')}>DE</a><a href={link('customer','en')}>EN</a><a href={link('customer','fr')}>FR</a><a href={link('customer','it')}>IT</a><a href={link('customer','pt')}>PT</a><button type="button" onClick={()=>void fetch('/__phase4/control',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({reset:true,role,scenario:'normal'})}).then(()=>{sessionStorage.clear();location.assign(link(role,locale));})}>Reset TEST</button></nav><p data-testid="phase4-local-sink">LOCAL mail sink: {state?.counts?.localMail??0} · dashboard reads: {state?.counts?.dashboardReads??0} · external providers: 0</p></details></header>
  {localNotice&&<p role="status">{localNotice}</p>}{signedOut?<main className="kr-account"><SignedOutNotice/><h1>Kraken · TEST local</h1><button type="button" onClick={()=>{history.replaceState({},'','/?role=customer&lang='+locale);void login();}}>Volver a entrar en TEST</button></main>:ready&&chatData?<ChatProvider data={chatData} client={fixtureClient} admin={role==='owner'}><AccountDashboard admin={role==='owner'} onNavigate={navigate}/></ChatProvider>:<p role="status">Preparing isolated TEST services…</p>}
 </RegressionAuthContext.Provider></I18nProvider>;
}
createRoot(document.getElementById('root')!).render(<App/>);
