import {ACCOUNT_DELETIONS,accountUnavailable} from './dashboard-account.ts';
import crypto from 'node:crypto';
import type {Firestore} from 'firebase-admin/firestore';
import {DashboardError,canonicalHash} from './dashboard-domain.ts';
import {isTestBookingRecord} from './booking-classification.ts';
import {ADMIN_CUSTOMER_NOTES} from './dashboard-customers.ts';

export const DASHBOARD_COLLECTIONS={profiles:'kraken_dashboard_profiles',properties:'kraken_dashboard_properties',quotes:'kraken_dashboard_quotes',messages:'kraken_dashboard_messages',audit:'kraken_dashboard_audit',operations:'kraken_dashboard_operations',effects:'kraken_dashboard_effects',bookings:'kraken_bookings',mail:'kraken_booking_outbox'} as const;
const clean=(v:any)=>JSON.parse(JSON.stringify(v));
const PROFILE_FIELDS=['name','phone','locale','onboarding'];
const PROPERTY_FIELDS=['id','ownerId','name','type','street','number','postalCode','city','rooms','areaM2','bathrooms','floor','elevator','fragranceFree','pets','notes','favoriteService','archived','revision','snapshotIncomplete'];
export const CUSTOMER_BOOKING_FIELDS=['intakeSnapshot','handover.at','handover.mode','handover.endsAt','includedScope','expirationReason','customer.name','customer.email','customer.phone','bookingId','reference','ownerUid','selection','customer.address','customer.postalCode','customer.city','dashboard.customerDateRequest','dashboard.customerCancellation','dashboard.service','dashboard.propertySnapshot','dashboard.scopeSnapshot','dashboard.price','dashboard.confirmedPrice','dashboard.requestedStart','dashboard.proposal.start','dashboard.requiresCustomerAcceptance','dashboard.locale','dashboard.refundRequest.status','dashboard.isTest','originalQuote.totalCents','originalQuote.pricingVersion','quote.totalCents','quote.pricingVersion','payment.status','payment.amountPaidCents','payment.refundedCents','payment.transactionId','payment.totalDueCents','payment.model','payment.refunds','payment.billingMode','payment.billingPeriod','payment.paymentDueAt','payment.immediatePayment','payment.deadlineRule','checkout.status','status','scheduling','dashboardExecution.startedAt','workSettlement.finalTotalCents','confirmedAt','cancelledAt','termsVersion','termsAcceptance.acceptedAt','termsAcceptedAt','createdAt','revision','isTest','mode','language'];
const MESSAGE_FIELDS=['id','bookingId','author','text','createdAt','delivery','locale','mailJobId'];
const AUDIT_FIELDS=['id','bookingId','action','createdAt','actor','actorName','isTest'];
const MAIL_FIELDS=['id','bookingId','kind','audience','status','providerId','actorName','createdAt','preparedAt','sentAt','delivery.state','delivery.at','notification.languageSnapshot.language','notification.templateId'];
const batches=<T>(values:T[],size=30)=>Array.from({length:Math.ceil(values.length/size)},(_,index)=>values.slice(index*size,(index+1)*size));
async function bounded<T,R>(values:T[],read:(value:T)=>Promise<R>){const results:R[]=new Array(values.length);let cursor=0;await Promise.all(Array.from({length:Math.min(6,values.length)},async()=>{while(cursor<values.length){const index=cursor++;results[index]=await read(values[index]);}}));return results;}
/** Older isolated adapters can omit projection; production Firestore always supports it. */
const project=(query:any,fields:string[])=>typeof query.select==='function'?query.select(...fields):query;
export interface DashboardEffect {id:string;kind:'checkout'|'refund';bookingId:string;actorUid:string;ownerUid:string|null;status:string;attempt?:string;amountCents?:number;[key:string]:any}
export function createDashboardStore(db:Firestore){
 const collection=(name:string)=>db.collection(name);
 const customerMailForBooking=async(bookingId:string)=>(await project(collection(DASHBOARD_COLLECTIONS.mail).where('bookingId','==',bookingId),MAIL_FIELDS).limit(50).get()).docs.map(row=>row.data());
 return {
  async get(name:string,id:string){return(await collection(name).doc(id).get()).data()||null;},
  async list(name:string,field?:string,value?:any){const q=field?collection(name).where(field,'==',value):collection(name);const rows=(await q.limit(501).get()).docs;if(rows.length>500)throw new DashboardError('DATASET_LIMIT_REACHED',503);return rows.map(d=>d.data());},
  async adminConversations(){const rows=(await project(collection('kraken_chat_conversations'),['id','ownerUid','name','updatedAt','lastText','needsReply','isTest']).limit(501).get()).docs;if(rows.length>500)throw new DashboardError('DATASET_LIMIT_REACHED',503);return rows.map(row=>row.data());},
  async adminCustomerNotes(){const rows=(await project(collection(ADMIN_CUSTOMER_NOTES),['id','groupId','mode','text','revision','updatedAt','updatedByName']).limit(501).get()).docs;if(rows.length>500)throw new DashboardError('DATASET_LIMIT_REACHED',503);return rows.map(row=>row.data());},
  async customerProfile(uid:string){const ref=collection(DASHBOARD_COLLECTIONS.profiles).doc(uid);if(typeof db.getAll==='function')return(await db.getAll(ref,{fieldMask:PROFILE_FIELDS}))[0].data()||null;return(await ref.get()).data()||null;},
  async customerProperties(uid:string){const rows=(await project(collection(DASHBOARD_COLLECTIONS.properties).where('ownerId','==',uid),PROPERTY_FIELDS).limit(501).get()).docs;if(rows.length>500)throw new DashboardError('DATASET_LIMIT_REACHED',503);return rows.map(row=>row.data());},
  async customerBookings(uid:string){const rows=(await project(collection(DASHBOARD_COLLECTIONS.bookings).where('ownerUid','==',uid),CUSTOMER_BOOKING_FIELDS).limit(501).get()).docs;if(rows.length>500)throw new DashboardError('DATASET_LIMIT_REACHED',503);return rows.map(row=>row.data());},
  async customerGuestCandidates(email:string){const rows=(await project(collection(DASHBOARD_COLLECTIONS.bookings).where('customer.email','==',email),[...CUSTOMER_BOOKING_FIELDS,'customer.email','accountLink']).limit(501).get()).docs;if(rows.length>500)throw new DashboardError('DATASET_LIMIT_REACHED',503);return rows.filter(row=>row.data()?.bookingId===row.id).map(row=>row.data());},
  async customerRelated(name:string,bookingIds:string[]){
   if(![DASHBOARD_COLLECTIONS.messages,DASHBOARD_COLLECTIONS.audit].includes(name as any))throw new DashboardError('INVALID_COLLECTION');
   const fields=name===DASHBOARD_COLLECTIONS.messages?MESSAGE_FIELDS:AUDIT_FIELDS;
   // Only canonical, server-owned booking IDs reach this method; no browser filter is accepted.
   const modern=typeof collection(name).select==='function';
   const groups=await bounded(batches([...new Set(bookingIds)],modern?30:1),async ids=>(await project(collection(name).where('bookingId',modern?'in':'==',modern?ids:ids[0]),fields).limit(501).get()).docs.map(row=>row.data()));
   const rows=groups.flat();if(rows.length>500)throw new DashboardError('DATASET_LIMIT_REACHED',503);return rows;
  },
  customerMailForBooking,
  /** The customer service establishes ownership before passing these IDs.
   * Keep the existing first 50 rows per booking even when a large booking fills
   * the shared query. Only incomplete buckets need a second scoped read. */
  async customerMailForBookings(bookingIds:string[]){
   const ids=[...new Set(bookingIds)];
   if(ids.length>500||ids.some(id=>typeof id!=='string'||!/^[-_A-Za-z0-9]{1,128}$/.test(id)))throw new DashboardError('DATASET_LIMIT_REACHED',503);
   if(typeof collection(DASHBOARD_COLLECTIONS.mail).select!=='function')return(await bounded(ids,customerMailForBooking)).flat();
   const buckets=new Map<string,any[]>(ids.map(id=>[id,[]]));
   const groups=await bounded(batches(ids),async group=>{
    const rows=(await project(collection(DASHBOARD_COLLECTIONS.mail).where('bookingId','in',group),MAIL_FIELDS).limit(50).get()).docs;
    for(const row of rows){const job=row.data(),bucket=buckets.get(job.bookingId);if(bucket&&bucket.length<50)bucket.push(job);}
    return rows.length===50?group.filter(id=>buckets.get(id)!.length<50):[];
   });
   // Run fallback reads in one pool so multiple saturated groups cannot multiply
   // the six-query concurrency limit.
   const incomplete=groups.flat(),remaining=await bounded(incomplete,customerMailForBooking);
   incomplete.forEach((id,index)=>buckets.set(id,remaining[index]));
   return ids.flatMap(id=>buckets.get(id)!);
  },
  /** Called only after the staff service has established the permitted booking IDs.
   * Project mail metadata, never customer bodies, addresses, links or provider payloads. */
  async adminMailForBookings(bookingIds:string[]){
   const ids=[...new Set(bookingIds)];
   if(ids.length>500||ids.some(id=>typeof id!=='string'||!/^[-_A-Za-z0-9]{1,128}$/.test(id)))throw new DashboardError('DATASET_LIMIT_REACHED',503);
   const modern=typeof collection(DASHBOARD_COLLECTIONS.mail).select==='function';
   const groups=await bounded(batches(ids,modern?30:1),async group=>{
    const rows=(await project(collection(DASHBOARD_COLLECTIONS.mail).where('bookingId',modern?'in':'==',modern?group:group[0]),MAIL_FIELDS).limit(501).get()).docs;
    if(rows.length>500)throw new DashboardError('DATASET_LIMIT_REACHED',503);return rows.map(row=>row.data());
   });
   const rows=groups.flat();if(rows.length>500)throw new DashboardError('DATASET_LIMIT_REACHED',503);return rows;
  },
  async adminMailJobs(jobIds:string[]){
   const ids=[...new Set(jobIds)];if(ids.length>500||ids.some(id=>typeof id!=='string'||!id||id.length>500))throw new DashboardError('DATASET_LIMIT_REACHED',503);
   const groups=await bounded(batches(ids,100),async group=>{
    const refs=group.map(id=>collection(DASHBOARD_COLLECTIONS.mail).doc(crypto.createHash('sha256').update(id).digest('hex')));
    const rows=typeof db.getAll==='function'?await db.getAll(...refs,{fieldMask:MAIL_FIELDS}):await bounded(refs,async ref=>ref.get());return rows.map(row=>row.data()).filter(Boolean);
   });return groups.flat();
  },
  async customerMailJobs(jobIds:string[]){
   const groups=await bounded(batches([...new Set(jobIds)],100),async ids=>{
    const refs=ids.map(id=>collection(DASHBOARD_COLLECTIONS.mail).doc(crypto.createHash('sha256').update(id).digest('hex')));
    const rows=typeof db.getAll==='function'?await db.getAll(...refs,{fieldMask:['id','bookingId','status','delivery.state','delivery.at']}):await bounded(refs,async ref=>ref.get());
    return rows.map(row=>row.data()).filter(Boolean);
   });return groups.flat();
  },
  /** A fresh Auth lookup proves the owner before this private method is called.
   * Each original unowned booking and its audit are changed in the same CAS transaction.
   * Payment, quote, contractual and archived invoice documents are never rewritten. */
  async linkVerifiedGuests(owner:{uid:string;email:string},bookingIds:string[],mode:string,now:number){
   if(!owner||!/^[-_A-Za-z0-9]{1,128}$/.test(owner.uid)||typeof owner.email!=='string'||owner.email!==owner.email.trim().toLowerCase()||!/^\S+@\S+\.\S+$/.test(owner.email))throw new DashboardError('SESSION_REQUIRED',401);
   if(!['test','live'].includes(mode)||!Number.isFinite(now))throw new DashboardError('DASHBOARD_UNAVAILABLE',503);
   const ids=[...new Set(bookingIds)].filter(id=>/^[-_A-Za-z0-9]{1,128}$/.test(id));if(ids.length>500)throw new DashboardError('DATASET_LIMIT_REACHED',503);
   const linked:any[]=[];
   for(const batch of batches(ids,100))linked.push(...await db.runTransaction(async native=>{
    const refs=batch.map(id=>collection(DASHBOARD_COLLECTIONS.bookings).doc(id)),auditIds=batch.map(id=>crypto.createHash('sha256').update(`guest-account-link:${id}:${owner.uid}`).digest('hex'));
    const auditRefs=auditIds.map(id=>collection(DASHBOARD_COLLECTIONS.audit).doc(id));
    if(accountUnavailable((await native.get(collection(ACCOUNT_DELETIONS).doc(owner.uid))).data()))throw new DashboardError('ACCOUNT_UNAVAILABLE',401);
    const [records,audits]=await Promise.all([
     typeof native.getAll==='function'?native.getAll(...refs,{fieldMask:[...CUSTOMER_BOOKING_FIELDS,'customer.email','accountLink']}):Promise.all(refs.map(ref=>native.get(ref))),
     typeof native.getAll==='function'?native.getAll(...auditRefs,{fieldMask:['id']}):Promise.all(auditRefs.map(ref=>native.get(ref))),
    ]);
    const result:any[]=[];
    for(let index=0;index<batch.length;index++){
     const record=records[index].data(),id=batch[index];
     if(!record||record.bookingId!==id||record.mode!==mode||mode==='live'&&(record.isTest===true||record.dashboard?.isTest===true)||typeof record.customer?.email!=='string'||record.customer.email.trim().toLowerCase()!==owner.email)continue;
     if(record.ownerUid===owner.uid){result.push(record);continue;}
     const previousPropertyOwner=record.dashboard?.propertySnapshot?.ownerId;
     if(record.ownerUid!==undefined&&record.ownerUid!==null||record.accountLink!==undefined&&record.accountLink!==null||previousPropertyOwner!==undefined&&previousPropertyOwner!==null&&previousPropertyOwner!==''||audits[index].exists||!Number.isSafeInteger(record.revision)||record.revision<1)continue;
     const patch={ownerUid:owner.uid,revision:record.revision+1,accountLink:{version:1,source:'verified_email',uid:owner.uid,linkedAt:new Date(now).toISOString()}};
     native.update(refs[index],patch);
     native.create(auditRefs[index],{id:auditIds[index],bookingId:id,ownerUid:owner.uid,actor:owner.uid,action:'guest_account_linked',source:'verified_email',createdAt:new Date(now).toISOString(),isTest:mode==='test',previousRevision:record.revision,revision:patch.revision});
     result.push({...record,...patch});
    }return result;
   }));return linked;
  },
  /** Staff-only service calls this method; preserve real IDs for older contact records too. */
  async listContactEnquiries(){const rows=(await collection('contact_messages').limit(501).get()).docs;if(rows.length>500)throw new DashboardError('DATASET_LIMIT_REACHED',503);return rows.map(d=>({...d.data(),id:d.id||d.data()?.id}));},
  /** Domain state, audit and idempotent response commit together. No network provider call belongs here. */
  async transact(actor:string,operation:string,key:string,payload:any,work:(tx:any)=>Promise<any>){
   const operationId=crypto.createHash('sha256').update(`${actor}\n${operation}\n${key}`).digest('hex'),fingerprint=canonicalHash(payload),ref=collection(DASHBOARD_COLLECTIONS.operations).doc(operationId);
   return db.runTransaction(async native=>{
    if(operation!=='account:delete'&&accountUnavailable((await native.get(collection(ACCOUNT_DELETIONS).doc(actor))).data()))throw new DashboardError('ACCOUNT_UNAVAILABLE',401);
    const previous=(await native.get(ref)).data();
    if(previous){if(previous.fingerprint!==fingerprint)throw new DashboardError('IDEMPOTENCY_MISMATCH',409);return{replay:true,data:previous.result,effect:previous.effect||null,operationId};}
    const writes:any[]=[];
    const tx={get:async(name:string,id:string)=>(await native.get(collection(name).doc(id))).data()||null,
     bookingsOnDay:async(date:string,mode:string)=>{
      const query=collection(DASHBOARD_COLLECTIONS.bookings).where('scheduling.date','==',date).limit(251);
      const result=await native.get(query);
      if(result.docs.length>250)throw new DashboardError('AVAILABILITY_BOOKINGS_UNAVAILABLE',503);
      return result.docs.map(doc=>doc.data()).filter(record=>mode==='test'?record.mode==='test':!isTestBookingRecord(record));
     },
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
