import {useEffect,useId,useMemo,useRef,useState} from 'react';
import {ChevronLeft,ChevronRight,Download,Home,ImageOff,Trash2,X} from 'lucide-react';
import {chatLocale} from '../../../src/chat/copy';
import {directChatText,type DirectChatKey} from '../../../src/chat/direct-copy';
import {chatPhotoGridCount,resolveChatPhotoSource,safeChatPhotos,type ChatPhotoView} from '../../../src/chat/photo-presentation';
import './chat-photos.css';
export type {ChatPhotoView} from '../../../src/chat/photo-presentation';

export interface ChatPhotoUploadView {id:string;src?:string;alt?:string;progress:number;onCancel:()=>void}
export interface ChatPhotosProps {
 photos:readonly ChatPhotoView[];allThumbnails?:boolean;uploads?:readonly ChatPhotoUploadView[];language?:string;owner?:boolean;
 onSaveHome?:(photo:ChatPhotoView)=>boolean|void|Promise<boolean|void>;className?:string;
 onSourceError?:(id:string)=>void;
 onDeletePhoto?:(photo:ChatPhotoView)=>Promise<boolean>;
}
export interface PhotosGalleryProps {
 photos:readonly ChatPhotoView[];open:boolean;initialIndex?:number;onClose:()=>void;language?:string;owner?:boolean;
 onSaveHome?:(photo:ChatPhotoView)=>boolean|void|Promise<boolean|void>;restoreFocus?:()=>void;
 onSourceError?:(id:string)=>void;
 onDeletePhoto?:(photo:ChatPhotoView)=>Promise<boolean>;
}
const words={
 de:{photo:'Geteiltes Foto',open:'Foto öffnen',close:'Foto schliessen',previous:'Vorheriges Foto',next:'Nächstes Foto',download:'Herunterladen',save:'In Wohnung speichern',saving:'Wird gespeichert…',saveSuccess:'Foto in der Wohnung gespeichert.',saveError:'Das Foto konnte nicht gespeichert werden.',imageError:'Dieses Foto kann nicht angezeigt werden.',upload:'Foto wird hochgeladen',cancel:'Hochladen abbrechen'},
 en:{photo:'Shared photo',open:'Open photo',close:'Close photo',previous:'Previous photo',next:'Next photo',download:'Download',save:'Save to home',saving:'Saving…',saveSuccess:'Photo saved to the home.',saveError:'The photo could not be saved.',imageError:'This photo could not be displayed.',upload:'Uploading photo',cancel:'Cancel upload'},
 es:{photo:'Foto compartida',open:'Abrir foto',close:'Cerrar foto',previous:'Foto anterior',next:'Foto siguiente',download:'Descargar',save:'Guardar en la vivienda',saving:'Guardando…',saveSuccess:'Foto guardada en la vivienda.',saveError:'No se ha podido guardar la foto.',imageError:'No se ha podido mostrar esta foto.',upload:'Subiendo foto',cancel:'Cancelar subida'},
 pt:{photo:'Fotografia partilhada',open:'Abrir fotografia',close:'Fechar fotografia',previous:'Fotografia anterior',next:'Fotografia seguinte',download:'Descarregar',save:'Guardar na habitação',saving:'A guardar…',saveSuccess:'Fotografia guardada na habitação.',saveError:'Não foi possível guardar a fotografia.',imageError:'Não foi possível mostrar esta fotografia.',upload:'A carregar fotografia',cancel:'Cancelar carregamento'},
 it:{photo:'Foto condivisa',open:'Aprire foto',close:'Chiudere foto',previous:'Foto precedente',next:'Foto successiva',download:'Scaricare',save:'Salvare nella casa',saving:'Salvataggio…',saveSuccess:'Foto salvata nell’abitazione.',saveError:'Non è stato possibile salvare la foto.',imageError:'Non è stato possibile mostrare questa foto.',upload:'Caricamento foto',cancel:'Annullare caricamento'},
 fr:{photo:'Photo partagée',open:'Ouvrir la photo',close:'Fermer la photo',previous:'Photo précédente',next:'Photo suivante',download:'Télécharger',save:'Enregistrer dans le logement',saving:'Enregistrement…',saveSuccess:'Photo enregistrée dans le logement.',saveError:'La photo n’a pas pu être enregistrée.',imageError:'Cette photo n’a pas pu être affichée.',upload:'Envoi de la photo',cancel:'Annuler l’envoi'},
} as const;
const pageOrigin=()=>typeof window!=='undefined'?window.location.origin:'';

function PhotoImage({photo,thumbnail=false,language='de',onSourceError}:{photo:ChatPhotoView;thumbnail?:boolean;language?:string;key?:string;onSourceError?:(id:string)=>void}){
 const copy=words[chatLocale(language)],source=thumbnail?photo.thumbnail||photo.src:photo.src,[failed,setFailed]=useState(false);
 useEffect(()=>setFailed(false),[source]);
 return failed?<span className="kr-chat-photo-error" role="img" aria-label={copy.imageError}><ImageOff size={25} aria-hidden="true"/><span>{copy.imageError}</span></span>:<img src={source} alt={photo.alt||copy.photo} loading={thumbnail?'lazy':'eager'} decoding="async" referrerPolicy="no-referrer" onError={()=>{setFailed(true);onSourceError?.(photo.id);}}/>;
}

