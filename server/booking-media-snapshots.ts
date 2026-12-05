import crypto from 'node:crypto';
import {isPropertyPhotoLabel} from '../src/chat/property-photo.ts';
import {assertPhotoAccountActive} from './property-media-cleanup.ts';
import {DashboardError,canonicalHash} from './dashboard-domain.ts';
import {chatBookingInScope} from './chat-production-config.ts';
import {bookingAppointmentStart} from './customer-notifications.ts';
import type {DashboardActor} from './dashboard-service.ts';
import type {ChatStore} from './chat-store.ts';
import {assertChatMediaConfig,CHAT_MEDIA_PREPARED_MAX_BYTES,type ChatMediaConfig,type ChatMediaObject} from './chat-media-config.ts';
import type {ChatMediaManifest,ChatMediaStorage,ChatPhotoReference} from './chat-media-service.ts';

const mediaCollection='kraken_chat_media',bookings='kraken_bookings',properties='kraken_dashboard_properties';
const validId=/^[A-Za-z0-9_-]{1,128}$/,mediaId=/^[a-f0-9]{32}$/,hex=/^[a-f0-9]{64}$/;
export const BOOKING_SNAPSHOT_PHOTO_LIMIT=12;
export const BOOKING_EMAIL_THUMBNAIL_MAX_BYTES=256*1024;
export const BOOKING_EMAIL_THUMBNAIL_TOTAL_BYTES=3*1024*1024;
const ref=(row:ChatMediaManifest):ChatPhotoReference=>({id:row.id,width:row.full!.width,height:row.full!.height,...(isPropertyPhotoLabel(row.label)?{label:row.label}:{})});
const prefix=(ownerUid:string,id:string)=>`chat/${ownerUid}/${id}`;
const digest=(data:Buffer)=>crypto.createHash('sha256').update(data).digest('hex');
const calendarDeadline=(stamp:number)=>{const date=new Date(stamp),day=date.getUTCDate();date.setUTCDate(1);date.setUTCMonth(date.getUTCMonth()+3);date.setUTCDate(Math.min(day,new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate()));if(!Number.isFinite(date.getTime()))throw new DashboardError('BOOKING_PHOTO_INVALID',503);return date.getTime();};
const validStamp=(value:unknown):value is number=>Number.isSafeInteger(value)&&Number(value)>0&&Number.isFinite(new Date(Number(value)).getTime());
const bookingMode=(record:any,isTest:boolean)=>record?.mode===(isTest?'test':'live')&&chatBookingInScope(record,isTest);
const ownedProperty=(property:any,ownerUid:string,isTest:boolean)=>property&&!property.archived&&property.ownerId===ownerUid&&(property.isTest===undefined||property.isTest===isTest);

