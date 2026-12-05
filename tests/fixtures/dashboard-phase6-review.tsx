/** Actual account React tree; all API actions use the isolated TEST server. */
import React,{useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {I18nProvider} from '../../i18n';
import {resolveSiteLanguage,LANGUAGE_STORAGE_KEY} from '../../src/locale';
import {accountLocale} from '../../components/account/copy';
import {ACCOUNT_LOCALES,loadAccountLocale} from '../../components/account/account-locale';
import AccountDashboard from '../../components/account/AccountDashboard';
import Footer from '../../components/Footer';
import SignedOutNotice from '../../components/account/SignedOutNotice';
import {createChatClient} from '../../src/chat/client';
import type {DashboardData} from '../../src/dashboard/types';
import type {ChatClient} from '../../src/chat/types';
import {RegressionAuthContext} from './dashboard-auth-context';
import {app,auth,reviewIdentity} from './dashboard-phase6-review-auth';
import '../../src/styles/fonts.css';

if(location.hostname!=='127.0.0.1')throw Error('LOCAL_TEST_PREVIEW_REQUIRED');
const FIXED=Date.parse('2026-12-05T12:00:00Z'),NativeDate=Date;
// Keep timers real: only calendar/time presentation uses the fixed QA instant.
window.Date=new Proxy(NativeDate,{construct(target,args){return Reflect.construct(target,args.length?args:[FIXED]);},apply(){return new NativeDate(FIXED).toString();},get(target,key){return key==='now'?()=>FIXED:Reflect.get(target,key);}});
const nativeFetch=window.fetch.bind(window);
window.fetch=((input:any,init?:RequestInit)=>{const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url,location.origin);if(url.origin!==location.origin)throw Error('EXTERNAL_TEST_REQUEST_BLOCKED');return nativeFetch(input,init);}) as typeof fetch;
// External contact links remain visible for layout review but cannot navigate.
document.addEventListener('click',event=>{const link=(event.target as Element)?.closest('a');if(link&&new URL(link.href,location.origin).origin!==location.origin){event.preventDefault();document.dispatchEvent(new CustomEvent('phase5-test-link-blocked'));}},true);
const params=new URLSearchParams(location.search),role=params.get('role')==='owner'?'owner':'customer',locale=accountLocale(resolveSiteLanguage({pathname:location.pathname,search:location.search,saved:localStorage.getItem(LANGUAGE_STORAGE_KEY),browserLanguage:navigator.language})),scenario=params.has('noinvoices')?'no-invoices':params.get('scenario')||'normal';
const personal=role==='owner'&&params.has('personal');
const reviewSession=()=>{const person=reviewIdentity(role);return{...person,name:person.displayName||person.email,staff:role==='owner'};};
await Promise.all(ACCOUNT_LOCALES.map(loadAccountLocale));
function App(){
 const[ready,setReady]=useState(false),[chatData,setChatData]=useState<DashboardData|null>(null),[user,setUser]=useState<any>(()=>scenario==='login'?null:reviewSession()),[localNotice,setLocalNotice]=useState(''),[signedOut,setSignedOut]=useState(false),[state,setState]=useState<any>(null);
 const logoutAttempts=useRef(0);
 auth.currentUser=user;
 (window as any).__phase5SignOutHook=()=>{logoutAttempts.current++;if(scenario==='logout-fail'&&logoutAttempts.current===1)throw Object.assign(Error('LOCAL_SIGNOUT_RETRY'),{code:'auth/network-request-failed'});};
 useEffect(()=>{let active=true;void fetch('/__phase5/control',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({role,scenario})}).then(async response=>{if(!response.ok)throw Error('TEST_SETUP_FAILED');const token=await reviewIdentity(role).getIdToken();const loaded=await fetch('/api/kraken-dashboard/dashboard',{headers:{Authorization:'Bearer '+token},credentials:'same-origin'});if(!loaded.ok)throw Error('LOCAL_TEST_DASHBOARD_UNAVAILABLE');const envelope=await loaded.json();if(active){setChatData(envelope.data);setReady(true);}}).catch(()=>setLocalNotice('TEST setup unavailable'));return()=>{active=false;};},[]);
 useEffect(()=>{const timer=setInterval(()=>void fetch('/__phase5/state').then(response=>response.json()).then(setState).catch(()=>{}),1000);return()=>clearInterval(timer);},[]);
 function navigate(destination:string){const target=new URL(destination,location.origin);if(personal&&/\/admin$/.test(target.pathname)){const next=new URL(location.href);next.searchParams.delete('personal');next.searchParams.set('tab',target.searchParams.get('tab')||'messages');location.assign(next.href);return;}if(/^\/(?:es|de|en|fr|it|pt)?\/?$/.test(target.pathname)){history.pushState({},'',target.pathname);setSignedOut(true);return;}if(/\/(?:login|register)$/.test(target.pathname)){auth.currentUser=null;setUser(null);return;}const next=new URL(location.href);next.searchParams.set('tab',target.searchParams.get('tab')||(role==='owner'?'today':'home'));history.pushState({},'',next.pathname+next.search);window.dispatchEvent(new PopStateEvent('popstate'));}
 async function login(){const response=await fetch('/__phase5/sign-in',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({role})});if(!response.ok)throw Object.assign(Error('TEST network'),{code:'auth/network-request-failed'});const next=reviewSession();auth.currentUser=next;setUser(next);setSignedOut(false);}
 const fixtureClient=useMemo<ChatClient>(()=>{
  const base=createChatClient({uid:reviewIdentity(role).uid,identity:()=>auth.currentUser,origin:location.origin,app:app as any});
  return{...base,subscribe:(conversationId,onChange,onError)=>{let active=true;const update=()=>void base.load(conversationId||undefined).then(data=>{if(active)onChange({conversations:data.conversations,messages:conversationId?data.messages:undefined});}).catch(error=>{if(active)onError(error);});const timer=setInterval(update,1500);return()=>{active=false;clearInterval(timer);};}};
 },[role]);
 const logout=useCallback(async()=>{const sdk=await import('firebase/auth');await sdk.signOut(auth as any);auth.currentUser=null;setUser(null);setLocalNotice(locale==='de'?'TEST: lokal abgemeldet':'TEST: sesión local cerrada');},[]);
 const context={user,loading:false,resolved:true,logout,login,loginWithGoogle:login,prepareGoogleLogin:async()=>{},dedicatedGoogleLogin:false,register:async()=>{throw Error('LOCAL_REGISTRATION_DISABLED');}};
 Object.assign(window,{__phase5Review:{testOnly:true,role,locale,scenario,client:fixtureClient,clock:new NativeDate(FIXED).toISOString(),state:()=>fetch('/__phase5/state').then(response=>response.json()),logoutAttempts:()=>logoutAttempts.current,navigate}});
 const link=(nextRole:string,nextLocale:string,nextScenario='normal',tab=nextRole==='owner'?'messages':'home')=>'/?role='+nextRole+'&lang='+nextLocale+'&scenario='+nextScenario+'&tab='+tab;
 return <I18nProvider initialLanguage={locale}><RegressionAuthContext.Provider value={context}>
  <span className="phase6-test-badge" title="FASE 6 · TEST local · datos sintéticos">TEST</span>
  {params.has('controls')&&<details className="phase6-test-controls"><summary>Controles TEST</summary><nav><a href={link('owner',locale,'normal','messages')}>Panel · Mensajes</a><a href={link('customer',locale)}>Cliente · Chat</a>{['de','en','es','pt','it','fr'].map(code=><a key={code} href={link(role,code)}>{code.toUpperCase()}</a>)}<button type="button" onClick={()=>void fetch('/__phase5/control',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({reset:true,role,scenario:'normal'})}).then(()=>location.reload())}>Reset TEST</button></nav><p>Solo datos sintéticos · proveedores externos:0 · correos reales:0</p></details>}
  {localNotice&&<p role="status">{localNotice}</p>}{signedOut?<main className="kr-account"><SignedOutNotice/><h1>Kraken · TEST local</h1><button type="button" onClick={()=>{history.replaceState({},'','/?role=customer&lang='+locale);void login();}}>Volver a entrar en TEST</button></main>:ready&&chatData?personal?<><AccountDashboard admin={false} onNavigate={navigate}/><Footer onNavigate={navigate}/></>:<><AccountDashboard admin={role==='owner'} onNavigate={navigate}/><Footer onNavigate={navigate}/></>:<p role="status">Preparing isolated TEST services…</p>}
 </RegressionAuthContext.Provider></I18nProvider>;
}
createRoot(document.getElementById('root')!).render(<App/>);
