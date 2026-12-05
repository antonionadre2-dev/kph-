import {isPropertyPhotoLabel} from './property-photo';
import type {ChatClient,ChatIdentity,ChatState,ChatMessage,ChatConversation,ChatSettings,ChatRecipientPage,ChatAdminQueue,ChatPhotoPage,ChatPhotoReference,ChatMediaReservation,ChatMediaAccess} from './types';
import type {FirebaseApp} from 'firebase/app';
import type {EmulatorMockTokenOptions} from 'firebase/firestore';
import {chatCloudTestOrigin,isChatCloudTestProjectId,type ChatCloudTestBrowserConfig} from './test-config';
import {isChatProductionCapability,type ChatProductionBrowserConfig} from './production-config';
import {prepareChatPhoto,CHAT_PHOTO_PREPARED_MAX_BYTES} from './photo-prepare';

export class ChatClientError extends Error {constructor(public code:string,public status=503){super(code);}}
export function chatTestEnabled(){return (import.meta as any).env?.VITE_KRAKEN_CHAT_ENABLED==='true'&&typeof window!=='undefined'&&['localhost','127.0.0.1','[::1]'].includes(window.location.hostname);}
const isId=(value:unknown):value is string=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
const count=(value:unknown)=>Number.isSafeInteger(value)&&Number(value)>=0;
const date=(value:unknown)=>typeof value==='string'&&Number.isFinite(Date.parse(value));
const author=(value:unknown)=>['admin','customer','system'].includes(value as string);
const isPhotoId=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{32}$/.test(value);
export const validChatPhotoReference=(value:any):value is ChatPhotoReference=>Boolean(value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(key=>['height','id','width','label'].includes(key))&&(value.label===undefined||isPropertyPhotoLabel(value.label))&&isPhotoId(value.id)&&Number.isSafeInteger(value.width)&&Number.isSafeInteger(value.height)&&value.width>=1&&value.height>=1&&value.width<=2000&&value.height<=2000);
const validPhotos=(value:any)=>Array.isArray(value)&&value.length>0&&value.length<=8&&value.every(validChatPhotoReference)&&new Set(value.map(photo=>photo.id)).size===value.length;
const validReply=(value:any)=>Boolean(value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(key=>['id','text','author','channel','bookingReference'].includes(key))&&isId(value.id)&&typeof value.text==='string'&&value.text.length<=240&&author(value.author)&&['Web','E-Mail'].includes(value.channel)&&(value.bookingReference===undefined||typeof value.bookingReference==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(value.bookingReference)));
export function validChatConversation(value:any,expectedIsTest=true):value is ChatConversation{return Boolean(value&&isId(value.id)&&value.id===value.ownerUid&&value.isTest===expectedIsTest&&typeof value.name==='string'&&value.name.length<=120&&typeof value.lastText==='string'&&value.lastText.length<=200&&date(value.updatedAt)&&['de','en','es','pt','it','fr'].includes(value.locale)&&['lastSequence','customerReadSequence','adminReadSequence','unreadCustomer','unreadAdmin'].every(key=>count(value[key]))&&typeof value.needsReply==='boolean'&&(value.lastPhotoCount===undefined||count(value.lastPhotoCount)&&value.lastPhotoCount<=8)&&(value.lastAuthor===undefined||author(value.lastAuthor))&&(value.adminReadAt===undefined||date(value.adminReadAt))&&(value.customerReadAt===undefined||date(value.customerReadAt)));}
export function validChatMessage(value:any,expectedIsTest=true):value is ChatMessage{return Boolean(value&&isId(value.id)&&isId(value.conversationId)&&value.ownerUid===value.conversationId&&value.isTest===expectedIsTest&&author(value.author)&&typeof value.text==='string'&&value.text.length<=100000&&(value.bookingId===null||isId(value.bookingId))&&date(value.createdAt)&&count(value.sequence)&&value.sequence>0&&['Web','E-Mail'].includes(value.channel)&&['de','en','es','pt','it','fr'].includes(value.locale)&&(value.bookingReference===undefined||typeof value.bookingReference==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(value.bookingReference))&&(value.replyTo===undefined||validReply(value.replyTo))&&(value.photos===undefined||validPhotos(value.photos)));}

