import {chatBookingReference} from './chat-booking-reference.ts';
import {buildAdminUnansweredQueue} from './dashboard-workday.ts';
import type {ChatAdminQueue} from '../src/chat/types.ts';
import type {ChatRecipientDirectory} from './chat-recipients.ts';
import {assertPhotoAccountActive} from './property-media-cleanup.ts';
import crypto from 'node:crypto';
import {chatBookingInScope,isChatProductionServerConfig,type ChatProductionServerConfig} from './chat-production-config.ts';
import {DashboardError,canonicalHash,only} from './dashboard-domain.ts';
import type {DashboardActor} from './dashboard-service.ts';
import {CHAT_COLLECTIONS as C,chatMessagesPath,type ChatStore,type ChatTransaction} from './chat-store.ts';
import {BUSINESS_HOURS,isBusinessOpen} from '../src/config/business-hours.mjs';
import {notificationJobForMessage} from './chat-email.ts';
import {enqueueChatWhatsAppNotification} from './chat-whatsapp.ts';
import {isChatWhatsAppTestPolicy,type ChatWhatsAppTestPolicy} from './chat-whatsapp-connected-policy.ts';
import {prepareChatMessagePhotos,type ChatPhotoReference} from './chat-media-service.ts';

export interface ChatMessage {
  id:string;conversationId:string;ownerUid:string;author:'admin'|'customer'|'system';
  text:string;bookingId:string|null;bookingReference?:string;createdAt:string;sequence:number;channel:'Web'|'E-Mail';locale:string;isTest:boolean;
  customerMessageCount:number;adminMessageCount:number;legacyMessageId?:string;
  replyTo?:{id:string;text:string;author:'admin'|'customer'|'system';channel:'Web'|'E-Mail';bookingReference?:string};
  photos?:ChatPhotoReference[];
}
export interface ChatConversation {
  id:string;ownerUid:string;name:string;locale:string;lastText:string;updatedAt:string;
  lastSequence:number;customerReadSequence:number;adminReadSequence:number;
  unreadCustomer:number;unreadAdmin:number;needsReply:boolean;isTest:boolean;emailNotifications:boolean;
  customerMessageCount:number;adminMessageCount:number;customerReadAdminCount:number;adminReadCustomerCount:number;
  historyImported:boolean;lastAfterHoursDate?:string;
  lastPhotoCount?:number;lastAuthor?:'admin'|'customer'|'system';adminReadAt?:string;customerReadAt?:string;
}
export interface ChatSettings {responseTime:string;quickReplies:string[]}
const validId=/^[A-Za-z0-9_-]{1,128}$/;
const locales=['de','en','es','pt','it','fr'];
const defaults:ChatSettings={responseTime:'',quickReplies:['Bitte senden Sie uns Fotos der Wohnung.','Bitte prüfen Sie Ihre Zahlungsinformationen im Kundenbereich.','Wir kommen um …','Vielen Dank für Ihren Auftrag.']};
const sequenceId=(sequence:number)=>`m_${String(sequence).padStart(12,'0')}`;
const auditId=(actor:string,key:string,action:string)=>crypto.createHash('sha256').update(`${actor}:${key}:${action}`).digest('hex');
function inputText(value:unknown,max=2000,allowEmpty=false){
  if(typeof value!=='string'||value.length>max||!allowEmpty&&!value.trim()||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)||/<\/?[a-z][^>]*>/i.test(value))throw new DashboardError('INVALID_CHAT_TEXT',400,{text:'INVALID_CHAT_TEXT'});
  return value.trim();
}
const language=(value:any)=>typeof value==='string'&&locales.includes(value)?value:'de';
const afterHours:Record<string,(time:string)=>string>={
  de:time=>`Danke für Ihre Nachricht. Wir antworten ab ${time} Uhr.`,
  en:time=>`Thank you for your message. We will reply from ${time}.`,
  es:time=>`Gracias por su mensaje. Le responderemos a partir de las ${time}.`,
  pt:time=>`Obrigado pela sua mensagem. Responderemos a partir das ${time}.`,
  it:time=>`Grazie per il Suo messaggio. Risponderemo a partire dalle ${time}.`,
  fr:time=>`Merci pour votre message. Nous vous répondrons à partir de ${time}.`,
};
function requireActor(actor:DashboardActor){if(!actor||!validId.test(actor.uid)||!actor.verified||typeof actor.email!=='string'||!/^\S+@\S+\.\S+$/.test(actor.email))throw new DashboardError('SESSION_REQUIRED',401);}

