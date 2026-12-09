import {getPublicPayrexxPaymentPolicy} from './payrexx-commercial-policy.ts';
import {assertAccountAvailable} from './dashboard-account.ts';
import {customerBooking,customerCancellationQuote} from './dashboard-customer-actions.ts';
import crypto from 'node:crypto';
import {createBookingReference} from './booking-reference.ts';
import {normalizeLocalityLabel} from '../src/booking/postcodeLocation.ts';
import {DASHBOARD_COLLECTIONS as C,type DashboardStore} from './dashboard-store.ts';
import {DashboardError,canonicalHash,clone,uidId,only,text,locale,propertyInput,quoteInput,selectionQuote,isoStart,bookingDTO,cents,refundableAllowance} from './dashboard-domain.ts';
import {BOOKING_TERMS_VERSION} from '../src/booking/terms.ts';
import {createTermsAcceptance} from '../src/legal/terms-registry.ts';
import { publishedIncludedScope } from '../src/booking/includedScope.ts';
import {paymentDeadlineSnapshot} from '../src/booking/paymentDeadline.ts';
import {urgentPaymentOwnerJob} from './booking-urgent-payment.ts';
import {paymentReminderPreparationJob} from './booking-reminders.ts';
import {monthlyBillingPeriod,usesFullPrepayment} from '../src/booking/fullPrepayment.ts';
import {bookingAreaReview} from '../src/booking/serviceArea.ts';
import {bookingAppointmentStart,notificationForBooking,selectedEmailSnapshot} from './customer-notifications.ts';
import {digest} from './booking-store.ts';
import {catalogs} from '../integrations/email-collection/index.mjs';
import {mailRetryBlock} from './booking-mail-safety.ts';
import {contactEnquiryDTO} from './dashboard-contact.ts';
import {dashboardOnboarding} from './dashboard-onboarding.ts';
import type {DashboardData,DashboardOnboarding,ContactEnquiry,AuditEvent} from '../src/dashboard/types.ts';
import {loadCustomerDashboard,dashboardMapLimit,type CustomerDashboardLoadOptions} from './dashboard-customer-load.ts';
import {buildDashboardAlerts} from './dashboard-alerts.ts';
import {mailDeliveryPresentation} from './booking-mail-delivery.ts';
import {bookingIntakeSnapshot,allocateIntakeIdentity} from './booking-intake-snapshot.ts';
import {isTestBookingRecord} from './booking-classification.ts';
import {adminBookingPresentation,archivedBooking,buildAdminWorkday,canCompleteFixed} from './dashboard-workday.ts';
import {ADMIN_CUSTOMER_NOTES,buildAdminCustomerGroups} from './dashboard-customers.ts';
import type { createHandoverChecker } from './booking-handover.ts';
import { assertAvailabilityDayUnblocked, assertDayWithoutHandover, claimHandoverCapacity, cancelledCapacity } from './booking-capacity.ts';
import { handoverInstant, handoverRequest, type HandoverPlan } from '../src/booking/handover.ts';