/** Session-bound, same-origin writes. No credentials, token or message content is persisted. */
export function createChatClient({uid,identity,origin,app,databaseId='(default)',emulatorHost,mockUserToken,fetcher=fetch,connectedTest,connectedProduction,xhrFactory=()=>new XMLHttpRequest(),preparePhoto=prepareChatPhoto}:{uid:string;identity:()=>ChatIdentity|null;origin:string;app:FirebaseApp;databaseId?:string;emulatorHost?:string;mockUserToken?:EmulatorMockTokenOptions;fetcher?:typeof fetch;connectedTest?:ChatCloudTestBrowserConfig;connectedProduction?:ChatProductionBrowserConfig;xhrFactory?:()=>XMLHttpRequest;preparePhoto?:typeof prepareChatPhoto}):ChatClient {
  const url=new URL(origin),project=String(app.options.projectId||'');
  const localHost=emulatorHost||'127.0.0.1:8189';
  if(connectedTest&&connectedProduction)throw new ChatClientError('CHAT_PRODUCTION_TEST_CONFLICT');
  const expectedIsTest=!connectedProduction;
  const validConversation=(value:any)=>validChatConversation(value,expectedIsTest),validMessage=(value:any)=>validChatMessage(value,expectedIsTest);
  if(connectedProduction){
    if(!isChatProductionCapability(connectedProduction)||origin!==connectedProduction.origin||project!==connectedProduction.projectId||databaseId!==connectedProduction.databaseId||connectedProduction.firebase.projectId!==project||app.options.apiKey!==connectedProduction.firebase.apiKey||app.options.authDomain!==connectedProduction.firebase.authDomain||emulatorHost!==undefined||mockUserToken!==undefined)throw new ChatClientError('CHAT_PRODUCTION_ENVIRONMENT_REQUIRED');
  }else if(connectedTest){
    try{if(connectedTest.enabled!==true||connectedTest.environment!=='connected-test'||!isChatCloudTestProjectId(project)||project!==connectedTest.projectId||databaseId!==connectedTest.databaseId||chatCloudTestOrigin(origin)!==connectedTest.origin||connectedTest.firebase.projectId!==project||app.options.apiKey!==connectedTest.firebase.apiKey||app.options.authDomain!==connectedTest.firebase.authDomain||emulatorHost!==undefined||mockUserToken!==undefined)throw new Error();}catch{throw new ChatClientError('CHAT_TEST_ENVIRONMENT_REQUIRED');}
  }else if(url.protocol!=='http:'||!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||url.username||url.password||url.pathname!=='/'||url.search||url.hash||!/^demo-kraken-chat[-\w]*$/.test(project)||!/^127\.0\.0\.1:\d{2,5}$/.test(localHost)||Number(localHost.split(':')[1])>65535)throw new ChatClientError('CHAT_TEST_ENVIRONMENT_REQUIRED');
  const current=()=>{const person=identity();if(!person||person.uid!==uid)throw new ChatClientError('SESSION_CHANGED',401);return person;};
  async function request<T>(path:string,method='GET',body?:unknown,key?:string):Promise<T>{
    const person=current(),token=await person.getIdToken();current();
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
    try{
      if(method!=='GET'){
        const capture=await fetcher(new URL('/api/booking/config',url),{credentials:'same-origin',cache:'no-store',redirect:'error',signal:controller.signal});
        if(!capture.ok)throw new ChatClientError('CHAT_UNAVAILABLE',503);current();
      }
      const headers:Record<string,string>={Accept:'application/json',Authorization:`Bearer ${token}`};
      if(body!==undefined)headers['Content-Type']='application/json';
      if(method!=='GET')headers['Idempotency-Key']=key||crypto.randomUUID();
      const response=await fetcher(new URL('/api/kraken-dashboard/chat'+path,url),{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)}),credentials:'same-origin',cache:'no-store',redirect:'error',signal:controller.signal});current();
      const envelope=await response.json();current();if(!response.ok)throw new ChatClientError(envelope?.error?.code||'CHAT_UNAVAILABLE',response.status);
      if(!envelope||!Object.hasOwn(envelope,'data'))throw new ChatClientError('INVALID_SERVER_DATA',502);
      return envelope.data as T;
    }catch(error){if(error instanceof ChatClientError)throw error;throw new ChatClientError('NETWORK_ERROR',503);}finally{clearTimeout(timer);}
  }
  let firestorePromise:Promise<any>|null=null;
  const getDatabase=()=>firestorePromise||=(async()=>{
    const sdk=await import('firebase/firestore');current();
    const db=sdk.getFirestore(app,databaseId);
    // Firebase rejects duplicate connections; this marker is scoped to the app/database instance.
    const connected=connectedDatabases.has(db);
    if((connectedTest||connectedProduction)&&connected)throw new ChatClientError('CHAT_TEST_ENVIRONMENT_REQUIRED');
    if(!connectedTest&&!connectedProduction&&!connected){const [host,port]=localHost.split(':');sdk.connectFirestoreEmulator(db,host,Number(port),mockUserToken?{mockUserToken}:undefined);connectedDatabases.add(db);}
    return{sdk,db};
  })();
  return{
    isTest:expectedIsTest,
    media:{
      async conversationPhotos(conversationId,cursor){if(!isId(conversationId)||cursor!==undefined&&(typeof cursor!=='string'||cursor.length>512))throw new ChatClientError('INVALID_CHAT_QUERY',400);const value=await request<ChatPhotoPage>('/photos?'+new URLSearchParams({conversationId,...(cursor?{cursor}:{})}));if(!value||!Array.isArray(value.photos)||value.photos.length>20||value.photos.some(photo=>!validChatPhotoReference(photo))||!(value.nextCursor===null||typeof value.nextCursor==='string'&&value.nextCursor.length<=512))throw new ChatClientError('INVALID_SERVER_DATA',502);return value;},
      async config(){const value=await request<any>('/media/config');if(!value||typeof value.enabled!=='boolean'||value.maxBytes!==10485760||value.maxFiles!==8||value.monthlyLimit!==50)throw new ChatClientError('INVALID_SERVER_DATA',502);return value;},
      async reserve(input,key){const value=await request<ChatMediaReservation[]>('/media/reservations','POST',input,key);if(!Array.isArray(value)||value.length!==input.files.length||value.length>8||value.some(item=>!item||!isPhotoId(item.id)||typeof item.ticket!=='string'||item.ticket.length>12000||!Number.isSafeInteger(item.expiresAt)||typeof item.url!=='string'))throw new ChatClientError('INVALID_SERVER_DATA',502);return value;},
      async upload(file,reservation,options={}){
        const person=current();if(!isPhotoId(reservation.id)||typeof reservation.ticket!=='string'||reservation.ticket.length>12000||!Number.isSafeInteger(file.size)||file.size<1||file.size>10485760||!['image/jpeg','image/png','image/heic','image/heif',''].includes(file.type))throw new ChatClientError('CHAT_MEDIA_FILE_INVALID',400);
        let target:URL;try{target=new URL(reservation.url,url);}catch{throw new ChatClientError('INVALID_SERVER_DATA',502);}
        if(target.origin!==url.origin||target.username||target.password||target.pathname!=='/api/kraken-dashboard/chat/media/upload'||target.search||target.hash)throw new ChatClientError('INVALID_SERVER_DATA',502);
        if(options.signal?.aborted)throw new ChatClientError('CHAT_MEDIA_CANCELLED',499);
        options.onPhase?.('preparing');options.onProgress?.(0);
        let prepared:Blob;try{prepared=await preparePhoto(file,{signal:options.signal,onProgress:progress=>options.onProgress?.(Math.round(progress/10))});}catch(error){throw new ChatClientError(typeof error==='object'&&error&&'code'in error?String(error.code):'CHAT_MEDIA_PREPARATION_UNAVAILABLE',options.signal?.aborted?499:400);}
        current();if(options.signal?.aborted)throw new ChatClientError('CHAT_MEDIA_CANCELLED',499);
        if(!(prepared instanceof Blob)||prepared.type!=='image/jpeg'||prepared.size<1||prepared.size>CHAT_PHOTO_PREPARED_MAX_BYTES)throw new ChatClientError('CHAT_MEDIA_PREPARED_TOO_LARGE',400);
        const token=await person.getIdToken();current();if(options.signal?.aborted)throw new ChatClientError('CHAT_MEDIA_CANCELLED',499);
        const captureController=new AbortController(),captureAbort=()=>captureController.abort(),captureTimer=setTimeout(captureAbort,15000);options.signal?.addEventListener('abort',captureAbort,{once:true});
        try{const capture=await fetcher(new URL('/api/booking/config',url),{credentials:'same-origin',cache:'no-store',redirect:'error',signal:captureController.signal});if(!capture.ok)throw new ChatClientError('CHAT_UNAVAILABLE',503);}catch(error){if(error instanceof ChatClientError)throw error;throw new ChatClientError(options.signal?.aborted?'CHAT_MEDIA_CANCELLED':'NETWORK_ERROR',options.signal?.aborted?499:503);}finally{clearTimeout(captureTimer);options.signal?.removeEventListener('abort',captureAbort);}
        current();if(options.signal?.aborted)throw new ChatClientError('CHAT_MEDIA_CANCELLED',499);options.onPhase?.('uploading');
        return new Promise<string>((resolve,reject)=>{
          const xhr=xhrFactory();let settled=false;
          const finish=(error?:ChatClientError,value?:string)=>{if(settled)return;settled=true;options.signal?.removeEventListener('abort',abort);error?reject(error):resolve(value!);};
          const abort=()=>{xhr.abort();finish(new ChatClientError('CHAT_MEDIA_CANCELLED',499));};
          xhr.open('POST',target.href,true);xhr.withCredentials=true;xhr.timeout=120000;
          xhr.setRequestHeader('Authorization','Bearer '+token);xhr.setRequestHeader('X-Kraken-Upload-Ticket',reservation.ticket);xhr.setRequestHeader('Content-Type','image/jpeg');
          xhr.upload.onprogress=event=>{if(event.lengthComputable&&!settled)options.onProgress?.(Math.min(100,10+Math.round(event.loaded/event.total*90)));};
          xhr.onload=()=>{try{current();const envelope=JSON.parse(xhr.responseText);if(xhr.status<200||xhr.status>=300)throw new ChatClientError(typeof envelope?.error?.code==='string'?envelope.error.code:'CHAT_MEDIA_UPLOAD_FAILED',xhr.status);if(typeof envelope?.data?.receipt!=='string'||envelope.data.receipt.length>12000)throw new ChatClientError('INVALID_SERVER_DATA',502);finish(undefined,envelope.data.receipt);}catch(error){finish(error instanceof ChatClientError?error:new ChatClientError('INVALID_SERVER_DATA',502));}};
          xhr.onerror=()=>finish(new ChatClientError('NETWORK_ERROR',503));xhr.ontimeout=()=>finish(new ChatClientError('CHAT_MEDIA_UPLOAD_TIMEOUT',504));xhr.onabort=()=>finish(new ChatClientError('CHAT_MEDIA_CANCELLED',499));
          options.signal?.addEventListener('abort',abort,{once:true});if(options.signal?.aborted)return abort();xhr.send(prepared);
        });
      },
      async finalize(id,receipt,key){if(!isPhotoId(id))throw new ChatClientError('CHAT_MEDIA_FILE_INVALID',400);const value=await request<ChatPhotoReference>('/media/'+id+'/finalize','POST',{receipt},key);if(!validChatPhotoReference(value)||value.id!==id)throw new ChatClientError('INVALID_SERVER_DATA',502);return value;},
      cancel:(id,key)=>{if(!isPhotoId(id))throw new ChatClientError('CHAT_MEDIA_FILE_INVALID',400);return request('/media/'+id,'DELETE',{},key);},
      async access(id){if(!isPhotoId(id))throw new ChatClientError('CHAT_MEDIA_FILE_INVALID',400);const value=await request<ChatMediaAccess>('/media/'+id+'/access');
        const safe=(path:unknown)=>{try{if(typeof path!=='string')return false;const parsed=new URL(path,url);return parsed.origin===url.origin&&parsed.pathname==='/api/kraken-dashboard/chat/media/'+id+'/content'&&!parsed.username&&!parsed.password&&parsed.searchParams.has('token');}catch{return false;}};
        if(!value||value.id!==id||!Number.isSafeInteger(value.expiresAt)||!validChatPhotoReference({id:value.id,width:value.width,height:value.height})||!safe(value.src)||!safe(value.thumbnail))throw new ChatClientError('INVALID_SERVER_DATA',502);return value;
      },
      async saveProperty(id,propertyId,key){if(!isPhotoId(id)||!isId(propertyId))throw new ChatClientError('CHAT_MEDIA_FILE_INVALID',400);const value=await request<ChatPhotoReference>('/media/'+id+'/save-property','POST',{propertyId},key);if(!validChatPhotoReference(value))throw new ChatClientError('INVALID_SERVER_DATA',502);return value;},
      async reserveProperty(propertyId,files,key){if(!isId(propertyId)||!files.length||files.length>12)throw new ChatClientError('CHAT_MEDIA_FILE_INVALID',400);const value=await request<ChatMediaReservation[]>('/media/property/'+propertyId+'/reservations','POST',{files},key);if(!Array.isArray(value)||value.length!==files.length||new Set(value.map(row=>row.id)).size!==value.length||value.some(item=>!item||!isPhotoId(item.id)||typeof item.ticket!=='string'||item.ticket.length>12000||!Number.isSafeInteger(item.expiresAt)||typeof item.url!=='string'))throw new ChatClientError('INVALID_SERVER_DATA',502);return value;},
      async updatePropertyLabel(id,label,key){if(!isPhotoId(id)||label!==null&&!isPropertyPhotoLabel(label))throw new ChatClientError('CHAT_MEDIA_FILE_INVALID',400);const value=await request<ChatPhotoReference>('/media/'+id+'/property-label','PATCH',{label},key);if(!validChatPhotoReference(value)||value.id!==id)throw new ChatClientError('INVALID_SERVER_DATA',502);return value;},
      async propertyPhotos(propertyId){if(!isId(propertyId))throw new ChatClientError('CHAT_MEDIA_FILE_INVALID',400);const value=await request<ChatPhotoReference[]>('/media/property/'+propertyId);if(!Array.isArray(value)||value.some(item=>!validChatPhotoReference(item)))throw new ChatClientError('INVALID_SERVER_DATA',502);return value;},
    },
    async adminQueue(){const value=await request<ChatAdminQueue>('/admin-queue');if(!value||value.version!==1||!date(value.generatedAt)||!(value.unanswered===null&&value.queue===null||count(value.unanswered)&&Array.isArray(value.queue)&&value.queue.length===value.unanswered&&value.queue.length<=500&&new Set(value.queue.map(row=>row?.conversationId)).size===value.queue.length&&value.queue.every(row=>row&&isId(row.conversationId)&&row.customerId===row.conversationId&&typeof row.name==='string'&&row.name.length<=120&&typeof row.updatedAt==='string'&&typeof row.lastText==='string'&&row.lastText.length<=200)))throw new ChatClientError('INVALID_SERVER_DATA',502);return value;},
    async recipients(query,cursor){if(query!==undefined&&(typeof query!=='string'||query.length>120)||cursor!==undefined&&(typeof cursor!=='string'||cursor.length>512))throw new ChatClientError('INVALID_CHAT_QUERY',400);const value=await request<ChatRecipientPage>('/recipients?'+new URLSearchParams({... (query?{query}:{}),... (cursor?{cursor}:{})}));if(!value||!Array.isArray(value.customers)||value.customers.length>20||value.customers.some(row=>!isId(row.id)||row.isTest!==expectedIsTest||typeof row.name!=='string'||row.name.length>120||typeof row.email!=='string'||row.email.length>254||!['de','en','es','pt','it','fr'].includes(row.locale))||new Set(value.customers.map(row=>row.id)).size!==value.customers.length||typeof value.complete!=='boolean'||!['known_accounts','auth_directory'].includes(value.source)||![null,'AUTH_DIRECTORY_NOT_CONFIGURED','AUTH_DIRECTORY_PERMISSION_REQUIRED'].includes(value.limitation)||!(value.nextCursor===null||typeof value.nextCursor==='string'&&value.nextCursor.length<=512))throw new ChatClientError('INVALID_SERVER_DATA',502);return value;},
    async load(conversationId,before){const state=await request<ChatState>('?'+new URLSearchParams({... (conversationId?{conversationId}:{}),... (before?{before:String(before)}:{})}));if(!state||!Array.isArray(state.conversations)||!Array.isArray(state.messages)||typeof state.settings?.responseTime!=='string'||!Array.isArray(state.settings?.quickReplies)||state.settings.quickReplies.some(value=>typeof value!=='string')||typeof state.preferences?.emailNotifications!=='boolean'||typeof state.hasMore!=='boolean'||!(state.nextBefore===null||count(state.nextBefore)))throw new ChatClientError('INVALID_SERVER_DATA',502);return{...state,conversations:state.conversations.filter(validConversation),messages:state.messages.filter(validMessage)};},
    async send(input,key){const message=await request<ChatMessage>('/messages','POST',input,key);if(!validMessage(message)||message.conversationId!==input.conversationId)throw new ChatClientError('INVALID_SERVER_DATA',502);return message;},
    async read(conversationId,sequence){const conversation=await request<ChatConversation>('/read','POST',{conversationId,sequence});if(!validConversation(conversation)||conversation.id!==conversationId)throw new ChatClientError('INVALID_SERVER_DATA',502);return conversation;},
    preferences:emailNotifications=>request('/preferences','PATCH',{emailNotifications}),
    settings:input=>request<ChatSettings>('/settings','PATCH',input),
    subscribe(conversationId,onChange,onError){
      let stopped=false;const unsubscribers:(()=>void)[]=[];
      void getDatabase().then(({sdk,db})=>{
        if(stopped)return;current();
        const base=sdk.collection(db,'kraken_chat_conversations');
        if(conversationId)unsubscribers.push(sdk.onSnapshot(sdk.doc(db,'kraken_chat_conversations',conversationId),(snapshot:any)=>{try{current();const row=snapshot.data();if(!stopped)onChange({conversations:validConversation(row)&&row.id===conversationId?[row]:[]});}catch(error){onError(error);}},onError));
        else unsubscribers.push(sdk.onSnapshot(sdk.query(base,sdk.orderBy('updatedAt','desc'),sdk.limit(100)),(snapshot:any)=>{try{current();if(!stopped)onChange({conversations:snapshot.docs.map((row:any)=>row.data()).filter(validConversation)});}catch(error){onError(error);}},onError));
        if(conversationId)unsubscribers.push(sdk.onSnapshot(sdk.query(sdk.collection(db,'kraken_chat_conversations',conversationId,'messages'),sdk.orderBy('sequence','desc'),sdk.limit(30)),(snapshot:any)=>{try{current();if(!stopped)onChange({messages:snapshot.docs.map((row:any)=>row.data()).filter((row:any)=>validMessage(row)&&row.conversationId===conversationId).reverse()});}catch(error){onError(error);}},onError));
      }).catch(error=>{if(!stopped)onError(error);});
      return()=>{stopped=true;unsubscribers.forEach(unsubscribe=>unsubscribe());};
    },
  };
}
const connectedDatabases=new WeakSet<object>();
