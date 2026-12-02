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
  return <dialog ref={ref} className={`modal customer-modal ${wide?'modal-wide':''}`} aria-labelledby={titleId} onCancel={event=>{event.preventDefault();close.current();}}>
    <header className="customer-modal-heading"><h2 id={titleId}>{title}</h2><button className="icon-button" type="button" onClick={onClose} aria-label={accountText(language,'close')}><Icon name="close"/></button></header>
    <div className="customer-modal-content">{children}</div>
  </dialog>;
}
