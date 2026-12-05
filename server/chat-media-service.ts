import {chatBookingInScope} from './chat-production-config.ts';
import crypto from 'node:crypto';
import {DashboardError,canonicalHash,only} from './dashboard-domain.ts';
import type {DashboardActor} from './dashboard-service.ts';
import {CHAT_COLLECTIONS as C,type ChatStore,type ChatTransaction} from './chat-store.ts';
import {assertChatMediaConfig,CHAT_MEDIA_MAX_BYTES,CHAT_MEDIA_PREPARED_MAX_BYTES,CHAT_MEDIA_TOKEN_MS,CHAT_MEDIA_RESERVATION_MS,signChatMediaToken,verifyChatMediaToken,type ChatMediaConfig,type ChatMediaObject,type ChatMediaReceiptClaims,type ChatMediaUploadClaims} from './chat-media-config.ts';
import {propertyMediaCapacity} from './property-media-capacity.ts';
import {isPropertyPhotoLabel,PROPERTY_PHOTO_LIMIT,type PropertyPhotoLabel} from '../src/chat/property-photo.ts';
import {createPropertyMediaCleanup,assertPhotoAccountActive} from './property-media-cleanup.ts';
import {createBookingMediaSnapshots,assertBookingSnapshotReadable,bookingPhotoRetentionDeadline,bookingPhotoSnapshotMatches} from './booking-media-snapshots.ts';

