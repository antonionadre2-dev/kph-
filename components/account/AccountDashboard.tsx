import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../Auth';
import { auth,chatTestBrowserConfig,chatProductionBrowserConfig } from '../../src/auth/firebase-client';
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
import { invoiceAccountText } from './invoice-account-copy';
import AccountAuthPage, { VerificationPanel } from './AccountAuthPage';
import { Icon } from './ui';
import './dashboard.css';
import DashboardSkeleton from './DashboardSkeleton';
import {readDashboardPreview,writeDashboardPreview} from '../../src/dashboard/preview-cache';
import {loadInvoiceCache,setInvoiceCacheContext} from '../../src/invoicing/session-cache';
import {createBookingInvoiceClient} from '../../src/invoicing/client';
import {ConnectedChatTestBoundary} from './chat/ConnectedChatTestBoundary';
import {personalOwnerMessagesEnabled} from './messages-shell-copy';
import {dashboardRecoveryCopy,dashboardRecoveryDelays} from './dashboard-recovery-copy';
import {scheduleDashboardRetries} from '../../src/dashboard/retry-schedule';
import ConfirmSignOut from './ConfirmSignOut';
import {hasDashboardUnsaved,clearDashboardUnsaved} from '../../src/dashboard/unsaved';
import {hasCustomerRequestDraft,clearAllCustomerRequestDrafts} from '../../src/dashboard/request-draft';
import {rememberSignOut,rememberAccountNotice} from '../../src/account/sign-out-notice';
import {customerTourPlan} from '../../src/dashboard/tour-plan';

// Invoice data prefetches after the canonical dashboard; its controls load only when opened.
const ConnectedInvoices=lazy(()=>import('./ConnectedInvoices'));

/** Fixed local copy only; provider details and previous account data never render here. */
export function DashboardLoadError({language,error,denied,onRetry,onAccess,onSignOut,sessionPresent=false}:{language:string;error:string;denied:boolean;onRetry:()=>Promise<void>|void;onAccess:()=>void;onSignOut:()=>void;sessionPresent?:boolean}){
  const t=(key:Parameters<typeof accountText>[1])=>accountText(language,key);
  const temporary=!denied&&error==='DATA_SERVICE_QUOTA_EXCEEDED';
  const copy=dashboardRecoveryCopy(language),retryRef=useRef(onRetry),inFlight=useRef<Promise<void>|null>(null),mounted=useRef(true),[retrying,setRetrying]=useState(false);
  retryRef.current=onRetry;
  const transient=!denied&&!['SESSION_REQUIRED','SESSION_CHANGED','FORBIDDEN','EMAIL_VERIFICATION_REQUIRED','EMAIL_NOT_VERIFIED','TOO_MANY_REQUESTS'].includes(error);
  const retry=useCallback(()=>{
    if(inFlight.current)return inFlight.current;
    setRetrying(true);
    const work=Promise.resolve().then(()=>retryRef.current()).then(()=>{},()=>{/* The parent keeps the localized error state. */}).finally(()=>{
      if(inFlight.current===work)inFlight.current=null;
      if(mounted.current)setRetrying(false);
    });
    inFlight.current=work;return work;
  },[]);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  useEffect(()=>{
    if(!sessionPresent||!transient)return;
    return scheduleDashboardRetries({delays:dashboardRecoveryDelays,run:async()=>{
      if(inFlight.current)await inFlight.current;
      if(mounted.current)await retry();
    }});
  },[sessionPresent,transient,retry]);
  return <div className="kr-account"><main id="main" className="loading-screen"><Icon name={denied?'shield':'warning'} size={36}/><h1>{t(denied?'restricted':temporary?'dataTemporarilyUnavailable':'loadError')}</h1>{denied?<p>{t('forbidden')}</p>:temporary?<p>{t('dataTemporarilyUnavailableBody')}</p>:null}{error==='TOO_MANY_REQUESTS'?<p>{copy.limited}</p>:sessionPresent&&transient?<p>{copy.automatic}</p>:null}<div className="auth-error-actions"><button className="button" type="button" onClick={()=>void retry()} disabled={retrying}>{retrying?copy.retrying:t('retry')}</button>{(!sessionPresent||denied)&&<button className="button secondary" type="button" onClick={onAccess}>{t(denied?'space':'access')}</button>}<button className="button secondary" type="button" onClick={onSignOut}>{t('logout')}</button></div><p>{copy.contact}</p><div className="auth-error-actions"><a className="button secondary" href="tel:+41774505705">{copy.call}</a><a className="button secondary" href="https://wa.me/41774505705" target="_blank" rel="noopener noreferrer">WhatsApp</a></div><span className="sr-only" role="status" aria-live="polite">{retrying?copy.retrying:''}</span></main></div>;
}

