import {chatBookingReference} from './chat-booking-reference.ts';
import crypto from 'node:crypto';
import type {Firestore} from 'firebase-admin/firestore';
import {DashboardError,canonicalHash} from './dashboard-domain.ts';
import {assertChatServerDatabase,chatConfigIsTest,chatBookingInScope,type ChatServerConfig} from './chat-production-config.ts';

export const CHAT_COLLECTIONS = {
  conversations:'kraken_chat_conversations', private:'kraken_chat_private',
  settings:'kraken_chat_settings', operations:'kraken_chat_operations',
  rates:'kraken_chat_rates', audit:'kraken_chat_audit', email:'kraken_chat_email_jobs',
} as const;
export const chatMessagesPath=(uid:string)=>`${CHAT_COLLECTIONS.conversations}/${uid}/messages`;
export interface ChatTransaction {
  get(collection:string,id:string):Promise<any|null>;
  set(collection:string,id:string,value:any):void;
  create(collection:string,id:string,value:any):void;
}
export interface ChatStore {
  get(collection:string,id:string):Promise<any|null>;
  customerProfiles?(afterId?:string,limit?:number):Promise<any[]>;
  conversations():Promise<any[]>;
  adminConversations?():Promise<any[]>;
  messages(uid:string,before?:number):Promise<any[]>;
  legacyMessages(uid:string):Promise<any[]>;
  mediaCandidates?(now:number,limit:number):Promise<any[]>;
  propertyMedia?(propertyId:string):Promise<any[]>;
  ownerMedia?(ownerUid:string,afterId?:string,limit?:number):Promise<any[]>;
  transact(actor:string,operation:string,key:string,payload:any,work:(tx:ChatTransaction)=>Promise<any>):Promise<{replay:boolean;data:any}>;
}
const clean=(value:any)=>JSON.parse(JSON.stringify(value));
/** Branded configuration binds every operation to the selected environment and database. */
export function createChatStore(db:Firestore,connectedTest?:ChatServerConfig):ChatStore {
  if(connectedTest)assertChatServerDatabase(connectedTest,db as any);
  else if(!/^demo-kraken-chat[-\w]*$/.test((db as any).projectId||'')||!/^(?:127\.0\.0\.1|localhost):\d{2,5}$/.test(process.env.FIRESTORE_EMULATOR_HOST||''))throw new DashboardError('CHAT_TEST_ONLY',503);
  const isTest=connectedTest?chatConfigIsTest(connectedTest):true;
  const col=(name:string)=>db.collection(name);
  async function all(query:any){
    const result:any[]=[];let cursor:any;
    do {
      const page=await (cursor?query.startAfter(cursor):query).limit(250).get();
      result.push(...page.docs.map((doc:any)=>({...doc.data(),id:doc.id})));cursor=page.size===250?page.docs.at(-1):null;
    }while(cursor);
    return result;
  }
  return {
    async get(name,id){return(await col(name).doc(id).get()).data()||null;},
    async customerProfiles(afterId,limit=100){let query:any=col('kraken_dashboard_profiles').orderBy('__name__');if(afterId)query=query.startAfter(afterId);if(typeof query.select==='function')query=query.select('id','name','email','locale','isTest');return(await query.limit(Math.max(1,Math.min(100,limit))).get()).docs.map((doc:any)=>({...doc.data(),id:doc.id}));},
    async adminConversations(){let query:any=col(CHAT_COLLECTIONS.conversations);if(typeof query.select==='function')query=query.select('id','ownerUid','name','updatedAt','lastText','needsReply','isTest');const rows=(await query.limit(501).get()).docs;if(rows.length>500)throw new DashboardError('DATASET_LIMIT_REACHED',503);return rows.map((doc:any)=>doc.data());},
    async conversations(){return(await col(CHAT_COLLECTIONS.conversations).orderBy('updatedAt','desc').limit(200).get()).docs.map(doc=>doc.data());},
    async messages(uid,before){let q:any=col(chatMessagesPath(uid)).orderBy('sequence','desc');if(before!==undefined)q=q.where('sequence','<',before);return(await q.limit(31).get()).docs.map((doc:any)=>doc.data());},
    async mediaCandidates(now,limit){return(await col('kraken_chat_media').where('sweepAt','<=',now).orderBy('sweepAt','asc').limit(limit).get()).docs.map(doc=>doc.data());},
    async propertyMedia(propertyId){const rows=(await col('kraken_chat_media').where('propertyId','==',propertyId).limit(101).get()).docs;if(rows.length>100)throw new DashboardError('DATASET_LIMIT_REACHED',503);return rows.map(doc=>doc.data());},
    async ownerMedia(ownerUid,afterId,limit=101){let query:any=col('kraken_chat_media').where('ownerUid','==',ownerUid).orderBy('__name__');if(afterId)query=query.startAfter(afterId);return(await query.limit(limit).get()).docs.map((doc:any)=>({...doc.data(),id:doc.id}));},
    async legacyMessages(uid){
      const bookings=await all(col('kraken_bookings').where('ownerUid','==',uid).orderBy('__name__'));
      const rows:any[]=[];
      for(const booking of bookings){
        // A TEST runtime never reads a live booking's messages into its conversation.
        if(booking.ownerUid!==uid||booking.bookingId!==booking.id||!chatBookingInScope(booking,isTest))continue;
        const messages=await all(col('kraken_dashboard_messages').where('bookingId','==',booking.id).orderBy('__name__'));
        rows.push(...messages.filter(row=>row.bookingId===booking.id).map(row=>({...row,ownerUid:uid,...(chatBookingReference(booking.reference)?{bookingReference:booking.reference}:{})})));
      }
      return rows;
    },
    async transact(actor,operation,key,payload,work){
      const operationId=crypto.createHash('sha256').update(`${actor}\n${operation}\n${key}`).digest('hex');
      const operationRef=col(CHAT_COLLECTIONS.operations).doc(operationId),fingerprint=canonicalHash(payload);
      return db.runTransaction(async native=>{
        const deletion=(await native.get(col('kraken_account_deletions').doc(actor))).data();
        if(deletion&&['chat_pending','auth_pending','auth_unknown','auth_deleted','cleanup_pending','deleted'].includes(deletion.status))throw new DashboardError('ACCOUNT_DELETION_IN_PROGRESS',409);
        if(typeof payload?.conversationId==='string'&&payload.conversationId!==actor&&/^[A-Za-z0-9_-]{1,128}$/.test(payload.conversationId)){const targetDeletion=(await native.get(col('kraken_account_deletions').doc(payload.conversationId))).data();if(targetDeletion&&['chat_pending','auth_pending','auth_unknown','auth_deleted','cleanup_pending','deleted'].includes(targetDeletion.status))throw new DashboardError('ACCOUNT_DELETION_IN_PROGRESS',409);}
        const previous=(await native.get(operationRef)).data();
        if(previous){if(previous.fingerprint!==fingerprint)throw new DashboardError('IDEMPOTENCY_MISMATCH',409);return{replay:true,data:previous.data};}
        const writes:{name:string;id:string;value:any;create:boolean}[]=[];
        const tx:ChatTransaction={
          get:async(name,id)=>(await native.get(col(name).doc(id))).data()||null,
          set:(name,id,value)=>{writes.push({name,id,value:clean(value),create:false});},
          create:(name,id,value)=>{writes.push({name,id,value:clean(value),create:true});},
        };
        const data=await work(tx);
        // Buffer writes until every authorization/rate/idempotency read has finished.
        for(const item of writes){const ref=col(item.name).doc(item.id);if(item.create)native.create(ref,item.value);else native.set(ref,item.value);}
        native.create(operationRef,clean({id:operationId,actor,operation,fingerprint,data,createdAt:new Date().toISOString(),isTest}));
        return{replay:false,data};
      });
    },
  };
}