/** Service date wins when known; an abandoned or undated request still expires. */
export function bookingPhotoRetentionDeadline(record:any,fallbackCreatedAt:number){
 const completed=record?.dashboardExecution?.completedAt;
 let service:number|undefined;
 try{const start=bookingAppointmentStart(record||{});if(start)service=Date.parse(start);}catch{/* Malformed historical dates do not create indefinite retention. */}
 return calendarDeadline(validStamp(completed)?completed:validStamp(service)?service:validStamp(record?.createdAt)?record.createdAt:fallbackCreatedAt);
}
function objectsValid(row:ChatMediaManifest){
 for(const [variant,side]of [['full',2000],['thumbnail',400]] as const){const object=row[variant];
  if(!object||object.path!==prefix(row.ownerUid,row.id)+(variant==='full'?'/full.jpg':'/thumb.jpg')||object.mime!=='image/jpeg'||!hex.test(object.sha256)||!hex.test(object.generation)||!Number.isSafeInteger(object.bytes)||object.bytes<1||object.bytes>CHAT_MEDIA_PREPARED_MAX_BYTES||!Number.isSafeInteger(object.width)||!Number.isSafeInteger(object.height)||object.width<1||object.height<1||object.width>side||object.height>side)throw new DashboardError('CHAT_MEDIA_OBJECT_INVALID',503);
 }
}
export function bookingPhotoSnapshotMatches(record:any,row:ChatMediaManifest,isTest:boolean){
 return record?.bookingId===row.bookingId&&record.ownerUid===row.ownerUid&&bookingMode(record,isTest)&&Array.isArray(record.intakeSnapshot?.photos)&&record.intakeSnapshot.photos.some((p:any)=>p?.id===row.id&&p.width===row.full?.width&&p.height===row.full?.height);
}
/** Used at capability creation and again at content read, independent of the current home. */
export async function assertBookingSnapshotReadable(store:Pick<ChatStore,'get'>,row:ChatMediaManifest,isTest:boolean,now:number){
 if(row.purpose!=='booking_snapshot')return;
 const booking=row.bookingId?await store.get(bookings,row.bookingId):null;
 if(row.propertyId!==null||row.state!=='attached'||row.isTest!==isTest||!bookingPhotoSnapshotMatches(booking,row,isTest)||bookingPhotoRetentionDeadline(booking,row.createdAt)<=now)throw new DashboardError('NOT_FOUND',404);
}
/** Sanitized thumbnails must be actual bounded JPEGs without EXIF/XMP/comments. */
function cleanThumbnail(data:Buffer,object:ChatMediaObject){
 if(!Buffer.isBuffer(data)||data.length!==object.bytes||data.length>BOOKING_EMAIL_THUMBNAIL_MAX_BYTES||digest(data)!==object.sha256||data[0]!==0xff||data[1]!==0xd8||data.at(-2)!==0xff||data.at(-1)!==0xd9)throw new DashboardError('BOOKING_PHOTO_INVALID',503);
 let at=2,dimensions=false;
 while(at+3<data.length){
  if(data[at++]!==0xff)throw new DashboardError('BOOKING_PHOTO_INVALID',503);while(data[at]===0xff)at++;
  const marker=data[at++];if(marker===0xda)break;
  if(marker===0x01||marker>=0xd0&&marker<=0xd7)continue;
  const length=data.readUInt16BE(at);if(length<2||at+length>data.length||marker===0xfe||marker>=0xe1&&marker<=0xef)throw new DashboardError('BOOKING_PHOTO_INVALID',503);
  if([0xc0,0xc1,0xc2].includes(marker)){if(length<8||data.readUInt16BE(at+3)!==object.height||data.readUInt16BE(at+5)!==object.width||object.width>400||object.height>400)throw new DashboardError('BOOKING_PHOTO_INVALID',503);dimensions=true;}
  at+=length;
 }
 if(!dimensions)throw new DashboardError('BOOKING_PHOTO_INVALID',503);
}