export default function AccountDashboard({admin=false,onNavigate,onReady}:{admin?:boolean;onNavigate:(path:string)=>void;onReady?:(ready:boolean)=>void}){
  const {user,loading,resolved=false,logout}=useAuth(),{language}=useTranslation();
  const t=(key:Parameters<typeof accountText>[1])=>accountText(language,key);
  const uid=user?.uid||'',generation=useRef(0),alive=useRef(true);
  const [storedData,setData]=useState<DashboardData|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState('');
  // A session change must hide the previous account before passive effects clear its snapshot.
  const data=storedData?.session.uid===uid&&(admin||auth.currentUser?.uid===uid)?storedData:null;
  const canonicalSnapshot=useRef<DashboardData|null>(null);
  if(canonicalSnapshot.current?.session.uid!==uid)canonicalSnapshot.current=null;
  const preview=useMemo(()=>!admin&&uid&&user?.emailVerified?readDashboardPreview(uid):null,[admin,uid,user?.emailVerified]);
  const [search,setSearch]=useState(()=>window.location.search),[notice,setNotice]=useState('');
  const [logoutPrompt,setLogoutPrompt]=useState<{uid:string;dirty:boolean}|null>(null);
  const toastTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const dashboardFocus=useRef<HTMLElement|null>(null),tourWork=useRef(new Set<AbortController>()),navigateRef=useRef(onNavigate);
  navigateRef.current=onNavigate;
  const gateway=useMemo(()=>uid?createConnectedDashboardGateway({uid,currentIdentity:()=>auth.currentUser,signOut:logout,origin:window.location.origin,allowLoopbackHttp:['localhost','127.0.0.1','[::1]'].includes(window.location.hostname)}):null,[uid,logout]);
  // logout in AuthContext is not referentially stable; preserve the gateway's mutation keys per identity.
  const gatewayRef=useRef<{uid:string;value:typeof gateway}>({uid:'',value:null});
  if(gatewayRef.current.uid!==uid)gatewayRef.current={uid,value:gateway};
  const connected=gatewayRef.current.value;
  const connectedMessages=Boolean(chatTestBrowserConfig||chatProductionBrowserConfig);
  useEffect(()=>()=>{for(const pending of tourWork.current)pending.abort();tourWork.current.clear();},[uid]);
  const onboardingPersistence=useMemo(()=>connected&&uid?createDashboardOnboardingPersistence({uid,currentUid:()=>gatewayRef.current.value===connected?auth.currentUser?.uid:null,gateway:connected,getSnapshot:()=>canonicalSnapshot.current,onSnapshot:snapshot=>{
    if(alive.current&&auth.currentUser?.uid===uid){if(canonicalSnapshot.current?.session.uid===snapshot.session.uid)canonicalSnapshot.current={...canonicalSnapshot.current,onboarding:snapshot.onboarding};setData(current=>current?.session.uid===snapshot.session.uid?{...current,onboarding:snapshot.onboarding}:current);}
  }}):null,[connected,uid]);
  const tourSteps=useMemo(()=>customerTourPlan(getDefaultTourSteps(accountLocale(language)),{invoices:data?.capabilities?.invoices===true,chat:connectedMessages}).map(step=>({...step,prepare:async(context?:{signal:AbortSignal})=>{
    if(auth.currentUser?.uid!==uid)throw new Error('SESSION_CHANGED');
    const controller=new AbortController();tourWork.current.add(controller);
    const cancel=()=>controller.abort();context?.signal.addEventListener('abort',cancel,{once:true});if(context?.signal.aborted)controller.abort();
    try{
      if(controller.signal.aborted)throw new Error('TOUR_PREPARATION_CANCELLED');
      navigateRef.current(publicHref('/dashboard?tab='+step.tab,language));
      const enabled=step.id==='chat'?':not(:disabled)':'';
      await waitForTourTarget(step.selector+enabled+','+step.mobileSelector+enabled,{signal:controller.signal});
      if(auth.currentUser?.uid!==uid)throw new Error('SESSION_CHANGED');
    }finally{context?.signal.removeEventListener('abort',cancel);tourWork.current.delete(controller);}
  }})),[language,uid,data?.capabilities?.invoices,connectedMessages]);
  const restoreReplayFocus=useCallback(async()=>{
    if(auth.currentUser?.uid!==uid)return;
    const controller=new AbortController();tourWork.current.add(controller);
    try{
      navigateRef.current(publicHref('/dashboard?tab=account',language));
      await waitForTourTarget('[data-kraken-replay-tour]',{signal:controller.signal});
      if(auth.currentUser?.uid===uid&&!controller.signal.aborted){const button=document.querySelector<HTMLElement>('[data-kraken-replay-tour]');button?.scrollIntoView({block:'center',behavior:'instant'});button?.focus({preventScroll:true});}
    }catch{if(auth.currentUser?.uid===uid&&!controller.signal.aborted)dashboardFocus.current?.focus({preventScroll:true});}
    finally{tourWork.current.delete(controller);}
  },[uid,language]);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;generation.current++;if(toastTimer.current)clearTimeout(toastTimer.current);};},[]);
  useEffect(()=>{const sync=()=>setSearch(window.location.search);window.addEventListener('popstate',sync);window.addEventListener(LOCALE_LOCATION_EVENT,sync);return()=>{window.removeEventListener('popstate',sync);window.removeEventListener(LOCALE_LOCATION_EVENT,sync);};},[]);
  const refresh=useCallback(async()=>{
    if(!connected)throw new GatewayError('SESSION_REQUIRED','Session required.',401);
    const ticket=++generation.current;
    const value=await connected.load();
    if(alive.current&&ticket===generation.current&&auth.currentUser?.uid===uid){
      canonicalSnapshot.current=value;setData(value);setError('');
      if(!admin&&value.session.role==='customer'){
        writeDashboardPreview(value);
        if(value.capabilities?.invoices){
          setInvoiceCacheContext(uid,value.bookings.map(b=>`${b.id}:${b.revision}`).sort().join('|'));
          const invoiceClient=createBookingInvoiceClient({uid,identity:()=>auth.currentUser,origin:window.location.origin});
          void loadInvoiceCache({uid,currentUid:()=>auth.currentUser?.uid,load:()=>invoiceClient.list()}).catch(()=>{});
        }
      }
    }
  },[connected,uid,admin]);
  useEffect(()=>{
    ++generation.current;setData(null);setError('');
    if(!connected||!user?.emailVerified||loading){setBusy(false);return;}
    let cancelled=false;setBusy(true);
    void refresh().catch(cause=>{if(!cancelled&&alive.current)setError(cause instanceof GatewayError?cause.code:'DASHBOARD_UNAVAILABLE');}).finally(()=>{if(!cancelled&&alive.current)setBusy(false);});
    return()=>{cancelled=true;generation.current++;};
  },[uid,connected,user?.emailVerified,loading,admin,refresh]);
  useEffect(()=>{onReady?.(!loading&&(!user||!user.emailVerified||Boolean(error)||!busy&&Boolean(data)));},[loading,user?.uid,user?.emailVerified,error,busy,Boolean(data),onReady]);
  const notify=useCallback((message:string)=>{if(!alive.current)return;setNotice(message);if(toastTimer.current)clearTimeout(toastTimer.current);toastTimer.current=setTimeout(()=>{if(alive.current)setNotice('');},6000);},[]);
  useEffect(()=>{setLogoutPrompt(null);},[uid]);
  useEffect(()=>{let finishing=false;const deleted=(event:Event)=>{const detail=(event as CustomEvent)?.detail;if(finishing||detail?.uid!==uid||!['deleted','cleanup_pending'].includes(detail.status))return;finishing=true;void logout().catch(()=>{/* Server has already confirmed deletion of this identity. */}).finally(()=>{clearAllCustomerRequestDrafts();clearDashboardUnsaved();setData(null);rememberAccountNotice(detail.status);onNavigate(publicHref('/',language));});};window.addEventListener('kraken-account-deleted',deleted);return()=>window.removeEventListener('kraken-account-deleted',deleted);},[uid,logout,onNavigate,language]);
  async function signOut(){await(connected?connected.signOut():logout());clearAllCustomerRequestDrafts();clearDashboardUnsaved();setData(null);setLogoutPrompt(null);rememberSignOut();onNavigate(publicHref('/',language));}
  function requestSignOut(){setLogoutPrompt({uid,dirty:hasDashboardUnsaved(uid)||hasCustomerRequestDraft(uid)});}
  const logoutDialog=logoutPrompt?.uid===uid?<ConfirmSignOut language={language} dirty={logoutPrompt.dirty} onCancel={()=>setLogoutPrompt(null)} onConfirm={signOut} onError={()=>{}} errorText={t('logoutError')}/>:null;
  // Keep a resolved guest's form mounted during sign-in. Unmounting it aborts
  // its Google operation and loses password failures before they can be shown.
  // Startup restoration and an existing identity still keep private data gated.
  if(loading&&(user||!resolved))return admin?<div className="kr-account"><main id="main" className="loading-screen" role="status"><Icon name="loading" className="spinner" size={36}/><h1>{t('loading')}</h1></main></div>:<DashboardSkeleton language={language}/>;
  if(!user)return <AccountAuthPage mode="login" returnTo={admin?'/admin':'/dashboard'} onNavigate={onNavigate}/>;
  if(!user.emailVerified||['EMAIL_NOT_VERIFIED','EMAIL_VERIFICATION_REQUIRED'].includes(error))return <div className="kr-account"><VerificationPanel onNavigate={onNavigate}/></div>;
  if(busy||!data&&!error)return admin?<div className="kr-account"><main id="main" className="loading-screen" role="status"><Icon name="loading" className="spinner" size={36}/><h1>{t('loading')}</h1></main></div>:<DashboardSkeleton language={language} preview={auth.currentUser?.uid===uid?preview:null}/>;
  const denied=admin&&(error==='FORBIDDEN'||data&&data.session.role!=='admin');
  if(error||!data||!connected||denied)return <><DashboardLoadError language={language} error={error} denied={denied} sessionPresent={Boolean(user)} onRetry={async()=>{try{await refresh();}catch(cause){if(alive.current&&auth.currentUser?.uid===uid)setError(cause instanceof GatewayError?cause.code:'DASHBOARD_UNAVAILABLE');}}} onAccess={()=>onNavigate(denied?'/dashboard':'/login')} onSignOut={requestSignOut}/>{logoutDialog}</>;
  const guide=!admin&&data.session.role==='customer'&&onboardingPersistence?<KrakenOnboarding showReplayButton={false} onReplayReturn={restoreReplayFocus} locale={accountLocale(language)} user={{uid,name:data.session.name}} readiness="ready" eligible={data.onboarding?.eligible===true} persistence={onboardingPersistence} steps={tourSteps} welcomeImage="/account-experience/kai-welcome-compact.webp" returnFocusRef={dashboardFocus} onPersistenceError={()=>{if(alive.current&&auth.currentUser?.uid===uid)notify(onboardingPreferenceNotice[accountLocale(language)]);}}/>:undefined;
  const invoiceSection=data.capabilities?.invoices===true?{label:invoiceAccountText(accountLocale(language),'invoices'),content:<div key={uid}><Suspense fallback={<p role="status">{t('loading')}</p>}><ConnectedInvoices data={data} gateway={connected} admin={admin} locale={accountLocale(language)} refreshDashboard={refresh}/></Suspense></div>}:undefined;
  const ownerMessagesEntry=personalOwnerMessagesEnabled(admin,data.session.role,connectedMessages);
  const tab=dashboardTab(search,admin,Boolean(invoiceSection),connectedMessages);
  const shell=<DashboardShell data={data} gateway={connected} tab={tab} admin={admin} connectedMessages={connectedMessages} ownerMessagesEntry={ownerMessagesEntry} onNavigate={onNavigate} onSignOut={async()=>requestSignOut()} refresh={refresh} notify={notify} guide={guide} contentRef={dashboardFocus} invoiceSection={invoiceSection}/>;
  // A staff member's personal area keeps its private projection and offers the
  // owner inbox explicitly. It never loads an invented conversation with itself.
  return <div className="kr-account" lang={language}>{ownerMessagesEntry?shell:<ConnectedChatTestBoundary data={data} admin={admin} search={search}>{shell}</ConnectedChatTestBoundary>}{logoutDialog}{!(admin&&tab==='messages'&&connectedMessages)&&new URLSearchParams(search).get('profile')==='pending'&&<p className="info-note">{t('profilePending')}</p>}{notice&&<div className="toast" role="status"><Icon name="check"/>{notice}<button className="icon-button" type="button" aria-label={t('close')} onClick={()=>setNotice('')}><Icon name="close"/></button></div>}</div>;
}
