import React,{lazy,Suspense,useCallback,useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import type {DashboardData,Locale} from '../../../src/dashboard/types';
import type {ChatClient,ChatConversation,ChatMessage,ChatPhotoReference,ChatSettings,ChatState} from '../../../src/chat/types';
import type {MediaLimits} from './useChatPhotoUploads';
import {ChatClientError} from '../../../src/chat/client';
import {mergeChatConversations as mergeConversations,mergeChatMessages as mergeMessages} from '../../../src/chat/state';
import {chatCachePrefix,CHAT_CACHE_PREFIX,CHAT_PRODUCTION_CACHE_PREFIX,parseChatCache} from '../../../src/chat/cache';
import {chatText,chatLocale} from '../../../src/chat/copy';
import {useTranslation} from '../../../i18n';
import {businessHoursLabel,BUSINESS_HOURS,isBusinessOpen} from '../../../src/config/business-hours.mjs';
import {MessageCircle,Send,X,Check,CheckCheck,ChevronLeft,LoaderCircle,WifiOff,RefreshCw,Trash2,Home,Mail} from 'lucide-react';
import './chat.css';
import {ChatContext,ChatUnreadBadge,useKrakenChat,type ChatContextValue,type PendingChatMessage} from './ChatContext';
export {ChatEntry,ChatUnreadBadge,useKrakenChat} from './ChatContext';

// The unread subscription stays active while the conversation UI downloads on demand.
const ChatThread=lazy(()=>import('./ChatThread').then(module=>({default:module.ChatThread})));

const safeCache=(uid:string,admin:boolean,isTest:boolean)=>{try{return parseChatCache(localStorage.getItem(chatCachePrefix(isTest)+uid),uid,admin,Date.now(),isTest);}catch{return null;}};
const clientScopes=new WeakMap<ChatClient,number>();let nextClientScope=0;
type ProviderProps={data:DashboardData;client:ChatClient;admin?:boolean;enabled?:boolean;children:ReactNode};

/** A validated boundary injects a client bound to this identity and environment. */
export function ChatProvider(props:ProviderProps){
  let scope=clientScopes.get(props.client);if(scope===undefined){scope=++nextClientScope;clientScopes.set(props.client,scope);}
  const admin=props.admin??props.data.session.role==='admin';
  // The key resets every private state and closure before a different identity can render.
  return <ChatSession key={`${props.data.session.uid}:${admin}:${scope}`} {...props} admin={admin}/>;
}

function ChatSession({data,client,admin,children,enabled=true}:ProviderProps&{key?:string;admin:boolean}){
  const uid=data.session.uid,isTest=client.isTest!==false,cachePrefix=chatCachePrefix(isTest),{language}=useTranslation(),initial=useMemo(()=>safeCache(uid,admin,isTest),[uid,admin,isTest]);
  const [conversations,setConversations]=useState<ChatConversation[]>(initial?.conversations||[]),[messages,setMessages]=useState<ChatMessage[]>(initial?.messages||[]);
  const [selected,setSelected]=useState<string|null>(admin?null:uid),[messagesFor,setMessagesFor]=useState<string|null>(admin?null:uid),[bookingId,setBooking]=useState(''),[opened,setOpened]=useState(false);
  const [settings,setSettings]=useState<ChatSettings>({responseTime:'',quickReplies:[]}),[preferences,setPreferences]=useState({emailNotifications:true});
  const [mediaLimits,setMediaLimits]=useState<MediaLimits>({enabled:false,maxBytes:10*1024*1024,maxFiles:8,monthlyLimit:50});
  const [ready,setReady]=useState(false),[error,setError]=useState(''),[online,setOnline]=useState(()=>navigator.onLine),[pending,setPending]=useState<PendingChatMessage[]>([]),[hasMore,setHasMore]=useState(false),[nextBefore,setNextBefore]=useState<number|null>(null),[trusted,setTrusted]=useState(Boolean(initial));
  const mounted=useRef(true),selection=useRef(selected),messagesConversation=useRef(messagesFor),sending=useRef(new Set<string>()),readAttempts=useRef(new Map<string,number>()),requestVersion=useRef(0);
  selection.current=selected;
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;requestVersion.current++;try{localStorage.removeItem(cachePrefix+uid);}catch{}};},[uid]);
  useEffect(()=>{try{for(let index=localStorage.length-1;index>=0;index--){const key=localStorage.key(index);if((key?.startsWith(CHAT_CACHE_PREFIX)||key?.startsWith(CHAT_PRODUCTION_CACHE_PREFIX))&&key!==cachePrefix+uid)localStorage.removeItem(key);}}catch{}},[uid]);
  useEffect(()=>{const update=()=>setOnline(navigator.onLine);window.addEventListener('online',update);window.addEventListener('offline',update);return()=>{window.removeEventListener('online',update);window.removeEventListener('offline',update);};},[]);
  useEffect(()=>{if(!enabled)return;document.body.classList.add('kraken-live-chat-active');return()=>document.body.classList.remove('kraken-live-chat-active');},[enabled]);
  useEffect(()=>{if(!enabled)return;let active=true;setMediaLimits({enabled:false,maxBytes:10*1024*1024,maxFiles:8,monthlyLimit:50});if(client.media)void client.media.config().then(value=>{if(active)setMediaLimits(value);}).catch(()=>{});return()=>{active=false;};},[client,enabled]);
  useEffect(()=>{if(!enabled)return;try{if(trusted)localStorage.setItem(cachePrefix+uid,JSON.stringify({uid,admin,createdAt:Date.now(),conversations,messages:messages.slice(-50)}));else localStorage.removeItem(cachePrefix+uid);}catch{}},[uid,admin,trusted,conversations,messages,enabled]);
  const accept=useCallback((state:ChatState,conversationId:string|null)=>{
    setConversations(previous=>mergeConversations(previous,state.conversations));setSettings(state.settings);setPreferences(state.preferences);setHasMore(state.hasMore);setNextBefore(state.nextBefore);
    setMessages(previous=>{const same=messagesConversation.current===conversationId;messagesConversation.current=conversationId;return same?mergeMessages(previous,state.messages):state.messages;});setMessagesFor(conversationId);setReady(true);setError('');
  },[]);
  const refresh=useCallback(async()=>{const ticket=++requestVersion.current,target=selection.current;try{const state=await client.load(target||undefined);if(mounted.current&&ticket===requestVersion.current)accept(state,target);}catch(cause){if(mounted.current&&ticket===requestVersion.current){setError(cause instanceof ChatClientError?cause.code:'CHAT_UNAVAILABLE');setReady(true);}throw cause;}},[client,accept]);
  useEffect(()=>{if(!enabled)return;setReady(false);setError('');void refresh().catch(()=>{});return()=>{requestVersion.current++;};},[selected,refresh,enabled]);
  useEffect(()=>{
    if(!enabled||!admin)return;
    return client.subscribe(null,value=>{if(mounted.current&&value.conversations)setConversations(previous=>mergeConversations(previous,value.conversations!));},()=>setError('CHAT_UNAVAILABLE'));
  },[client,admin,enabled]);
  useEffect(()=>{
    if(!enabled||!selected)return;
    return client.subscribe(selected,value=>{
      if(!mounted.current||selection.current!==selected)return;
      if(value.conversations)setConversations(previous=>mergeConversations(previous,value.conversations!));
      if(value.messages){setMessages(previous=>{const same=messagesConversation.current===selected;messagesConversation.current=selected;return same?mergeMessages(previous,value.messages!):value.messages!;});setMessagesFor(selected);setReady(true);setError('');}
    },()=>{if(mounted.current&&selection.current===selected)setError('CHAT_UNAVAILABLE');});
  },[client,selected,enabled]);
  const open=(conversationId=uid,booking='')=>{setSelected(conversationId);setBooking(booking);setOpened(true);};
  const dispatch=async(item:PendingChatMessage)=>{
    if(sending.current.has(item.id))return false;sending.current.add(item.id);
    setPending(previous=>previous.map(row=>row.id===item.id?{...row,status:'sending'}:row));
    try{
      if(!navigator.onLine)throw new ChatClientError('NETWORK_ERROR');
      const result=await client.send({conversationId:item.conversationId,text:item.text,...(item.bookingId?{bookingId:item.bookingId}:{}),locale:chatLocale(item.locale),...(item.replyToMessageId?{replyToMessageId:item.replyToMessageId}:{}),...(item.photos?.length?{photoIds:item.photos.map(photo=>photo.id)}:{})},item.id);
      if(mounted.current){setPending(previous=>previous.filter(row=>row.id!==item.id));if(selection.current===item.conversationId){setMessages(previous=>{const same=messagesConversation.current===item.conversationId;messagesConversation.current=item.conversationId;return mergeMessages(same?previous:[],[result]);});setMessagesFor(item.conversationId);}setError('');}
      return true;
    }catch(cause){if(mounted.current){setPending(previous=>previous.map(row=>row.id===item.id?{...row,status:'failed'}:row));setError(cause instanceof ChatClientError?cause.code:'CHAT_UNAVAILABLE');}return false;}finally{sending.current.delete(item.id);}
  };
  const send=async(text:string,booking?:string,replyToMessageId?:string,photos:ChatPhotoReference[]=[])=>{
    const value=text.trim();if(!selected||(!value&&!photos.length)||value.length>2000||photos.length>8||photos.length&&!mediaLimits.enabled)return false;
    const item:PendingChatMessage={id:crypto.randomUUID(),conversationId:selected,text:value,...(booking?{bookingId:booking}:{}),locale:chatLocale(language),status:'sending',createdAt:new Date().toISOString(),...(replyToMessageId?{replyToMessageId}:{}),...(photos.length?{photos}:{})};setPending(previous=>[...previous,item]);
    await dispatch(item);return true;
  };
  const read=(sequence:number)=>{
    if(!selected||!online||!Number.isSafeInteger(sequence)||sequence<1||(readAttempts.current.get(selected)||0)>=sequence)return;
    const conversation=conversations.find(row=>row.id===selected),cursor=admin?conversation?.adminReadSequence:conversation?.customerReadSequence;
    if((cursor||0)>=sequence)return;const id=selected;readAttempts.current.set(id,sequence);
    void client.read(id,sequence).then(result=>{if(mounted.current)setConversations(previous=>mergeConversations(previous,[result]));}).catch(()=>readAttempts.current.delete(id));
  };
  const earlier=async()=>{if(!selected||!nextBefore)return;const target=selected,ticket=requestVersion.current;try{const state=await client.load(target,nextBefore);if(mounted.current&&selection.current===target&&requestVersion.current===ticket){setMessages(previous=>mergeMessages(state.messages,previous));setHasMore(state.hasMore);setNextBefore(state.nextBefore);}}catch{if(mounted.current&&selection.current===target&&requestVersion.current===ticket)setError('OLDER_MESSAGES_UNAVAILABLE');}};
  const saveSettings=async(input:ChatSettings)=>{const value=await client.settings(input);if(mounted.current)setSettings(value);};
  const savePreferences=async(enabled:boolean)=>{const value=await client.preferences(enabled);if(mounted.current)setPreferences(value);};
  const unread=conversations.reduce((sum,row)=>sum+(admin?row.unreadAdmin:row.ownerUid===uid?row.unreadCustomer:0),0);
  const value:ChatContextValue={data,client,admin,conversations,messages:messagesFor===selected?messages:[],selected,bookingId,settings,preferences,mediaLimits,ready,error,online,opened,pending:pending.filter(row=>row.conversationId===selected),hasMore,trusted,unread,open,close:()=>setOpened(false),send,retry:id=>{const item=pending.find(row=>row.id===id);if(item)void dispatch(item);},discard:id=>setPending(previous=>previous.filter(row=>row.id!==id||row.status==='sending')),read,earlier,refresh,setBooking,saveSettings,savePreferences,setTrusted};
  return <ChatContext.Provider value={enabled?value:null}>{children}{enabled&&!admin&&<CustomerChat/>}</ChatContext.Provider>;
}

