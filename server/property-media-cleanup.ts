import {canonicalHash,DashboardError} from './dashboard-domain.ts';
import type {ChatStore} from './chat-store.ts';
import type {ChatMediaConfig} from './chat-media-config.ts';
import type {ChatMediaManifest,ChatMediaStorage} from './chat-media-service.ts';
import {propertyMediaCapacity} from './property-media-capacity.ts';
const media='kraken_chat_media',quota='kraken_chat_media_quota';
const deleting=new Set(['chat_pending','auth_pending','auth_unknown','auth_deleted','cleanup_pending','deleted']);
export async function assertPhotoAccountActive(store:Pick<ChatStore,'get'>,uid:string,staff=false){if(staff)return;const intent=await store.get('kraken_account_deletions',uid);if(intent&&deleting.has(intent.status))throw new DashboardError('ACCOUNT_DELETION_IN_PROGRESS',409);}
/** Internal post-commit cleanup only. Booking copies retain their independent policy. */
export function createPropertyMediaCleanup({store,storage,config,clock}:{store:ChatStore;storage:ChatMediaStorage;config:ChatMediaConfig;clock:()=>number}){
 const isTest=config.isTest;
 async function remove(row:ChatMediaManifest){
  const current=(await store.transact('chat-media-cleanup','photo-owner-cleanup',row.id+':'+row.nonce,{id:row.id,ownerUid:row.ownerUid},async tx=>{
   const fresh=await tx.get(media,row.id) as ChatMediaManifest|null;
   if(!fresh||fresh.ownerUid!==row.ownerUid||fresh.isTest!==isTest||fresh.purpose==='booking_snapshot')return null;
   if(fresh.propertyId){const capacity=await propertyMediaCapacity(store,tx,{id:fresh.propertyId,ownerId:fresh.ownerUid},isTest,clock());capacity.release(fresh.id);capacity.save();}
   if(fresh.state==='reserved'){const id=canonicalHash({uid:fresh.ownerUid,month:fresh.quotaMonth}),monthly=await tx.get(quota,id);if(monthly){const leases={...monthly.leases};delete leases[fresh.id];tx.set(quota,id,{...monthly,leases});}}
   const next={...fresh,state:'deleted',deletedAt:fresh.deletedAt||clock(),objectsDeleted:false,sweepAt:clock()};tx.set(media,fresh.id,next);return next;
  })).data as ChatMediaManifest|null;
  if(!current)return false;
  const prefix=`chat/${current.ownerUid}/${current.id}`;
  for(const [name,object]of [['full',current.full],['thumb',current.thumbnail]] as const){const path=prefix+'/'+name+'.jpg';await storage.remove(path,object?.path===path?object.generation:undefined);}
  await store.transact('chat-media-cleanup','photo-owner-cleaned',row.id+':'+row.nonce,{id:row.id},async tx=>{const fresh=await tx.get(media,row.id);if(fresh?.state==='deleted')tx.set(media,row.id,{...fresh,sourcePropertyId:fresh.propertyId||fresh.sourcePropertyId,propertyId:null,objectsDeleted:true,sweepAt:Math.max(clock(),fresh.reservationUntil||0)+600000});return null;});return true;
 }
 return{
  async archivePropertyPhotos({propertyId,ownerUid}:{propertyId:string;ownerUid:string}){
   const property=await store.get('kraken_dashboard_properties',propertyId);
   if(property&&(property.ownerId!==ownerUid||!property.archived||property.isTest!==undefined&&property.isTest!==isTest))throw new DashboardError('NOT_FOUND',404);
   if(!store.propertyMedia)throw new DashboardError('CHAT_MEDIA_UNAVAILABLE',503);
   let deleted=0,remaining=0;
   for(const row of await store.propertyMedia(propertyId)){if(row.ownerUid!==ownerUid||row.isTest!==isTest||row.purpose==='booking_snapshot'||row.state==='deleted'&&row.objectsDeleted)continue;try{if(await remove(row))deleted++;}catch{remaining++;}}
   return{deleted,remaining};
  },
  async removeAccountPhotos({ownerUid,afterId,limit=100}:{ownerUid:string;afterId?:string;limit?:number}):Promise<{deleted:number;remaining:number;nextAfter?:string}>{
   if(!/^[A-Za-z0-9_-]{1,128}$/.test(ownerUid)||afterId!==undefined&&!/^[a-f0-9]{32}$/.test(afterId)||!Number.isSafeInteger(limit)||limit<1||limit>100)throw new DashboardError('INVALID_BODY',400);
   const intent=await store.get('kraken_account_deletions',ownerUid);
   if(!intent||!['auth_deleted','cleanup_pending','deleted'].includes(intent.status)||intent.mode!==undefined&&intent.mode!==(isTest?'test':'live'))throw new DashboardError('ACCOUNT_DELETION_NOT_READY',409);
   if(!store.ownerMedia)throw new DashboardError('CHAT_MEDIA_UNAVAILABLE',503);
   const rows=await store.ownerMedia(ownerUid,afterId,limit+1);let deleted=0,cursor=afterId;
   for(const row of rows.slice(0,limit)){
    if(row.ownerUid===ownerUid&&row.isTest===isTest&&row.purpose!=='booking_snapshot'&&!(row.state==='deleted'&&row.objectsDeleted)){
     try{if(await remove(row))deleted++;}catch{return{deleted,remaining:1,...(cursor?{nextAfter:cursor}:{})};}
    }
    cursor=row.id;
   }
   return{deleted,remaining:rows.length>limit?1:0,...(rows.length>limit&&cursor?{nextAfter:cursor}:{})};
  },
 };
}
