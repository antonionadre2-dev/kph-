import {DashboardError,bookingDTO} from './dashboard-domain.ts';
import {normalizeLocalityLabel} from '../src/booking/postcodeLocation.ts';
import {DASHBOARD_COLLECTIONS as C,type DashboardStore} from './dashboard-store.ts';
import {dashboardOnboarding} from './dashboard-onboarding.ts';
import {catalogs} from '../integrations/email-collection/index.mjs';
import type {DashboardActor} from './dashboard-service.ts';
import type {DashboardOnboarding,ContactEnquiry} from '../src/dashboard/types.ts';
import {mailDeliveryPresentation} from './booking-mail-delivery.ts';

export interface CustomerDashboardLoadOptions {
  /** Supplied only by the authenticated server handler, never by a request body. */
  confirmGuestIdentity?:()=>Promise<{uid:string;email?:string;emailVerified:boolean;disabled:boolean}>;
  onTiming?:(phase:'account'|'records'|'guest_link'|'history',milliseconds:number)=>void;
}

/** Firestore/provider concurrency stays bounded even for a large account. */
export async function dashboardMapLimit<T,R>(values:readonly T[],work:(value:T,index:number)=>Promise<R>,limit=6):Promise<R[]> {
  const result:R[]=new Array(values.length);let cursor=0;
  await Promise.all(Array.from({length:Math.min(limit,values.length)},async()=>{
    while(cursor<values.length){const index=cursor++;result[index]=await work(values[index],index);}
  }));
  return result;
}
const email=(value:unknown)=>typeof value==='string'?value.trim().toLowerCase():'';
const unowned=(row:any)=>(row.ownerUid===undefined||row.ownerUid===null)&&(row.accountLink===undefined||row.accountLink===null)
  &&(row.dashboard?.propertySnapshot?.ownerId===undefined||row.dashboard?.propertySnapshot?.ownerId===null||row.dashboard?.propertySnapshot?.ownerId==='');
function currentOwner(actor:DashboardActor,person:any){
  if(actor.admin||actor.verified!==true||person?.uid!==actor.uid||person?.emailVerified!==true||person?.disabled!==false||!email(actor.email)||email(person.email)!==email(actor.email))throw new DashboardError('SESSION_REQUIRED',401);
  return{uid:actor.uid,email:email(actor.email)};
}

/** Customer-only read path. Staff retains its separate, unchanged mapping. */
export async function loadCustomerDashboard({actor,store,mode,capabilities,clock,options={}}:{actor:DashboardActor;store:DashboardStore;mode:string;capabilities:any;clock:()=>number;options?:CustomerDashboardLoadOptions}){
  if(actor.admin||actor.verified!==true)throw new DashboardError('EMAIL_VERIFICATION_REQUIRED',403);
  let started=performance.now();
  const [profile,properties,owned,candidates]=await Promise.all([
    store.customerProfile(actor.uid),store.customerProperties(actor.uid),store.customerBookings(actor.uid),
    options.confirmGuestIdentity?store.customerGuestCandidates(email(actor.email)):Promise.resolve([]),
  ]);
  options.onTiming?.('records',performance.now()-started);
  const guests=candidates.filter(row=>unowned(row)&&row.mode===mode&&!(mode==='live'&&(row.isTest===true||row.dashboard?.isTest===true)));
  let linked:any[]=[];
  if(guests.length&&options.confirmGuestIdentity){
    started=performance.now();
    const owner=currentOwner(actor,await options.confirmGuestIdentity());
    linked=await store.linkVerifiedGuests(owner,guests.map(row=>row.bookingId),mode,clock());
    options.onTiming?.('guest_link',performance.now()-started);
  }
  // The email and UID reads can race another login's completed link. Merge the
  // already-owned candidates too, but never grant access by email alone.
  const ownedById=new Map<string,any>();
  for(const row of [...owned,...candidates,...linked])if(row.ownerUid===actor.uid&&(!ownedById.has(row.bookingId)||ownedById.get(row.bookingId).revision<=row.revision))ownedById.set(row.bookingId,row);
  const records=[...ownedById.values()];
  const ids=records.map(row=>row.bookingId),permitted=new Set(ids);
  started=performance.now();
  const [messages,events,mailRows]=await Promise.all([
    store.customerRelated(C.messages,ids),store.customerRelated(C.audit,ids),
    store.customerMailForBookings(ids),
  ]);
  const jobs=new Map<string,any>(),mailByBooking=new Map<string,any[]>();
  for(const job of mailRows)if(permitted.has(job.bookingId)&&typeof job.id==='string'){
    jobs.set(job.id,job);
    const group=mailByBooking.get(job.bookingId)||[];group.push(job);mailByBooking.set(job.bookingId,group);
  }
  const missing=[...new Set(messages.filter(row=>permitted.has(row.bookingId)&&typeof row.mailJobId==='string'&&!jobs.has(row.mailJobId)).map(row=>row.mailJobId))];
  for(const job of await store.customerMailJobs(missing))if(job&&permitted.has(job.bookingId))jobs.set(job.id,job);
  const shownMessages=messages.filter(row=>permitted.has(row.bookingId)).map(row=>{
    const job=jobs.get(row.mailJobId),delivery=row.mailJobId?(job?.bookingId===row.bookingId?mailDeliveryPresentation(job):'unknown'):row.delivery;
    return{...row,delivery,mailJobId:undefined,ownerUid:undefined};
  });
  const linkedByBooking=new Map<string,Set<string>>();
  for(const row of messages)if(permitted.has(row.bookingId)&&typeof row.mailJobId==='string'){
    const linked=linkedByBooking.get(row.bookingId)||new Set<string>();linked.add(row.mailJobId);linkedByBooking.set(row.bookingId,linked);
  }
  for(const record of records){
    const linkedIds=linkedByBooking.get(record.bookingId);
    for(const job of mailByBooking.get(record.bookingId)||[])if(!linkedIds?.has(job.id)){
      const selected=job.notification?.languageSnapshot?.language||record.language,template=job.notification?.templateId;
      const title=(catalogs as any)[selected]?.[template]?.title;if(!title)continue;
      shownMessages.push({id:`mail:${job.id}`,bookingId:record.bookingId,author:'system',text:title,createdAt:new Date(job.createdAt||job.preparedAt||(job.kind==='request'?record.createdAt:record.confirmedAt)||record.createdAt).toISOString(),delivery:mailDeliveryPresentation(job),locale:selected});
    }
  }
  options.onTiming?.('history',performance.now()-started);
  const selectedLocale=profile?.locale||actor.locale||'de';
  const accountPreferences:{onboarding?:DashboardOnboarding;contactEnquiries?:ContactEnquiry[]}={onboarding:dashboardOnboarding(profile?.onboarding)};
  return{session:{uid:actor.uid,role:'customer' as const,name:profile?.name||actor.name,email:actor.email,locale:selectedLocale},
    customers:[{id:actor.uid,name:profile?.name||actor.name,email:actor.email,phone:profile?.phone||'',locale:selectedLocale,isTest:mode==='test'}],
    properties:properties.filter(row=>row.ownerId===actor.uid).map(row=>({...row,city:normalizeLocalityLabel(row.city||'')})),bookings:records.map(bookingDTO),messages:shownMessages,
    audit:events.filter(row=>permitted.has(row.bookingId)&&!['archive','unarchive'].includes(row.action)),capabilities,...accountPreferences};
}
