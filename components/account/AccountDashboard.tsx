import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../Auth';
import { auth, accountFirebaseTestMode } from '../firebase';
import { useTranslation } from '../../i18n';
import { LOCALE_LOCATION_EVENT } from '../../src/locale';
import { createConnectedDashboardGateway } from '../../src/dashboard/connected';
import { GatewayError } from '../../src/dashboard/domain';
import type { DashboardData } from '../../src/dashboard/types';
import { accountText } from './copy';
import DashboardShell, { dashboardTab } from './DashboardShell';
import AccountAuthPage, { VerificationPanel } from './AccountAuthPage';
import { Icon } from './ui';
import { publicHref } from '../../src/routing/site-paths';
import './dashboard.css';

export default function AccountDashboard({admin=false,onNavigate}:{admin?:boolean;onNavigate:(path:string)=>void}){
  const {user,loading,logout,pendingTotp}=useAuth(),{language}=useTranslation();
  const t=(key:Parameters<typeof accountText>[1])=>accountText(language,key);
  const uid=user?.uid||'',generation=useRef(0),alive=useRef(true);
  const [data,setData]=useState<DashboardData|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState('');
  const [search,setSearch]=useState(()=>window.location.search),[notice,setNotice]=useState('');
  const toastTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const languageRef=useRef(language);languageRef.current=language;
  const gateway=useMemo(()=>uid?createConnectedDashboardGateway({uid,currentIdentity:()=>auth.currentUser,signOut:logout,origin:window.location.origin,allowLoopbackHttp:['localhost','127.0.0.1','[::1]'].includes(window.location.hostname),allowTestMode:accountFirebaseTestMode,getLanguage:()=>languageRef.current}):null,[uid,logout]);
  // logout in AuthContext is not referentially stable; preserve the gateway's mutation keys per identity.
  const gatewayRef=useRef<{uid:string;value:typeof gateway}>({uid:'',value:null});
  if(gatewayRef.current.uid!==uid)gatewayRef.current={uid,value:gateway};
  const connected=gatewayRef.current.value;
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;generation.current++;if(toastTimer.current)clearTimeout(toastTimer.current);};},[]);
  useEffect(()=>{const sync=()=>setSearch(window.location.search);window.addEventListener('popstate',sync);window.addEventListener(LOCALE_LOCATION_EVENT,sync);return()=>{window.removeEventListener('popstate',sync);window.removeEventListener(LOCALE_LOCATION_EVENT,sync);};},[]);
  useEffect(()=>{if(!loading&&(!user||['SESSION_REQUIRED','SESSION_EXPIRED','REAUTH_REQUIRED'].includes(error))&&!pendingTotp&&!admin){const next=new URLSearchParams(search).get('request')==='1'?'?next=property-request':'';onNavigate(publicHref('/login'+next,language));}},[loading,user,error,pendingTotp,admin,onNavigate,language,search]);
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
  if(pendingTotp)return <AccountAuthPage mode="login" returnTo={admin?'/admin':'/dashboard'} onNavigate={onNavigate}/>;
  if(loading)return <div className="kr-account"><main id="main" className="loading-screen" role="status"><Icon name="loading" className="spinner" size={36}/><h1>{t('loading')}</h1></main></div>;
  if(!user)return <AccountAuthPage mode="login" returnTo={admin?'/admin':'/dashboard'} onNavigate={onNavigate}/>;
  if(!user.emailVerified||['EMAIL_NOT_VERIFIED','EMAIL_VERIFICATION_REQUIRED'].includes(error))return <div className="kr-account"><VerificationPanel onNavigate={onNavigate}/></div>;
  if(error==='TOTP_REQUIRED')return <AccountAuthPage mode="login" returnTo="/admin" requireTotp onNavigate={onNavigate}/>;
  if(['SESSION_REQUIRED','SESSION_EXPIRED','REAUTH_REQUIRED'].includes(error))return <AccountAuthPage mode="login" returnTo={admin?'/admin':'/dashboard'} onNavigate={onNavigate}/>;
  if(busy||!data&&!error)return <div className="kr-account"><main id="main" className="loading-screen" role="status"><Icon name="loading" className="spinner" size={36}/><h1>{t('loading')}</h1></main></div>;
  const denied=admin&&(error==='FORBIDDEN'||data&&data.session.role!=='admin');
  if(error||!data||!connected||denied)return <div className="kr-account"><main id="main" className="loading-screen"><Icon name={denied?'shield':'warning'} size={36}/><h1>{t(denied?'restricted':'loadError')}</h1>{denied&&<p>{t('forbidden')}</p>}<div className="auth-error-actions"><button className="button" type="button" onClick={()=>{setBusy(true);void refresh().catch(cause=>setError(cause instanceof GatewayError?cause.code:'DASHBOARD_UNAVAILABLE')).finally(()=>setBusy(false));}}>{t('retry')}</button><button className="button secondary" type="button" onClick={()=>onNavigate(denied?'/dashboard':'/login')}>{t(denied?'space':'access')}</button><button className="button secondary" type="button" onClick={()=>void signOut()}>{t('logout')}</button></div></main></div>;
  return <div className="kr-account" lang={language}><DashboardShell data={data} gateway={connected} tab={dashboardTab(search,admin)} admin={admin} onNavigate={onNavigate} onSignOut={signOut} refresh={refresh} notify={notify}/>{new URLSearchParams(search).get('profile')==='pending'&&<p className="info-note">{t('profilePending')}</p>}{notice&&<div className="toast" role="status"><Icon name="check"/>{notice}<button className="icon-button" type="button" aria-label={t('close')} onClick={()=>setNotice('')}><Icon name="close"/></button></div>}</div>;
}
