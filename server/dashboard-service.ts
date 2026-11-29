import crypto from 'node:crypto';
import {DASHBOARD_COLLECTIONS as C,type DashboardStore} from './dashboard-store.ts';
import {DashboardError,canonicalHash,clone,uidId,only,text,locale,propertyInput,quoteInput,selectionQuote,isoStart,bookingDTO,cents,refundableAllowance,zurichDate,isTestBooking,isArchivableTest} from './dashboard-domain.ts';
import {BOOKING_TERMS_VERSION} from '../src/booking/terms.ts';
import {createTermsAcceptance} from '../src/legal/terms-registry.ts';
import {fullPaymentDeadline} from '../src/booking/paymentDeadline.ts';
import {monthlyBillingPeriod,usesFullPrepayment,cancellationRefundQuote} from '../src/booking/fullPrepayment.ts';
import {bookingAreaReview} from '../src/booking/serviceArea.ts';
import {bookingAppointmentStart,notificationForBooking,selectedEmailSnapshot} from './customer-notifications.ts';
import {digest} from './booking-store.ts';
import {catalogs} from '../integrations/email-collection/index.mjs';
import {mailRetryBlock} from './booking-mail-safety.ts';
import {contactEnquiryDTO} from './dashboard-contact.ts';
import {monthlyCash,cashCsv,renderReceiptPdf,receiptSnapshot,assertCashMonth} from './dashboard-documents.ts';

