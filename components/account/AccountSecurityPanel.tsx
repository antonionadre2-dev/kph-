import { useState } from 'react';
import { useAuth } from '../Auth';
import { useTranslation } from '../../i18n';
import { securityError, securityText } from './account-security.copy';
import { TotpChallenge } from './AccountTotp';
import './account-security.css';

export default function AccountSecurityPanel({onSignedOut,onExport,onDelete}:{onSignedOut?():void;onExport?():Promise<void>;onDelete?(email:string):Promise<void>}){
 const auth=useAuth(),{language}=useTranslation(),[password,setPassword]=useState(''),[fresh,setFresh]=useState(''),[confirm,setConfirm]=useState(''),[deleting,setDeleting]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const t=(key:Parameters<typeof securityText>[1])=>securityText(language,key);
 async function act(kind:'password'|'logout'|'export'|'delete'){
  if(busy)return;
  if(kind==='delete'&&!deleting){setDeleting(true);return;}
  if(kind==='delete'&&confirm.trim().toLowerCase()!==auth.user?.email.trim().toLowerCase())return;
  setBusy(true);setError('');
  try{await auth.reauthenticate(password,language);if(kind==='password'){await auth.changePassword(password,fresh);onSignedOut?.();}else if(kind==='logout'){await auth.logoutAll();onSignedOut?.();}else if(kind==='export')await onExport?.();else{await onDelete?.(confirm.trim());await auth.logout();onSignedOut?.();}setPassword('');setFresh('');}
  catch(cause){setError(securityError(language,cause));}finally{setBusy(false);}
 }
 return <section className="card account-security" aria-labelledby="account-security-title"><h2 id="account-security-title">{t('security')}</h2><p>{t('reauth')}</p>{auth.pendingTotp&&<TotpChallenge/>}<fieldset disabled={busy} className="stack">{auth.user?.passwordProvider&&<label className="field"><span>{t('currentPassword')}</span><input type="password" autoComplete="current-password" value={password} maxLength={4096} onChange={event=>setPassword(event.target.value)}/></label>}{auth.user?.passwordProvider&&<form className="stack" onSubmit={event=>{event.preventDefault();void act('password');}}><label className="field"><span>{t('newPassword')}</span><input type="password" autoComplete="new-password" minLength={8} maxLength={4096} required value={fresh} onChange={event=>setFresh(event.target.value)}/><small>{t('minimum')}</small></label><button className="button secondary" type="submit">{t('changePassword')}</button></form>}<div className="account-security-actions"><button className="button secondary" type="button" onClick={()=>void act('logout')}>{t('logoutAll')}</button>{onExport&&<button className="button secondary" type="button" onClick={()=>void act('export')}>{t('export')}</button>}{onDelete&&!deleting&&<button className="button secondary danger" type="button" onClick={()=>void act('delete')}>{t('delete')}</button>}</div>{onDelete&&deleting&&<form className="stack" onSubmit={event=>{event.preventDefault();void act('delete');}}><p>{t('deleteConfirm')}</p><label className="field"><span>{t('confirmEmail')}</span><input type="email" value={confirm} autoComplete="off" required onChange={event=>setConfirm(event.target.value)}/></label><button className="button danger" disabled={confirm.trim().toLowerCase()!==auth.user?.email.trim().toLowerCase()}>{t('delete')}</button><button className="button secondary" type="button" onClick={()=>{setDeleting(false);setConfirm('');}}>{t('cancel')}</button></form>}</fieldset>{busy&&<p role="status">{t('working')}</p>}{error&&<p role="alert" className="error-text">{error}</p>}</section>;
}
