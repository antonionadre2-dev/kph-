import crypto from 'node:crypto';
import type {Firestore} from 'firebase-admin/firestore';
import {DashboardError,canonicalHash} from './dashboard-domain.ts';

export const DASHBOARD_COLLECTIONS={profiles:'kraken_dashboard_profiles',properties:'kraken_dashboard_properties',quotes:'kraken_dashboard_quotes',messages:'kraken_dashboard_messages',audit:'kraken_dashboard_audit',operations:'kraken_dashboard_operations',effects:'kraken_dashboard_effects',bookings:'kraken_bookings',mail:'kraken_booking_outbox',customerNotes:'kraken_dashboard_customer_notes'} as const;
const clean=(v:any)=>JSON.parse(JSON.stringify(v));
export interface DashboardEffect {id:string;kind:'checkout'|'refund';bookingId:string;actorUid:string;ownerUid:string|null;status:string;attempt?:string;amountCents?:number;[key:string]:any}
export function createDashboardStore(db:Firestore,{accountErasureSecret}:{accountErasureSecret?:string}={}){
 const collection=(name:string)=>db.collection(name);
 return {
  async get(name:string,id:string){return(await collection(name).doc(id).get()).data()||null;},
  async list(name:string,field?:string,value?:any){const q=field?collection(name).where(field,'==',value):collection(name);const rows=(await q.limit(501).get()).docs;if(rows.length>500)throw new DashboardError('DATASET_LIMIT_REACHED',503);return rows.map(d=>d.data());},
  /** Staff-only service calls this method; preserve real IDs for older contact records too. */
  async listContactEnquiries(){const rows=(await collection('contact_messages').limit(501).get()).docs;if(rows.length>500)throw new DashboardError('DATASET_LIMIT_REACHED',503);return rows.map(d=>({...d.data(),id:d.id||d.data()?.id}));},
  /** Domain state, audit and idempotent response commit together. No network provider call belongs here. */
  async transact(actor:string,operation:string,key:string,payload:any,work:(tx:any)=>Promise<any>){
   const operationId=crypto.createHash('sha256').update(`${actor}\n${operation}\n${key}`).digest('hex'),fingerprint=canonicalHash(payload),ref=collection(DASHBOARD_COLLECTIONS.operations).doc(operationId);
   return db.runTransaction(async native=>{
    if(accountErasureSecret&&accountErasureSecret.length>=32){const deletionId=crypto.createHmac('sha256',accountErasureSecret).update(actor).digest('hex'),deletion=(await native.get(collection('kraken_account_deletions').doc(deletionId))).data();if(deletion&&['data_erased','deleted'].includes(deletion.status))throw new DashboardError('ACCOUNT_DELETION_PENDING',403);}
    const previous=(await native.get(ref)).data();
    if(previous){if(previous.fingerprint!==fingerprint)throw new DashboardError('IDEMPOTENCY_MISMATCH',409);return{replay:true,data:previous.result,effect:previous.effect||null,operationId};}
    const writes:any[]=[];
    const tx={get:async(name:string,id:string)=>(await native.get(collection(name).doc(id))).data()||null,
     set:(name:string,id:string,value:any)=>writes.push({ref:collection(name).doc(id),value:clean(value)}),
     create:(name:string,id:string,value:any)=>writes.push({ref:collection(name).doc(id),value:clean(value),create:true})};
    const result=await work(tx);
    for(const item of writes)if(item.create)native.create(item.ref,item.value);else native.set(item.ref,item.value);
    native.create(ref,clean({id:operationId,ownerUid:actor,operation,fingerprint,result:result.data??null,effect:result.effect||null,createdAt:Date.now()}));
    return{replay:false,data:result.data??null,effect:result.effect||null,operationId};
   });
  },
  /** External effects have a durable claim; an interrupted POST is never issued again blindly. */
  async claimEffect(id:string,now:number):Promise<DashboardEffect|null>{return db.runTransaction(async tx=>{const ref=collection(DASHBOARD_COLLECTIONS.effects).doc(id),row=(await tx.get(ref)).data() as DashboardEffect|undefined;if(!row||row.status!=='queued')return null;const claimed:DashboardEffect={...row,status:'processing',claimedAt:now,attempt:crypto.randomUUID()};tx.set(ref,clean(claimed));return claimed;});},
  async finishEffect(id:string,attempt:string,fields:any){return db.runTransaction(async tx=>{const ref=collection(DASHBOARD_COLLECTIONS.effects).doc(id),row=(await tx.get(ref)).data();if(row?.attempt!==attempt)return row||null;const next={...row,...fields};tx.set(ref,clean(next));return next;});},
 };
}
export type DashboardStore=ReturnType<typeof createDashboardStore>;