function CustomerChat(){
  const chat=useKrakenChat()!,{language}=useTranslation(),launcher=useRef<HTMLButtonElement>(null);
  const restoreChatFocus=()=>{const target=launcher.current?.getClientRects().length?launcher.current:document.querySelector<HTMLElement>('.customer-bottom-nav [data-kraken-tour="nav-chat"]:not(:disabled)');target?.focus({preventScroll:true});};
  return <><button ref={launcher} type="button" className="kr-chat-launcher" aria-haspopup="dialog" aria-controls="kraken-customer-chat" aria-label={chatText(language,'title')} onClick={()=>chat.open()}><MessageCircle size={25}/><span>{chatText(language,'title')}</span><ChatUnreadBadge/></button>{chat.opened&&<ChatDialog id="kraken-customer-chat" onClose={chat.close} restoreFocus={restoreChatFocus}><Suspense fallback={<section className="kr-chat-thread" aria-busy="true"><header className="kr-chat-header"><div className="kr-chat-header-copy"><h2 id="kr-chat-title">{chatText(language,'title')}</h2></div><div className="kr-chat-header-actions"><button className="kr-chat-icon" type="button" aria-label={chatText(language,'close')} onClick={chat.close}><X size={21}/></button></div></header><p role="status">{chatText(language,'loading')}</p></section>}><ChatThread key={chat.selected||''} onClose={chat.close}/></Suspense></ChatDialog>}</>;
}

