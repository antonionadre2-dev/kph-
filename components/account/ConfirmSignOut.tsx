import {useEffect,useId,useRef,useState} from 'react';
import {signOutCopy} from './sign-out-copy';
import {Icon} from './ui';
import './sign-out.css';
export default function ConfirmSignOut({language,dirty,onCancel,onConfirm,onError,errorText}:{language:string;dirty:boolean;onCancel:()=>void;onConfirm:()=>Promise<void>;onError:()=>void;errorText:string}){
 const d=signOutCopy(language),ref=useRef<HTMLDialogElement>(null),cancel=useRef<HTMLButtonElement>(null),title=useId(),body=useId(),warning=useId(),lock=useRef(false),[busy,setBusy]=useState(false),[failed,setFailed]=useState(false);
 useEffect(()=>{const previous=document.activeElement as HTMLElement|null;ref.current?.showModal();cancel.current?.focus();return()=>{ref.current?.close();if(previous?.isConnected)previous.focus();};},[]);
 async function confirm(){if(lock.current)return;lock.current=true;setBusy(true);setFailed(false);try{await onConfirm();}catch{setFailed(true);onError();lock.current=false;setBusy(false);}}
 function close(){if(!lock.current)onCancel();}
 return <dialog ref={ref} className="modal account-signout-dialog" role="alertdialog" aria-modal="true" aria-labelledby={title} aria-describedby={body+(dirty?' '+warning:'')} onCancel={event=>{event.preventDefault();close();}} onClose={close} onKeyDown={event=>{
  if(event.key!=='Tab')return;
  const dialog=event.currentTarget as HTMLDialogElement;
  const items=Array.from(dialog.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')).filter(node=>node.getClientRects().length>0),first=items[0],last=items.at(-1);
  if(!first||!last){event.preventDefault();return;}
  if(event.shiftKey?document.activeElement===first:document.activeElement===last){event.preventDefault();(event.shiftKey?last:first).focus();}
 }}>
  <h2 id={title}>{d.title}</h2><p id={body}>{d.body}</p>{dirty&&<p id={warning} className="error-text"><Icon name="warning"/>{d.dirty}</p>}{failed&&<p className="error-text" role="alert">{errorText}</p>}<div className="customer-dialog-actions"><button ref={cancel} type="button" className="button secondary" disabled={busy} onClick={close}>{d.cancel}</button><button type="button" className="button" disabled={busy} onClick={()=>void confirm()}>{busy&&<Icon name="loading" className="spinner"/>}{busy?d.busy:d.confirm}</button></div>
 </dialog>;
}