export const CHAT_MEDIA_COLLECTIONS={media:'kraken_chat_media',quota:'kraken_chat_media_quota'} as const;
export interface ChatPhotoReference {id:string;width:number;height:number;label?:PropertyPhotoLabel}
export interface ChatMediaStorage {
 stat(path:string,generation?:string):Promise<{bytes:number;mime:string;sha256:string;generation?:string}|null>;
 read(path:string,generation:string):Promise<Buffer>;
 remove(path:string,generation?:string):Promise<void>;
 copy(source:string,path:string,generation:string):Promise<{generation:string}>;
 putClean?(path:string,data:Buffer,sha256:string,nonce:string):Promise<{generation:string}>;
}
export interface ChatMediaManifest {
 id:string;ownerUid:string;conversationId:string;uploaderUid:string;bookingId:string|null;propertyId:string|null;
 state:'reserved'|'ready'|'attached'|'copying'|'deleted';nonce:string;createdAt:number;reservationUntil:number;
 quotaMonth:string;isTest:boolean;messageId?:string;deletedAt?:number;full?:ChatMediaObject;thumbnail?:ChatMediaObject;
 sourceBytes?:number;sourceFormat?:'jpeg'|'png'|'heic';retentionUntil:number|null;sourceMediaId?:string;sweepAt:number;objectsDeleted?:boolean;
 purpose?:'booking_snapshot'|'property_photo';sourcePropertyId?:string;label?:PropertyPhotoLabel;
}
const validId=/^[A-Za-z0-9_-]{1,128}$/;
const isId=(value:unknown):value is string=>typeof value==='string'&&validId.test(value);
const mediaId=/^[a-f0-9]{32}$/;
const reference=(row:ChatMediaManifest):ChatPhotoReference=>({id:row.id,width:row.full!.width,height:row.full!.height,...(isPropertyPhotoLabel(row.label)?{label:row.label}:{})});
function actorRequired(actor:DashboardActor){if(!actor||actor.verified!==true||!validId.test(actor.uid))throw new DashboardError('SESSION_REQUIRED',401);}
function scopedOwn(row:ChatMediaManifest|null,actor:DashboardActor,isTest:boolean){if(!row||row.isTest!==isTest||row.state==='deleted'||row.ownerUid!==row.conversationId||(!actor.admin&&row.ownerUid!==actor.uid))throw new DashboardError('NOT_FOUND',404);return row;}
function readable(row:ChatMediaManifest,actor:DashboardActor){if(!['ready','attached'].includes(row.state)||row.state==='ready'&&row.uploaderUid!==actor.uid&&!actor.admin)throw new DashboardError('NOT_FOUND',404);}
const prefix=(row:Pick<ChatMediaManifest,'id'|'ownerUid'>)=>`chat/${row.ownerUid}/${row.id}`;
function validatedObject(value:any,path:string,maxSide:number):ChatMediaObject {
 if(!value||Array.isArray(value)||Object.keys(value).sort().join(',')!=='bytes,generation,height,mime,path,sha256,width'||value.path!==path||!/^[a-f0-9]{64}$/.test(value.generation)||!Number.isSafeInteger(value.bytes)||value.bytes<1||value.bytes>CHAT_MEDIA_PREPARED_MAX_BYTES||!Number.isSafeInteger(value.width)||!Number.isSafeInteger(value.height)||value.width<1||value.height<1||value.width>maxSide||value.height>maxSide||!/^[a-f0-9]{64}$/.test(value.sha256)||value.mime!=='image/jpeg')throw new DashboardError('CHAT_MEDIA_RECEIPT_INVALID',400);
 return value;
}
const quotaId=(uid:string,month:string)=>canonicalHash({uid,month});
const liveLeases=(quota:any,now:number):Record<string,number>=>Object.fromEntries(Object.entries(quota?.leases||{}).filter(([,until])=>Number.isSafeInteger(until)&&Number(until)>now).map(([id,until])=>[id,Number(until)]));
const monthAt=(stamp:number)=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Zurich',year:'numeric',month:'2-digit'}).format(stamp);
/** TEST fallback is three calendar months, clamping dates such as November 30 to February 28. */
export function chatPhotoRetentionDeadline(stamp:number){const date=new Date(stamp),day=date.getUTCDate();date.setUTCDate(1);date.setUTCMonth(date.getUTCMonth()+3);const lastDay=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate();date.setUTCDate(Math.min(day,lastDay));return date.getTime();}
export function createChatMediaService({store,storage,config,clock=Date.now}:{store:ChatStore;storage:ChatMediaStorage;config:ChatMediaConfig;clock?:()=>number}){
 const isTest=config.isTest;
 const own=(row:ChatMediaManifest|null,actor:DashboardActor)=>scopedOwn(row,actor,isTest);
 assertChatMediaConfig(config);
 async function get(actor:DashboardActor,id:string){actorRequired(actor);await assertPhotoAccountActive(store,actor.uid);if(!mediaId.test(id))throw new DashboardError('NOT_FOUND',404);return own(await store.get(CHAT_MEDIA_COLLECTIONS.media,id),actor);}
 function audit(tx:ChatTransaction,actor:DashboardActor,key:string,action:string,id:string){const aid=canonicalHash({actor:actor.uid,key,action,id});tx.create(C.audit,aid,{id:aid,actorUid:actor.uid,action,mediaId:id,createdAt:new Date(clock()).toISOString(),isTest});}
 async function removeObjects(row:ChatMediaManifest){await Promise.all([storage.remove(row.full?.path||prefix(row)+'/full.jpg',row.full?.generation),storage.remove(row.thumbnail?.path||prefix(row)+'/thumb.jpg',row.thumbnail?.generation)]);}
 return{
  ...createBookingMediaSnapshots({store,storage,config,clock}),
  ...createPropertyMediaCleanup({store,storage,config,clock}),
  async reserveProperty(actor:DashboardActor,key:string,propertyId:string,input:any){
   actorRequired(actor);only(input,['files']);if(!isId(propertyId))throw new DashboardError('NOT_FOUND',404);
   if(!Array.isArray(input.files)||!input.files.length||input.files.length>PROPERTY_PHOTO_LIMIT)throw new DashboardError('PROPERTY_PHOTO_LIMIT',400);
   const files=input.files.map((file:any)=>{only(file,['bytes','type']);if(!Number.isSafeInteger(file.bytes)||file.bytes<1||file.bytes>CHAT_MEDIA_MAX_BYTES||!['image/jpeg','image/png','image/heic','image/heif',''].includes(file.type))throw new DashboardError('CHAT_MEDIA_FILE_INVALID',400);return{bytes:file.bytes,type:file.type};});
   const stamp=clock(),month=monthAt(stamp),ids=files.map(()=>crypto.randomBytes(16).toString('hex'));
   const reserved=(await store.transact(actor.uid,'property-media-reserve',key,{propertyId,files},async tx=>{
    const property=await tx.get('kraken_dashboard_properties',propertyId);
    if(!property||property.archived||!actor.admin&&property.ownerId!==actor.uid||property.isTest!==undefined&&property.isTest!==isTest)throw new DashboardError('NOT_FOUND',404);
    await assertPhotoAccountActive(tx,property.ownerId);
    const capacity=await propertyMediaCapacity(store,tx,{...property,id:propertyId},isTest,stamp);capacity.claim(ids,stamp+CHAT_MEDIA_RESERVATION_MS);
    const qid=quotaId(property.ownerId,month),quota=await tx.get(CHAT_MEDIA_COLLECTIONS.quota,qid),leases=liveLeases(quota,stamp),used=Number.isSafeInteger(quota?.used)&&quota.used>=0?quota.used:0;
    if(used+Object.keys(leases).length+files.length>50)throw new DashboardError('CHAT_MEDIA_MONTHLY_LIMIT',429);
    const rows:ChatMediaManifest[]=ids.map(id=>({id,ownerUid:property.ownerId,conversationId:property.ownerId,uploaderUid:actor.uid,bookingId:null,propertyId,purpose:'property_photo',state:'reserved',nonce:crypto.randomBytes(24).toString('base64url'),createdAt:stamp,reservationUntil:stamp+CHAT_MEDIA_RESERVATION_MS,quotaMonth:month,isTest,retentionUntil:null,sweepAt:stamp+CHAT_MEDIA_RESERVATION_MS}));
    rows.forEach(row=>{leases[row.id]=row.reservationUntil;tx.create(CHAT_MEDIA_COLLECTIONS.media,row.id,row);});capacity.save();tx.set(CHAT_MEDIA_COLLECTIONS.quota,qid,{ownerUid:property.ownerId,month,used,leases,isTest});return rows;
   })).data as ChatMediaManifest[];
   return Promise.all(reserved.map(async previous=>{const row=await get(actor,previous.id);if(row.state!=='reserved'||row.reservationUntil<=clock())throw new DashboardError('CHAT_MEDIA_RESERVATION_EXPIRED',409);const iat=clock(),claims:ChatMediaUploadClaims={v:1,purpose:'upload',projectId:config.projectId,bucket:config.bucket,aud:config.origin,origin:config.origin,mediaId:row.id,ownerUid:row.ownerUid,conversationId:row.conversationId,uploaderUid:row.uploaderUid,nonce:row.nonce,objectPrefix:prefix(row),iat,exp:Math.min(iat+CHAT_MEDIA_TOKEN_MS,row.reservationUntil),maxBytes:CHAT_MEDIA_PREPARED_MAX_BYTES};return{id:row.id,url:config.origin+'/api/kraken-dashboard/chat/media/upload',ticket:signChatMediaToken(claims,'upload',config.secret),expiresAt:claims.exp};}));
  },
  async reserve(actor:DashboardActor,key:string,input:any){
   actorRequired(actor);only(input,['conversationId','bookingId','files']);
   if(!isId(input.conversationId)||!actor.admin&&input.conversationId!==actor.uid||input.bookingId!==undefined&&input.bookingId!==null&&!isId(input.bookingId))throw new DashboardError('NOT_FOUND',404);
   if(!Array.isArray(input.files)||!input.files.length||input.files.length>8)throw new DashboardError('CHAT_MEDIA_LIMIT',400);
   const files=input.files.map((file:any)=>{only(file,['bytes','type']);if(!Number.isSafeInteger(file.bytes)||file.bytes<1||file.bytes>CHAT_MEDIA_MAX_BYTES||!['image/jpeg','image/png','image/heic','image/heif',''].includes(file.type))throw new DashboardError('CHAT_MEDIA_FILE_INVALID',400);return{bytes:file.bytes,type:file.type};});
   const stamp=clock(),month=monthAt(stamp),ids=files.map(()=>crypto.randomBytes(16).toString('hex'));
   const reserved=(await store.transact(actor.uid,'chat-media-reserve',key,{conversationId:input.conversationId,bookingId:input.bookingId||null,files},async tx=>{
    const conversation=await tx.get(C.conversations,input.conversationId);
    if(!conversation||conversation.isTest!==isTest||conversation.ownerUid!==input.conversationId||!conversation.historyImported)throw new DashboardError('NOT_FOUND',404);
    if(input.bookingId){const booking=await tx.get('kraken_bookings',input.bookingId);if(!booking||booking.ownerUid!==conversation.ownerUid||!chatBookingInScope(booking,isTest))throw new DashboardError('NOT_FOUND',404);}
    const qid=quotaId(conversation.ownerUid,month),quota=await tx.get(CHAT_MEDIA_COLLECTIONS.quota,qid),leases=liveLeases(quota,stamp),used=Number.isSafeInteger(quota?.used)&&quota.used>=0?quota.used:0;
    if(used+Object.keys(leases).length+files.length>50)throw new DashboardError('CHAT_MEDIA_MONTHLY_LIMIT',429);
    const rows:ChatMediaManifest[]=ids.map(id=>({id,ownerUid:conversation.ownerUid,conversationId:conversation.id,uploaderUid:actor.uid,bookingId:input.bookingId||null,propertyId:null,state:'reserved',nonce:crypto.randomBytes(24).toString('base64url'),createdAt:stamp,reservationUntil:stamp+CHAT_MEDIA_RESERVATION_MS,quotaMonth:month,isTest,retentionUntil:chatPhotoRetentionDeadline(stamp),sweepAt:stamp+CHAT_MEDIA_RESERVATION_MS}));
    rows.forEach(row=>{leases[row.id]=row.reservationUntil;tx.create(CHAT_MEDIA_COLLECTIONS.media,row.id,row);});
    tx.set(CHAT_MEDIA_COLLECTIONS.quota,qid,{ownerUid:conversation.ownerUid,month,used,leases,isTest});return rows;
   })).data as ChatMediaManifest[];
   // A retry refreshes only the short upload ticket, never the lease or monthly allowance.
   return Promise.all(reserved.map(async previous=>{const row=await get(actor,previous.id);if(row.state!=='reserved'||row.reservationUntil<=clock())throw new DashboardError('CHAT_MEDIA_RESERVATION_EXPIRED',409);
    const iat=clock(),claims:ChatMediaUploadClaims={v:1,purpose:'upload',projectId:config.projectId,bucket:config.bucket,aud:config.origin,origin:config.origin,mediaId:row.id,ownerUid:row.ownerUid,conversationId:row.conversationId,uploaderUid:row.uploaderUid,nonce:row.nonce,objectPrefix:prefix(row),iat,exp:Math.min(iat+CHAT_MEDIA_TOKEN_MS,row.reservationUntil),maxBytes:CHAT_MEDIA_PREPARED_MAX_BYTES};
    return{id:row.id,url:config.origin+'/api/kraken-dashboard/chat/media/upload',ticket:signChatMediaToken(claims,'upload',config.secret),expiresAt:claims.exp};
   }));
  },
  async finalize(actor:DashboardActor,key:string,id:string,input:any){
   actorRequired(actor);only(input,['receipt']);const existing=await get(actor,id);await assertPhotoAccountActive(store,existing.ownerUid);
   if(existing.uploaderUid!==actor.uid)throw new DashboardError('NOT_FOUND',404);
   // A lost finalize response may be retried after the receipt's five minutes.
   // Only an already finalized, freshly authorized manifest can use that retry;
   // its signature, nonce, object generation and fingerprint still must match.
   const value=verifyChatMediaToken(input.receipt,'receipt',config.secret,clock(),existing.state==='ready'||existing.state==='attached') as ChatMediaReceiptClaims;
   const keys=['v','purpose','projectId','bucket','mediaId','ownerUid','conversationId','uploaderUid','nonce','iat','exp','sourceBytes','sourceFormat','full','thumbnail'];
   if(Object.keys(value).sort().join(',')!==keys.sort().join(',')||value.projectId!==config.projectId||value.bucket!==config.bucket||value.mediaId!==existing.id||value.ownerUid!==existing.ownerUid||value.conversationId!==existing.conversationId||value.uploaderUid!==actor.uid||value.nonce!==existing.nonce||!Number.isSafeInteger(value.sourceBytes)||value.sourceBytes<1||value.sourceBytes>CHAT_MEDIA_MAX_BYTES||!['jpeg','png'].includes(value.sourceFormat))throw new DashboardError('CHAT_MEDIA_RECEIPT_INVALID',400);
   const full=validatedObject(value.full,prefix(existing)+'/full.jpg',2000),thumbnail=validatedObject(value.thumbnail,prefix(existing)+'/thumb.jpg',400);
   const metadata=await Promise.all([storage.stat(full.path,full.generation),storage.stat(thumbnail.path,thumbnail.generation)]);
   if(metadata.some((actual,index)=>!actual||actual.bytes!==[full,thumbnail][index].bytes||actual.mime!=='image/jpeg'||actual.sha256!==[full,thumbnail][index].sha256))throw new DashboardError('CHAT_MEDIA_OBJECT_INVALID',409);
   return(await store.transact(actor.uid,'chat-media-finalize',key,{id,full,thumbnail,sourceBytes:value.sourceBytes,sourceFormat:value.sourceFormat},async tx=>{
    const row=own(await tx.get(CHAT_MEDIA_COLLECTIONS.media,id),actor);
    if(row.uploaderUid!==actor.uid||row.nonce!==value.nonce)throw new DashboardError('NOT_FOUND',404);
    await assertPhotoAccountActive(tx,row.ownerUid);
    if(row.state==='ready'||row.state==='attached'){if(row.full?.sha256!==full.sha256||row.full?.generation!==full.generation||row.thumbnail?.generation!==thumbnail.generation)throw new DashboardError('CHAT_MEDIA_ALREADY_FINALIZED',409);return reference(row);}
    if(row.state!=='reserved'||row.reservationUntil<=clock())throw new DashboardError('CHAT_MEDIA_RESERVATION_EXPIRED',409);
    const qid=quotaId(row.ownerUid,row.quotaMonth),quota=await tx.get(CHAT_MEDIA_COLLECTIONS.quota,qid),leases=liveLeases(quota,clock());
    if(!leases[id]||!Number.isSafeInteger(quota?.used)||quota.used>=50)throw new DashboardError('CHAT_MEDIA_MONTHLY_LIMIT',429);
    let capacity:Awaited<ReturnType<typeof propertyMediaCapacity>>|undefined;
    if(row.propertyId){const property=await tx.get('kraken_dashboard_properties',row.propertyId);if(!property||property.archived||property.ownerId!==row.ownerUid||property.isTest!==undefined&&property.isTest!==isTest)throw new DashboardError('NOT_FOUND',404);capacity=await propertyMediaCapacity(store,tx,{...property,id:row.propertyId},isTest,clock());capacity.claim([row.id],null);}
    delete leases[id];const next={...row,state:(row.propertyId?'attached':'ready') as 'attached'|'ready',full,thumbnail,sourceBytes:value.sourceBytes,sourceFormat:value.sourceFormat,...(row.propertyId?{retentionUntil:null,sweepAt:clock()+600000}:{})};capacity?.save();
    tx.set(CHAT_MEDIA_COLLECTIONS.media,id,next);tx.set(CHAT_MEDIA_COLLECTIONS.quota,qid,{...quota,used:quota.used+1,leases});audit(tx,actor,key,'photo_uploaded',id);return reference(next);
   })).data as ChatPhotoReference;
  },
  async cancel(actor:DashboardActor,key:string,id:string){
   actorRequired(actor);if(!mediaId.test(id))throw new DashboardError('NOT_FOUND',404);
   const row=(await store.transact(actor.uid,'chat-media-delete',key,{id},async tx=>{
    const value=await tx.get(CHAT_MEDIA_COLLECTIONS.media,id);
    if(!value||value.isTest!==isTest||(!actor.admin&&(value.ownerUid!==actor.uid||!value.propertyId&&!value.sourcePropertyId&&value.uploaderUid!==actor.uid)))throw new DashboardError('NOT_FOUND',404);
    if(value.purpose==='booking_snapshot')throw new DashboardError('BOOKING_PHOTO_IMMUTABLE',409);
    if(value.state==='deleted')return value;
    if(value.propertyId){const capacity=await propertyMediaCapacity(store,tx,{id:value.propertyId,ownerId:value.ownerUid},isTest,clock());capacity.release(value.id);capacity.save();}
    const qid=quotaId(value.ownerUid,value.quotaMonth),quota=await tx.get(CHAT_MEDIA_COLLECTIONS.quota,qid);
    if(value.state==='reserved'&&quota){const leases=liveLeases(quota,clock());delete leases[id];tx.set(CHAT_MEDIA_COLLECTIONS.quota,qid,{...quota,leases});}
    const next={...value,state:'deleted',deletedAt:clock(),sweepAt:clock(),objectsDeleted:false};tx.set(CHAT_MEDIA_COLLECTIONS.media,id,next);audit(tx,actor,key,'photo_deleted',id);return next;
   })).data as ChatMediaManifest;
   await removeObjects(row);await store.transact(actor.uid,'chat-media-delete-cleaned',key,{id},async tx=>{const fresh=await tx.get(CHAT_MEDIA_COLLECTIONS.media,id);if(fresh?.state==='deleted')tx.set(CHAT_MEDIA_COLLECTIONS.media,id,{...fresh,sourcePropertyId:fresh.propertyId||fresh.sourcePropertyId,propertyId:null,objectsDeleted:true,sweepAt:Math.max(clock(),fresh.reservationUntil||0)+600000});return null;});return{deleted:true};
  },
  async access(actor:DashboardActor,id:string){const row=await get(actor,id);await assertPhotoAccountActive(store,row.ownerUid,actor.admin&&row.purpose==='booking_snapshot');readable(row,actor);await assertBookingSnapshotReadable(store,row,isTest,clock());const iat=clock();return{id:row.id,width:row.full!.width,height:row.full!.height,expiresAt:iat+CHAT_MEDIA_TOKEN_MS,
   src:'/api/kraken-dashboard/chat/media/'+row.id+'/content?token='+encodeURIComponent(signChatMediaToken({v:1,purpose:'access',projectId:config.projectId,mediaId:row.id,ownerUid:row.ownerUid,viewerUid:actor.uid,nonce:row.nonce,variant:'full',iat,exp:iat+CHAT_MEDIA_TOKEN_MS},'access',config.secret)),
   thumbnail:'/api/kraken-dashboard/chat/media/'+row.id+'/content?token='+encodeURIComponent(signChatMediaToken({v:1,purpose:'access',projectId:config.projectId,mediaId:row.id,ownerUid:row.ownerUid,viewerUid:actor.uid,nonce:row.nonce,variant:'thumbnail',iat,exp:iat+CHAT_MEDIA_TOKEN_MS},'access',config.secret))};},
  async content(id:string,token:unknown){
   if(!mediaId.test(id))throw new DashboardError('NOT_FOUND',404);const claims=verifyChatMediaToken(token,'access',config.secret,clock());
   if(claims.projectId!==config.projectId||claims.mediaId!==id||!validId.test(claims.viewerUid)||!['full','thumbnail'].includes(claims.variant))throw new DashboardError('NOT_FOUND',404);
   const row=await store.get(CHAT_MEDIA_COLLECTIONS.media,id) as ChatMediaManifest|null;
   if(!row||row.isTest!==isTest||!['ready','attached'].includes(row.state)||row.ownerUid!==claims.ownerUid||row.nonce!==claims.nonce)throw new DashboardError('NOT_FOUND',404);
   await assertPhotoAccountActive(store,claims.viewerUid);if(claims.viewerUid===row.ownerUid||row.purpose!=='booking_snapshot')await assertPhotoAccountActive(store,row.ownerUid);
   await assertBookingSnapshotReadable(store,row,isTest,clock());
   if(row.propertyId){const property=await store.get('kraken_dashboard_properties',row.propertyId);if(!property||property.archived||property.ownerId!==row.ownerUid)throw new DashboardError('NOT_FOUND',404);}
   const object=claims.variant==='full'?row.full:row.thumbnail;if(!object)throw new DashboardError('NOT_FOUND',404);
   const data=await storage.read(object.path,object.generation);if(data.length!==object.bytes||crypto.createHash('sha256').update(data).digest('hex')!==object.sha256)throw new DashboardError('CHAT_MEDIA_OBJECT_INVALID',503);
   return{data,mime:'image/jpeg',filename:`kraken-${id}.jpg`};
  },
  async saveProperty(actor:DashboardActor,key:string,id:string,input:any){
   actorRequired(actor);if(!actor.admin)throw new DashboardError('FORBIDDEN',403);only(input,['propertyId']);if(!isId(input.propertyId))throw new DashboardError('NOT_FOUND',404);
   const targetId=canonicalHash({mediaId:id,propertyId:input.propertyId}).slice(0,32);
   await store.transact(actor.uid,'chat-media-save-property',key,{id,propertyId:input.propertyId},async tx=>{
    const source=own(await tx.get(CHAT_MEDIA_COLLECTIONS.media,id),actor),property=await tx.get('kraken_dashboard_properties',input.propertyId),prior=await tx.get(CHAT_MEDIA_COLLECTIONS.media,targetId);readable(source,actor);
    if(source.purpose==='booking_snapshot')throw new DashboardError('BOOKING_PHOTO_IMMUTABLE',409);
    await assertPhotoAccountActive(tx,source.ownerUid);
    if(!property||property.ownerId!==source.ownerUid||property.archived||property.isTest!==undefined&&property.isTest!==isTest)throw new DashboardError('NOT_FOUND',404);
    if(prior){if(prior.state==='deleted')throw new DashboardError('NOT_FOUND',404);return prior;}
    const capacity=await propertyMediaCapacity(store,tx,{...property,id:input.propertyId},isTest,clock());capacity.claim([targetId],clock()+CHAT_MEDIA_RESERVATION_MS);capacity.save();
    // A copying manifest must never inherit the source paths: crash cleanup
    // owns only this new prefix and must not erase the original chat photo.
    const value:ChatMediaManifest={...source,id:targetId,propertyId:input.propertyId,sourceMediaId:source.id,messageId:undefined,full:undefined,thumbnail:undefined,state:'copying',nonce:crypto.randomBytes(24).toString('base64url'),retentionUntil:null,createdAt:clock(),reservationUntil:clock()+CHAT_MEDIA_RESERVATION_MS,sweepAt:clock()+600000};tx.create(CHAT_MEDIA_COLLECTIONS.media,targetId,value);return value;
   });
   // The idempotency record can describe the earlier copying state. Observe the
   // current manifest so a successful copy survives a lost response/source deletion.
   const target=own(await store.get(CHAT_MEDIA_COLLECTIONS.media,targetId),actor);
   if(target.state==='attached')return reference(target);
   const source=await get(actor,id);readable(source,actor);const targetPrefix=prefix(target);
   // Failed attempts deliberately leave create-only generations to the runner:
   // another concurrent copy may already have durably attached those objects.
   const fullCopy=await storage.copy(source.full!.path,targetPrefix+'/full.jpg',source.full!.generation),thumbCopy=await storage.copy(source.thumbnail!.path,targetPrefix+'/thumb.jpg',source.thumbnail!.generation);
   return(await store.transact(actor.uid,'chat-media-property-ready',key,{targetId},async tx=>{
    const [current,property]=await Promise.all([tx.get(CHAT_MEDIA_COLLECTIONS.media,targetId),tx.get('kraken_dashboard_properties',input.propertyId)]);
    if(current)await assertPhotoAccountActive(tx,current.ownerUid);
    if(!current||current.state==='deleted'||!property||property.ownerId!==current.ownerUid||property.archived||property.isTest!==undefined&&property.isTest!==isTest)throw new DashboardError('NOT_FOUND',404);
    if(current.state==='attached')return reference(current);
    const capacity=await propertyMediaCapacity(store,tx,{...property,id:input.propertyId},isTest,clock());capacity.claim([targetId],null);capacity.save();
    const value={...current,state:'attached',sweepAt:clock()+600000,full:{...source.full,path:targetPrefix+'/full.jpg',generation:fullCopy.generation},thumbnail:{...source.thumbnail,path:targetPrefix+'/thumb.jpg',generation:thumbCopy.generation}};tx.set(CHAT_MEDIA_COLLECTIONS.media,targetId,value);audit(tx,actor,key,'photo_saved_to_property',targetId);return reference(value);
   })).data as ChatPhotoReference;
  },
  async updatePropertyLabel(actor:DashboardActor,key:string,id:string,input:any){actorRequired(actor);only(input,['label']);if(input.label!==null&&!isPropertyPhotoLabel(input.label))throw new DashboardError('PROPERTY_PHOTO_LABEL_INVALID',400);return(await store.transact(actor.uid,'property-media-label',key,{id,label:input.label},async tx=>{const row=own(await tx.get(CHAT_MEDIA_COLLECTIONS.media,id),actor);if(!row.propertyId||row.state!=='attached'||row.purpose==='booking_snapshot')throw new DashboardError('NOT_FOUND',404);await assertPhotoAccountActive(tx,row.ownerUid);const property=await tx.get('kraken_dashboard_properties',row.propertyId);if(!property||property.archived||property.ownerId!==row.ownerUid)throw new DashboardError('NOT_FOUND',404);const next={...row,label:input.label??undefined};tx.set(CHAT_MEDIA_COLLECTIONS.media,id,next);return reference(next);})).data as ChatPhotoReference;},
  async propertyPhotos(actor:DashboardActor,propertyId:string){actorRequired(actor);await assertPhotoAccountActive(store,actor.uid);if(!validId.test(propertyId))throw new DashboardError('NOT_FOUND',404);const property=await store.get('kraken_dashboard_properties',propertyId);if(!property||property.archived||!actor.admin&&property.ownerId!==actor.uid||property.isTest!==undefined&&property.isTest!==isTest)throw new DashboardError('NOT_FOUND',404);await assertPhotoAccountActive(store,property.ownerId);if(!store.propertyMedia)throw new DashboardError('CHAT_MEDIA_UNAVAILABLE',503);return(await store.propertyMedia(propertyId)).filter(row=>row.isTest===isTest&&row.ownerUid===property.ownerId&&row.propertyId===propertyId&&row.state==='attached').map(reference);},
  /** Called by the authenticated scoped runner. Never scans or deletes another bucket/project. */
  async maintenance({limit=100,budgetMs}:{limit?:number;budgetMs?:number}={}){
   if(!Number.isSafeInteger(limit)||limit<1||limit>100||!store.mediaCandidates)throw new DashboardError('CHAT_MEDIA_MAINTENANCE_UNAVAILABLE',503);
   if(budgetMs!==undefined&&(!Number.isSafeInteger(budgetMs)||budgetMs<0||budgetMs>60000))throw new DashboardError('CHAT_MEDIA_MAINTENANCE_UNAVAILABLE',503);
   const deadline=budgetMs===undefined?Infinity:performance.now()+budgetMs;
   const candidates=await store.mediaCandidates(clock(),limit);let deleted=0,checked=0,failed=0;
   for(const candidate of candidates){if(performance.now()>=deadline)break;try{
    if(!mediaId.test(candidate?.id)||candidate.isTest!==isTest)continue;
    const stamp=clock(),result=(await store.transact('chat-media-maintenance','chat-media-sweep',candidate.id+':'+String(candidate.sweepAt),{id:candidate.id,sweepAt:candidate.sweepAt},async tx=>{
     const row=await tx.get(CHAT_MEDIA_COLLECTIONS.media,candidate.id) as ChatMediaManifest|null;
     if(!row||row.isTest!==isTest||row.sweepAt>stamp)return null;
     let expire=row.state==='deleted'||['reserved','ready','copying'].includes(row.state)&&row.reservationUntil<=stamp;
     let deadline=row.retentionUntil||chatPhotoRetentionDeadline(row.createdAt);
     if(row.state==='attached'&&row.purpose==='booking_snapshot'){
      const booking=row.bookingId?await tx.get('kraken_bookings',row.bookingId):null;
      if(bookingPhotoSnapshotMatches(booking,row,isTest)){deadline=bookingPhotoRetentionDeadline(booking,row.createdAt);expire=deadline<=stamp;}
      else expire=row.reservationUntil<=stamp;
     }
     else if(row.state==='attached'&&row.propertyId){const property=await tx.get('kraken_dashboard_properties',row.propertyId);expire=!property||property.archived===true||property.ownerId!==row.ownerUid;}
     else if(row.state==='attached'){
      if(row.bookingId){const booking=await tx.get('kraken_bookings',row.bookingId),completed=booking?.dashboardExecution?.completedAt;if(booking?.ownerUid===row.ownerUid&&booking.status==='completed'&&Number.isFinite(completed)&&completed>0)deadline=chatPhotoRetentionDeadline(completed);}
      expire=deadline<=stamp;
     }
     if(!expire){tx.set(CHAT_MEDIA_COLLECTIONS.media,row.id,{...row,retentionUntil:row.propertyId?null:deadline,sweepAt:Math.min(stamp+600000,row.state==='attached'?(row.propertyId?Number.MAX_SAFE_INTEGER:deadline):row.reservationUntil)});return null;}
     if(row.propertyId){const capacity=await propertyMediaCapacity(store,tx,{id:row.propertyId,ownerId:row.ownerUid},isTest,stamp);capacity.release(row.id);capacity.save();}
     const qid=quotaId(row.ownerUid,row.quotaMonth),quota=await tx.get(CHAT_MEDIA_COLLECTIONS.quota,qid);
     if(row.state==='reserved'&&quota){const leases=liveLeases(quota,stamp);delete leases[row.id];tx.set(CHAT_MEDIA_COLLECTIONS.quota,qid,{...quota,leases});}
     const tombstone={...row,state:'deleted' as const,deletedAt:row.deletedAt||stamp,objectsDeleted:false,sweepAt:stamp+600000};tx.set(CHAT_MEDIA_COLLECTIONS.media,row.id,tombstone);return tombstone;
    })).data as ChatMediaManifest|null;
    checked++;if(!result)continue;await removeObjects(result);
    // Keep sweeping briefly after an upload lease ends: this also catches a
    // sanitizer crash after a concurrent cancellation but before its final check.
    await store.transact('chat-media-maintenance','chat-media-cleaned',candidate.id+':'+String(candidate.sweepAt),{id:candidate.id},async tx=>{const row=await tx.get(CHAT_MEDIA_COLLECTIONS.media,candidate.id);if(row?.state==='deleted')tx.set(CHAT_MEDIA_COLLECTIONS.media,row.id,{...row,sourcePropertyId:row.propertyId||row.sourcePropertyId,propertyId:null,objectsDeleted:true,sweepAt:stamp<row.reservationUntil+600000?stamp+600000:Number.MAX_SAFE_INTEGER});return null;});deleted++;
   }catch{failed++;}}
   return{checked,deleted,failed};
  },
 };
}
export type ChatMediaService=ReturnType<typeof createChatMediaService>;