/** Controlled presentation only: no upload, storage, message or email request occurs. */
export function ChatPhotos({photos,allThumbnails=false,uploads=[],language='de',owner=false,onSaveHome,onSourceError,onDeletePhoto,className=''}:ChatPhotosProps){
 const origin=pageOrigin(),safe=useMemo(()=>safeChatPhotos(photos,origin),[photos,origin]),copy=words[chatLocale(language)];
 const [selected,setSelected]=useState<number|null>(null),opener=useRef<HTMLButtonElement>(null),grid=allThumbnails?{visible:safe.length,additional:0,single:safe.length===1}:chatPhotoGridCount(safe.length);
 if(!safe.length&&!uploads.length)return null;
 return <div className={'kr-chat-photos-wrap '+className}>
  <div className={'kr-chat-photos'+(grid.visible+uploads.length===1?' is-single':'')}>
   {safe.slice(0,grid.visible).map((photo,index)=><button key={photo.id} className="kr-chat-photo-tile" type="button" aria-label={`${copy.open}: ${photo.alt||copy.photo}`} aria-haspopup="dialog" onClick={event=>{opener.current=event.currentTarget;setSelected(index);}}><PhotoImage photo={photo} thumbnail language={language} onSourceError={onSourceError}/>{index===3&&grid.additional>0&&<span className="kr-chat-photo-more" aria-hidden="true">+{grid.additional}</span>}</button>)}
   {uploads.map(upload=>{
    const src=resolveChatPhotoSource(upload.src,origin),progress=Number.isFinite(upload.progress)?Math.min(100,Math.max(0,upload.progress)):null;
    return <div key={'upload:'+upload.id} className="kr-chat-photo-tile is-upload" role="group" aria-label={copy.upload}>{src&&<img src={src} alt={upload.alt||copy.photo} decoding="async" referrerPolicy="no-referrer"/>}<div className="kr-chat-upload-shade"><span className="kr-chat-photo-progress" role="progressbar" aria-label={copy.upload} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress??undefined}><svg viewBox="0 0 44 44" aria-hidden="true"><circle className="track" cx="22" cy="22" r="18"/><circle className="value" cx="22" cy="22" r="18" strokeDasharray={113.1} strokeDashoffset={progress===null?113.1:113.1*(1-progress/100)}/></svg>{progress!==null&&<span>{Math.round(progress)}%</span>}</span><button type="button" className="kr-chat-photo-action" aria-label={copy.cancel} title={copy.cancel} onClick={upload.onCancel}><X size={21} aria-hidden="true"/></button></div></div>;
   })}
  </div>
  <PhotosGallery photos={safe} open={selected!==null} initialIndex={selected??0} onClose={()=>setSelected(null)} language={language} owner={owner} onSaveHome={onSaveHome} onSourceError={onSourceError} onDeletePhoto={onDeletePhoto} restoreFocus={()=>opener.current?.focus()}/>
 </div>;
}

