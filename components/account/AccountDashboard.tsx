import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../Auth';
import { auth } from '../firebase';
import { useTranslation } from '../../i18n';
import { LOCALE_LOCATION_EVENT } from '../../src/locale';
import { createConnectedDashboardGateway } from '../../src/dashboard/connected';
import { GatewayError } from '../../src/dashboard/domain';
import type { DashboardData } from '../../src/dashboard/types';
import { accountText } from './copy';
import { accountLocale } from './copy';
import { publicHref } from '../../src/routing/site-paths';
import { createDashboardOnboardingPersistence, onboardingPreferenceNotice, waitForTourTarget } from '../../src/dashboard/onboarding';
import { KrakenOnboarding, getDefaultTourSteps } from './onboarding/KrakenOnboarding';
import './onboarding/onboarding.css';
import DashboardShell, { dashboardTab } from './DashboardShell';
import ConnectedInvoices from './ConnectedInvoices';
import { invoiceAccountText } from './invoice-account-copy';
import AccountAuthPage, { VerificationPanel } from './AccountAuthPage';
import { Icon } from './ui';
import './dashboard.css';

export default function AccountDashboard({admin=false,onNavigate}:{admin?:boolean;onNavigate:(path:string)=>void}){
  const {user,loading,logout}=useAuth(),{language}=useTranslation();
  const t=(key:Parameters<typeof accountText>[1])=>accountText(language,key);
  const uid=user?.uid||'',generation=useRef(0),alive=useRef(true);
  const [storedData,setData]=useState<DashboardData|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState('');
  // A session change must hide the previous account before passive effects clear its snapshot.
  const data=storedData?.session.uid===uid?storedData:null;
  const [search,setSearch]=useState(()=>window.location.search),[notice,setNotice]=useState('');
  const toastTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const dashboardFocus=useRef<HTMLElement|null>(null),tourWork=useRef(new Set<AbortController>()),navigateRef=useRef(onNavigate);
  navigateRef.current=onNavigate;
  const gateway=useMemo(()=>uid?createConnectedDashboardGateway({uid,currentIdentity:()=>auth.currentUser,signOut:logout,origin:window.location.origin,allowLoopbackHttp:['localhost','127.0.0.1','[::1]'].includes(window.location.hostname)}):null,[uid,logout]);
  // logout in AuthContext is not referentially stable; preserve the gateway's mutation keys per identity.
  const gatewayRef=useRef<{uid:string;value:typeof gateway}>({uid:'',value:null});
  if(gatewayRef.current.uid!==uid)gatewayRef.current={uid,value:gateway};
  const connected=gatewayRef.current.value;
  useEffect(()=>()=>{for(const pending of tourWork.current)pending.abort();tourWork.current.clear();},[uid]);
  const onboardingPersistence=useMemo(()=>connected&&uid?createDashboardOnboardingPersistence({uid,currentUid:()=>gatewayRef.current.value===connected?auth.currentUser?.uid:null,gateway:connected,onSnapshot:snapshot=>{
    if(alive.current&&auth.currentUser?.uid===uid)setData(current=>current?.session.uid===snapshot.session.uid?{...current,onboarding:snapshot.onboarding}:current);
  }}):null,[connected,uid]);
  const tourSteps=useMemo(()=>getDefaultTourSteps(accountLocale(language)).map(step=>({...step,prepare:async()=>{
    if(auth.currentUser?.uid!==uid)throw new Error('SESSION_CHANGED');
    const controller=new AbortController();tourWork.current.add(controller);
    const tab=({'overview':'home','homes':'properties','new-request':'home','orders':'bookings','account':'account'} as Record<string,string>)[step.id];
    try{
      navigateRef.current(publicHref('/dashboard'+(tab==='home'?'':'?tab='+tab),language));
      await waitForTourTarget(step.selector,{signal:controller.signal});
      if(auth.currentUser?.uid!==uid)throw new Error('SESSION_CHANGED');
    }finally{tourWork.current.delete(controller);}
  }})),[language,uid]);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;generation.current++;if(toastTimer.current)clearTimeout(toastTimer.current);};},[]);
  useEffect(()=>{const sync=()=>setSearch(window.location.search);window.addEventListener('popstate',sync);window.addEventListener(LOCALE_LOCATION_EVENT,sync);return()=>{window.removeEventListener('popstate',sync);window.removeEventListener(LOCALE_LOCATION_EVENT,sync);};},[]);
  const refresh=useCallback(async()=>{
    if(!connected)throw new GatewayError('SESSION_REQUIRED','Session required.',401);
    const ticket=++generation.current;
    const value=await connected.load();
    if(alive.current&&ticket===generation.current&&auth.currentUser?.uid===uid){setData(value);setError('');}
  },[connected,uid]);
  useEffect(()=>{
    ++generation.current;setData(null);setError('');
    if(!connected||!user?.emailVerified||loading){setBusy(false);return;}
    let cancelled=false;setBusy(true);
    void refresh().catch(cause=>{if(!cancelled&&alive.current)setError(cause instanceof GatewayError?cause.code:'DASHBOARD_UNAVAILABLE');}).finally(()=>{if(!cancelled&&alive.current)setBusy(false);});
    return()=>{cancelled=true;generation.current++;};
  },[uid,connected,user?.emailVerified,loading,admin,refresh]);
  const notify=useCallback((message:string)=>{if(!alive.current)return;setNotice(message);if(toastTimer.current)clearTimeout(toastTimer.current);toastTimer.current=setTimeout(()=>{if(alive.current)setNotice('');},6000);},[]);
  async function signOut(){try{await connected?.signOut();setData(null);onNavigate('/login');}catch{notify(t('logoutError'));}}
  if(loading)return <div className="kr-account"><main id="main" className="loading-screen" role="status"><Icon name="loading" className="spinner" size={36}/><h1>{t('loading')}</h1></main></div>;
  if(!user)return <AccountAuthPage mode="login" returnTo={admin?'/admin':'/dashboard'} onNavigate={onNavigate}/>;
  if(!user.emailVerified||['EMAIL_NOT_VERIFIED','EMAIL_VERIFICATION_REQUIRED'].includes(error))return <div className="kr-account"><VerificationPanel onNavigate={onNavigate}/></div>;
  if(busy||!data&&!error)return <div className="kr-account"><main id="main" className="loading-screen" role="status"><Icon name="loading" className="spinner" size={36}/><h1>{t('loading')}</h1></main></div>;
  const denied=admin&&(error==='FORBIDDEN'||data&&data.session.role!=='admin');
  if(error||!data||!connected||denied)return <div className="kr-account"><main id="main" className="loading-screen"><Icon name={denied?'shield':'warning'} size={36}/><h1>{t(denied?'restricted':'loadError')}</h1>{denied&&<p>{t('forbidden')}</p>}<div className="auth-error-actions"><button className="button" type="button" onClick={()=>{setBusy(true);void refresh().catch(cause=>setError(cause instanceof GatewayError?cause.code:'DASHBOARD_UNAVAILABLE')).finally(()=>setBusy(false));}}>{t('retry')}</button><button className="button secondary" type="button" onClick={()=>onNavigate(denied?'/dashboard':'/login')}>{t(denied?'space':'access')}</button><button className="button secondary" type="button" onClick={()=>void signOut()}>{t('logout')}</button></div></main></div>;
  const guide=!admin&&onboardingPersistence?<KrakenOnboarding locale={accountLocale(language)} user={{uid,name:data.session.name}} readiness="ready" eligible={data.session.role==='customer'&&data.onboarding?.eligible===true} persistence={onboardingPersistence} steps={tourSteps} welcomeImage="/account-experience/kai-welcome.webp" returnFocusRef={dashboardFocus} onPersistenceError={()=>{if(alive.current&&auth.currentUser?.uid===uid)notify(onboardingPreferenceNotice[accountLocale(language)]);}}/>:undefined;
  const invoiceSection=data.capabilities?.invoices===true?{label:invoiceAccountText(accountLocale(language),'invoices'),content:<div key={uid}><ConnectedInvoices data={data} gateway={connected} admin={admin} locale={accountLocale(language)} refreshDashboard={refresh}/></div>}:undefined;
  return <div className="kr-account" lang={language}><DashboardShell data={data} gateway={connected} tab={dashboardTab(search,admin,Boolean(invoiceSection))} admin={admin} onNavigate={onNavigate} onSignOut={signOut} refresh={refresh} notify={notify} guide={guide} contentRef={dashboardFocus} invoiceSection={invoiceSection}/>{new URLSearchParams(search).get('profile')==='pending'&&<p className="info-note">{t('profilePending')}</p>}{notice&&<div className="toast" role="status"><Icon name="check"/>{notice}<button className="icon-button" type="button" aria-label={t('close')} onClick={()=>setNotice('')}><Icon name="close"/></button></div>}</div>;
}
