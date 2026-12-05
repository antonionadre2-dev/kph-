import {canonicalHash,DashboardError} from './dashboard-domain.ts';
import type {ChatStore,ChatTransaction} from './chat-store.ts';
import {PROPERTY_PHOTO_LIMIT} from '../src/chat/property-photo.ts';
const media='kraken_chat_media',quota='kraken_chat_media_quota';
const capacityId=(propertyId:string,isTest:boolean)=>canonicalHash({scope:'property-media',propertyId,isTest});
/** All property writers share one transactional capacity document, including in-flight uploads. */
export async function propertyMediaCapacity(store:ChatStore,tx:ChatTransaction,property:any,isTest:boolean,now:number){
 const id=capacityId(property.id,isTest),previous=await tx.get(quota,id);
 if(previous&&(previous.ownerUid!==property.ownerId||previous.propertyId!==property.id||previous.isTest!==isTest))throw new DashboardError('NOT_FOUND',404);
 const slots:Record<string,number|null>={};
 if(previous){for(const [key,value]of Object.entries(previous.slots||{}))if(value===null||Number.isSafeInteger(value)&&Number(value)>now)slots[key]=value===null?null:Number(value);}
 else{
  if(!store.propertyMedia)throw new DashboardError('CHAT_MEDIA_UNAVAILABLE',503);
  for(const candidate of await store.propertyMedia(property.id)){
   const row=await tx.get(media,candidate.id);
   if(row?.ownerUid===property.ownerId&&row.propertyId===property.id&&row.isTest===isTest&&row.purpose!=='booking_snapshot'){
    if(row.state==='attached')slots[row.id]=null;
    else if(['reserved','copying'].includes(row.state)&&row.reservationUntil>now)slots[row.id]=row.reservationUntil;
   }
  }
 }
 return{slots,claim(ids:string[],until:number|null){const count=new Set([...Object.keys(slots),...ids]).size;if(count>PROPERTY_PHOTO_LIMIT)throw new DashboardError('PROPERTY_PHOTO_LIMIT',409);for(const id of ids)slots[id]=until;},release(mediaId:string){delete slots[mediaId];},save(){tx.set(quota,id,{id,scope:'property-media',ownerUid:property.ownerId,propertyId:property.id,isTest,slots});}};
}