/** Real images only. The caller supplies authorized URLs and optional save behavior. */
export function PhotosGallery({photos,open,initialIndex=0,onClose,language='de',owner=false,onSaveHome,onSourceError,onDeletePhoto,restoreFocus}:PhotosGalleryProps){
 const origin=pageOrigin(),safe=useMemo(()=>safeChatPhotos(photos,origin),[photos,origin]),copy=words[chatLocale(language)];
 const [index,setIndex]=useState(0),[saving,setSaving]=useState(false),[saved,setSaved]=useState(false),[error,setError]=useState('');
 const [deletePhoto,setDeletePhoto]=useState<ChatPhotoView|null>(null),[deleting,setDeleting]=useState(false),[deleteError,setDeleteError]=useState('');
 const deleteDialog=useRef<HTMLDialogElement>(null),keepButton=useRef<HTMLButtonElement>(null),mounted=useRef(true),deleteDescription=useId();
 const d=(key:DirectChatKey)=>directChatText(language,key);
 const dialog=useRef<HTMLDialogElement>(null),closeButton=useRef<HTMLButtonElement>(null),restore=useRef(restoreFocus),gesture=useRef<{x:number;y:number}|null>(null);
 restore.current=restoreFocus;
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 useEffect(()=>{const element=deleteDialog.current;if(!element||!deletePhoto)return;const previous=document.activeElement as HTMLElement|null;element.showModal();keepButton.current?.focus();return()=>{if(element.open)element.close();if(previous?.isConnected)previous.focus();};},[deletePhoto]);
 const validOpen=open&&safe.length>0,current=Math.min(Math.max(0,index),safe.length-1),photo=safe[current];
 useEffect(()=>{if(open){setIndex(Number.isSafeInteger(initialIndex)?Math.max(0,Math.min(initialIndex,safe.length-1)):0);setError('');setSaved(false);}},[open,initialIndex,safe.length]);
 useEffect(()=>{
  const element=dialog.current;if(!element||!validOpen)return;
  const previous=document.activeElement as HTMLElement|null;
  if(!element.open)element.showModal();closeButton.current?.focus();
  return()=>{if(element.open)element.close();if(restore.current)restore.current();else if(previous?.isConnected)previous.focus();};
 },[validOpen]);
 function move(direction:number){if(safe.length>1){setIndex(value=>(value+direction+safe.length)%safe.length);setError('');setSaved(false);}}
 async function save(){if(!owner||!onSaveHome||!photo||saving)return;setSaving(true);setSaved(false);setError('');try{if(await onSaveHome(photo)!==false)setSaved(true);}catch{setError(copy.saveError);}finally{setSaving(false);}}
 function cancelDelete(){if(!deleting){setDeletePhoto(null);setDeleteError('');}}
 async function confirmDelete(){if(!deletePhoto||!onDeletePhoto||deleting)return;setDeleting(true);setDeleteError('');try{if(await onDeletePhoto(deletePhoto)!==true)throw Error('DELETE_NOT_CONFIRMED');if(mounted.current){setDeletePhoto(null);onClose();}}catch{if(mounted.current)setDeleteError(d('photoDeleteFailed'));}finally{if(mounted.current)setDeleting(false);}}
 if(!safe.length)return null;
 return <dialog ref={dialog} className="kr-chat-photo-gallery" aria-label={copy.photo} onCancel={event=>{event.preventDefault();event.stopPropagation();onClose();}} onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();onClose();}if(event.key==='ArrowLeft'){event.preventDefault();move(-1);}if(event.key==='ArrowRight'){event.preventDefault();move(1);}}}>
  <header><span aria-live="polite">{current+1} / {safe.length}</span><button ref={closeButton} type="button" className="kr-chat-photo-action" aria-label={copy.close} title={copy.close} onClick={onClose}><X size={23} aria-hidden="true"/></button></header>
  <div className="kr-chat-photo-stage" onPointerDown={event=>{if(event.pointerType==='touch'&&event.isPrimary)gesture.current={x:event.clientX,y:event.clientY};}} onPointerCancel={()=>{gesture.current=null;}} onPointerUp={event=>{const start=gesture.current;gesture.current=null;if(start&&Math.abs(event.clientX-start.x)>40&&Math.abs(event.clientY-start.y)<60)move(event.clientX>start.x?-1:1);}}>
   {photo&&<PhotoImage key={photo.id} photo={photo} language={language} onSourceError={onSourceError}/>}
   {safe.length>1&&<><button type="button" className="kr-chat-photo-action gallery-previous" aria-label={copy.previous} title={copy.previous} onClick={()=>move(-1)}><ChevronLeft size={28} aria-hidden="true"/></button><button type="button" className="kr-chat-photo-action gallery-next" aria-label={copy.next} title={copy.next} onClick={()=>move(1)}><ChevronRight size={28} aria-hidden="true"/></button></>}
  </div>
  {(owner||onDeletePhoto)&&photo&&<footer>{owner&&<a className="kr-chat-photo-action with-label" href={photo.src} download><Download size={18} aria-hidden="true"/><span>{copy.download}</span></a>}{owner&&onSaveHome&&<button type="button" className="kr-chat-photo-action with-label" disabled={saving} onClick={()=>void save()}><Home size={18} aria-hidden="true"/><span>{saving?copy.saving:copy.save}</span></button>}{onDeletePhoto&&<button type="button" className="kr-chat-photo-action with-label kr-chat-delete-photo" disabled={saving||deleting} onClick={()=>{setDeletePhoto(photo);setDeleteError('');setSaved(false);}}><Trash2 size={18} aria-hidden="true"/><span>{d('photoDelete')}</span></button>}{saved&&<p role="status">{copy.saveSuccess}</p>}{error&&<p role="alert">{error}</p>}</footer>}
  {deletePhoto&&<dialog ref={deleteDialog} role="alertdialog" className="kr-chat-home-picker kr-chat-delete-confirm" aria-label={d('photoDelete')} aria-describedby={deleteDescription} onCancel={event=>{event.preventDefault();event.stopPropagation();cancelDelete();}} onKeyDown={event=>{event.stopPropagation();if(event.key==='Escape'){event.preventDefault();cancelDelete();}}}><form onSubmit={event=>{event.preventDefault();void confirmDelete();}}><h2>{d('photoDelete')}</h2><p id={deleteDescription}>{d('photoDeleteConfirm')}</p>{deleteError&&<p role="alert">{deleteError}</p>}<div><button ref={keepButton} type="button" disabled={deleting} onClick={cancelDelete}>{d('photoKeep')}</button><button type="submit" disabled={deleting}>{deleting?d('photoDeleting'):d('photoDelete')}</button></div></form></dialog>}
 </dialog>;
}