export function createBookingMediaSnapshots({store,storage,config,clock=Date.now}:{store:ChatStore;storage:ChatMediaStorage;config:ChatMediaConfig;clock?:()=>number}){
 assertChatMediaConfig(config);const isTest=config.isTest;
 return{
  async snapshotBookingPhotos({record,actor,propertyId,photoIds}:{record:any;actor:DashboardActor;propertyId:string;photoIds?:string[]}):Promise<ChatPhotoReference[]>{
   if(!actor?.verified||!validId.test(actor.uid))throw new DashboardError('SESSION_REQUIRED',401);
   await assertPhotoAccountActive(store,actor.uid);
   if(photoIds!==undefined&&(!Array.isArray(photoIds)||photoIds.length>BOOKING_SNAPSHOT_PHOTO_LIMIT||new Set(photoIds).size!==photoIds.length||photoIds.some(id=>!mediaId.test(id))))throw new DashboardError('BOOKING_PHOTO_LIMIT',400);
   if(!validId.test(record?.bookingId)||record.ownerUid!==actor.uid||!bookingMode(record,isTest)||!validStamp(record.createdAt)||!validId.test(propertyId))throw new DashboardError('NOT_FOUND',404);
   if(!store.propertyMedia)throw new DashboardError('CHAT_MEDIA_UNAVAILABLE',503);
   const payload={bookingId:record.bookingId,ownerUid:actor.uid,propertyId,isTest,...(photoIds!==undefined?{photoIds:[...photoIds].sort()}: {})};
   // Keep the selection in the existing private idempotency ledger. A retry must
   // never add later home photos or replace a generation captured by the first attempt.
   const plan=(await store.transact(actor.uid,'booking-media-plan',record.bookingId,payload,async tx=>{
    const [property,booking]=await Promise.all([tx.get(properties,propertyId),tx.get(bookings,record.bookingId)]);
    if(!ownedProperty(property,actor.uid,isTest)||booking&&(!bookingMode(booking,isTest)||booking.ownerUid!==actor.uid))throw new DashboardError('NOT_FOUND',404);
    const candidates=(await store.propertyMedia!(propertyId)).filter(row=>row.isTest===isTest&&row.ownerUid===actor.uid&&row.propertyId===propertyId&&row.state==='attached'&&row.purpose!=='booking_snapshot'&&(photoIds===undefined||photoIds.includes(row.id))).sort((a,b)=>a.id.localeCompare(b.id));
    if(photoIds!==undefined&&candidates.length!==photoIds.length)throw new DashboardError('NOT_FOUND',404);
    if(candidates.length>BOOKING_SNAPSHOT_PHOTO_LIMIT)throw new DashboardError('BOOKING_PHOTO_LIMIT',409);
    const photos:ChatMediaManifest[]=[];
    for(const candidate of candidates){const source=await tx.get(mediaCollection,candidate.id) as ChatMediaManifest|null;
     if(!source||!mediaId.test(source.id)||source.state!=='attached'||source.isTest!==isTest||source.ownerUid!==actor.uid||source.conversationId!==actor.uid||source.propertyId!==propertyId||source.purpose==='booking_snapshot')throw new DashboardError('NOT_FOUND',404);objectsValid(source);photos.push(source);
    }
    return{...payload,createdAt:record.createdAt,photos};
   })).data as {bookingId:string;ownerUid:string;propertyId:string;isTest:boolean;createdAt:number;photos:ChatMediaManifest[]};
   const result:ChatPhotoReference[]=[];
   for(const source of plan.photos){
    const id=canonicalHash({purpose:'booking_snapshot',ownerUid:actor.uid,bookingId:record.bookingId,sourceMediaId:source.id}).slice(0,32),targetPrefix=prefix(actor.uid,id);
    await store.transact(actor.uid,'booking-media-reserve',id,{...payload,sourceMediaId:source.id},async tx=>{
     const prior=await tx.get(mediaCollection,id);
     if(prior){if(prior.purpose!=='booking_snapshot'||prior.bookingId!==record.bookingId||prior.ownerUid!==actor.uid||prior.isTest!==isTest||prior.sourceMediaId!==source.id||prior.state==='deleted')throw new DashboardError('BOOKING_PHOTO_CONFLICT',409);return null;}
     const value:ChatMediaManifest={id,ownerUid:actor.uid,conversationId:actor.uid,uploaderUid:actor.uid,bookingId:record.bookingId,propertyId:null,purpose:'booking_snapshot',sourcePropertyId:propertyId,sourceMediaId:source.id,...(isPropertyPhotoLabel(source.label)?{label:source.label}:{}),state:'copying',nonce:crypto.randomBytes(24).toString('base64url'),createdAt:plan.createdAt,reservationUntil:clock()+15*60000,quotaMonth:source.quotaMonth,isTest,retentionUntil:bookingPhotoRetentionDeadline(record,plan.createdAt),sweepAt:clock()+600000};
     tx.create(mediaCollection,id,value);return null;
    });
    let current=await store.get(mediaCollection,id) as ChatMediaManifest|null;
    if(current?.state==='attached'){if(current.purpose!=='booking_snapshot'||current.bookingId!==record.bookingId||current.ownerUid!==actor.uid||current.isTest!==isTest||current.sourceMediaId!==source.id)throw new DashboardError('NOT_FOUND',404);objectsValid(current);result.push(ref(current));continue;}
    if(!current||current.state!=='copying'||current.purpose!=='booking_snapshot'||current.reservationUntil<=clock())throw new DashboardError('BOOKING_PHOTO_CONFLICT',409);
    // Each new object has its own prefix and create-only generation. A failed or
    // concurrent attempt never removes another attempt's durably attached copy.
    const fullCopy=await storage.copy(source.full!.path,targetPrefix+'/full.jpg',source.full!.generation),thumbCopy=await storage.copy(source.thumbnail!.path,targetPrefix+'/thumb.jpg',source.thumbnail!.generation);
    const copied=await Promise.all([storage.stat(targetPrefix+'/full.jpg',fullCopy.generation),storage.stat(targetPrefix+'/thumb.jpg',thumbCopy.generation)]);
    if(copied.some((actual,index)=>{const object=index===0?source.full!:source.thumbnail!;return!actual||actual.bytes!==object.bytes||actual.mime!=='image/jpeg'||actual.sha256!==object.sha256;}))throw new DashboardError('CHAT_MEDIA_OBJECT_INVALID',503);
    const saved=(await store.transact(actor.uid,'booking-media-attach',id,{...payload,sourceMediaId:source.id},async tx=>{
     const [target,property,fresh]=await Promise.all([tx.get(mediaCollection,id),tx.get(properties,propertyId),tx.get(mediaCollection,source.id)]);
     if(!target||target.state==='deleted'||target.purpose!=='booking_snapshot'||target.ownerUid!==actor.uid||target.isTest!==isTest)throw new DashboardError('NOT_FOUND',404);
     if(target.state==='attached')return ref(target);
     if(!ownedProperty(property,actor.uid,isTest)||!fresh||fresh.state!=='attached'||fresh.isTest!==isTest||fresh.ownerUid!==actor.uid||fresh.propertyId!==propertyId||fresh.nonce!==source.nonce||fresh.full?.generation!==source.full?.generation||fresh.thumbnail?.generation!==source.thumbnail?.generation||target.reservationUntil<=clock())throw new DashboardError('NOT_FOUND',404);
     const value:ChatMediaManifest={...target,state:'attached',full:{...source.full!,path:targetPrefix+'/full.jpg',generation:fullCopy.generation},thumbnail:{...source.thumbnail!,path:targetPrefix+'/thumb.jpg',generation:thumbCopy.generation},sweepAt:clock()+600000};objectsValid(value);tx.set(mediaCollection,id,value);return ref(value);
    })).data as ChatPhotoReference;result.push(saved);
   }
   return result;
  },
  /** Internal owner-notification hook only. No route accepts these buffers or IDs. */
  async hydrateOwnerRequestThumbnails(record:any,ids:string[]):Promise<{filename:string;content:Buffer;contentId:string}[]>{
   if(!Array.isArray(ids)||ids.length>BOOKING_SNAPSHOT_PHOTO_LIMIT||new Set(ids).size!==ids.length||ids.some(id=>!mediaId.test(id)))throw new DashboardError('NOT_FOUND',404);
   if(!ids.length)return[];
   if(!validId.test(record?.bookingId)||!validId.test(record?.ownerUid))throw new DashboardError('NOT_FOUND',404);
   const booking=await store.get(bookings,record.bookingId);
   if(!booking||booking.ownerUid!==record.ownerUid||!bookingMode(booking,isTest)||!bookingMode(record,isTest))throw new DashboardError('NOT_FOUND',404);
   const result:{filename:string;content:Buffer;contentId:string}[]=[];let total=0;
   for(const id of ids){const row=await store.get(mediaCollection,id) as ChatMediaManifest|null;
    if(!row||row.purpose!=='booking_snapshot'||row.bookingId!==record.bookingId||row.ownerUid!==booking.ownerUid)throw new DashboardError('NOT_FOUND',404);
    await assertBookingSnapshotReadable(store,row,isTest,clock());objectsValid(row);
    const object=row.thumbnail!;if(object.bytes>BOOKING_EMAIL_THUMBNAIL_MAX_BYTES||total+object.bytes>BOOKING_EMAIL_THUMBNAIL_TOTAL_BYTES)throw new DashboardError('BOOKING_PHOTO_TOO_LARGE',503);
    const data=await storage.read(object.path,object.generation);cleanThumbnail(data,object);total+=data.length;
    result.push({filename:`kraken-${id}.jpg`,content:data,contentId:`kraken-booking-${id}`});
   }
   return result;
  },
 };
}