export interface DashboardActor{uid:string;email:string;name:string;verified:boolean;admin:boolean;locale?:string}
export function createDashboardService({store,bookingService,bookingStore,origin,mode,paymentReady,emailReady,emailReplies,allowedCheckoutOrigins=[],validateAppointment,clock=Date.now}:{store:DashboardStore;bookingService:any;bookingStore:any;origin:string;mode:string;paymentReady:boolean;emailReady:boolean;emailReplies:boolean;allowedCheckoutOrigins:string[];validateAppointment:any;clock?:()=>number}){
 const checkoutMessage=(selected:string)=>({de:'Der Zahlungsstatus muss geprüft werden. Aktualisieren Sie den Auftrag; starten Sie keine weitere Zahlung.',en:'The payment status needs review. Refresh the order; do not start another payment.',es:'Hay que revisar el estado del pago. Actualice el encargo; no inicie otro pago.',fr:'Le paiement doit être vérifié. Actualisez la commande sans lancer un autre paiement.',it:'Il pagamento deve essere verificato. Aggiorni l’incarico senza avviare un altro pagamento.',pt:'É necessário verificar o pagamento. Atualize o serviço sem iniciar outro pagamento.'} as Record<string,string>)[selected]||'Payment status requires review.';
 const capabilities={testMode:mode==='test',allowedCheckoutOrigins,emailReady,paymentReady,messages:true,emailReplies,payments:paymentReady,refunds:true,manualPayments:true,cashExport:true,customerCancellation:true,dateChangeRequests:true,receipts:true,internalNotes:true};
 const own=(row:any,actor:DashboardActor,field='ownerUid')=>{if(!row||(!actor.admin&&row[field]!==actor.uid))throw new DashboardError('NOT_FOUND',404);return row;};
 const rev=(row:any,expected:number)=>{if(row.revision!==expected)throw new DashboardError('REVISION_CONFLICT',409);};
 const audit=(tx:any,actor:DashboardActor,record:any,action:string,extra:any={})=>{const id=uidId();tx.create(C.audit,id,{id,bookingId:record.bookingId,ownerUid:record.ownerUid||null,action,actor:actor.uid,createdAt:new Date(clock()).toISOString(),isTest:record.isTest===true||record.mode==='test'||record.dashboard?.isTest===true,revision:record.revision,quoteRevision:record.quoteRevision,termsVersion:record.termsVersion,appointmentStart:bookingAppointmentStart(record),confirmedTotalCents:record.dashboard?.confirmedPrice?.totalCents??record.payment?.totalDueCents??null,...(record.dashboard?.proposal?{proposal:clone(record.dashboard.proposal)}:{}),...extra});};
 const mail=(tx:any,record:any,kind:string,template:string,event:string,id?:string,extra:any={})=>{
  const jobId=id||`${record.bookingId}:${template}:${digest(event).slice(0,24)}`;
  tx.set(C.mail,digest(jobId),{id:jobId,bookingId:record.bookingId,kind,status:'queued',dueAt:clock(),...(kind==='receipt'?{receiptSnapshot:receiptSnapshot(record)}:{}),notification:notificationForBooking(record,template,event,extra)});return jobId;
 };
 const unpaid=(r:any)=>{if(r.checkout||r.payment.amountPaidCents>0||r.payment.refundedCents>0||r.dashboard?.refundRequest&&['queued','processing','unknown'].includes(r.dashboard.refundRequest.status)||['cancelled','completed','in_progress'].includes(r.status))throw new DashboardError('BOOKING_LOCKED',409);};
 function confirm(tx:any,actor:DashboardActor,r:any,proposal:any){
  const start=isoStart(proposal.start,clock(),validateAppointment),total=proposal.totalCents;
  let period:any;
  if(r.payment.billingMode==='monthly'){
   if(!proposal.billingPeriod||total%proposal.billingPeriod.visits!==0)throw new DashboardError('BILLING_PERIOD_REQUIRED');
   try{period=monthlyBillingPeriod(proposal.billingPeriod,total/proposal.billingPeriod.visits,start.date);}catch{throw new DashboardError('BILLING_PERIOD_REQUIRED');}
  }else if(proposal.billingPeriod!==undefined)throw new DashboardError('INVALID_BILLING_PERIOD');
  const due=new Date(fullPaymentDeadline(clock(),start.at)).toISOString();
  const price={totalCents:total,currency:'CHF',pricingVersion:r.quote.pricingVersion};
  const unchangedTariff=!r.quote.manualReviewReasons.length&&r.quote.totalCents!==null&&total===r.quote.totalCents*(period?.visits||1);
  const approvedQuote=unchangedTariff?r.quote:{...r.quote,fromPriceCents:undefined,totalCents:total,totalPayableCents:total,minimumChargeCents:total,manualReviewReasons:[],lines:[{id:'approved-manual-quote',label:r.dashboard?.scopeSnapshot?.notes||'',labelKey:'approvedManualQuote',quantity:1,unit:'package',unitPriceCents:total,totalCents:total}],subtotalCents:total,priceType:'fixed'};
  const next={...r,originalQuote:r.originalQuote||r.quote,quote:approvedQuote,quoteRevision:r.quoteRevision+(unchangedTariff?0:1),status:'confirmed',confirmedAt:clock(),confirmedBy:actor.uid,priceApprovedAt:clock(),priceApprovedBy:actor.uid,revision:r.revision+1,
   scheduling:{status:'confirmed',date:start.date,time:start.time,timeZone:'Europe/Zurich'},
   payment:{...r.payment,status:'awaiting_payment',totalDueCents:total,initialChargeCents:total,amountDueNowCents:total,outstandingCents:total,paymentDueAt:due,checkoutAvailableUntil:start.start,...(period?{billingPeriod:{...period,confirmedAt:clock(),confirmedBy:actor.uid}}:{})},
   dashboard:{...r.dashboard,confirmedPrice:price,requiresCustomerAcceptance:false,proposal:null,paymentReadyJobId:`${r.bookingId}:payment-ready:${r.revision+1}`,reminderJobId:Date.parse(due)-86400000>clock()?`${r.bookingId}:payment-reminder:${r.revision+1}`:null,acceptedProposalAt:r.dashboard?.requiresCustomerAcceptance?clock():r.dashboard?.acceptedProposalAt},
   ...(r.coverageReview==='outside'?{coverageReviewedAt:clock(),coverageReviewedBy:actor.uid}:{})};
  mail(tx,next,'payment_ready','payment_requested',`${r.bookingId}:availability:${next.revision}`,`${r.bookingId}:payment-ready:${next.revision}`,{paymentDueAt:due});
  const at=Date.parse(due)-86400000;
  if(at>clock()){
   const jobId=`${r.bookingId}:payment-reminder:${next.revision}`;
   tx.set(C.mail,digest(jobId),{id:jobId,bookingId:r.bookingId,kind:'payment_reminder',status:'queued',dueAt:at,paymentDueAt:due,notification:notificationForBooking(next,'payment_requested',jobId,{paymentDueAt:due,paymentReminder:true})});
  }
  return next;
 }
 const refundState=(bookingId:string,effectId:string,attempt:string,status:string)=>bookingStore.mutate(bookingId,(row:any)=>{
  const current=row.dashboard?.refundRequest;
  if(current?.id!==effectId||current.effectAttempt!==attempt||!['processing','unknown'].includes(current.status))return row;
  return{...row,dashboard:{...row.dashboard,refundRequest:{...current,status,updatedAt:clock()}}};
 });
 const financialTime=(value:any,earliest:number)=>{if(typeof value!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/.test(value))return NaN;const date=Date.parse(value);return Number.isFinite(date)&&date<=clock()&&date>=earliest?date:NaN;};
 const cancellation=(r:any)=>{
  if(!cents(r.payment?.amountPaidCents||0)||!cents(r.payment?.refundedCents||0)||(r.payment?.refundedCents||0)>(r.payment?.amountPaidCents||0))throw new DashboardError('INVALID_LEDGER',409);
  const start=bookingAppointmentStart(r),allowed=usesFullPrepayment(r)&&!['completed','cancelled','in_progress'].includes(r.status)&&!['chargeback','disputed','reconciliation_required'].includes(r.payment?.status)&&!['queued','processing','unknown'].includes(r.dashboard?.refundRequest?.status);
  const quote=start?cancellationRefundQuote(r,Date.parse(start),clock()):{refundPercent:100,refundCents:0,retainedCents:0,paidCents:0,alreadyRefundedCents:0,appointmentStart:null,calculatedAt:new Date(clock()).toISOString()};
  return{bookingId:r.bookingId,bookingRevision:r.revision,allowed:allowed&&Boolean(start),currency:'CHF' as const,...quote};
 };
 const adoptGuests=async(actor:DashboardActor)=>{
  if(!actor.verified)throw new DashboardError('EMAIL_VERIFICATION_REQUIRED',403);
  if(actor.admin)return;
  for(const candidate of await store.list(C.bookings,'customer.email',actor.email.trim().toLowerCase())){
   if(candidate.ownerUid)continue;
   await store.transact(actor.uid,`guest:${candidate.bookingId}:adopt`,'verified-email-adoption-v1',{bookingId:candidate.bookingId},async tx=>{
    const r=await tx.get(C.bookings,candidate.bookingId);if(!r||r.ownerUid||r.customer?.email?.trim().toLowerCase()!==actor.email.trim().toLowerCase())return{data:null};
    const existingProfile=await tx.get(C.profiles,actor.uid),propertyId='adopted-'+r.bookingId,existingProperty=await tx.get(C.properties,propertyId),selection=r.selection||{};
    const split=/^(.*?)\s+(\d+[^ ]*)$/.exec(r.customer.address||'');
    const missing:string[]=[],known=(field:string,value:any,valid:(v:any)=>boolean,fallback:any)=>{if(valid(value))return value;missing.push(field);return fallback;};
    const imported={name:String(r.customer.address||r.reference||'Home').slice(0,80),type:known('type',selection.propertyType,v=>['apartment','house'].includes(v),'apartment'),street:known('street',split?.[1]||r.customer.address,v=>typeof v==='string'&&v.trim().length>=2,''),number:known('number',split?.[2],v=>typeof v==='string'&&v.length>0,''),postalCode:r.customer.postalCode,city:r.customer.city,rooms:known('rooms',selection.rooms,v=>Number.isFinite(v)&&v>0&&v<=50&&Number.isInteger(v*2),0),areaM2:known('areaM2',selection.areaM2,v=>Number.isFinite(v)&&v>0&&v<=10000,0),bathrooms:known('bathrooms',selection.bathrooms,v=>Number.isInteger(v)&&v>=0&&v<=50,0),floor:'',elevator:false,fragranceFree:false,pets:false,notes:'',favoriteService:selection.service==='endOfTenancy'?'moveout':selection.service==='regular'&&selection.cleaningKind==='deep'?'deep':selection.service};
    let home:any=null;
    if(missing.length)home={...imported,snapshotIncomplete:true,incompleteFields:missing};
    else try{home=propertyInput(imported);}catch{/* Invalid historical data still needs manual review. */}
    if(home&&!existingProperty)tx.create(C.properties,propertyId,{...home,id:propertyId,ownerId:actor.uid,revision:1,archived:false,importedFromBooking:r.bookingId});
    if(!existingProfile)tx.set(C.profiles,actor.uid,{id:actor.uid,email:actor.email,name:r.customer.name||actor.name,phone:r.customer.phone||'',locale:r.language||actor.locale||'de',isTest:mode==='test',revision:1});
    else if(!existingProfile.phone&&r.customer.phone)tx.set(C.profiles,actor.uid,{...existingProfile,phone:r.customer.phone,revision:(existingProfile.revision||1)+1});
    const next={...r,ownerUid:actor.uid,revision:r.revision+1,accountClaimedAt:clock(),accountClaimedBy:actor.uid};tx.set(C.bookings,r.bookingId,next);audit(tx,actor,next,'guest_claimed');return{data:null};
   });
  }
 };
 const service={
  capabilities,
  async load(actor:DashboardActor){
   if(!actor.verified&&!actor.admin)throw new DashboardError('EMAIL_VERIFICATION_REQUIRED',403);
   await adoptGuests(actor);
   const [profile,properties,records,messages,events,profiles,contacts,customerNotes]=await Promise.all([
    store.get(C.profiles,actor.uid),store.list(C.properties,actor.admin?undefined:'ownerId',actor.uid),store.list(C.bookings,actor.admin?undefined:'ownerUid',actor.uid),
    store.list(C.messages,actor.admin?undefined:'ownerUid',actor.uid),store.list(C.audit,actor.admin?undefined:'ownerUid',actor.uid),actor.admin?store.list(C.profiles):Promise.resolve([]),actor.admin?store.listContactEnquiries():Promise.resolve([]),actor.admin?store.list(C.customerNotes):Promise.resolve([])]);
   const permitted=records.filter((r:any)=>actor.admin||r.ownerUid===actor.uid),ids=new Set(permitted.map((r:any)=>r.bookingId));
   const customers=new Map<string,any>();
   for(const row of profiles)customers.set(row.id,{id:row.id,name:row.name,email:row.email,phone:row.phone||'',locale:row.locale,isTest:row.isTest===true});
   for(const r of permitted){const id=r.ownerUid||`guest:${canonicalHash(r.customer.email).slice(0,24)}`;if(!customers.has(id))customers.set(id,{id,name:r.customer.name,email:r.customer.email,phone:r.customer.phone,locale:r.dashboard?.locale||r.language,isTest:r.isTest===true||r.mode==='test'||r.dashboard?.isTest===true});}
   if(!actor.admin)customers.set(actor.uid,{id:actor.uid,name:profile?.name||actor.name,email:actor.email,phone:profile?.phone||'',locale:profile?.locale||actor.locale||'de',isTest:mode==='test'});
   if(actor.admin)for(const customer of customers.values()){const note=customerNotes.find((n:any)=>n.customerId===customer.id);customer.internalNote=note?.text||'';customer.noteRevision=note?.revision||1;}
   const shownMessages=[];
   const deliveryFor=(status:string)=>status==='sent'?'sent':['delivery_unknown','schedule_unknown','cancel_unknown'].includes(status)?'unknown':['failed','cancelled'].includes(status)?'failed':'queued';
   for(const m of messages.filter((m:any)=>ids.has(m.bookingId))){let delivery=m.delivery;if(m.mailJobId){const job=await bookingStore.getMail(m.mailJobId);delivery=deliveryFor(job?.status);}shownMessages.push({...m,delivery,mailJobId:undefined,ownerUid:undefined});}
   if(typeof bookingStore.listMailForBooking==='function')for(const r of permitted){
    const linked=new Set(messages.filter((m:any)=>m.bookingId===r.bookingId).map((m:any)=>m.mailJobId));
    for(const job of await bookingStore.listMailForBooking(r.bookingId))if(!linked.has(job.id)){
     const selected=job.notification?.languageSnapshot?.language||r.language,template=job.notification?.templateId;
     const title=(catalogs as any)[selected]?.[template]?.title;if(!title)continue;
     shownMessages.push({id:`mail:${job.id}`,bookingId:r.bookingId,author:'system',text:title,createdAt:new Date(job.createdAt||job.preparedAt||(job.kind==='request'?r.createdAt:r.confirmedAt)||r.createdAt).toISOString(),delivery:deliveryFor(job.status),locale:selected});
    }
   }
   return{session:{uid:actor.uid,role:actor.admin?'admin':'customer',name:profile?.name||actor.name,email:actor.email,locale:profile?.locale||actor.locale||'de'},customers:[...customers.values()],properties:properties.filter((p:any)=>actor.admin||p.ownerId===actor.uid),bookings:permitted.map((r:any)=>bookingDTO(r,clock(),actor.admin)),messages:shownMessages,audit:events.filter((e:any)=>ids.has(e.bookingId)),capabilities,...(actor.admin?{cashSummary:monthlyCash(records,zurichDate(clock()).slice(0,7)).summary,contactEnquiries:contacts.map(contactEnquiryDTO).filter((row):row is NonNullable<typeof row>=>row!==null).sort((a,b)=>(b.createdAt||'').localeCompare(a.createdAt||''))}:{})};
  },
  async property(actor:DashboardActor,key:string,input:any,id?:string,expected?:number,archive=false){
   const value=archive?null:propertyInput(input),propertyId=id||uidId();
   return store.transact(actor.uid,id?`property:${id}:${archive?'archive':'edit'}`:'property:create',key,{input:archive?null:input,id,expected,archive},async tx=>{
    let next:any;
    if(id){const row=own(await tx.get(C.properties,id),actor,'ownerId');if(row.ownerId!==actor.uid)throw new DashboardError('NOT_FOUND',404);rev(row,expected!);if(row.archived)throw new DashboardError('PROPERTY_ARCHIVED',409);next={...row,...(archive?{archived:true}:value),revision:row.revision+1};if(!archive){delete next.snapshotIncomplete;delete next.incompleteFields;}}
    else next={...value,id:propertyId,ownerId:actor.uid,archived:false,revision:1};
    tx.set(C.properties,propertyId,next);return{data:archive?null:next};
   });
  },
  async profile(actor:DashboardActor,key:string,input:any){
   only(input,['name','phone','locale']);const value={name:text(input.name,120,2),phone:text(input.phone,40),locale:locale(input.locale)};
   if(value.phone&&!/^\+?[0-9 ()-]{7,40}$/.test(value.phone))throw new DashboardError('INVALID_PHONE');
   return store.transact(actor.uid,'profile:update',key,input,async tx=>{const old=await tx.get(C.profiles,actor.uid);tx.set(C.profiles,actor.uid,{id:actor.uid,email:actor.email,...value,isTest:mode==='test',revision:(old?.revision||0)+1});return{data:null};});
  },
  async quote(actor:DashboardActor,key:string,input:any){
   const value=quoteInput(input),id=uidId();
   return store.transact(actor.uid,'quote:create',key,input,async tx=>{
    const p=own(await tx.get(C.properties,value.propertyId),actor,'ownerId');if(p.ownerId!==actor.uid||p.archived)throw new DashboardError('PROPERTY_UNAVAILABLE',409);if(p.snapshotIncomplete)throw new DashboardError('PROPERTY_INCOMPLETE',409);
    const priced=selectionQuote(value,p),expiresAt=new Date(clock()+30*60000).toISOString();
    const row={id,ownerUid:actor.uid,input:value,propertySnapshot:clone(p),propertyRevision:p.revision,...priced,expiresAt,createdAt:clock(),isTest:mode==='test'};tx.create(C.quotes,id,row);
    return{data:{id,price:priced.price,expiresAt,propertyRevision:p.revision,requiresReview:priced.requiresReview,isTest:row.isTest}};
   });
  },
  async request(actor:DashboardActor,key:string,input:any){
   only(input,['propertyId','service','scope','locale','quoteId','requestedStart','termsVersion','acceptTerms']);const value=quoteInput({propertyId:input.propertyId,service:input.service,scope:input.scope,locale:input.locale});
   const id=uidId();
   return store.transact(actor.uid,'booking:request',key,input,async tx=>{
    if(input.acceptTerms!==true||input.termsVersion!==BOOKING_TERMS_VERSION)throw new DashboardError('TERMS_REQUIRED');const start=isoStart(input.requestedStart,clock(),validateAppointment);
    const [q,p,profile]=await Promise.all([tx.get(C.quotes,text(input.quoteId,128,1)),tx.get(C.properties,value.propertyId),tx.get(C.profiles,actor.uid)]);own(q,actor);own(p,actor,'ownerId');
    if(q.ownerUid!==actor.uid||p.ownerId!==actor.uid||p.archived)throw new DashboardError('PROPERTY_UNAVAILABLE',409);if(p.snapshotIncomplete)throw new DashboardError('PROPERTY_INCOMPLETE',409);
    if(Date.parse(q.expiresAt)<=clock())throw new DashboardError('QUOTE_EXPIRED',409);if(q.propertyRevision!==p.revision)throw new DashboardError('PROPERTY_CHANGED',409);if(canonicalHash(q.input)!==canonicalHash(value))throw new DashboardError('QUOTE_SCOPE_MISMATCH',409);
    if(!profile?.phone||!/^\+?[0-9 ()-]{7,40}$/.test(profile.phone))throw new DashboardError('PROFILE_PHONE_REQUIRED',409);
    const name=text(profile.name||actor.name,120,2),total=q.quote.totalCents,monthly=value.service==='regular'&&['weekly','fortnightly','monthly'].includes(q.selection.frequency);
    const r:any={bookingId:id,ownerUid:actor.uid,reference:`K-${new Date(clock()).getUTCFullYear()}-${id.slice(0,8).toUpperCase()}`,status:'awaiting_confirmation',mode,createdAt:clock(),revision:1,selection:clone(q.selection),quote:clone(q.quote),quoteRevision:1,customer:{name,email:actor.email,phone:profile.phone,address:`${p.street} ${p.number}`,postalCode:p.postalCode,city:p.city},notes:value.scope.notes,language:value.locale,languageSnapshot:selectedEmailSnapshot(value.locale),termsVersion:BOOKING_TERMS_VERSION,termsAcceptedAt:clock(),termsAcceptance:createTermsAcceptance(value.locale,clock()),scheduling:{status:'requested',date:start.date,time:start.time,timeZone:'Europe/Zurich'},payment:{model:'full_prepayment',billingMode:monthly?'monthly':'single',status:'not_started',totalDueCents:monthly?null:total,amountDueNowCents:monthly?0:total||0,amountPaidCents:0,outstandingCents:monthly?0:total||0,refundedCents:0},coverageReview:bookingAreaReview(p.postalCode,p.city),email:{request:'queued'},dashboard:{version:1,locale:value.locale,service:value.service,propertySnapshot:clone(q.propertySnapshot),scopeSnapshot:clone(value.scope),price:clone(q.price),confirmedPrice:null,requestedStart:start.start,requiresCustomerAcceptance:false,isTest:mode==='test'}};
    r.reviewReasons=r.coverageReview==='outside'?['outside_service_area']:[];
    tx.create(C.bookings,id,r);const job=mail(tx,r,'request','request_received',`${id}:requested:1`,`${id}:request:1`);audit(tx,actor,r,'requested');return{data:bookingDTO(r),effect:{kind:'mail',bookingId:id,jobId:job}};
   });
  },
  async admin(actor:DashboardActor,id:string,expected:number,key:string,action:any){
   if(!actor.admin)throw new DashboardError('FORBIDDEN',403);if(!action||typeof action.type!=='string')throw new DashboardError('INVALID_ACTION');
   const effectId=uidId();
   return store.transact(actor.uid,`booking:${id}:admin`,key,{expected,action},async tx=>{
    const r=own(await tx.get(C.bookings,id),actor);rev(r,expected);if(!usesFullPrepayment(r))throw new DashboardError('LEGACY_BOOKING_READ_ONLY',409);let next:any=r,effect:any=null;
    if(action.type==='confirm'||action.type==='propose_date'){
     only(action,action.type==='confirm'?['type','confirmedStart','totalCents','billingPeriod']:['type','proposedStart','message']);
     const prepaid=action.type==='propose_date'&&r.status==='confirmed'&&['paid','test_paid'].includes(r.payment.status)&&r.payment.amountPaidCents===r.dashboard?.confirmedPrice?.totalCents&&!r.payment.refundedCents&&!r.dashboard?.refundRequest;
     if(!prepaid)unpaid(r);
     const start=isoStart(action.type==='confirm'?action.confirmedStart:action.proposedStart,clock(),validateAppointment),total=action.type==='confirm'?action.totalCents:r.dashboard?.confirmedPrice?.totalCents??r.payment.totalDueCents??r.quote.totalCents;
     let proposedPeriod=action.type==='confirm'?action.billingPeriod:r.payment.billingPeriod?{start:r.payment.billingPeriod.start,end:r.payment.billingPeriod.end,visits:r.payment.billingPeriod.visits}:undefined;
     if(action.type==='propose_date'&&r.payment.billingMode==='monthly'){try{if(!proposedPeriod||!cents(total)||!total)throw Error();monthlyBillingPeriod(proposedPeriod,total/proposedPeriod.visits,start.date);}catch{throw new DashboardError('BILLING_PERIOD_REQUIRED');}}
     if(action.type==='confirm'&&(!cents(total)||!total))throw new DashboardError('INVALID_AMOUNT');if(action.type==='confirm'&&r.payment.billingMode==='monthly'){try{if(!action.billingPeriod||total%action.billingPeriod.visits!==0)throw Error();monthlyBillingPeriod(action.billingPeriod,total/action.billingPeriod.visits,start.date);}catch{throw new DashboardError('BILLING_PERIOD_REQUIRED');}}if(action.type==='propose_date')text(action.message,2000,1);
     const original=bookingDTO(r),baselineStart=original.confirmedStart||original.requestedStart,baselineTotal=original.confirmedPrice?.totalCents??original.price.totalCents,baselinePeriod=r.payment.billingPeriod?{start:r.payment.billingPeriod.start,end:r.payment.billingPeriod.end,visits:r.payment.billingPeriod.visits}:null;
     const changed=action.type==='propose_date'||baselineStart!==start.start||baselineTotal!==total||canonicalHash(baselinePeriod)!==canonicalHash(proposedPeriod||null)||original.requiresCustomerAcceptance;
     if(r.confirmedAt&&!changed)throw new DashboardError('BOOKING_ALREADY_CONFIRMED',409);
     if(changed&&!r.ownerUid)throw new DashboardError('GUEST_ACCEPTANCE_REQUIRED',409);
     const d=r.dashboard||{version:1,locale:r.language,service:original.service,propertySnapshot:original.propertySnapshot,scopeSnapshot:original.scopeSnapshot,price:original.price,requestedStart:original.requestedStart,isTest:original.isTest};
     const proposal={start:start.start,totalCents:total,billingPeriod:proposedPeriod,...(action.type==='propose_date'?{message:text(action.message,2000,1)}:{}),proposedBy:actor.uid,proposedAt:clock(),prepaid};
     if(changed){next={...r,revision:r.revision+1,status:'date_proposed',dashboard:{...d,...(d.rescheduleRequest?{rescheduleRequest:{...d.rescheduleRequest,status:'reviewed'}}:{}),confirmedPrice:total?{totalCents:total,currency:'CHF',pricingVersion:r.quote.pricingVersion}:null,requiresCustomerAcceptance:true,proposal}};const jobId=mail(tx,next,'notification','reschedule_proposed',`${id}:proposal:${next.revision}`,undefined,{appointment:{start:start.start,status:'proposed'}});effect={kind:'cancel_reminders',bookingId:id,jobId};}
     else{next=confirm(tx,actor,{...r,dashboard:d},proposal);effect={kind:'confirmed',bookingId:id,revision:next.revision};}
    }else if(action.type==='cancel'){
     only(action,['type','reason']);const reason=text(action.reason,2000,3);if(['completed','cancelled'].includes(r.status))throw new DashboardError('CANCEL_NOT_ALLOWED',409);
     next={...r,status:'cancelled',cancelledAt:clock(),cancelledBy:actor.uid,cancelReason:reason,revision:r.revision+1,scheduling:{...r.scheduling,status:'cancelled'}};mail(tx,next,'notification','cancellation_confirmed',`${id}:cancelled:${next.cancelledAt}`);effect={kind:'cancelled',bookingId:id};
    }else if(action.type==='start'){
     only(action,['type']);const b=bookingDTO(r);if(b.status!=='confirmed'||b.requiresCustomerAcceptance||b.paymentStatus!=='paid'||b.paidCents!==(b.confirmedPrice?.totalCents)||b.refundedCents!==0||b.refundStatus!=='none')throw new DashboardError('START_NOT_ALLOWED',409);
     next={...r,status:'in_progress',revision:r.revision+1,dashboardExecution:{startedAt:clock(),startedBy:actor.uid}};
    }else if(action.type==='complete'){
     only(action,['type','actualHours','note']);const b=bookingDTO(r);if(b.status!=='in_progress'||b.paymentStatus!=='paid'||b.paidCents!==b.confirmedPrice?.totalCents||b.refundedCents!==0||b.refundStatus!=='none'||!r.dashboardExecution?.startedAt)throw new DashboardError('COMPLETE_NOT_ALLOWED',409);
     if(!Number.isFinite(action.actualHours)||action.actualHours<=0||action.actualHours>744||!Number.isSafeInteger(action.actualHours*4))throw new DashboardError('INVALID_ACTUAL_HOURS');
     next={...r,status:'completed',revision:r.revision+1,scheduling:{...r.scheduling,status:'completed'},dashboardExecution:{...r.dashboardExecution,completedAt:clock(),completedBy:actor.uid,actualHours:action.actualHours,note:text(action.note,2000)}};
    }else if(action.type==='request_refund'){
     only(action,['type','amountCents','reason']);if(!paymentReady)throw new DashboardError('REFUND_UNAVAILABLE',503);const amount=action.amountCents,reason=text(action.reason,2000,3),net=(r.payment.amountPaidCents||0)-(r.payment.refundedCents||0);
     const pending=r.dashboard?.refundRequest;if(pending&&['queued','processing','unknown'].includes(pending.status)||(r.payment.refunds||[]).some((p:any)=>['creating','pending','unknown'].includes(p.status)))throw new DashboardError('REFUND_IN_PROGRESS',409);
     const maximum=refundableAllowance(r);
     if(!cents(amount)||amount<=0||amount>maximum||!r.payment.transactionId)throw new DashboardError('INVALID_REFUND_AMOUNT',409);
     next={...r,revision:r.revision+1,dashboard:{...r.dashboard,refundRequest:{id:effectId,status:'queued',amountCents:amount,maximumCents:maximum,reason,requestedAt:clock(),requestedBy:actor.uid}}};
     tx.create(C.effects,effectId,{id:effectId,kind:'refund',bookingId:id,ownerUid:r.ownerUid||null,actorUid:actor.uid,amountCents:amount,reason,status:'queued',createdAt:clock()});effect={kind:'refund',id:effectId,bookingId:id};
    }else if(action.type==='record_payment'){
     only(action,['type','method','amountCents','paidAt','reference','confirmed']);
     const reference=text(action.reference,200,1),paidAt=financialTime(action.paidAt,r.createdAt),total=r.dashboard?.confirmedPrice?.totalCents??r.payment.totalDueCents;
     if(action.confirmed!==true||!['bank_transfer','qr_invoice'].includes(action.method)||!cents(action.amountCents)||action.amountCents<=0||action.amountCents!==total||!Number.isFinite(paidAt)||paidAt>clock()||paidAt<r.createdAt||r.status!=='confirmed'||!['not_started','awaiting_payment','failed'].includes(r.payment.status)||r.dashboard?.requiresCustomerAcceptance||r.payment.amountPaidCents||r.payment.refundedCents||r.checkout)throw new DashboardError('MANUAL_PAYMENT_NOT_ALLOWED',409);
     const payment={id:effectId,amountCents:action.amountCents,method:action.method,paidAt:new Date(paidAt).toISOString(),reference,recordedAt:clock(),recordedBy:actor.uid};
     next={...r,revision:r.revision+1,payment:{...r.payment,status:r.mode==='test'?'test_paid':'paid',paidAt:paidAt,amountPaidCents:action.amountCents,outstandingCents:0,manualPayments:[...(r.payment.manualPayments||[]),payment]}};
     const jobId=mail(tx,next,'receipt','payment_received',`${id}:manual:${effectId}`,`${id}:receipt:manual:${effectId}`,{paymentStatus:'settled'});effect={kind:'manual_paid',bookingId:id,jobId};
    }else if(action.type==='record_refund'){
     only(action,['type','amountCents','refundedAt','reference','confirmed']);const maximum=refundableAllowance(r),when=financialTime(action.refundedAt,r.createdAt),reference=text(action.reference,200,1);
     if(action.confirmed!==true||!(r.payment.manualPayments||[]).length||!cents(action.amountCents)||!action.amountCents||action.amountCents>maximum||!Number.isFinite(when)||when>clock()||when<r.createdAt)throw new DashboardError('MANUAL_REFUND_NOT_ALLOWED',409);
     const refunded=(r.payment.refundedCents||0)+action.amountCents;
     next={...r,revision:r.revision+1,payment:{...r.payment,refundedCents:refunded,status:refunded>=r.payment.amountPaidCents?'refunded':'partially_refunded',refunds:[...(r.payment.refunds||[]),{idempotencyKey:effectId,amountCents:action.amountCents,status:'verified',verifiedAt:when,createdAt:clock(),createdBy:actor.uid,method:'bank_transfer',reference}]}};
     const jobId=mail(tx,next,'notification','refund_issued',`${id}:manual-refund:${effectId}`,undefined,{paymentStatus:'refund_accepted',pricing:{currency:'CHF',totalRappen:r.payment.totalDueCents,paidRappen:r.payment.amountPaidCents,vatRappen:0,refundRappen:action.amountCents}});effect={kind:'mail',bookingId:id,jobId};
    }else if(action.type==='send_payment_reminder'){
     only(action,['type']);const dto=bookingDTO(r,clock(),true);
     if(!emailReady||dto.status!=='confirmed'||dto.requiresCustomerAcceptance||!['awaiting_payment','failed'].includes(dto.paymentStatus)||!r.payment.paymentDueAt)throw new DashboardError('PAYMENT_REMINDER_NOT_ALLOWED',409);
     next={...r,revision:r.revision+1};const jobId=mail(tx,next,'notification','payment_requested',`${id}:manual-reminder:${effectId}`,`${id}:manual-reminder:${effectId}`,{paymentDueAt:r.payment.paymentDueAt,paymentReminder:true});effect={kind:'mail',bookingId:id,jobId};
    }else if(action.type==='note'){
     only(action,['type','text']);next={...r,revision:r.revision+1,dashboard:{...r.dashboard,internalNote:text(action.text,4000)}};
    }else if(action.type==='archive_test'){
     only(action,['type','confirmed']);if(action.confirmed!==true||!isArchivableTest(r))throw new DashboardError('TEST_ARCHIVE_NOT_ALLOWED',409);
     next={...r,revision:r.revision+1,dashboard:{...r.dashboard,archived:true,archivedAt:clock(),archivedBy:actor.uid}};
    }else if(action.type==='retry_message'){
     only(action,['type','messageId']);const messageId=text(action.messageId,240,1),system=messageId.startsWith('mail:');const m=system?{mailJobId:messageId.slice(5),bookingId:id}:await tx.get(C.messages,messageId);if(!m||m.bookingId!==id||!m.mailJobId)throw new DashboardError('MESSAGE_DELIVERY_UNAVAILABLE',409);
     const job=await tx.get(C.mail,digest(m.mailJobId)),suppressed=await tx.get('kraken_booking_email_suppressions',digest(r.customer.email));if(!job||job.bookingId!==id)throw new DashboardError('NOT_FOUND',404);const block=mailRetryBlock(job,r,Boolean(suppressed));if(block)throw new DashboardError(block,409);
     tx.set(C.mail,digest(m.mailJobId),{...job,status:'queued',dueAt:clock(),leaseUntil:null,lastRetryBy:actor.uid,lastRetryAt:clock()});if(!system)tx.set(C.messages,m.id,{...m,delivery:'queued'});next={...r,revision:r.revision+1};effect={kind:'mail',bookingId:id,jobId:m.mailJobId};
    }else throw new DashboardError('INVALID_ACTION');
    tx.set(C.bookings,id,next);audit(tx,actor,next,action.type,{reason:action.reason||undefined});return{data:null,effect};
   });
  },
  async accept(actor:DashboardActor,id:string,expected:number,key:string){
   return store.transact(actor.uid,`booking:${id}:accept`,key,{expected},async tx=>{
    const r=own(await tx.get(C.bookings,id),actor);if(r.ownerUid!==actor.uid)throw new DashboardError('NOT_FOUND',404);rev(r,expected);
    if(!r.dashboard?.requiresCustomerAcceptance||!r.dashboard.proposal||!cents(r.dashboard.proposal.totalCents)||!r.dashboard.proposal.totalCents)throw new DashboardError('PROPOSAL_NOT_READY',409);
    if(r.dashboard.proposal.prepaid){
     const p=r.dashboard.proposal,start=isoStart(p.start,clock(),validateAppointment);if(!['paid','test_paid'].includes(r.payment.status)||r.payment.amountPaidCents!==p.totalCents||r.payment.refundedCents||r.dashboard.refundRequest)throw new DashboardError('PROPOSAL_NOT_READY',409);
     const next={...r,status:'confirmed',revision:r.revision+1,scheduling:{...r.scheduling,status:'confirmed',date:start.date,time:start.time},payment:{...r.payment,checkoutAvailableUntil:start.start},dashboard:{...r.dashboard,proposal:null,requiresCustomerAcceptance:false,acceptedBy:actor.uid,acceptedProposalAt:clock()}};
     tx.set(C.bookings,id,next);const jobId=mail(tx,next,'notification','booking_updated',`${id}:date-updated:${next.revision}`);audit(tx,actor,next,'accept_prepaid_date');return{data:null,effect:{kind:'mail',bookingId:id,jobId}};
    }
    unpaid(r);const next=confirm(tx,actor,r,r.dashboard.proposal);next.dashboard.acceptedBy=actor.uid;tx.set(C.bookings,id,next);audit(tx,actor,next,'accept_proposal');return{data:null,effect:{kind:'confirmed',bookingId:id,revision:next.revision}};
   });
  },
  async message(actor:DashboardActor,id:string,key:string,value:any){
   const message=text(value,4000,1),messageId=uidId();return store.transact(actor.uid,`booking:${id}:message`,key,{text:value},async tx=>{const r=own(await tx.get(C.bookings,id),actor);if(!usesFullPrepayment(r))throw new DashboardError('LEGACY_BOOKING_READ_ONLY',409);let mailJobId;
    if(actor.admin&&emailReplies)mailJobId=mail(tx,r,'notification','support_reply',`${id}:message:${messageId}`,undefined,{staffReply:message,staffContentLanguage:r.language});
    const row={id:messageId,bookingId:id,ownerUid:r.ownerUid||null,author:actor.admin?'admin':'customer',text:message,createdAt:new Date(clock()).toISOString(),delivery:mailJobId?'queued':'draft',locale:r.language,...(mailJobId?{mailJobId}:{})};tx.create(C.messages,messageId,row);audit(tx,actor,r,'message');return{data:null,effect:mailJobId?{kind:'mail',bookingId:id,jobId:mailJobId}:null};});
  },
  async cancellationPreview(actor:DashboardActor,id:string){if(!actor.verified)throw new DashboardError('EMAIL_VERIFICATION_REQUIRED',403);const r=own(await store.get(C.bookings,id),actor);if(r.ownerUid!==actor.uid)throw new DashboardError('NOT_FOUND',404);return cancellation(r);},
  async cancelCustomer(actor:DashboardActor,id:string,expected:number,key:string,input:any){
   if(!actor.verified)throw new DashboardError('EMAIL_VERIFICATION_REQUIRED',403);only(input,['reason','refundCents','retainedCents']);const reason=text(input.reason,2000,3);
   return store.transact(actor.uid,`booking:${id}:customer-cancel`,key,{expected,input},async tx=>{
    const r=own(await tx.get(C.bookings,id),actor);if(r.ownerUid!==actor.uid)throw new DashboardError('NOT_FOUND',404);rev(r,expected);const preview=cancellation(r);if(!preview.allowed)throw new DashboardError('CANCEL_NOT_ALLOWED',409);
    if(preview.refundCents!==input.refundCents||preview.retainedCents!==input.retainedCents)throw new DashboardError('CANCELLATION_PREVIEW_CHANGED',409);
    const next={...r,status:'cancelled',cancelledAt:clock(),cancelledBy:actor.uid,cancelReason:reason,revision:r.revision+1,scheduling:{...r.scheduling,status:'cancelled'},dashboard:{...r.dashboard,cancellationPreview:preview}};
    tx.set(C.bookings,id,next);const jobId=mail(tx,next,'notification','cancellation_confirmed',`${id}:cancelled:${next.cancelledAt}`);audit(tx,actor,next,'customer_cancelled');return{data:null,effect:{kind:'customer_cancelled',bookingId:id,jobId}};
   });
  },
  async requestDateChange(actor:DashboardActor,id:string,expected:number,key:string,input:any){
   if(!actor.verified)throw new DashboardError('EMAIL_VERIFICATION_REQUIRED',403);only(input,['requestedStart','message']);const message=text(input.message,2000,3),start=isoStart(input.requestedStart,clock(),validateAppointment);
   return store.transact(actor.uid,`booking:${id}:date-change`,key,{expected,input},async tx=>{
    const r=own(await tx.get(C.bookings,id),actor);if(r.ownerUid!==actor.uid)throw new DashboardError('NOT_FOUND',404);rev(r,expected);if(!usesFullPrepayment(r)||['completed','cancelled','in_progress'].includes(r.status))throw new DashboardError('DATE_CHANGE_NOT_ALLOWED',409);
    const request={id:uidId(),requestedStart:start.start,message,createdAt:new Date(clock()).toISOString(),status:'requested'};
    const next={...r,revision:r.revision+1,dashboard:{...r.dashboard,rescheduleRequest:request}};tx.set(C.bookings,id,next);
    tx.create(C.messages,request.id,{id:request.id,bookingId:id,ownerUid:actor.uid,author:'customer',text:message,createdAt:request.createdAt,delivery:'draft',locale:r.language});audit(tx,actor,next,'date_change_requested');return{data:null};
   });
  },
  async customerNote(actor:DashboardActor,customerId:string,expected:number,key:string,value:any){
   if(!actor.admin)throw new DashboardError('FORBIDDEN',403);const note=text(value,4000),records=await store.list(C.bookings);if(!await store.get(C.profiles,customerId)&&!records.some(r=>(r.ownerUid||`guest:${canonicalHash(r.customer.email).slice(0,24)}`)===customerId))throw new DashboardError('NOT_FOUND',404);
   return store.transact(actor.uid,`customer:${customerId}:note`,key,{expected,note},async tx=>{const id=canonicalHash(customerId),old=await tx.get(C.customerNotes,id);if((old?.revision||1)!==expected)throw new DashboardError('REVISION_CONFLICT',409);tx.set(C.customerNotes,id,{id,customerId,text:note,revision:expected+1,updatedAt:clock(),updatedBy:actor.uid});return{data:null};});
  },
  async receipt(actor:DashboardActor,id:string){if(!actor.verified)throw new DashboardError('EMAIL_VERIFICATION_REQUIRED',403);const r=own(await store.get(C.bookings,id),actor);return renderReceiptPdf(r,r.language);},
  async cash(actor:DashboardActor,month:string,csv=false){if(!actor.admin)throw new DashboardError('FORBIDDEN',403);const result=monthlyCash(await store.list(C.bookings),assertCashMonth(month));return csv?cashCsv(result.rows):result.summary;},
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
   if(['mail','manual_paid','customer_cancelled','cancel_reminders'].includes(effect.kind)&&effect.jobId)await bookingService.runDue({jobId:effect.jobId,limit:1});
   if(['cancel_reminders','cancelled','manual_paid','customer_cancelled'].includes(effect.kind))await bookingService.cancelPaymentReminders(effect.bookingId,{staleOnly:true});
   if(effect.kind==='confirmed'){await bookingService.cancelPaymentReminders(effect.bookingId,{staleOnly:true});await bookingService.schedulePaymentReminders(effect.bookingId);await bookingService.runDue({jobId:`${effect.bookingId}:payment-ready:${effect.revision}`,limit:1});}
  },
  async runEffects(limit=5){const pending=(await Promise.all(['queued','processing','unknown'].map(status=>store.list(C.effects,'status',status)).concat(['processing','unknown'].map(status=>store.list(C.effects,'result.status',status))))).flat();const jobs=[...new Map(pending.map((job:any)=>[job.id,job])).values()].filter((job:any)=>job.kind==='refund'&&(job.status!=='done'||job.result?.status!=='verified')).slice(0,Math.max(0,Math.min(10,limit)));for(const job of jobs)if(job.kind==='refund')await service.dispatchEffect(job.id);return{processed:jobs.filter((j:any)=>j.kind==='refund').length};},
 };
 return service;
}
export type DashboardService=ReturnType<typeof createDashboardService>;