function ChatDialog({id,onClose,restoreFocus,children}:{id:string;onClose:()=>void;restoreFocus?:()=>void;children:ReactNode}){
  const dialog=useRef<HTMLDialogElement>(null),closeRef=useRef(onClose);closeRef.current=onClose;
  useEffect(()=>{const element=dialog.current;if(!element)return;const previous=document.activeElement as HTMLElement|null;if(!element.open)element.showModal();return()=>{element.close();if(previous?.isConnected&&previous!==document.body&&previous.getClientRects().length)previous.focus({preventScroll:true});else restoreFocus?.();};},[]);
  useEffect(()=>{const element=dialog.current;if(!element)return;const previousScroll=window.scrollY,previousLocation=window.location.href;document.body.classList.add('kraken-chat-dialog-open');const viewport=window.visualViewport,touch=window.matchMedia('(pointer:coarse)'),resize=()=>{const height=Math.round(viewport?.height||innerHeight),top=Math.round(viewport?.offsetTop||0);element.style.setProperty('--kr-chat-viewport-height',`${height}px`);element.style.setProperty('--kr-chat-viewport-top',`${top}px`);element.dataset.viewportConstrained=String(touch.matches&&(top>0||height<innerHeight-100));};resize();viewport?.addEventListener('resize',resize);viewport?.addEventListener('scroll',resize);window.addEventListener('resize',resize);window.addEventListener('orientationchange',resize);touch.addEventListener('change',resize);return()=>{viewport?.removeEventListener('resize',resize);viewport?.removeEventListener('scroll',resize);window.removeEventListener('resize',resize);window.removeEventListener('orientationchange',resize);touch.removeEventListener('change',resize);document.body.classList.remove('kraken-chat-dialog-open');if(window.location.href===previousLocation)requestAnimationFrame(()=>window.scrollTo({top:previousScroll,behavior:'instant'}));};},[]);
  return <dialog ref={dialog} id={id} className="kr-chat-dialog" aria-labelledby="kr-chat-title" onCancel={event=>{event.preventDefault();closeRef.current();}} onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeRef.current();}}}>{children}</dialog>;
}

