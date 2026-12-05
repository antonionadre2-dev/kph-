/** Actual account React tree; all API actions use the isolated TEST server. */
import React,{useEffect,useMemo,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {I18nProvider} from '../../i18n';
import {ACCOUNT_LOCALES,loadAccountLocale} from '../../components/account/account-locale';
import AccountDashboard from '../../components/account/AccountDashboard';
import {ChatProvider} from '../../components/account/chat/ChatProvider';
import type {DashboardData} from '../../src/dashboard/types';
import type {ChatClient} from '../../src/chat/types';
import {RegressionAuthContext} from './dashboard-auth-context';
import {auth,reviewIdentity} from './dashboard-phase2-review-auth';
import '../../src/styles/fonts.css';

if(location.hostname!=='127.0.0.1')throw Error('LOCAL_TEST_PREVIEW_REQUIRED');
const FIXED=Date.parse('2026-12-05T12:00:00Z'),NativeDate=Date;
// Keep timers real: only calendar/time presentation uses the fixed QA instant.
window.Date=new Proxy(NativeDate,{construct(target,args){return Reflect.construct(target,args.length?args:[FIXED]);},apply(){return new NativeDate(FIXED).toString();},get(target,key){return key==='now'?()=>FIXED:Reflect.get(target,key);}});
const nativeFetch=window.fetch.bind(window);
window.fetch=((input:any,init?:RequestInit)=>{const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url,location.origin);if(url.origin!==location.origin)throw Error('EXTERNAL_TEST_REQUEST_BLOCKED');return nativeFetch(input,init);}) as typeof fetch;
// External contact links remain visible for layout review but cannot navigate.
document.addEventListener('click',event=>{const link=(event.target as Element)?.closest('a');if(link&&new URL(link.href,location.origin).origin!==location.origin){event.preventDefault();document.dispatchEvent(new CustomEvent('phase2-test-link-blocked'));}},true);
const params=new URLSearchParams(location.search),role=params.get('role')==='customer'||!params.has('role')&&location.pathname.includes('/dashboard')?'customer':'owner',locale=params.get('lang')==='de'||!params.has('lang')&&location.pathname.startsWith('/de/')?'de':'es',scenario=params.get('scenario')||'normal';
await Promise.all(ACCOUNT_LOCALES.map(loadAccountLocale));
function App(){
 const[ready,setReady]=useState(false),[chatData,setChatData]=useState<DashboardData|null>(null),[user,setUser]=useState<any>(()=>scenario==='login'?null:reviewIdentity(role)),[localNotice,setLocalNotice]=useState(''),[state,setState]=useState<any>(null);
 auth.currentUser=user;
 useEffect(()=>{let active=true;void fetch('/__phase2/control',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({role,scenario})}).then(async response=>{if(!response.ok)throw Error('TEST_SETUP_FAILED');const token=await reviewIdentity(role).getIdToken();const loaded=await fetch('/api/kraken-dashboard/dashboard',{headers:{Authorization:'Bearer '+token},credentials:'same-origin'});if(!loaded.ok)throw Error('LOCAL_TEST_DASHBOARD_UNAVAILABLE');const envelope=await loaded.json();if(active){setChatData(envelope.data);setReady(true);}}).catch(()=>setLocalNotice('TEST setup unavailable'));return()=>{active=false;};},[]);
 useEffect(()=>{const timer=setInterval(()=>void fetch('/__phase2/state').then(response=>response.json()).then(setState).catch(()=>{}),1000);return()=>clearInterval(timer);},[]);
 function navigate(destination:string){const target=new URL(destination,location.origin);if(/\/(?:login|register)$/.test(target.pathname)){auth.currentUser=null;setUser(null);return;}const next=new URL(location.href);next.searchParams.set('tab',target.searchParams.get('tab')||(role==='owner'?'today':'home'));history.pushState({},'',next.pathname+next.search);window.dispatchEvent(new PopStateEvent('popstate'));}
 async function login(){const response=await fetch('/__phase2/sign-in',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({role})});if(!response.ok)throw Object.assign(Error('TEST network'),{code:'auth/network-request-failed'});const next=reviewIdentity(role);auth.currentUser=next;setUser(next);}
 const fixtureClient=useMemo<ChatClient>(()=>{
  const unavailable=async():Promise<never>=>{throw Error('LOCAL_PREVIEW_CHAT_MUTATION_DISABLED');};
  return{isTest:true,load:async()=>({conversations:[],messages:[],settings:{responseTime:'',quickReplies:[]},preferences:{emailNotifications:false},hasMore:false,nextBefore:null}),subscribe:()=>()=>{},send:unavailable,read:unavailable,preferences:unavailable,settings:unavailable,media:{config:async()=>({enabled:true,maxBytes:10485760,maxFiles:8,monthlyLimit:50}),reserve:unavailable,upload:unavailable,finalize:unavailable,cancel:unavailable,saveProperty:unavailable,propertyPhotos:unavailable,access:async id=>{const identity=auth.currentUser;if(!identity)throw Error('LOCAL_TEST_SESSION_REQUIRED');const response=await fetch('/api/kraken-dashboard/chat/media/'+encodeURIComponent(id)+'/access',{headers:{Authorization:'Bearer '+await identity.getIdToken()},credentials:'same-origin',cache:'no-store',redirect:'error'});const envelope=await response.json();if(!response.ok)throw Error(envelope.error?.code||'LOCAL_TEST_MEDIA_FAILED');return envelope.data;}}};
 },[role]);
 const context={user,loading:false,resolved:true,logout:async()=>{auth.currentUser=null;setUser(null);setLocalNotice(locale==='de'?'TEST: lokal abgemeldet':'TEST: sesión local cerrada');},login,loginWithGoogle:login,prepareGoogleLogin:async()=>{},dedicatedGoogleLogin:false,register:async()=>{throw Error('LOCAL_REGISTRATION_DISABLED');}};
 Object.assign(window,{__phase2Review:{testOnly:true,role,locale,scenario,clock:new NativeDate(FIXED).toISOString(),state:()=>fetch('/__phase2/state').then(response=>response.json()),navigate}});
 const link=(nextRole:string,nextLocale:string,nextScenario='normal',tab=nextRole==='owner'?'today':'home')=>'/?role='+nextRole+'&lang='+nextLocale+'&scenario='+nextScenario+'&tab='+tab;
 return <I18nProvider initialLanguage={locale}><RegressionAuthContext.Provider value={context}>
  <header className="phase2-test-banner"><strong>TEST LOCAL · PHASE 2 · 05.12.2026 13:00 ZH</strong><span>{locale==='de'?'Nur synthetische Daten · keine echten E-Mails oder Zahlungen':'Sólo datos sintéticos · sin correos ni pagos reales'}</span><nav aria-label="TEST controls"><a href={link('owner',locale,'normal','orders')+'&bookingId=phase2-test-unpaid'}>Ficha completa</a><a href={link('owner',locale,'normal','orders')+'&bookingId=phase2-test-legacy-guest'}>Ficha histórica</a><a href={link('owner',locale)}>Owner</a><a href={link('customer',locale)}>Customer</a><a href={link(role,'es',scenario)}>ES</a><a href={link(role,'de',scenario)}>DE</a><a href={link(role,locale,'normal',role==='owner'?'cash':'invoices')}>Caja / Rechnungen</a><a href={link(role,locale,'retry')}>503 → 5/15/30 s</a><a href={link(role,locale,'auth-network')}>Auth network</a><a href={link(role,locale,'quota')}>Quota</a><a href={link(role,locale,'slow-cash','cash')}>Slow cash</a><a href={link(role,locale,'login')}>Login TEST</a><button type="button" onClick={()=>void fetch('/__phase2/control',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({reset:true,role,scenario:'normal'})}).then(()=>location.assign(link(role,locale)))}>Reset TEST</button></nav><p data-testid="phase2-local-sink">LOCAL mail sink: {state?.counts?.localMail??0} · dashboard reads: {state?.counts?.dashboardReads??0} · external providers: 0</p></header>
  {localNotice&&<p role="status">{localNotice}</p>}{ready&&chatData?<ChatProvider data={chatData} client={fixtureClient} admin={role==='owner'}><AccountDashboard admin={role==='owner'} onNavigate={navigate}/></ChatProvider>:<p role="status">Preparing isolated TEST services…</p>}
 </RegressionAuthContext.Provider></I18nProvider>;
}
createRoot(document.getElementById('root')!).render(<App/>);