/** Consumes immutable, sanitized manifests in the SAME transaction as the message. */
export async function prepareChatMessagePhotos(tx:ChatTransaction,actor:DashboardActor,conversation:{id:string;ownerUid:string;isTest?:boolean},ids:unknown,bookingId:string|null,now=Date.now()):Promise<{photos:ChatPhotoReference[];attach(messageId:string):void}>{
 if(!Array.isArray(ids)||!ids.length||ids.length>8||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'||!mediaId.test(id)))throw new DashboardError('CHAT_MEDIA_LIMIT',400);
 const rows:ChatMediaManifest[]=await Promise.all(ids.map(id=>tx.get(CHAT_MEDIA_COLLECTIONS.media,id)));
 for(const row of rows)if(!row||row.isTest!==(conversation.isTest??true)||row.state!=='ready'||row.reservationUntil<=now||row.propertyId||row.uploaderUid!==actor.uid||row.conversationId!==conversation.id||row.ownerUid!==conversation.ownerUid||row.bookingId!==bookingId||!row.full||!row.thumbnail)throw new DashboardError('NOT_FOUND',404);
 return{photos:rows.map(reference),attach(messageId){rows.forEach(row=>tx.set(CHAT_MEDIA_COLLECTIONS.media,row.id,{...row,state:'attached',messageId,sweepAt:now+600000}));}};
}