export function ChatPreferences(){
  const chat=useKrakenChat(),{language}=useTranslation(),[busy,setBusy]=useState(false),[error,setError]=useState('');if(!chat||chat.admin)return null;
  return <section className="card kr-chat-preferences"><h2><MessageCircle size={22}/>{chatText(language,'title')}</h2><label><input type="checkbox" checked={chat.preferences.emailNotifications} disabled={busy||!chat.ready} onChange={event=>{setBusy(true);setError('');void chat.savePreferences(event.target.checked).catch(()=>setError(chatText(language,'unavailable'))).finally(()=>setBusy(false));}}/>{chatText(language,'notifications')}</label><p>{chatText(language,'notificationHelp')}</p><label><input type="checkbox" checked={chat.trusted} onChange={event=>chat.setTrusted(event.target.checked)}/>{chatText(language,'trusted')}</label><p>{chatText(language,'trustedHelp')}</p>{error&&<p role="alert">{error}</p>}</section>;
}

export function ChatSettings(){
  const chat=useKrakenChat(),{language}=useTranslation(),locale=chatLocale(language)==='de'?'de':'es',[response,setResponse]=useState(''),[quick,setQuick]=useState(''),[busy,setBusy]=useState(false),[status,setStatus]=useState('');
  useEffect(()=>{if(chat){setResponse(chat.settings.responseTime);setQuick(chat.settings.quickReplies.join('\n'));}},[chat?.settings]);if(!chat||!chat.admin)return null;
  return <form className="card kr-chat-settings" onSubmit={event=>{event.preventDefault();if(busy)return;setBusy(true);setStatus('');void chat.saveSettings({responseTime:response.trim(),quickReplies:quick.split('\n').map(row=>row.trim()).filter(Boolean)}).then(()=>setStatus(chatText(locale,'saved'))).catch(()=>setStatus(chatText(locale,'unavailable'))).finally(()=>setBusy(false));}}><h2><MessageCircle/>{chatText(locale,'settings')}</h2><label>{chatText(locale,'responseLabel')}<input maxLength={80} value={response} onChange={event=>setResponse(event.target.value)}/></label><p>{chatText(locale,'responseHelp')}</p><label>{chatText(locale,'quick')}<textarea rows={5} maxLength={4000} value={quick} onChange={event=>setQuick(event.target.value)}/></label><p>{chatText(locale,'quickHelp')}</p><button className="button" disabled={busy||!chat.ready}>{busy?<LoaderCircle className="kr-chat-spin" size={18}/>:null}{chatText(locale,'save')}</button>{status&&<p role="status">{status}</p>}</form>;
}