export interface DashboardActor{uid:string;email:string;name:string;verified:boolean;admin:boolean;locale?:string;onboardingRegistrationEligible?:boolean}
export function createDashboardService({store,bookingService,bookingStore,origin,mode,paymentReady,emailReady,emailReplies,allowedCheckoutOrigins=[],validateAppointment,validatePropertyLocality,clock=Date.now,invoicesEnabled=false,invoicePaymentPageEnabled=false,onInvoiceConfirmed,checkHandover,availabilityEnabled=false}:{store:DashboardStore;bookingService:any;bookingStore:any;origin:string;mode:string;paymentReady:boolean;emailReady:boolean;emailReplies:boolean;allowedCheckoutOrigins:string[];validateAppointment:any;validatePropertyLocality?:(postalCode:string,city:string)=>Promise<void>;clock?:()=>number;invoicesEnabled?:boolean;invoicePaymentPageEnabled?:boolean;onInvoiceConfirmed?:(id:string,revision:number)=>Promise<unknown>;checkHandover?:ReturnType<typeof createHandoverChecker>;availabilityEnabled?:boolean}){
 const checkoutMessage=(selected:string)=>({de:'Der Zahlungsstatus muss geprüft werden. Aktualisieren Sie den Auftrag; starten Sie keine weitere Zahlung.',en:'The payment status needs review. Refresh the order; do not start another payment.',es:'Hay que revisar el estado del pago. Actualice el encargo; no inicie otro pago.',fr:'Le paiement doit être vérifié. Actualisez la commande sans lancer un autre paiement.',it:'Il pagamento deve essere verificato. Aggiorni l’incarico senza avviare un altro pagamento.',pt:'É necessário verificar o pagamento. Atualize o serviço sem iniciar outro pagamento.'} as Record<string,string>)[selected]||'Payment status requires review.';
 const capabilities={allowedCheckoutOrigins,emailReady,paymentReady,onlineCheckoutOffered:paymentReady&&getPublicPayrexxPaymentPolicy().onlineCheckoutOffered,paymentBrands:paymentReady?getPublicPayrexxPaymentPolicy().brands.map(brand=>({...brand})):[],messages:true,emailReplies,payments:paymentReady,refunds:paymentReady,invoices:invoicesEnabled,invoicePaymentPage:invoicePaymentPageEnabled};
 const own=(row:any,actor:DashboardActor,field='ownerUid')=>{if(!row||(!actor.admin&&row[field]!==actor.uid))throw new DashboardError('NOT_FOUND',404);return row;};
 const rev=(row:any,expected:number)=>{if(row.revision!==expected)throw new DashboardError('REVISION_CONFLICT',409);};
 const audit=(tx:any,actor:DashboardActor,record:any,action:string,extra:any={})=>{const id=uidId();tx.create(C.audit,id,{id,bookingId:record.bookingId,ownerUid:record.ownerUid||null,action,actor:actor.uid,actorName:actor.name?.trim().slice(0,120)||'Kraken',createdAt:new Date(clock()).toISOString(),isTest:isTestBookingRecord(record),revision:record.revision,quoteRevision:record.quoteRevision,termsVersion:record.termsVersion,appointmentStart:bookingAppointmentStart(record),confirmedTotalCents:record.dashboard?.confirmedPrice?.totalCents??record.payment?.totalDueCents??null,...(record.dashboard?.proposal?{proposal:clone(record.dashboard.proposal)}:{}),...extra});};
 const mail=(tx:any,record:any,kind:string,template:string,event:string,id?:string,extra:any={},actorName?:string)=>{
  const jobId=id||`${record.bookingId}:${template}:${digest(event).slice(0,24)}`;
  tx.set(C.mail,digest(jobId),{id:jobId,bookingId:record.bookingId,kind,status:'queued',createdAt:clock(),dueAt:clock(),...(actorName?{actorName:actorName.trim().slice(0,120)}:{}),notification:notificationForBooking(record,template,event,extra)});return jobId;
 };
 const unpaid=(r:any)=>{if(r.checkout||r.payment.amountPaidCents>0||r.payment.refundedCents>0||r.dashboard?.refundRequest&&['queued','processing','unknown'].includes(r.dashboard.refundRequest.status)||['cancelled','expired','completed','in_progress'].includes(r.status))throw new DashboardError('BOOKING_LOCKED',409);};
 const validateStartFor=(record:any)=>(date:string,time:string,now:number)=>{
  if(!record.handover)return validateAppointment(date,time,now);
  const start=Date.parse(handoverInstant(date,time));
  if(start<=now)throw new DashboardError('INVALID_DATE');
  return start;
 };
 function confirm(tx:any,actor:DashboardActor,r:any,proposal:any){
  const start=isoStart(proposal.start,clock(),validateStartFor(r)),total=proposal.totalCents;
  let period:any;
  if(r.payment.billingMode==='monthly'){
   if(!proposal.billingPeriod||total%proposal.billingPeriod.visits!==0)throw new DashboardError('BILLING_PERIOD_REQUIRED');
   try{period=monthlyBillingPeriod(proposal.billingPeriod,total/proposal.billingPeriod.visits,start.date);}catch{throw new DashboardError('BILLING_PERIOD_REQUIRED');}
  }else if(proposal.billingPeriod!==undefined)throw new DashboardError('INVALID_BILLING_PERIOD');
  const confirmedAt=clock(),deadline=paymentDeadlineSnapshot(confirmedAt,start.at,r.termsVersion),due=deadline.paymentDueAt;
  if(r.capacityClaim&&deadline.immediatePayment)throw new DashboardError('HANDOVER_URGENT_PAYMENT_REVIEW',409);
  const urgent=deadline.immediatePayment?`${r.bookingId}:urgent-payment-owner:${r.revision+1}`:null;
  const price={totalCents:total,currency:'CHF',pricingVersion:r.quote.pricingVersion};
  const unchangedTariff=!r.quote.manualReviewReasons.length&&r.quote.totalCents!==null&&total===r.quote.totalCents*(period?.visits||1);
  const approvedQuote=unchangedTariff?r.quote:{...r.quote,fromPriceCents:undefined,totalCents:total,totalPayableCents:total,minimumChargeCents:total,manualReviewReasons:[],lines:[{id:'approved-manual-quote',label:r.dashboard?.scopeSnapshot?.notes||'',labelKey:'approvedManualQuote',quantity:1,unit:'package',unitPriceCents:total,totalCents:total}],subtotalCents:total,priceType:'fixed'};
  const next={...r,...(r.capacityClaim?{
   capacityExpiryCheckAt:Date.parse(due),capacityExpiryRequiresReview:invoicesEnabled,
  }:{}),...(invoicesEnabled?{invoiceDocumentPending:true}:{}),originalQuote:r.originalQuote||r.quote,quote:approvedQuote,quoteRevision:r.quoteRevision+(unchangedTariff?0:1),status:'confirmed',confirmedAt,confirmedBy:actor.uid,priceApprovedAt:confirmedAt,priceApprovedBy:actor.uid,revision:r.revision+1,
   scheduling:{status:'confirmed',date:start.date,time:start.time,timeZone:'Europe/Zurich'},
   payment:{...r.payment,status:'awaiting_payment',totalDueCents:total,initialChargeCents:total,amountDueNowCents:total,outstandingCents:total,...deadline,...(deadline.deadlineRule?{urgentOwnerAlertJobId:urgent}:{}),checkoutAvailableUntil:start.start,...(period?{billingPeriod:{...period,confirmedAt,confirmedBy:actor.uid}}:{})},
   dashboard:{...r.dashboard,confirmedPrice:price,requiresCustomerAcceptance:false,proposal:null,paymentReadyJobId:`${r.bookingId}:payment-ready:${r.revision+1}`,reminderJobId:Date.parse(due)-86400000>confirmedAt?`${r.bookingId}:payment-reminder:${r.revision+1}`:null,acceptedProposalAt:r.dashboard?.requiresCustomerAcceptance?clock():r.dashboard?.acceptedProposalAt},
   ...(r.coverageReview==='outside'?{coverageReviewedAt:clock(),coverageReviewedBy:actor.uid}:{})};
  mail(tx,next,'payment_ready','payment_requested',`${r.bookingId}:availability:${next.revision}`,`${r.bookingId}:payment-ready:${next.revision}`,{paymentDueAt:due});
  const ownerJob=urgentPaymentOwnerJob(next,confirmedAt);if(ownerJob)tx.set(C.mail,digest(ownerJob.id),ownerJob);
  const at=Date.parse(due)-86400000;
  if(at>confirmedAt){
   const jobId=`${r.bookingId}:payment-reminder:${next.revision}`;
   const reminder={id:jobId,bookingId:r.bookingId,kind:'payment_reminder',status:'queued',dueAt:at,paymentDueAt:due,notification:notificationForBooking(next,'payment_requested',jobId,{paymentDueAt:due,paymentReminder:true})};
   tx.set(C.mail,digest(jobId),reminder);const preparation=paymentReminderPreparationJob(reminder,confirmedAt);if(preparation)tx.set(C.mail,digest(preparation.id),preparation);
  }
  return next;
 }
 const refundState=(bookingId:string,effectId:string,attempt:string,status:string)=>bookingStore.mutate(bookingId,(row:any)=>{
  const current=row.dashboard?.refundRequest;
  if(current?.id!==effectId||current.effectAttempt!==attempt||!['processing','unknown'].includes(current.status))return row;
  return{...row,dashboard:{...row.dashboard,refundRequest:{...current,status,updatedAt:clock()}}};
 });
 let propertyPhotoArchiver:((input:{propertyId:string;ownerUid:string})=>Promise<{remaining:number}>)|null=null;
 let intakePhotoSnapshotter:((input:{record:any;actor:DashboardActor;propertyId:string;photoIds?:string[]})=>Promise<Array<{id:string;width:number;height:number}>>)|null=null;
 const service={
  capabilities,
  setPropertyPhotoArchiver(archiver:NonNullable<typeof propertyPhotoArchiver>){propertyPhotoArchiver=archiver;},
  async cleanupArchivedProperties(limit=3){if(!propertyPhotoArchiver)return{processed:0};const rows=(await store.list(C.properties,'mediaCleanupPending',true)).slice(0,limit);for(const row of rows){try{const result=await propertyPhotoArchiver({propertyId:row.id,ownerUid:row.ownerId});if(result.remaining===0)await store.transact(row.ownerId,'property:media-cleanup',`${row.id}:${row.revision}`,{},async tx=>{const current=await tx.get(C.properties,row.id);if(current?.archived)tx.set(C.properties,row.id,{...current,mediaCleanupPending:false});return{data:null};});}catch{/* Durable marker is retried by maintenance. */}}return{processed:rows.length};},
  setIntakePhotoSnapshotter(snapshotter:NonNullable<typeof intakePhotoSnapshotter>){intakePhotoSnapshotter=snapshotter;},
  async load(actor:DashboardActor,options:CustomerDashboardLoadOptions={}):Promise<DashboardData>{
   if(!actor.verified)throw new DashboardError('EMAIL_VERIFICATION_REQUIRED',403);
   const accountIntent=await assertAccountAvailable(store,actor.uid,true);
   if(!actor.admin)return loadCustomerDashboard({actor,store,mode,capabilities,clock,options:accountIntent?{...options,confirmGuestIdentity:undefined}:options});
   const [profile,properties,records,messages,events,profiles,contacts,conversations,customerNotes]=await Promise.all([
    store.get(C.profiles,actor.uid),store.list(C.properties,actor.admin?undefined:'ownerId',actor.uid),store.list(C.bookings,actor.admin?undefined:'ownerUid',actor.uid),
    store.list(C.messages,actor.admin?undefined:'ownerUid',actor.uid),store.list(C.audit,actor.admin?undefined:'ownerUid',actor.uid),actor.admin?store.list(C.profiles):Promise.resolve([]),actor.admin?store.listContactEnquiries():Promise.resolve([]),typeof store.adminConversations==='function'?store.adminConversations().catch(()=>null):Promise.resolve(null),typeof store.adminCustomerNotes==='function'?store.adminCustomerNotes():Promise.resolve([])]);
   const permitted=records.filter((r:any)=>actor.admin||r.ownerUid===actor.uid),ids=new Set(permitted.map((r:any)=>r.bookingId));
   const customers=new Map<string,any>();
   for(const row of profiles)customers.set(row.id,{id:row.id,name:row.name,email:row.email,phone:row.phone||'',locale:row.locale,isTest:row.isTest===true});
   for(const r of permitted){const id=r.ownerUid||`guest:${canonicalHash(r.customer.email).slice(0,24)}`;if(!customers.has(id))customers.set(id,{id,name:r.customer.name,email:r.customer.email,phone:r.customer.phone,locale:r.dashboard?.locale||r.language,isTest:isTestBookingRecord(r)});}
   if(!actor.admin)customers.set(actor.uid,{id:actor.uid,name:profile?.name||actor.name,email:actor.email,phone:profile?.phone||'',locale:profile?.locale||actor.locale||'de',isTest:mode==='test'});
   const shownMessages=[];
   const mailRows=typeof store.adminMailForBookings==='function'?await store.adminMailForBookings([...ids] as string[]):(await dashboardMapLimit(permitted,record=>bookingStore.listMailForBooking(record.bookingId))).flat();
   if(mailRows.length>500)throw new DashboardError('DATASET_LIMIT_REACHED',503);
   const jobs=new Map<string,any>();for(const job of mailRows)if(ids.has(job.bookingId)&&typeof job.id==='string')jobs.set(job.id,job);
   const missing=[...new Set<string>([...messages.filter((m:any)=>ids.has(m.bookingId)&&typeof m.mailJobId==='string').map((m:any)=>m.mailJobId),...permitted.map((record:any)=>record.dashboard?.paymentReadyJobId).filter((id:any)=>typeof id==='string')].filter((id:string)=>!jobs.has(id)))];
   const extra:any[]=typeof store.adminMailJobs==='function'?await store.adminMailJobs(missing):await dashboardMapLimit(missing,id=>bookingStore.getMail(id));
   for(const job of extra)if(job&&ids.has(job.bookingId)&&typeof job.id==='string')jobs.set(job.id,job);
   const linked=new Set(messages.filter((m:any)=>ids.has(m.bookingId)).map((m:any)=>m.mailJobId));
   for(const m of messages.filter((m:any)=>ids.has(m.bookingId))){const job=jobs.get(m.mailJobId);shownMessages.push({id:m.id,bookingId:m.bookingId,author:m.author,text:m.text,createdAt:m.createdAt,locale:m.locale,delivery:m.mailJobId?(job?.bookingId===m.bookingId?mailDeliveryPresentation(job):'unknown'):m.delivery});}
   const stamp=(value:any)=>{const at=typeof value==='number'?value:typeof value==='string'?Date.parse(value):NaN;return Number.isFinite(at)?new Date(at).toISOString():'';};
   const recordById=new Map<string,any>(permitted.map((record:any)=>[record.bookingId,record]));
   const shownEvents:AuditEvent[]=events.filter((event:any)=>ids.has(event.bookingId)).map((event:any)=>{
    const name=(typeof event.actorName==='string'?event.actorName.trim():'')||customers.get(event.actor)?.name||(event.actor===actor.uid?actor.name:'')||(event.actor==='customer'?recordById.get(event.bookingId)?.customer?.name:'')||'Kraken';
    return{id:event.id,bookingId:event.bookingId,action:event.action,createdAt:event.createdAt,actor:event.actor,actorName:name===event.actor?'Kraken':String(name).slice(0,120),isTest:event.isTest===true||isTestBookingRecord(recordById.get(event.bookingId))};
   });
   for(const job of jobs.values()){
    const record=recordById.get(job.bookingId);if(!record)continue;
    const selected=job.notification?.languageSnapshot?.language||record.language,template=job.notification?.templateId,delivery=mailDeliveryPresentation(job),createdAt=stamp(job.delivery?.at)||stamp(job.sentAt)||stamp(job.createdAt)||stamp(job.preparedAt);
    if(!linked.has(job.id)&&job.audience!=='owner'){
     const title=(catalogs as any)[selected]?.[template]?.title;
     if(title)shownMessages.push({id:`mail:${job.id}`,bookingId:job.bookingId,author:'system',text:title,createdAt,delivery,locale:selected});
    }
    shownEvents.push({id:`mail:${job.id}`,bookingId:job.bookingId,action:'mail_delivery',mailType:job.kind==='notification'?template||job.kind:job.kind||template||'notification',createdAt,actor:'system',actorName:typeof job.actorName==='string'&&job.actorName.trim()?job.actorName.trim().slice(0,120):'Kraken',isTest:isTestBookingRecord(record),delivery});
   }
   const accountPreferences:{onboarding?:DashboardOnboarding;contactEnquiries?:ContactEnquiry[]}=actor.admin?{contactEnquiries:contacts.map(contactEnquiryDTO).filter((row):row is NonNullable<typeof row>=>row!==null).sort((a,b)=>(b.createdAt||'').localeCompare(a.createdAt||''))}:{onboarding:dashboardOnboarding(profile?.onboarding)};
   const bookings=permitted.map(record=>({...bookingDTO(record),adminPresentation:adminBookingPresentation(record,clock()),
    capacityNeedsRelease:record.capacityRelease?.state==='review',
    ...(record.residentParkingOnly?{residentParkingOnly:true}:{}),
    ...(record.status==='confirmed'&&record.capacityExpiryReview&&record.payment?.amountPaidCents===0?{capacityExpiryReview:record.capacityExpiryReview}:{})}));
   const operational=bookings.filter(booking=>!booking.isTest&&!booking.adminPresentation.archived);
   const adminAlerts=buildDashboardAlerts(operational,{now:clock(),mode:'live'}).map(alert=>{const record=recordById.get(alert.bookingId),current=jobs.get(record?.dashboard?.paymentReadyJobId),unresolved=current&&['queued','sending','scheduled','scheduling','delivery_unknown','schedule_unknown','cancel_unknown'].includes(current.status);return{...alert,canResendPaymentLink:alert.canResendPaymentLink&&emailReady&&paymentReady&&!unresolved&&bookingService.canCheckout(record)};});
   const incidents=[...shownMessages,...shownEvents].filter(row=>['failed','bounced'].includes(row.delivery||'')).map(row=>row.bookingId);
   const adminWorkday=buildAdminWorkday({records:permitted,bookings,profiles,conversations,mailIncidentBookingIds:incidents,now:clock()});
   const adminCustomers=buildAdminCustomerGroups({profiles,records:permitted,bookings,properties,notes:customerNotes,mode});
   return{session:{uid:actor.uid,role:actor.admin?'admin':'customer',name:profile?.name||actor.name,email:actor.email,locale:profile?.locale||actor.locale||'de'},customers:[...customers.values()],properties:properties.filter((p:any)=>actor.admin||p.ownerId===actor.uid).map((p:any)=>({...p,city:normalizeLocalityLabel(p.city||'')})),bookings,messages:shownMessages,audit:shownEvents,adminAlerts,adminWorkday,adminCustomers,capabilities,...accountPreferences};
  },
  async customerNote(actor:DashboardActor,groupId:string,expected:number,key:string,input:any){
   if(!actor.admin||actor.verified!==true)throw new DashboardError('FORBIDDEN',403);
   if(!/^customer_[a-f0-9]{40}$/.test(groupId)||!['live','test'].includes(mode))throw new DashboardError('NOT_FOUND',404);
   only(input,['text']);const note=text(input.text,4000);
   if(!Number.isSafeInteger(expected)||expected<1)throw new DashboardError('REVISION_CONFLICT',409);
   const [profiles,records]=await Promise.all([store.list(C.profiles),store.list(C.bookings)]);
   const groups=buildAdminCustomerGroups({profiles,records,bookings:records.map(bookingDTO),properties:[],notes:[],mode});
   if(!groups.some(group=>group.id===groupId))throw new DashboardError('NOT_FOUND',404);
   const documentId=mode+'_'+groupId;
   return store.transact(actor.uid,`admin:customer-note:${mode}:${groupId}`,key,{expected,text:note},async tx=>{
    const previous=await tx.get(ADMIN_CUSTOMER_NOTES,documentId);
    if(previous&&(previous.mode!==mode||previous.groupId!==groupId||!Number.isSafeInteger(previous.revision)||previous.revision<1))throw new DashboardError('CUSTOMER_NOTE_UNAVAILABLE',503);
    if((previous?.revision||1)!==expected)throw new DashboardError('REVISION_CONFLICT',409);
    tx.set(ADMIN_CUSTOMER_NOTES,documentId,{id:documentId,groupId,mode,text:note,revision:expected+1,updatedAt:clock(),updatedBy:actor.uid,updatedByName:actor.name?.trim().slice(0,120)||'Kraken'});
    return{data:null};
   });
  },
  async property(actor:DashboardActor,key:string,input:any,id?:string,expected?:number,archive=false){
   const value=archive?null:propertyInput(input),propertyId=id||uidId();
   // propertyInput has already validated both canonical address fields as strings.
   if(!archive&&!actor.admin&&validatePropertyLocality)await validatePropertyLocality(value.postalCode as string,value.city as string);
   return store.transact(actor.uid,id?`property:${id}:${archive?'archive':'edit'}`:'property:create',key,{input:archive?null:input,id,expected,archive},async tx=>{
    let next:any;
    if(id){const row=own(await tx.get(C.properties,id),actor,'ownerId');if(row.ownerId!==actor.uid)throw new DashboardError('NOT_FOUND',404);rev(row,expected!);if(row.archived)throw new DashboardError('PROPERTY_ARCHIVED',409);next={...row,...(archive?{archived:true,mediaCleanupPending:true}:value),revision:row.revision+1};}
    else next={...value,id:propertyId,ownerId:actor.uid,archived:false,revision:1};
    tx.set(C.properties,propertyId,next);return{data:archive?null:next,...(archive?{effect:{kind:'property_archive',propertyId,ownerUid:actor.uid}}:{})};
   });
  },
  async profile(actor:DashboardActor,key:string,input:any){
   only(input,['name','phone','locale','onboardingRegistration','onboarding']);
   if(Object.hasOwn(input,'onboardingRegistration')||Object.hasOwn(input,'onboarding')){
    const registration=Object.hasOwn(input,'onboardingRegistration');
    only(input,registration?['onboardingRegistration']:['onboarding']);
    if(registration){if(input.onboardingRegistration!==true)throw new DashboardError('INVALID_BODY');}
    else{only(input.onboarding,['version','status']);if(input.onboarding.version!==1||!['completed','dismissed'].includes(input.onboarding.status))throw new DashboardError('INVALID_BODY');}
    return store.transact(actor.uid,registration?'profile:onboarding:registration:v1':'profile:onboarding:preference:v1',key,input,async tx=>{
     const old=await tx.get(C.profiles,actor.uid),previous=dashboardOnboarding(old?.onboarding);
     if(registration&&actor.onboardingRegistrationEligible!==true)throw new DashboardError('ONBOARDING_NOT_ELIGIBLE',409);
     // An explicit repeated registration marker must never reopen a completed or dismissed tour.
     const onboarding=registration?(previous.status===null?{...previous,eligible:true}:previous):{...previous,status:input.onboarding.status};
     const fallback={name:actor.name,phone:'',locale:actor.locale||'de'};
     tx.set(C.profiles,actor.uid,{...(old||fallback),id:actor.uid,email:actor.email,onboarding,isTest:mode==='test',revision:(old?.revision||0)+1});
     return{data:null};
    });
   }
   only(input,['name','phone','locale']);const value={name:text(input.name,120,2),phone:text(input.phone,40),locale:locale(input.locale)};
   if(value.phone&&!/^\+?[0-9 ()-]{7,40}$/.test(value.phone))throw new DashboardError('INVALID_PHONE');
   return store.transact(actor.uid,'profile:update',key,input,async tx=>{const old=await tx.get(C.profiles,actor.uid);tx.set(C.profiles,actor.uid,{...old,id:actor.uid,email:actor.email,...value,...(old?.onboarding!==undefined?{onboarding:dashboardOnboarding(old.onboarding)}:{}),isTest:mode==='test',revision:(old?.revision||0)+1});return{data:null};});
  },
  async quote(actor:DashboardActor,key:string,input:any){
   const value=quoteInput(input),id=uidId();
   return store.transact(actor.uid,'quote:create',key,input,async tx=>{
    const p=own(await tx.get(C.properties,value.propertyId),actor,'ownerId');if(p.ownerId!==actor.uid||p.archived)throw new DashboardError('PROPERTY_UNAVAILABLE',409);
    const priced=selectionQuote(value,p,!actor.admin),expiresAt=new Date(clock()+30*60000).toISOString();
    const row={id,ownerUid:actor.uid,input:value,propertySnapshot:clone(p),propertyRevision:p.revision,...priced,expiresAt,createdAt:clock(),isTest:mode==='test'};tx.create(C.quotes,id,row);
    return{data:{id,price:priced.price,expiresAt,propertyRevision:p.revision,requiresReview:priced.requiresReview,isTest:row.isTest}};
   });
  },
  async request(actor:DashboardActor,key:string,input:any){
   only(input,['propertyId','service','scope','locale','quoteId','requestedStart','termsVersion','acceptTerms','photoIds']);if(input.photoIds!==undefined&&(!Array.isArray(input.photoIds)||input.photoIds.length>12||new Set(input.photoIds).size!==input.photoIds.length||input.photoIds.some((id:any)=>typeof id!=='string'||!/^[a-f0-9]{32}$/.test(id))))throw new DashboardError('INVALID_PHOTO_SELECTION');const value=quoteInput({propertyId:input.propertyId,service:input.service,scope:input.scope,locale:input.locale});
   // Media copies use a stable ID before the final transaction. Existing
   // replays do not re-read a home that may since have changed or been archived.
   const id=canonicalHash({actor:actor.uid,key,operation:'booking-intake:v1'}).slice(0,36);
   const operationId=crypto.createHash('sha256').update(`${actor.uid}\nbooking:request\n${key}`).digest('hex');
   if(await store.get(C.operations,operationId))return store.transact(actor.uid,'booking:request',key,input,async()=>{throw new DashboardError('REQUEST_UNAVAILABLE',503);});
   let photos:Array<{id:string;width:number;height:number}>=[];
   if(intakePhotoSnapshotter){
    const [q,p,profile]=await Promise.all([store.get(C.quotes,text(input.quoteId,128,1)),store.get(C.properties,value.propertyId),store.get(C.profiles,actor.uid)]);own(q,actor);own(p,actor,'ownerId');
    if(q.ownerUid!==actor.uid||p.ownerId!==actor.uid||p.archived)throw new DashboardError('PROPERTY_UNAVAILABLE',409);
    if(q.propertyRevision!==p.revision)throw new DashboardError('PROPERTY_CHANGED',409);
    if(Date.parse(q.expiresAt)<=clock())throw new DashboardError('QUOTE_EXPIRED',409);
    if(canonicalHash(q.input)!==canonicalHash(value))throw new DashboardError('QUOTE_SCOPE_MISMATCH',409);
    if(input.acceptTerms!==true||input.termsVersion!==BOOKING_TERMS_VERSION)throw new DashboardError('TERMS_REQUIRED');
    const start=isoStart(input.requestedStart,clock(),validateAppointment);
    if(!actor.admin&&!['00','30'].includes(start.time.slice(3)))throw new DashboardError('INVALID_DATE');
    if(!profile?.phone||!/^\+?[0-9 ()-]{7,40}$/.test(profile.phone))throw new DashboardError('PROFILE_PHONE_REQUIRED',409);
    text(profile.name||actor.name,120,2);
    photos=await intakePhotoSnapshotter({record:{bookingId:id,ownerUid:actor.uid,mode,createdAt:clock()},actor,propertyId:value.propertyId,...(input.photoIds!==undefined?{photoIds:input.photoIds}:{})});
   }
   const existing=(await store.list(C.bookings,'customer.email',actor.email)).filter((record:any)=>record.mode===mode).length;
   return store.transact(actor.uid,'booking:request',key,input,async tx=>{
    if(input.acceptTerms!==true||input.termsVersion!==BOOKING_TERMS_VERSION)throw new DashboardError('TERMS_REQUIRED');const start=isoStart(input.requestedStart,clock(),validateAppointment);
    if(!actor.admin&&!['00','30'].includes(start.time.slice(3)))throw new DashboardError('INVALID_DATE');
    const [q,p,profile]=await Promise.all([tx.get(C.quotes,text(input.quoteId,128,1)),tx.get(C.properties,value.propertyId),tx.get(C.profiles,actor.uid)]);own(q,actor);own(p,actor,'ownerId');
    if(q.ownerUid!==actor.uid||p.ownerId!==actor.uid||p.archived)throw new DashboardError('PROPERTY_UNAVAILABLE',409);
    if(Date.parse(q.expiresAt)<=clock())throw new DashboardError('QUOTE_EXPIRED',409);if(q.propertyRevision!==p.revision)throw new DashboardError('PROPERTY_CHANGED',409);if(canonicalHash(q.input)!==canonicalHash(value))throw new DashboardError('QUOTE_SCOPE_MISMATCH',409);
    if(!profile?.phone||!/^\+?[0-9 ()-]{7,40}$/.test(profile.phone))throw new DashboardError('PROFILE_PHONE_REQUIRED',409);
    const name=text(profile.name||actor.name,120,2),total=q.quote.totalCents,monthly=value.service==='regular'&&['weekly','fortnightly','monthly'].includes(q.selection.frequency);
    let r:any={bookingId:id,ownerUid:actor.uid,reference:createBookingReference(),status:'awaiting_confirmation',mode,createdAt:clock(),revision:1,selection:clone(q.selection),quote:clone(q.quote),quoteRevision:1,customer:{name,email:actor.email,phone:profile.phone,address:`${p.street} ${p.number}`,postalCode:p.postalCode,city:p.city},notes:value.scope.notes,language:value.locale,languageSnapshot:selectedEmailSnapshot(value.locale),termsVersion:BOOKING_TERMS_VERSION,termsAcceptedAt:clock(),termsAcceptance:createTermsAcceptance(value.locale,clock()),scheduling:{status:'requested',date:start.date,time:start.time,timeZone:'Europe/Zurich'},payment:{model:'full_prepayment',billingMode:monthly?'monthly':'single',status:'not_started',totalDueCents:monthly?null:total,amountDueNowCents:monthly?0:total||0,amountPaidCents:0,outstandingCents:monthly?0:total||0,refundedCents:0},coverageReview:bookingAreaReview(p.postalCode,p.city),email:{request:'queued'},dashboard:{version:1,locale:value.locale,service:value.service,propertySnapshot:clone(q.propertySnapshot),scopeSnapshot:clone(value.scope),price:clone(q.price),confirmedPrice:null,requestedStart:start.start,requiresCustomerAcceptance:false,isTest:mode==='test'}};
    r.reviewReasons=r.coverageReview==='outside'?['outside_service_area']:[];
    const includedScope=publishedIncludedScope(r.selection,r.language);
    if(includedScope)r.includedScope=includedScope;
    if(checkHandover&&includedScope)r.handover={at:null,mode:'flexible'};
    r.intakeSnapshot={...bookingIntakeSnapshot(r,'account'),photos:clone(photos)};
    r=await allocateIntakeIdentity(tx,r,existing);
    tx.create(C.bookings,id,r);const job=mail(tx,r,'request','request_received',`${id}:requested:1`,`${id}:request:1`);
    const ownerJob=bookingService.newRequestOwnerJob?.(r);if(ownerJob)tx.create(C.mail,digest(ownerJob.id),ownerJob);
    audit(tx,actor,r,'requested');return{data:bookingDTO(r),effect:{kind:'mail',bookingId:id,jobId:job}};
   });
  },
  async cancellationQuote(actor:DashboardActor,id:string){return customerCancellationQuote(customerBooking(await store.get(C.bookings,id),actor,mode),clock());},
  async cancelBooking(actor:DashboardActor,id:string,expected:number,key:string,input:any){
   only(input,['quoteId','confirmed','reason']);if(input.confirmed!==true||typeof input.quoteId!=='string')throw new DashboardError('CONFIRMATION_REQUIRED');const reason=text(input.reason||'',2000);
   return store.transact(actor.uid,`booking:${id}:customer-cancel`,key,{expected,input},async tx=>{
    const record=customerBooking(await tx.get(C.bookings,id),actor,mode);rev(record,expected);const quote=customerCancellationQuote(record,clock());
    if(!quote.eligible)throw new DashboardError(quote.reason||'CANCELLATION_NOT_ALLOWED',409);
    if(quote.quoteId!==input.quoteId)throw new DashboardError('CANCELLATION_QUOTE_CHANGED',409);
    const action={quote,reason,createdAt:new Date(clock()).toISOString(),revision:record.revision+1};
    const next={...record,...cancelledCapacity(record,bookingAppointmentStart(record)||null,clock()),status:'cancelled',cancelledAt:clock(),cancelledBy:actor.uid,cancellationReason:reason,revision:record.revision+1,scheduling:{...record.scheduling,status:'cancelled'},dashboard:{...record.dashboard,customerCancellation:action}};
    tx.set(C.bookings,id,next);audit(tx,actor,next,'cancelled');const jobId=mail(tx,next,'cancellation','cancellation_confirmed',`${id}:customer-cancel:${next.revision}`);
    const owner=bookingService.newCustomerActionOwnerJob?.(next,'cancellation');if(owner)tx.create(C.mail,digest(owner.id),owner);
    return{data:null,effect:{kind:'cancelled',bookingId:id,jobId,ownerJobId:owner?.id||null}};
   });
  },
  async requestDateChange(actor:DashboardActor,id:string,expected:number,key:string,input:any){
   only(input,['requestedStart','note']);const requested=isoStart(input.requestedStart,clock(),validateAppointment);if(!['00','30'].includes(requested.time.slice(3)))throw new DashboardError('INVALID_DATE');const note=text(input.note||'',2000);
   return store.transact(actor.uid,`booking:${id}:date-request`,key,{expected,input},async tx=>{
    const record=customerBooking(await tx.get(C.bookings,id),actor,mode);rev(record,expected);
    if(!usesFullPrepayment(record)||['cancelled','completed','in_progress'].includes(record.status)||record.dashboardExecution?.startedAt)throw new DashboardError('DATE_REQUEST_NOT_ALLOWED',409);
    const action={requestedStart:requested.start,note,createdAt:new Date(clock()).toISOString(),status:'requested',revision:record.revision+1};
    const next={...record,revision:record.revision+1,dashboard:{...record.dashboard,customerDateRequest:action}};tx.set(C.bookings,id,next);audit(tx,actor,next,'date_change_requested');
    const owner=bookingService.newCustomerActionOwnerJob?.(next,'date_request');if(owner)tx.create(C.mail,digest(owner.id),owner);
    return{data:null,effect:{kind:'customer_date_request',bookingId:id,ownerJobId:owner?.id||null}};
   });
  },
  async admin(actor:DashboardActor,id:string,expected:number,key:string,action:any){
   if(!actor.admin||actor.verified!==true)throw new DashboardError('FORBIDDEN',403);if(!action||typeof action.type!=='string')throw new DashboardError('INVALID_ACTION');
   let verifiedHandover:HandoverPlan|undefined;
   if(action.type==='confirm'&&checkHandover){
    const snapshot=await store.get(C.bookings,id);
    if(snapshot?.mode===mode&&snapshot.revision===expected&&snapshot.handover){
     let plan:HandoverPlan|undefined;
     let start:{date:string;time:string}|undefined;
     if(snapshot.handover.mode==='selected'&&bookingAppointmentStart(snapshot)===action.confirmedStart){
      plan=snapshot.handover;
      start={date:snapshot.scheduling.date,time:snapshot.scheduling.time};
     }else if(snapshot.handover.mode==='flexible'&&action.agreedHandover?.confirmed===true){
      const agreement=action.agreedHandover;
      only(agreement,['date','time','confirmed']);
      try{plan=handoverRequest({date:agreement.date,time:agreement.time},clock());}
      catch{throw new DashboardError('INVALID_HANDOVER');}
      start=isoStart(action.confirmedStart,clock(),validateStartFor(snapshot));
     }
     if(plan&&start){
      try{verifiedHandover=await checkHandover({
       handover:plan,customer:snapshot.customer,selection:snapshot.selection,quote:snapshot.quote,
       requestedDate:start.date,requestedTime:start.time,
      },id);}catch{throw new DashboardError('AVAILABILITY_CHANGED',409);}
     }
    }
   }
   const effectId=uidId();
   return store.transact(actor.uid,`booking:${id}:admin`,key,{expected,action},async tx=>{
    const r=own(await tx.get(C.bookings,id),actor);rev(r,expected);
    if(action.type==='archive'||action.type==='unarchive'){
     only(action,['type']);const archived=action.type==='archive';
     if(archivedBooking(r)===archived)throw new DashboardError(archived?'BOOKING_ALREADY_ARCHIVED':'BOOKING_NOT_ARCHIVED',409);
     const next={...r,revision:r.revision+1,dashboardAdmin:{...r.dashboardAdmin,archived,archivedAt:archived?clock():null,archivedBy:archived?actor.uid:null,updatedAt:clock(),updatedBy:actor.uid}};
     tx.set(C.bookings,id,next);audit(tx,actor,next,action.type);return{data:null,effect:null};
    }
    if(!usesFullPrepayment(r))throw new DashboardError('LEGACY_BOOKING_READ_ONLY',409);let next:any=r,effect:any=null;
    if(action.type==='confirm'||action.type==='propose_date'){
     only(action,action.type==='confirm'?['type','confirmedStart','totalCents','billingPeriod','agreedHandover']:['type','proposedStart','message']);unpaid(r);
     const start=isoStart(action.type==='confirm'?action.confirmedStart:action.proposedStart,clock(),validateStartFor(r)),total=action.type==='confirm'?action.totalCents:r.dashboard?.confirmedPrice?.totalCents??r.payment.totalDueCents??r.quote.totalCents;
     let proposedPeriod=action.type==='confirm'?action.billingPeriod:r.payment.billingPeriod?{start:r.payment.billingPeriod.start,end:r.payment.billingPeriod.end,visits:r.payment.billingPeriod.visits}:undefined;
     if(action.type==='propose_date'&&r.payment.billingMode==='monthly'){try{if(!proposedPeriod||!cents(total)||!total)throw Error();monthlyBillingPeriod(proposedPeriod,total/proposedPeriod.visits,start.date);}catch{throw new DashboardError('BILLING_PERIOD_REQUIRED');}}
     if(action.type==='confirm'&&(!cents(total)||!total))throw new DashboardError('INVALID_AMOUNT');if(action.type==='confirm'&&r.payment.billingMode==='monthly'){try{if(!action.billingPeriod||total%action.billingPeriod.visits!==0)throw Error();monthlyBillingPeriod(action.billingPeriod,total/action.billingPeriod.visits,start.date);}catch{throw new DashboardError('BILLING_PERIOD_REQUIRED');}}if(action.type==='propose_date')text(action.message,2000,1);
     const original=bookingDTO(r),baselineStart=original.confirmedStart||original.requestedStart,baselineTotal=original.confirmedPrice?.totalCents??original.price.totalCents,baselinePeriod=r.payment.billingPeriod?{start:r.payment.billingPeriod.start,end:r.payment.billingPeriod.end,visits:r.payment.billingPeriod.visits}:null;
     const agreedHandover=Boolean(r.handover?.mode==='flexible'&&action.agreedHandover?.confirmed===true&&verifiedHandover&&
       ['awaiting_confirmation','requested'].includes(r.status));
     if(action.agreedHandover!==undefined&&!agreedHandover)throw new DashboardError('HANDOVER_REVIEW_REQUIRED',409);
     const changed=action.type==='propose_date'||!agreedHandover&&baselineStart!==start.start||baselineTotal!==total||canonicalHash(baselinePeriod)!==canonicalHash(proposedPeriod||null)||original.requiresCustomerAcceptance;
     if(r.handover&&(!verifiedHandover||changed))throw new DashboardError('HANDOVER_REVIEW_REQUIRED',409);
     if(r.confirmedAt&&!changed)throw new DashboardError('BOOKING_ALREADY_CONFIRMED',409);
     if(changed&&!r.ownerUid)throw new DashboardError('GUEST_ACCEPTANCE_REQUIRED',409);
     if(availabilityEnabled&&!verifiedHandover)await assertAvailabilityDayUnblocked(tx,mode,start.date);
     const d=r.dashboard||{version:1,locale:r.language,service:original.service,propertySnapshot:original.propertySnapshot,scopeSnapshot:original.scopeSnapshot,price:original.price,requestedStart:original.requestedStart,isTest:original.isTest};
     const proposal={start:start.start,totalCents:total,billingPeriod:proposedPeriod,...(action.type==='propose_date'?{message:text(action.message,2000,1)}:{}),revision:r.revision+1,proposedBy:actor.uid,proposedAt:clock()};
     if(changed){
      next={...r,revision:r.revision+1,status:'date_proposed',dashboard:{...d,confirmedPrice:total?{totalCents:total,currency:'CHF',pricingVersion:r.quote.pricingVersion}:null,requiresCustomerAcceptance:true,proposal}};
      const jobId=mail(tx,next,'notification','reschedule_proposed',`${id}:proposal:${next.revision}`,undefined,{dashboardRevision:next.revision,appointment:{start:start.start,status:'proposed'},pricing:total?{currency:'CHF',priceType:'fixed',totalRappen:total,paidRappen:r.payment.amountPaidCents||0,vatRappen:0}:undefined});
      effect={kind:'cancel_reminders',bookingId:id,jobId};
     }
     else{
      if(checkHandover&&!verifiedHandover)await assertDayWithoutHandover(tx,r,start.date);
      const capacityClaim=verifiedHandover?await claimHandoverCapacity(tx,r,verifiedHandover,start.date,start.start):undefined;
      next=confirm(tx,actor,{...r,dashboard:d,...(capacityClaim?{capacityClaim,handover:verifiedHandover}: {})},proposal);
      effect={kind:'confirmed',bookingId:id,revision:next.revision};
     }
    }else if(action.type==='cancel'){
     only(action,['type','reason']);const reason=text(action.reason,2000,3);if(['completed','cancelled','expired'].includes(r.status))throw new DashboardError('CANCEL_NOT_ALLOWED',409);
     next={...r,...cancelledCapacity(r,bookingAppointmentStart(r)||null,clock()),status:'cancelled',cancelledAt:clock(),cancelledBy:actor.uid,cancelReason:reason,revision:r.revision+1,scheduling:{...r.scheduling,status:'cancelled'}};const jobId=mail(tx,next,'notification','cancellation_confirmed',`${id}:cancelled:${next.cancelledAt}`);effect={kind:'cancelled',bookingId:id,jobId};
    }else if(action.type==='release_capacity'){
     only(action,['type']);
     if(r.status!=='cancelled'||r.capacityRelease?.state!=='review'||!r.capacityClaim)throw new DashboardError('CAPACITY_RELEASE_NOT_ALLOWED',409);
     next={...r,revision:r.revision+1,capacityRelease:{state:'released',recordedAt:new Date(clock()).toISOString()}};
    }else if(action.type==='start'){
     only(action,['type']);const b=bookingDTO(r);if(b.status!=='confirmed'||b.requiresCustomerAcceptance||b.paymentStatus!=='paid'||b.paidCents!==(b.confirmedPrice?.totalCents)||b.refundedCents!==0||b.refundStatus!=='none')throw new DashboardError('START_NOT_ALLOWED',409);
     next={...r,status:'in_progress',revision:r.revision+1,dashboardExecution:{startedAt:clock(),startedBy:actor.uid}};
    }else if(action.type==='complete_fixed'){
     only(action,['type','servicePerformedConfirmed','note']);
     if(action.servicePerformedConfirmed!==true||r.mode!==mode||!canCompleteFixed(r))throw new DashboardError('COMPLETE_NOT_ALLOWED',409);
     next={...r,status:'completed',revision:r.revision+1,scheduling:{...r.scheduling,status:'completed'},dashboardExecution:{...r.dashboardExecution,completedAt:clock(),completedBy:actor.uid,note:text(action.note||'',2000),completionMode:'fixed'}};
     const jobId=mail(tx,next,'notification','service_completed',`${id}:service-completed:fixed:v1`,`${id}:service-completed:fixed:v1`,{},actor.name);effect={kind:'mail',bookingId:id,jobId};
    }else if(action.type==='complete'){
     only(action,['type','actualHours','note']);const b=bookingDTO(r);if(b.status!=='in_progress'||b.paymentStatus!=='paid'||b.paidCents!==b.confirmedPrice?.totalCents||b.refundedCents!==0||b.refundStatus!=='none'||!r.dashboardExecution?.startedAt)throw new DashboardError('COMPLETE_NOT_ALLOWED',409);
     if(!Number.isFinite(action.actualHours)||action.actualHours<=0||action.actualHours>744||!Number.isSafeInteger(action.actualHours*4))throw new DashboardError('INVALID_ACTUAL_HOURS');
     next={...r,status:'completed',revision:r.revision+1,scheduling:{...r.scheduling,status:'completed'},dashboardExecution:{...r.dashboardExecution,completedAt:clock(),completedBy:actor.uid,actualHours:action.actualHours,note:text(action.note,2000)}};
     const jobId=mail(tx,next,'notification','service_completed',`${id}:completed:${next.revision}`);effect={kind:'mail',bookingId:id,jobId};
    }else if(action.type==='request_refund'){
     only(action,['type','amountCents','reason']);if(!paymentReady)throw new DashboardError('REFUND_UNAVAILABLE',503);const amount=action.amountCents,reason=text(action.reason,2000,3),net=(r.payment.amountPaidCents||0)-(r.payment.refundedCents||0);
     const pending=r.dashboard?.refundRequest;if(pending&&['queued','processing','unknown'].includes(pending.status)||(r.payment.refunds||[]).some((p:any)=>['creating','pending','unknown'].includes(p.status)))throw new DashboardError('REFUND_IN_PROGRESS',409);
     const maximum=refundableAllowance(r);
     if(!cents(amount)||amount<=0||amount>maximum||!r.payment.transactionId)throw new DashboardError('INVALID_REFUND_AMOUNT',409);
     next={...r,revision:r.revision+1,dashboard:{...r.dashboard,refundRequest:{id:effectId,status:'queued',amountCents:amount,maximumCents:maximum,reason,requestedAt:clock(),requestedBy:actor.uid}}};
     tx.create(C.effects,effectId,{id:effectId,kind:'refund',bookingId:id,ownerUid:r.ownerUid||null,actorUid:actor.uid,amountCents:amount,reason,status:'queued',createdAt:clock()});effect={kind:'refund',id:effectId,bookingId:id};
    }else if(action.type==='resend_payment_link'){
     only(action,['type']);
     if(!emailReady)throw new DashboardError('EMAIL_UNAVAILABLE',503);
     if(!paymentReady)throw new DashboardError('PAYMENT_UNAVAILABLE',503);
     const b=bookingDTO(r);
     if(r.mode!==mode||mode==='live'&&(r.isTest===true||r.dashboard?.isTest===true)||b.status!=='confirmed'||b.requiresCustomerAcceptance||!['awaiting_payment','failed'].includes(b.paymentStatus)||b.paidCents!==0||b.refundedCents!==0||b.refundStatus!=='none'||!cents(b.confirmedPrice?.totalCents)||!b.confirmedPrice?.totalCents||!bookingService.canCheckout(r))throw new DashboardError('PAYMENT_LINK_NOT_ALLOWED',409);
     const previousId=r.dashboard?.paymentReadyJobId;
     const [previous,suppressed]=await Promise.all([previousId?tx.get(C.mail,digest(previousId)):Promise.resolve(null),tx.get('kraken_booking_email_suppressions',digest(r.customer.email))]);
     if(suppressed)throw new DashboardError('EMAIL_SUPPRESSED',409);
     if(previous&&['queued','sending','scheduled','scheduling','delivery_unknown','schedule_unknown','cancel_unknown'].includes(previous.status))throw new DashboardError('PAYMENT_LINK_ALREADY_PENDING',409);
     const jobId=`${id}:payment-ready:resend:${r.revision+1}:${digest(key).slice(0,16)}`;
     next={...r,revision:r.revision+1,dashboard:{...r.dashboard,paymentReadyJobId:jobId}};
     mail(tx,next,'payment_ready','payment_requested',jobId,jobId,{paymentDueAt:r.payment.paymentDueAt},actor.name);
     effect={kind:'mail',bookingId:id,jobId};
    }else if(action.type==='retry_message'){
     only(action,['type','messageId']);const messageId=text(action.messageId,240,1),system=messageId.startsWith('mail:');const m=system?{mailJobId:messageId.slice(5),bookingId:id}:await tx.get(C.messages,messageId);if(!m||m.bookingId!==id||!m.mailJobId)throw new DashboardError('MESSAGE_DELIVERY_UNAVAILABLE',409);
     const job=await tx.get(C.mail,digest(m.mailJobId)),suppressed=await tx.get('kraken_booking_email_suppressions',digest(r.customer.email));if(!job||job.bookingId!==id)throw new DashboardError('NOT_FOUND',404);const block=mailRetryBlock(job,r,Boolean(suppressed));if(block)throw new DashboardError(block,409);
     tx.set(C.mail,digest(m.mailJobId),{...job,status:'queued',dueAt:clock(),leaseUntil:null,lastRetryBy:actor.uid,lastRetryAt:clock()});if(!system)tx.set(C.messages,m.id,{...m,delivery:'queued'});next={...r,revision:r.revision+1};effect={kind:'mail',bookingId:id,jobId:m.mailJobId};
    }else throw new DashboardError('INVALID_ACTION');
    tx.set(C.bookings,id,next);audit(tx,actor,next,action.type,{reason:action.reason||undefined});return{data:null,effect};
   });
  },
  async accept(actor:DashboardActor,id:string,expected:number,key:string){
   return store.transact(actor.uid,`booking:${id}:accept`,key,{expected},async tx=>{const r=own(await tx.get(C.bookings,id),actor);if(r.ownerUid!==actor.uid)throw new DashboardError('NOT_FOUND',404);rev(r,expected);unpaid(r);if(!r.dashboard?.requiresCustomerAcceptance||!r.dashboard.proposal||!cents(r.dashboard.proposal.totalCents)||!r.dashboard.proposal.totalCents)throw new DashboardError('PROPOSAL_NOT_READY',409);
    if(r.handover)throw new DashboardError('HANDOVER_REVIEW_REQUIRED',409);
    if(availabilityEnabled||checkHandover){
     const {date}=isoStart(r.dashboard.proposal.start,clock(),validateAppointment);
     if(availabilityEnabled)await assertAvailabilityDayUnblocked(tx,mode,date);
     if(checkHandover)await assertDayWithoutHandover(tx,r,date);
    }
    const next=confirm(tx,actor,r,r.dashboard.proposal);next.dashboard.acceptedBy=actor.uid;tx.set(C.bookings,id,next);audit(tx,actor,next,'accept_proposal');return{data:null,effect:{kind:'confirmed',bookingId:id,revision:next.revision}};});
  },
  async message(actor:DashboardActor,id:string,key:string,value:any){
   const message=text(value,4000,1),messageId=uidId();return store.transact(actor.uid,`booking:${id}:message`,key,{text:value},async tx=>{const r=own(await tx.get(C.bookings,id),actor);if(!usesFullPrepayment(r))throw new DashboardError('LEGACY_BOOKING_READ_ONLY',409);let mailJobId;
    if(actor.admin&&emailReplies)mailJobId=mail(tx,r,'notification','support_reply',`${id}:message:${messageId}`,undefined,{staffReply:message,staffContentLanguage:r.language});
    else if(!actor.admin&&emailReady)mailJobId=mail(tx,r,'notification','support_received',`${id}:message:${messageId}`);
    const row={id:messageId,bookingId:id,ownerUid:r.ownerUid||null,author:actor.admin?'admin':'customer',text:message,createdAt:new Date(clock()).toISOString(),delivery:mailJobId?'queued':'draft',locale:r.language,...(mailJobId?{mailJobId}:{})};tx.create(C.messages,messageId,row);audit(tx,actor,r,'message');return{data:null,effect:mailJobId?{kind:'mail',bookingId:id,jobId:mailJobId}:null};});
  },
  async checkout(actor:DashboardActor,id:string,expected:number,key:string){
   if(!paymentReady)throw new DashboardError('PAYMENT_UNAVAILABLE',503);const effectId=uidId();
   const result=await store.transact(actor.uid,`booking:${id}:checkout`,key,{expected},async tx=>{const r=own(await tx.get(C.bookings,id),actor);if(r.ownerUid!==actor.uid)throw new DashboardError('NOT_FOUND',404);rev(r,expected);const b=bookingDTO(r);if(b.status!=='confirmed'||!['awaiting_payment','failed'].includes(b.paymentStatus)||b.requiresCustomerAcceptance||!b.confirmedPrice?.totalCents||b.paidCents!==0||b.refundedCents!==0||b.refundStatus!=='none'||!bookingService.canCheckout(r))throw new DashboardError('PAYMENT_NOT_ALLOWED',409);
    const next={...r,revision:r.revision+1};tx.set(C.bookings,id,next);tx.create(C.effects,effectId,{id:effectId,kind:'checkout',bookingId:id,ownerUid:actor.uid,actorUid:actor.uid,status:'queued',createdAt:clock()});audit(tx,actor,next,'checkout_requested');return{data:null,effect:{kind:'checkout',id:effectId,bookingId:id}};});
   return service.dispatchEffect(result.effect.id);
  },
  async dispatchEffect(id:string){
   const previous=await store.get(C.effects,id);if(!previous)return null;
   if(previous.status==='done'&&(previous.kind!=='refund'||previous.result?.status==='verified'))return previous.result;
   const claimed=await store.claimEffect(id,clock());
   if(!claimed){
    const r=await bookingStore.get(previous.bookingId);
    if(previous.kind==='checkout'&&r?.checkout?.link)return{url:r.checkout.link,isTest:r.mode==='test',message:'PAYMENT_CHECKOUT_READY'};
    if(previous.kind==='refund'&&r?.payment.refunds?.some((p:any)=>p.idempotencyKey===id)){
     try{const saved=await bookingService.refund(r.bookingId,{expectedRevision:r.revision,operatorId:previous.actorUid,amountCents:previous.amountCents,idempotencyKey:id});const op=saved.payment.refunds.find((p:any)=>p.idempotencyKey===id);const status=op.status==='verified'?'verified':op.status==='unknown'?'unknown':'processing';await refundState(r.bookingId,id,previous.attempt,status);await store.finishEffect(id,previous.attempt,{status:'done',result:{status},finishedAt:clock()});return{status};}catch{return{status:'unknown'};}
    }
    return previous.kind==='checkout'?{url:null,isTest:r?.mode==='test',message:checkoutMessage(r?.language||'de')}:null;
   }
   try{
    const r=await bookingStore.get(claimed.bookingId);let result:any;
    if(claimed.kind==='checkout'){
     const response=await bookingService.checkout(r.bookingId,bookingService.token(r.bookingId),{termsAccepted:true,termsVersion:r.termsVersion,acceptedQuoteRevision:r.quoteRevision,acceptedTotalDueCents:r.payment.totalDueCents,language:r.language});result={url:response.link,isTest:r.mode==='test',message:'PAYMENT_CHECKOUT_READY'};
    }else if(claimed.kind==='refund'){
     const bound=await bookingStore.mutate(r.bookingId,(row:any)=>row.dashboard?.refundRequest?.id===claimed.id&&row.dashboard.refundRequest.status==='queued'?{...row,dashboard:{...row.dashboard,refundRequest:{...row.dashboard.refundRequest,status:'processing',effectAttempt:claimed.attempt}}}:row);
     if(bound.dashboard?.refundRequest?.id!==claimed.id||bound.dashboard.refundRequest.effectAttempt!==claimed.attempt){await store.finishEffect(id,claimed.attempt,{status:'done',result:{status:'superseded'}});return{status:'superseded'};}
     const saved=await bookingService.refund(r.bookingId,{expectedRevision:bound.revision,operatorId:claimed.actorUid,amountCents:claimed.amountCents,idempotencyKey:claimed.id});const operation=saved.payment.refunds?.find((p:any)=>p.idempotencyKey===claimed.id);const status=operation?.status==='verified'?'verified':operation?.status==='unknown'?'unknown':'processing';
     await refundState(r.bookingId,id,claimed.attempt,status);result={status};
    }else throw new DashboardError('INVALID_EFFECT');
    await store.finishEffect(id,claimed.attempt,{status:'done',result,finishedAt:clock()});return result;
   }catch{
    await store.finishEffect(id,claimed.attempt,{status:'unknown',finishedAt:clock()});
    if(claimed.kind==='refund')await refundState(claimed.bookingId,id,claimed.attempt,'unknown');
    if(claimed.kind==='checkout')return{url:null,isTest:mode==='test',message:checkoutMessage('de')};return null;
   }
  },
  async after(effect:any){
   if(!effect)return;
   if(effect.kind==='property_archive'){await service.cleanupArchivedProperties();return;}
   if(effect.kind==='confirmed'&&onInvoiceConfirmed){try{await onInvoiceConfirmed(effect.bookingId,effect.revision);}catch{console.warn('[booking:invoice]',{phase:'confirmation_pending'});}}
   const jobId=effect.kind==='confirmed'?`${effect.bookingId}:payment-ready:${effect.revision}`:effect.jobId;
   try{
    if(['cancel_reminders','cancelled','confirmed'].includes(effect.kind))await bookingService.cancelPaymentReminders(effect.bookingId,{staleOnly:true});
    if(effect.kind==='confirmed')await bookingService.schedulePaymentReminders(effect.bookingId);
   }finally{
    // A reminder-provider failure must not postpone the already committed customer message.
    // The exact durable job and its original provider key also make replay safe.
    try{if(jobId)await bookingService.runDue({jobId,limit:1});}
    finally{if(effect.ownerJobId)await bookingService.runDue({jobId:effect.ownerJobId,limit:1});if(effect.kind==='mail'&&jobId===`${effect.bookingId}:request:1`)await bookingService.dispatchNewRequestOwner?.(effect.bookingId);}
   }
  },
  async runEffects(limit=5){const pending=(await Promise.all(['queued','processing','unknown'].map(status=>store.list(C.effects,'status',status)).concat(['processing','unknown'].map(status=>store.list(C.effects,'result.status',status))))).flat();const jobs=[...new Map(pending.map((job:any)=>[job.id,job])).values()].filter((job:any)=>job.kind==='refund'&&(job.status!=='done'||job.result?.status!=='verified')).slice(0,Math.max(0,Math.min(10,limit)));for(const job of jobs)if(job.kind==='refund')await service.dispatchEffect(job.id);return{processed:jobs.filter((j:any)=>j.kind==='refund').length};},
 };
 return service;
}
export type DashboardService=ReturnType<typeof createDashboardService>;
