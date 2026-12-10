import crypto from 'node:crypto';
import { AVAILABILITY_DAY_COLLECTION, CAPACITY_CLAIMS, claimHandoverCapacity, releasedCapacity } from './booking-capacity.ts';
import { DashboardError } from './dashboard-domain.ts';
import { isTestBookingRecord } from './booking-classification.ts';
import type { HandoverPlan } from '../src/booking/handover.ts';
import { prepaymentExpiryDecision } from './booking-prepayment-expiry.ts';
import type { Firestore } from 'firebase-admin/firestore';
import { mailRetryBlock } from './booking-mail-safety.ts';
import {nextMailDelivery} from './booking-mail-delivery.ts';
import {allocateIntakeIdentity} from './booking-intake-snapshot.ts';

export const digest = (value:string) => crypto.createHash('sha256').update(value).digest('hex');
const clean = <T>(value:T):T => JSON.parse(JSON.stringify(value));
export class BookingError extends Error { constructor(public code:string, public status=400) { super(code); } }

/** Only Admin SDK calls may access this namespace. All idempotency/leases are durable. */
export function createFirestoreBookingStore(db:Firestore) {
  const bookings=db.collection('kraken_bookings');
  const keys=db.collection('kraken_booking_idempotency');
  const outbox=db.collection('kraken_booking_outbox');
  const rate=db.collection('kraken_booking_rates');
  const emailSuppressions=db.collection('kraken_booking_email_suppressions');
  const emailEvents=db.collection('kraken_booking_email_events');
  const emailDelivery=db.collection('kraken_booking_email_delivery');
  return {
    async get(id:string):Promise<any> { return (await bookings.doc(id).get()).data() || null; },
    async listForOperator(reference?:string){
      const query=reference?bookings.where('reference','==',reference).limit(25):bookings.orderBy('createdAt','desc').limit(25);
      return (await query.get()).docs.map(row=>row.data());
    },
    async findByReferenceEmail(reference:string,email:string){
      const result=await bookings.where('reference','==',reference).where('customer.email','==',email).limit(1).get();
      return result.empty?null:result.docs[0].data();
    },
    async getCreated(key: string, fingerprint: string) {
      const previous=(await keys.doc(digest(key)).get()).data();
      if(!previous)return null;
      if(previous.fingerprint!==fingerprint)throw new BookingError('IDEMPOTENCY_CONFLICT',409);
      const existing=(await bookings.doc(previous.id).get()).data();
      if(!existing)throw new BookingError('REQUEST_UNAVAILABLE',503);
      return existing;
    },
    async listPaymentCheckingAlerts(now: number, limit: number) {
      const rows=await bookings.where('invoicePaymentCheckingAlertDueAt','>=',0).where('invoicePaymentCheckingAlertDueAt','<=',now)
        .orderBy('invoicePaymentCheckingAlertDueAt').limit(limit).get();
      return rows.docs.map(row=>row.data()).filter(record=>record.mode==='live'&&
        record.invoicePaymentChecking?.mode==='live'&&typeof record.invoicePaymentCheckingAlertDueAt==='number');
    },
    async expireUnpaidCapacity(mode: string, now: number, makeJob: (record: any) => any) {
      const candidates = await bookings.where('capacityExpiryCheckAt','>=',0).where('capacityExpiryCheckAt','<=',now).orderBy('capacityExpiryCheckAt').limit(12).get();
      let expired=0, review=0;
      for(const candidate of candidates.docs){
        const outcome=await db.runTransaction(async tx=>{
          const record=(await tx.get(candidate.ref)).data();
          if(!record||record.mode!==mode||typeof record.capacityExpiryCheckAt!=='number'||record.capacityExpiryCheckAt>now)return null;
          const reminderId=record.dashboard?.reminderJobId ?? record.autoConfirmation?.reminderJobId;
          const reminder=reminderId?(await tx.get(outbox.doc(digest(reminderId)))).data():null;
          const decision=prepaymentExpiryDecision(record,reminder,now);
          if(decision==='skip'){tx.update(candidate.ref,{capacityExpiryCheckAt:null});return decision;}
          if(decision==='wait_for_reminder'||decision==='needs_payment_review'){
            tx.update(candidate.ref,{capacityExpiryCheckAt:null,capacityExpiryReview:decision,revision:record.revision+1});
            return decision;
          }
          const stamp=new Date(now).toISOString();
          const next={...record,status:'expired',expiredAt:stamp,expirationReason:'payment_deadline',
            capacityRelease:{state:'released',recordedAt:stamp},capacityExpiryCheckAt:null,revision:record.revision+1,
            scheduling:{...record.scheduling,status:'needs_reschedule'},payment:{...record.payment,status:'expired'}};
          const job=makeJob(next);
          tx.set(candidate.ref,clean(next));
          tx.create(outbox.doc(digest(job.id)),clean(job));
          return decision;
        });
        if(outcome==='expire')expired++;
        if(outcome==='wait_for_reminder'||outcome==='needs_payment_review')review++;
      }
      return {expired,review};
    },
    async listMailForBooking(id:string){return (await outbox.where('bookingId','==',id).limit(50).get()).docs.map(row=>row.data());},
    async requeueFailedMail(bookingId:string,jobId:string,expectedAttempts:number,operatorId:string,now:number){
      return db.runTransaction(async tx=>{
        const ref=outbox.doc(digest(jobId)),job=(await tx.get(ref)).data(),bookingRef=bookings.doc(bookingId),record=(await tx.get(bookingRef)).data();
        if(!record||!job||job.bookingId!==bookingId)throw new BookingError('BOOKING_NOT_FOUND',404);
        const suppressed=(await tx.get(emailSuppressions.doc(digest(record.customer.email)))).exists;
        if(job.attempts!==expectedAttempts)throw new BookingError('EMAIL_STATE_CHANGED',409);
        const reason=mailRetryBlock(job,record,suppressed);if(reason)throw new BookingError(reason,409);
        tx.update(ref,{status:'queued',dueAt:now,leaseUntil:null,lastRetryAt:now,lastRetryBy:operatorId,manualRetries:(job.manualRetries||0)+1});
        tx.update(bookingRef,{email:{...record.email,[job.kind]:'queued'}});
        return job.id;
      });
    },
    async create(key:string, fingerprint:string, record:any, mail:any, automatic?:{plan:HandoverPlan;startsAt:string}) {
      return db.runTransaction(async tx=>{
        const ref=keys.doc(digest(key)), previous=(await tx.get(ref)).data();
        if(previous) {
          if(previous.fingerprint!==fingerprint)throw new BookingError('IDEMPOTENCY_CONFLICT',409);
          const existing=(await tx.get(bookings.doc(previous.id))).data();
          if(!existing)throw new BookingError('REQUEST_UNAVAILABLE',503);
          return existing;
        }
        const recoveryRef=record.recoveryId?keys.doc(digest(`recovery:${record.recoveryId}`)):null;
        const linked=recoveryRef?(await tx.get(recoveryRef)).data():null;
        if(linked) {
          const existing=(await tx.get(bookings.doc(linked.id))).data();
          if(!existing || existing.customer.email!==record.customer.email)throw new BookingError('RECOVERY_EMAIL_MISMATCH',409);
          if(automatic&&!existing.autoConfirmation)throw new BookingError('AUTO_CONFIRM_UNAVAILABLE',409);
          tx.create(ref,{id:existing.bookingId,fingerprint,createdAt:record.createdAt});
          return existing;
        }
        let finalized=record;
        const writes: Array<{name:string;id:string;value:any}>=[];
        const read=(name:string,id:string)=>tx.get(db.collection(name).doc(id)).then(snapshot=>snapshot.data()||null);
        const stage=(name:string,id:string,value:any)=>{writes.push({name,id,value});};
        if(automatic){
          try {
            const capacityClaim=await claimHandoverCapacity({
              get:read,set:stage,async bookingsOnDay(date,mode){
                const rows=await tx.get(bookings.where('scheduling.date','==',date).limit(251));
                if(rows.docs.length>250)throw new BookingError('AVAILABILITY_BOOKINGS_UNAVAILABLE',503);
                return rows.docs.map(row=>row.data()).filter(row=>mode==='test'?row.mode==='test':!isTestBookingRecord(row));
              },
            },finalized,automatic.plan,record.scheduling.date,automatic.startsAt);
            finalized={...finalized,capacityClaim};
          }catch(cause){
            if(cause instanceof DashboardError)throw new BookingError(cause.code,cause.status);
            throw cause;
          }
        }
        if(record.intakeSnapshot?.version===1){
          const prior=(await tx.get(bookings.where('customer.email','==',record.customer.email).limit(501))).docs;
          if(prior.length>500)throw new BookingError('DATASET_LIMIT_REACHED',503);
          const existing=prior.map(row=>row.data()).filter(row=>row.mode===record.mode).length;
          finalized=await allocateIntakeIdentity({get:read,set:stage},finalized,existing);
        }
        const made=typeof mail==='function'?mail(finalized):mail,jobs=Array.isArray(made)?made:made?[made]:[];
        for(const {name,id,value} of writes)tx.set(db.collection(name).doc(id),clean(value));
        tx.create(bookings.doc(finalized.bookingId),clean(finalized));
        tx.create(ref,{id:finalized.bookingId,fingerprint,createdAt:finalized.createdAt});
        if(recoveryRef)tx.create(recoveryRef,{id:finalized.bookingId,createdAt:finalized.createdAt});
        for(const job of jobs)if(job)tx.create(outbox.doc(digest(job.id)),clean(job));
        return finalized;
      });
    },
    async mutate(id:string, transform:(current:any)=>any) {
      return db.runTransaction(async tx=>{
        const ref=bookings.doc(id), current=(await tx.get(ref)).data();
        if(!current)throw new BookingError('BOOKING_NOT_FOUND',404);
        const next=transform(current);
        if(next)tx.set(ref,clean(next));
        return next || current;
      });
    },
    async mutateWithMail(id:string, transform:(current:any)=>any, makeJob:(next:any)=>any, checkCapacity=false) {
      return db.runTransaction(async tx=>{
        const ref=bookings.doc(id),current=(await tx.get(ref)).data();
        if(!current)throw new BookingError('BOOKING_NOT_FOUND',404);
        const next=transform(current);
        if(checkCapacity&&next!==current&&['test','live'].includes(next.mode)){
          const dayId=next.mode+'_'+next.scheduling.date;
          const [day,capacity]=await Promise.all([
            tx.get(db.collection(AVAILABILITY_DAY_COLLECTION).doc(dayId)),
            tx.get(db.collection(CAPACITY_CLAIMS).doc(dayId)),
          ]);
          if(day.data()?.blocked===true)throw new BookingError('AVAILABILITY_DAY_BLOCKED',409);
          const claim=capacity.data();
          if(claim&&claim.bookingId!==id&&!releasedCapacity((await tx.get(bookings.doc(claim.bookingId))).data())){
            throw new BookingError('AVAILABILITY_BOOKING_CONFLICT',409);
          }
        }
        const made=makeJob(next), jobs=Array.isArray(made)?made:made?[made]:[];
        const pending=[];
        for(const job of jobs){const ref=outbox.doc(digest(job.id));pending.push({ref,job,exists:(await tx.get(ref)).exists});}
        tx.set(ref,clean(next));
        for(const item of pending)if(!item.exists)tx.create(item.ref,clean(item.job));
        return next;
      });
    },
    async addMail(job:any) {
      return db.runTransaction(async tx=>{const ref=outbox.doc(digest(job.id));if((await tx.get(ref)).exists)return false;tx.create(ref,clean(job));return true;});
    },
    /** Internal outbox CAS for provider scheduling/cancellation; never accepts browser fields. */
    async mutateMail(id:string,transform:(current:any)=>any) {
      return db.runTransaction(async tx=>{
        const ref=outbox.doc(digest(id)),current=(await tx.get(ref)).data();if(!current)return null;
        let next=transform(current);
        if(next&&typeof next.providerId==='string'&&next.providerId!==current.providerId){
          const observed=(await tx.get(emailDelivery.doc(digest(next.providerId)))).data();
          const recipient=typeof next.prepared?.to==='string'?next.prepared.to.trim().toLowerCase():'';
          if(observed&&recipient&&observed.recipientDigest===digest(recipient))next={...next,delivery:observed.delivery};
        }
        if(next)tx.set(ref,clean(next));return next||current;
      });
    },
    async getMail(id:string) {
      return (await outbox.doc(digest(id)).get()).data()||null;
    },
    async prepareMail(id:string,message:any,preparedAt:number,expiresAt?:number) {
      return db.runTransaction(async tx=>{
        const ref=outbox.doc(digest(id)),current=(await tx.get(ref)).data();
        if(!current||!['sending','scheduling'].includes(current.status))return null;
        if(current.prepared)return current.prepared;
        const prepared=clean(message);
        tx.update(ref,{prepared,preparedAt,...(expiresAt?{preparedExpiresAt:expiresAt}:{})});
        return prepared;
      });
    },
    async updateLanguageAndPending(id:string,languageSnapshot:any,now:number,updateNotification:(notification:any)=>any) {
      return db.runTransaction(async tx=>{
        const ref=bookings.doc(id),record=(await tx.get(ref)).data();
        if(!record)throw new BookingError('BOOKING_NOT_FOUND',404);
        const pending=await tx.get(outbox.where('bookingId','==',id));
        for(const doc of pending.docs){const job=doc.data();if(job.status==='queued'&&!(job.attempts>0)&&!job.prepared&&job.notification)tx.update(doc.ref,{notification:clean(updateNotification(job.notification))});}
        const next={...record,language:languageSnapshot.language,languageSnapshot,communicationPreferenceUpdatedAt:now,revision:record.revision+1};
        tx.set(ref,clean(next));return next;
      });
    },
    async listDueMail(now:number,limit=20) {
      return (await outbox.where('status','==','queued').where('dueAt','<=',now).orderBy('dueAt').limit(Math.max(1,Math.min(20,Math.floor(limit)))).get()).docs.map(doc=>doc.data());
    },
    async claimMail(id:string, now:number):Promise<any> {
      return db.runTransaction(async tx=>{const ref=outbox.doc(digest(id)), current=(await tx.get(ref)).data();if(!current || current.status!=='queued' || current.dueAt>now)return null;const attempts=Number.isSafeInteger(current.attempts)&&current.attempts>=0?current.attempts:0;const next={...current,status:'sending',attempts:attempts+1,leaseUntil:now+60000};tx.set(ref,next);return next;});
    },
    async finishMail(id:string, status:string, providerId:string|null, retryAt?:number,failure?:any) {
      await db.runTransaction(async tx=>{
        const ref=outbox.doc(digest(id)),current=(await tx.get(ref)).data();
        if(current?.status!=='sending')return;
        const observed=providerId?(await tx.get(emailDelivery.doc(digest(providerId)))).data():null;
        const recipient=typeof current.prepared?.to==='string'?current.prepared.to.trim().toLowerCase():null;
        const delivery=observed&&recipient&&observed.recipientDigest===digest(recipient)?observed.delivery:current.delivery;
        tx.update(ref,{status,providerId,leaseUntil:null,...(delivery?{delivery}:{}),...(failure?{failure:clean(failure)}:status==='sent'?{failure:null}:{}),...(status==='queued'&&Number.isSafeInteger(retryAt)?{dueAt:retryAt}:{}),...(current.kind==='customer_access'&&status!=='queued'?{message:null,prepared:null,authorisedLinks:null}:{})});
      });
    },
    /** The inbox document also covers a webhook racing the send response. No email body is stored here. */
    async recordEmailDelivery(providerId:string,email:string,delivery:any){
      const ref=emailDelivery.doc(digest(providerId)),recipientDigest=digest(email);
      return db.runTransaction(async tx=>{
        const previous=(await tx.get(ref)).data();
        if(previous&&previous.recipientDigest!==recipientDigest)throw new BookingError('EMAIL_EVENT_RECIPIENT_CONFLICT',409);
        const jobs=await tx.get(outbox.where('providerId','==',providerId).limit(20));
        const next=nextMailDelivery(previous?.delivery,delivery);
        const matching=jobs.docs.filter(doc=>{
          const job=doc.data(),recipient=typeof job.prepared?.to==='string'?job.prepared.to.trim().toLowerCase():typeof job.email==='string'?job.email.trim().toLowerCase():'';
          return recipient&&digest(recipient)===recipientDigest;
        });
        tx.set(ref,{providerId,recipientDigest,delivery:next});
        for(const doc of matching)tx.update(doc.ref,{delivery:next});
      });
    },
    async markStaleMail(now:number,{limit=20,deadlineAt=Infinity}={}) {
      for(const doc of (await outbox.where('status','==','sending').where('leaseUntil','<=',now).limit(Math.max(1,Math.min(20,Math.floor(limit)))).get()).docs) {
        if(performance.now()+15000>=deadlineAt)break;
        await db.runTransaction(async tx=>{
        const current=(await tx.get(doc.ref)).data();
        const bookingRef=current?.bookingId?bookings.doc(current.bookingId):null;
        const booking=bookingRef?(await tx.get(bookingRef)).data():null;
        if(current?.status==='sending' && current.leaseUntil<=now) {
          tx.update(doc.ref,{status:'delivery_unknown',...(current.kind==='customer_access'?{message:null,prepared:null,authorisedLinks:null}:{})});
          if(bookingRef&&booking&&current.kind!=='customer_access')tx.update(bookingRef,{email:{...booking.email,[current.kind]:'delivery_unknown'}});
        }
        });
      }
    },
    async consumeRate(key:string, now:number, windowMs:number, limit:number) {
      return db.runTransaction(async tx=>{const ref=rate.doc(digest(key)), current=(await tx.get(ref)).data();const next=current && current.expiresAt>now ? {...current,count:current.count+1} : {count:1,expiresAt:now+windowMs};tx.set(ref,next);return next.count<=limit;});
    },
    async listByEmail(email:string) { return (await bookings.where('customer.email','==',email).limit(50).get()).docs.map(doc=>doc.data()); },
    async isEmailSuppressed(email:string) { return (await emailSuppressions.doc(digest(email)).get()).exists; },
    async suppressEmail(email:string, reason:string, now:number) {
      await db.runTransaction(async tx=>{const ref=emailSuppressions.doc(digest(email)),current=(await tx.get(ref)).data();tx.set(ref,{reason:current?.reason==='complaint'?'complaint':reason,createdAt:current?.createdAt||now});});
      const matching=await bookings.where('customer.email','==',email).get();
      const queries=[outbox.where('email','==',email),...matching.docs.map(doc=>outbox.where('bookingId','==',doc.id))];
      for(const query of queries)for(const doc of (await query.get()).docs)await db.runTransaction(async tx=>{const job=(await tx.get(doc.ref)).data();if(job?.audience==='owner'&&(job.prepared?.to||job.email)!==email)return;if(job?.status==='queued')tx.update(doc.ref,{status:'cancelled',...(job.kind==='customer_access'?{message:null,prepared:null,authorisedLinks:null}:{})});});
      for(const doc of matching.docs)await db.runTransaction(async tx=>{const record=(await tx.get(doc.ref)).data();if(record){const email=Object.fromEntries(Object.entries(record.email||{}).map(([kind,status])=>[kind,['owner_request','urgent_payment_owner'].includes(kind)?status:status==='queued'||status==='sending'?'failed':status]));tx.update(doc.ref,{email,emailDelivery:{status:reason,updatedAt:now}});}});
    },
    async emailEventProcessed(id:string, fingerprint:string) {const result=(await emailEvents.doc(digest(id)).get()).data();if(result&&result.fingerprint!==fingerprint)throw new BookingError('EVENT_CONFLICT',409);return Boolean(result);},
    async finishEmailEvent(id:string,fingerprint:string,now:number) {await db.runTransaction(async tx=>{const ref=emailEvents.doc(digest(id)),current=(await tx.get(ref)).data();if(current&&current.fingerprint!==fingerprint)throw new BookingError('EVENT_CONFLICT',409);if(!current)tx.create(ref,{fingerprint,processedAt:now});});},
  };
}
export type BookingStore = ReturnType<typeof createFirestoreBookingStore>;