/** Live mode requires a server-created production capability; TEST remains isolated. */
export function createChatService({store,mode,clock=Date.now,whatsappPolicy=null,productionConfig,resolveCustomer,recipientDirectory}:{store:ChatStore;mode:'test'|string;clock?:()=>number;whatsappPolicy?:ChatWhatsAppTestPolicy|null;productionConfig?:ChatProductionServerConfig;resolveCustomer?:(uid:string)=>Promise<DashboardActor>;recipientDirectory?:ChatRecipientDirectory}){
  const isTest=mode==='test';
  if(!isTest&&(mode!=='live'||!isChatProductionServerConfig(productionConfig)))throw new DashboardError('CHAT_TEST_ONLY',503);
  if(!isTest&&whatsappPolicy)throw new DashboardError('CHAT_WHATSAPP_NOT_CONFIGURED',503);
  function own(conversation:ChatConversation|null,actor:DashboardActor){if(!conversation||conversation.isTest!==isTest||(!actor.admin&&conversation.ownerUid!==actor.uid))throw new DashboardError('NOT_FOUND',404);return conversation;}
  if(whatsappPolicy&&!isChatWhatsAppTestPolicy(whatsappPolicy))throw new DashboardError('CHAT_WHATSAPP_TEST_CONFIGURATION_REQUIRED',503);
  const now=()=>new Date(clock()).toISOString();
  const audit=(tx:ChatTransaction,actor:DashboardActor,key:string,action:string,extra:any={})=>{
    const id=auditId(actor.uid,key,action);tx.create(C.audit,id,{id,actorUid:actor.uid,action,createdAt:now(),isTest,...extra});
  };
  function append(tx:ChatTransaction,conversation:ChatConversation,input:Omit<ChatMessage,'id'|'sequence'|'ownerUid'|'conversationId'|'customerMessageCount'|'adminMessageCount'>){
    const sequence=conversation.lastSequence+1;
    const customerMessageCount=conversation.customerMessageCount+(input.author==='customer'?1:0);
    const adminMessageCount=conversation.adminMessageCount+(input.author!=='customer'?1:0);
    const message:ChatMessage={...input,id:sequenceId(sequence),sequence,conversationId:conversation.id,ownerUid:conversation.ownerUid,customerMessageCount,adminMessageCount};
    const next:ChatConversation={...conversation,lastSequence:sequence,lastText:input.text.slice(0,200),lastPhotoCount:input.photos?.length||0,lastAuthor:input.author,updatedAt:input.createdAt,customerMessageCount,adminMessageCount,
      unreadCustomer:adminMessageCount-conversation.customerReadAdminCount,unreadAdmin:customerMessageCount-conversation.adminReadCustomerCount,
      needsReply:input.author==='customer'?true:input.author==='admin'?false:conversation.needsReply};
    tx.create(chatMessagesPath(conversation.id),message.id,message);tx.set(C.conversations,conversation.id,next);
    return{conversation:next,message};
  }
  async function ensureCustomer(actor:DashboardActor,initiator:DashboardActor=actor){
    if(actor.admin)return;
    requireActor(actor);
    await assertPhotoAccountActive(store,actor.uid);
    // Profile synchronization is a fresh server observation, not a replayable browser
    // intent. A permanent key based on the profile would leave B behind after A→B→A.
    const profile={ownerUid:actor.uid,email:actor.email.trim().toLowerCase(),name:actor.name.slice(0,120),isTest};
    const profileKey=crypto.randomUUID();
    await store.transact(initiator.uid,'conversation-profile',profileKey,profile,async tx=>{
      await assertPhotoAccountActive(tx,actor.uid);
      const previous=await tx.get(C.conversations,actor.uid);
        const savedSettings=await tx.get('kraken_account_settings',actor.uid);
      const contact=await tx.get(C.private,actor.uid);
      if(previous&&(previous.ownerUid!==actor.uid||previous.isTest!==isTest))throw new DashboardError('NOT_FOUND',404);
      if(!previous){
        const row:ChatConversation={id:actor.uid,ownerUid:actor.uid,name:actor.name.slice(0,120),locale:language(actor.locale),lastText:'',updatedAt:now(),lastSequence:0,
          customerReadSequence:0,adminReadSequence:0,unreadCustomer:0,unreadAdmin:0,needsReply:false,isTest,emailNotifications:savedSettings?.mode===(isTest?'test':'live')?savedSettings.emailNotifications!==false:true,
          customerMessageCount:0,adminMessageCount:0,customerReadAdminCount:0,adminReadCustomerCount:0,historyImported:false};
        tx.create(C.conversations,actor.uid,row);
        audit(tx,initiator,profileKey,'conversation_created',{conversationId:actor.uid});
      }
      if(previous&&previous.name!==profile.name)tx.set(C.conversations,actor.uid,{...previous,name:profile.name});
      if(!contact||contact.email!==profile.email||contact.name!==profile.name||contact.ownerUid!==profile.ownerUid||contact.isTest!==isTest)tx.set(C.private,actor.uid,profile);
      return null;
    });
    const conversation=await store.get(C.conversations,actor.uid);
    if(conversation?.historyImported)return;
    const legacy=await store.legacyMessages(actor.uid);
    if(legacy.some(row=>typeof row.id!=='string'||typeof row.text!=='string'||typeof row.createdAt!=='string'||!Number.isFinite(Date.parse(row.createdAt))||!['customer','admin','system'].includes(row.author)))throw new DashboardError('CHAT_LEGACY_REVIEW_REQUIRED',503);
    legacy.sort((a,b)=>a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id));
    for(const row of legacy){
      const payload={legacyMessageId:row.id,bookingId:row.bookingId,text:row.text,author:row.author,createdAt:row.createdAt};
      await store.transact(actor.uid,'legacy-message',canonicalHash({id:row.id,bookingId:row.bookingId}),payload,async tx=>{
        await assertPhotoAccountActive(tx,actor.uid);
        const current=own(await tx.get(C.conversations,actor.uid),actor);
        const result=append(tx,current,{text:row.text,author:row.author,bookingId:row.bookingId||null,createdAt:row.createdAt,locale:language(row.locale),channel:'Web',isTest,legacyMessageId:row.id,...(chatBookingReference(row.bookingReference)?{bookingReference:row.bookingReference}:{})});
        // Historical records remain readable but never trigger a fresh notification.
        const read={...result.conversation,customerReadSequence:result.message.sequence,adminReadSequence:result.message.sequence,customerReadAdminCount:result.conversation.adminMessageCount,adminReadCustomerCount:result.conversation.customerMessageCount,unreadCustomer:0,unreadAdmin:0,needsReply:false};
        tx.set(C.conversations,actor.uid,read);audit(tx,initiator,canonicalHash({id:row.id,bookingId:row.bookingId}),'legacy_imported',{conversationId:actor.uid,messageId:result.message.id,legacyMessageId:row.id});return result.message;
      });
    }
    await store.transact(actor.uid,'history-complete','history-v1',{},async tx=>{await assertPhotoAccountActive(tx,actor.uid);const row=own(await tx.get(C.conversations,actor.uid),actor);tx.set(C.conversations,actor.uid,{...row,historyImported:true});return null;});
  }
  async function ensureAdminSelection(actor:DashboardActor,uid:string){
    if(actor.admin&&uid===actor.uid)throw new DashboardError('NOT_FOUND',404);
    if(!actor.admin||!resolveCustomer)return;
    const current=await store.get(C.conversations,uid);
    if(current){own(current,actor);if(current.id!==uid||current.ownerUid!==uid)throw new DashboardError('NOT_FOUND',404);if(current.historyImported===true)return;}
    // A previous import may have stopped after creating the conversation.
    // Revalidate its customer and resume the existing idempotent import keys.
    const customer=await resolveCustomer(uid);requireActor(customer);
    if(customer.uid!==uid||customer.admin)throw new DashboardError('NOT_FOUND',404);
    await ensureCustomer(customer,actor);
  }
  return {
    async adminQueue(actor:DashboardActor):Promise<ChatAdminQueue>{
      requireActor(actor);if(!actor.admin)throw new DashboardError('FORBIDDEN',403);await assertPhotoAccountActive(store,actor.uid);
      let queue:ChatAdminQueue['queue']=null;
      try{
        if(store.adminConversations){
          const conversations=await store.adminConversations();if(!Array.isArray(conversations)||conversations.length>500)throw new DashboardError('DATASET_LIMIT_REACHED',503);
          // Read only profiles which can affect this queue's canonical TEST
          // classification. No dashboard booking/profile enumeration or history import.
          const candidates=buildAdminUnansweredQueue(conversations,[])||[],profiles:any[]=[],uids=[...new Set(candidates.map(row=>row.customerId))];let next=0;
          await Promise.all(Array.from({length:Math.min(6,uids.length)},async()=>{while(next<uids.length){const uid=uids[next++];if(!validId.test(uid))throw new DashboardError('CHAT_QUEUE_UNAVAILABLE',503);const profile=await store.get('kraken_dashboard_profiles',uid);if(profile)profiles.push(profile);}}));
          queue=buildAdminUnansweredQueue(conversations,profiles);
        }
      }catch{queue=null;}
      return{version:1,generatedAt:now(),unanswered:queue===null?null:queue.length,queue};
    },
    async recipients(actor:DashboardActor,{query,cursor}:{query?:string;cursor?:string}={}){requireActor(actor);if(!actor.admin)throw new DashboardError('FORBIDDEN',403);await assertPhotoAccountActive(store,actor.uid);return recipientDirectory?recipientDirectory(query,cursor):{customers:[],nextCursor:null,complete:false,source:'known_accounts' as const,limitation:'AUTH_DIRECTORY_NOT_CONFIGURED' as const};},
    async conversationPhotos(actor:DashboardActor,{conversationId,cursor}:{conversationId:string;cursor?:string}){
      requireActor(actor);await assertPhotoAccountActive(store,actor.uid);if(!validId.test(conversationId)||!actor.admin&&conversationId!==actor.uid||actor.admin&&conversationId===actor.uid)throw new DashboardError('NOT_FOUND',404);
      await assertPhotoAccountActive(store,conversationId);const conversation=own(await store.get(C.conversations,conversationId),actor);if(cursor!==undefined&&(typeof cursor!=='string'||cursor.length>512))throw new DashboardError('INVALID_CHAT_CURSOR');
      if(!store.ownerMedia)throw new DashboardError('CHAT_MEDIA_UNAVAILABLE',503);
      // Read the private manifests directly: old photos must not require loading
      // hundreds of unrelated text messages, and deleted/expired images stay absent.
      let after:string|undefined;if(cursor!==undefined){try{const value=JSON.parse(Buffer.from(cursor,'base64url').toString());if(Object.keys(value).sort().join(',')!=='after,conversationId,version'||value.version!==1||value.conversationId!==conversationId||!/^[a-f0-9]{32}$/.test(value.after))throw Error();after=value.after;}catch{throw new DashboardError('INVALID_CHAT_CURSOR');}}
      const rows=await store.ownerMedia(conversationId,after,100),photos:ChatPhotoReference[]=[];let processed=0;
      const messages=new Map<string,any>();
      for(const row of rows){
        if(typeof row.id!=='string'||!/^[a-f0-9]{32}$/.test(row.id)||after&&row.id<=after)throw new DashboardError('CHAT_MEDIA_UNAVAILABLE',503);after=row.id;processed++;
        if(row.ownerUid!==conversationId||row.conversationId!==conversationId||row.isTest!==isTest||row.state!=='attached'||!row.full||!row.thumbnail||row.propertyId||row.purpose==='booking_snapshot'||row.purpose==='property_photo'||!validId.test(row.messageId||'')||Number.isFinite(row.retentionUntil)&&row.retentionUntil<=clock())continue;
        if(!messages.has(row.messageId))messages.set(row.messageId,await store.get(chatMessagesPath(conversationId),row.messageId));const message=messages.get(row.messageId);
        if(message?.ownerUid!==conversationId||message.conversationId!==conversationId||message.isTest!==isTest||!Number.isSafeInteger(message.sequence)||message.sequence<1||message.sequence>conversation.lastSequence||!Array.isArray(message.photos)||message.photos.length>8)continue;
        const photo=message.photos.find((photo:any)=>photo.id===row.id&&photo.width===row.full?.width&&photo.height===row.full?.height);
        if(!photo||!Number.isSafeInteger(photo.width)||photo.width<1||photo.width>2000||!Number.isSafeInteger(photo.height)||photo.height<1||photo.height>2000)continue;
        photos.push({id:photo.id,width:photo.width,height:photo.height,...(['kitchen','bathroom','windows','balcony','floors','other'].includes(photo.label)?{label:photo.label}:{})});if(photos.length===20)break;
      }
      const nextCursor=after&&(processed<rows.length||rows.length===100)?Buffer.from(JSON.stringify({version:1,conversationId,after})).toString('base64url'):null;
      return{photos,nextCursor};
    },
    async load(actor:DashboardActor,{conversationId,before}:{conversationId?:string;before?:number}={}){
      requireActor(actor);if(!actor.admin)await ensureCustomer(actor);
      if(conversationId!==undefined&&!validId.test(conversationId)||before!==undefined&&(!Number.isSafeInteger(before)||before<1))throw new DashboardError('INVALID_CHAT_QUERY');
      if(!actor.admin&&conversationId&&conversationId!==actor.uid)throw new DashboardError('NOT_FOUND',404);
      const selected=conversationId||(!actor.admin?actor.uid:undefined);
      if(selected){await assertPhotoAccountActive(store,selected);await ensureAdminSelection(actor,selected);}
      const conversations:ChatConversation[]=actor.admin?(await store.conversations()).filter(row=>row.isTest===isTest):[own(await store.get(C.conversations,actor.uid),actor)];
      if(selected)own(await store.get(C.conversations,selected),actor);
      const messages:ChatMessage[]=selected?(await store.messages(selected,before)).filter(row=>row.isTest===isTest&&row.ownerUid===selected&&row.conversationId===selected):[];
      const hasMore=messages.length>30;const page=messages.slice(0,30).sort((a,b)=>a.sequence-b.sequence);
      const references=new Map<string,string|undefined>();for(const bookingId of new Set(page.filter(row=>row.bookingId&&!row.bookingReference).map(row=>row.bookingId!))){const booking=await store.get('kraken_bookings',bookingId);references.set(bookingId,booking?.ownerUid===selected&&chatBookingInScope(booking,isTest)?chatBookingReference(booking.reference):undefined);}
      for(const message of page)if(message.bookingId&&!message.bookingReference&&references.get(message.bookingId))message.bookingReference=references.get(message.bookingId);
      const settings:ChatSettings={...defaults,...await store.get(C.settings,'global')};
      const ownRow=!actor.admin?conversations[0]:null;
      return{conversations,messages:page,settings,preferences:{emailNotifications:ownRow?.emailNotifications??true},hasMore,nextBefore:hasMore?page[0]?.sequence||null:null};
    },
    async send(actor:DashboardActor,key:string,input:any,options:{channel?:'Web'|'E-Mail'}={}){
      requireActor(actor);only(input,['conversationId','text','bookingId','locale','replyToMessageId','photoIds']);
      if(input.photoIds!==undefined&&(!Array.isArray(input.photoIds)||!input.photoIds.length||input.photoIds.length>8))throw new DashboardError('CHAT_MEDIA_LIMIT',400);
      const messageText=inputText(input.text,2000,input.photoIds!==undefined);const conversationId=input.conversationId;
      if(typeof conversationId!=='string'||!validId.test(conversationId)||input.bookingId!==undefined&&input.bookingId!==null&&(typeof input.bookingId!=='string'||!validId.test(input.bookingId)))throw new DashboardError('INVALID_CHAT_INPUT');
      if(input.locale!==undefined&&!locales.includes(input.locale))throw new DashboardError('INVALID_LOCALE');
      if(input.replyToMessageId!==undefined&&(typeof input.replyToMessageId!=='string'||!validId.test(input.replyToMessageId)))throw new DashboardError('INVALID_CHAT_INPUT');
      if(!actor.admin&&conversationId!==actor.uid)throw new DashboardError('NOT_FOUND',404);
      await assertPhotoAccountActive(store,conversationId);
      if(!actor.admin)await ensureCustomer(actor);else await ensureAdminSelection(actor,conversationId);
      // Omitting the optional field preserves fingerprints for older plain-text
      // intents, including a retry that crosses this TEST deployment.
      const payload={conversationId,text:messageText,bookingId:input.bookingId||null,locale:language(input.locale||actor.locale),channel:options.channel||'Web',...(input.replyToMessageId?{replyToMessageId:input.replyToMessageId}:{}),...(input.photoIds?{photoIds:input.photoIds}:{})};
      const result=await store.transact(actor.uid,'chat-send',key,payload,async tx=>{
        await assertPhotoAccountActive(tx,conversationId);
        const conversation=own(await tx.get(C.conversations,conversationId),actor);
        if(!conversation.historyImported)throw new DashboardError('CHAT_HISTORY_PENDING',409);
        let bookingReference:string|undefined;
        if(payload.bookingId){const booking=await tx.get('kraken_bookings',payload.bookingId);if(!booking||booking.ownerUid!==conversation.ownerUid||!chatBookingInScope(booking,isTest))throw new DashboardError('NOT_FOUND',404);bookingReference=chatBookingReference(booking.reference);}
        const media=payload.photoIds?await prepareChatMessagePhotos(tx,actor,conversation,payload.photoIds,payload.bookingId,clock()):null;
        let replyTo:ChatMessage['replyTo'];
        if(payload.replyToMessageId){
          // The browser supplies an ID, never trusted quote text or author. Read
          // only inside this authorized conversation and bind its immutable copy.
          const source=await tx.get(chatMessagesPath(conversation.id),payload.replyToMessageId);
          if(!source||source.id!==payload.replyToMessageId||source.conversationId!==conversation.id||source.ownerUid!==conversation.ownerUid||source.isTest!==isTest||!Number.isSafeInteger(source.sequence)||source.sequence<1||source.sequence>conversation.lastSequence||!['admin','customer','system'].includes(source.author)||!['Web','E-Mail'].includes(source.channel)||typeof source.text!=='string')throw new DashboardError('NOT_FOUND',404);
          replyTo={...(chatBookingReference(source.bookingReference)?{bookingReference:source.bookingReference}:{}),id:source.id,text:source.text.slice(0,240).replace(/[\uD800-\uDBFF]$/,''),author:source.author,channel:source.channel};
        }
        const stamp=clock(),rateId=canonicalHash(actor.uid),rate=await tx.get(C.rates,rateId);
        const times:number[]=(Array.isArray(rate?.times)?rate.times:[]).filter((at:any)=>Number.isFinite(at)&&at>stamp-60000);
        if(times.length>=20)throw new DashboardError('CHAT_RATE_LIMIT',429);
        tx.set(C.rates,rateId,{ownerUid:actor.uid,times:[...times,stamp],isTest});
        const result=append(tx,{...conversation,...(!actor.admin?{locale:payload.locale}:{} )},{text:payload.text,bookingId:payload.bookingId,author:actor.admin?'admin':'customer',createdAt:now(),channel:payload.channel,locale:actor.admin?conversation.locale:payload.locale,isTest,...(bookingReference?{bookingReference}:{}),...(replyTo?{replyTo}:{}),...(media?{photos:media.photos}:{})});
        media?.attach(result.message.id);
        const job=notificationJobForMessage(result.message);
        if(job)tx.create(C.email,job.id,job);
        if(result.message.isTest===true)enqueueChatWhatsAppNotification(tx,{...result.message,isTest:true},whatsappPolicy);
        audit(tx,actor,key,'message_sent',{conversationId,messageId:result.message.id,channel:payload.channel});
        if(!actor.admin&&!isBusinessOpen(new Date(stamp))){
          const date=new Intl.DateTimeFormat('sv-SE',{timeZone:BUSINESS_HOURS.timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).format(stamp);
          if(conversation.lastAfterHoursDate!==date){
            const automatic=append(tx,{...result.conversation,lastAfterHoursDate:date},{text:afterHours[payload.locale](BUSINESS_HOURS.opens),bookingId:null,author:'system',createdAt:now(),channel:'Web',locale:payload.locale,isTest});
            audit(tx,actor,key,'after_hours_notice',{conversationId,messageId:automatic.message.id});
          }
        }
        return result.message;
      });return result.data as ChatMessage;
    },
    async markRead(actor:DashboardActor,key:string,input:any){
      requireActor(actor);only(input,['conversationId','sequence']);
      if(typeof input.conversationId!=='string'||!validId.test(input.conversationId)||!Number.isSafeInteger(input.sequence)||input.sequence<0)throw new DashboardError('INVALID_CHAT_INPUT');
      if(actor.admin&&input.conversationId===actor.uid)throw new DashboardError('NOT_FOUND',404);
      if(!actor.admin&&input.conversationId!==actor.uid)throw new DashboardError('NOT_FOUND',404);
      return(await store.transact(actor.uid,'chat-read',key,input,async tx=>{
        await assertPhotoAccountActive(tx,input.conversationId);
        const conversation=own(await tx.get(C.conversations,input.conversationId),actor),sequence=input.sequence;
        if(sequence>conversation.lastSequence)throw new DashboardError('INVALID_READ_SEQUENCE');
        const message=sequence?await tx.get(chatMessagesPath(conversation.id),sequenceId(sequence)):null;
        if(sequence&&!message)throw new DashboardError('INVALID_READ_SEQUENCE');
        const next={...conversation};
        if(actor.admin){if(sequence>next.adminReadSequence)next.adminReadAt=now();next.adminReadSequence=Math.max(next.adminReadSequence,sequence);next.adminReadCustomerCount=Math.max(next.adminReadCustomerCount,message?.customerMessageCount||0);next.unreadAdmin=next.customerMessageCount-next.adminReadCustomerCount;}
        else{if(sequence>next.customerReadSequence)next.customerReadAt=now();next.customerReadSequence=Math.max(next.customerReadSequence,sequence);next.customerReadAdminCount=Math.max(next.customerReadAdminCount,message?.adminMessageCount||0);next.unreadCustomer=next.adminMessageCount-next.customerReadAdminCount;}
        tx.set(C.conversations,next.id,next);audit(tx,actor,key,'messages_read',{conversationId:next.id,sequence});return next;
      })).data as ChatConversation;
    },
    async preferences(actor:DashboardActor,key:string,input:any){
      requireActor(actor);only(input,['emailNotifications']);if(actor.admin||typeof input.emailNotifications!=='boolean')throw new DashboardError('INVALID_CHAT_INPUT');await ensureCustomer(actor);
      return(await store.transact(actor.uid,'chat-preferences',key,input,async tx=>{await assertPhotoAccountActive(tx,actor.uid);const row=own(await tx.get(C.conversations,actor.uid),actor);tx.set(C.conversations,actor.uid,{...row,emailNotifications:input.emailNotifications});audit(tx,actor,key,'email_preference_changed');return{emailNotifications:input.emailNotifications};})).data;
    },
    async settings(actor:DashboardActor,key:string,input:any){
      requireActor(actor);if(!actor.admin)throw new DashboardError('FORBIDDEN',403);only(input,['responseTime','quickReplies']);
      const responseTime=inputText(input.responseTime,100,true);
      if(!Array.isArray(input.quickReplies)||input.quickReplies.length>12)throw new DashboardError('INVALID_CHAT_INPUT');
      const quickReplies=input.quickReplies.map((value:any)=>inputText(value,2000));
      return(await store.transact(actor.uid,'chat-settings',key,{responseTime,quickReplies},async tx=>{const value={responseTime,quickReplies};tx.set(C.settings,'global',value);audit(tx,actor,key,'chat_settings_changed');return value;})).data as ChatSettings;
    },
  };
}
export type ChatService=ReturnType<typeof createChatService>;
