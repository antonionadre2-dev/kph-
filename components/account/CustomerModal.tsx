import {useEffect,useId,useRef,type ReactNode} from 'react';
import {useTranslation} from '../../i18n';
import {accountText} from './copy';
import {Icon} from './ui';
import './customer-updates.css';

/** Native dialog supplies focus containment and Escape; only customer routes use this shell. */
export default function CustomerModal({title,onClose,children,wide=false}:{title:string;onClose():void;children:ReactNode;wide?:boolean}) {
  const {language}=useTranslation(),titleId=useId(),ref=useRef<HTMLDialogElement>(null),close=useRef(onClose);
  // Capture before child autoFocus runs so closing always restores the initiating control.
  const opener=useRef<HTMLElement|null>(typeof document==='undefined'?null:document.activeElement as HTMLElement|null);
  close.current=onClose;
  useEffect(()=>{
    const dialog=ref.current;
    if(dialog&&!dialog.open)dialog.showModal();
    return()=>{dialog?.close();if(opener.current?.isConnected)opener.current.focus({preventScroll:true});};
  },[]);
  return <dialog ref={ref} role="dialog" aria-modal="true" className={`modal customer-modal ${wide?'modal-wide':''}`} aria-labelledby={titleId} onCancel={event=>{event.preventDefault();close.current();}} onKeyDown={event=>{
      if(event.key!=='Tab'||!ref.current)return;
      const dialog=ref.current,target=event.target as HTMLElement;
      // A nested photo viewer or discard confirmation owns its own keyboard.
      if(target.closest('dialog')!==dialog)return;
      const controls=[...dialog.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')].filter(node=>node.closest('dialog')===dialog&&!node.matches(':disabled')&&node.getClientRects().length>0&&getComputedStyle(node).visibility!=='hidden'&&!node.closest('[inert]'));
      const first=controls[0],last=controls.at(-1);if(!first)return;
      if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
      else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
    }}>
    <header className="customer-modal-heading"><h2 id={titleId}>{title}</h2><button className="icon-button" type="button" onClick={onClose} aria-label={accountText(language,'close')}><Icon name="close"/></button></header>
    <div className="customer-modal-content">{children}</div>
  </dialog>;
}
