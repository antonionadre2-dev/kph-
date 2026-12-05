/** Local visual QA only: actual phase-2 services, transactional memory and a local mail sink. */
import crypto from 'node:crypto';
import sharp from 'sharp';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createChatMediaService,CHAT_MEDIA_COLLECTIONS as M,type ChatMediaStorage} from '../../server/chat-media-service.ts';
import {readChatMediaConfig} from '../../server/chat-media-config.ts';
import type {ChatStore} from '../../server/chat-store.ts';
import {bookingIntakeSnapshot} from '../../server/booking-intake-snapshot.ts';
import {customerTestDatabase} from './dashboard-customer-runtime.ts';
import {createDashboardStore,DASHBOARD_COLLECTIONS as C} from '../../server/dashboard-store.ts';
import {createFirestoreBookingStore,digest} from '../../server/booking-store.ts';
import {createBookingService,validateAppointment} from '../../server/booking.ts';
import {createDashboardService} from '../../server/dashboard-service.ts';
import {DashboardError} from '../../server/dashboard-domain.ts';
import {createFirestoreBookingInvoiceStore} from '../../server/booking-invoice-store.ts';
import {createBookingInvoicesService} from '../../server/booking-invoices.ts';
import {createBookingInvoiceDocuments,createFirestoreBookingInvoiceArchive} from '../../server/booking-invoice-documents.ts';
import {createBookingInvoiceLifecycle} from '../../server/booking-invoice-lifecycle.ts';
import {createBookingBankPayments} from '../../server/booking-bank-payments.ts';
import {createBookingInvoiceCash} from '../../server/booking-invoice-cash.ts';
import {createConfirmedTestBookingFixture} from '../../reference/invoices-test-review/booking-fixture.ts';
import {syntheticBookingBankConfiguration} from './booking-bank-fixture.ts';
import {paymentDeadlineSnapshot} from '../../src/booking/paymentDeadline.ts';
import {notificationForBooking} from '../../server/customer-notifications.ts';

export const PHASE2_REVIEW_CLOCK=Date.parse('2026-12-05T12:00:00Z');
export const PHASE2_REVIEW_IDENTITIES={
 owner:{uid:'phase2-test-owner',email:'owner@example.test',name:'Antonio TEST',admin:true},
 customer:{uid:'phase2-test-customer',email:'customer@example.test',name:'TEST Anna Keller',admin:false},
} as const;
export const phase2ReviewToken=(role:'owner'|'customer')=>'phase2-'+role+'-local-test-token-only';
const clone=<T>(value:T):T=>structuredClone(value);
export async function createPhase2ReviewRuntime(origin:string){
 if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin))throw Error('LOOPBACK_REVIEW_ONLY');
 const memory=customerTestDatabase(),store=createDashboardStore(memory.db),bookingStore=createFirestoreBookingStore(memory.db),clock=()=>PHASE2_REVIEW_CLOCK;
 const localMail:Array<{index:number;to:string;subject:string;templateId:string;status:string}>=[];
 const counters={dashboardReads:0,authVerifications:0,localMail:0,paymentAttemptsBlocked:0};
 const failures:Record<string,{data:number;auth:number;quota:boolean}>={owner:{data:0,auth:0,quota:false},customer:{data:0,auth:0,quota:false}};
 const requests:Array<{role:string;phase:string;atMs:number;result:string}>=[];const started=performance.now();
 const sendEmail=async(message:any)=>{
  const to=Array.isArray(message.to)?message.to.join(','):String(message.to||'');
  if(!to.split(',').every((address:string)=>/@[^<>\s]+\.(?:test|invalid)>?$/.test(address.trim())))throw Error('LOCAL_TEST_RECIPIENT_REQUIRED');
  const index=++counters.localMail;localMail.push({index,to,subject:String(message.subject||''),templateId:String(message.templateId||''),status:'accepted by LOCAL TEST sink'});
  return{id:`00000000-0000-4000-8000-${String(index).padStart(12,'0')}`};
 };
 const payment={create:async()=>{counters.paymentAttemptsBlocked++;throw Error('TEST_ONLINE_PAYMENTS_DISABLED');},verify:async()=>{throw Error('TEST_ONLINE_PAYMENTS_DISABLED');},refund:async()=>{counters.paymentAttemptsBlocked++;throw Error('TEST_REFUNDS_DISABLED');}};
 const core=createBookingService({store:bookingStore,mode:'test',origin:'https://phase2-review.example.test',clock,tokenSecret:'local-phase2-review-only-no-production-credential',payment,sendEmail,emailCollectionEnabled:true,paymentNotificationsEnabled:false,sender:'review@example.test'});
 const invoiceStore=createFirestoreBookingInvoiceStore(memory.db),invoices=createBookingInvoicesService({store:invoiceStore,bookingService:core,mode:'test',clock,bankConfiguration:syntheticBookingBankConfiguration()});
 const documents=createBookingInvoiceDocuments({archive:createFirestoreBookingInvoiceArchive(memory.db),clock});
 const lifecycle=createBookingInvoiceLifecycle({invoices,store:invoiceStore,documents});core.setInvoiceIntegration(lifecycle);
 const bankPayments=createBookingBankPayments({store,mode:'test',bookingService:core,clock});
 const service=createDashboardService({store,bookingStore,bookingService:core,origin,mode:'test',paymentReady:true,emailReady:true,emailReplies:true,allowedCheckoutOrigins:[],validateAppointment,clock,invoicesEnabled:true,onInvoiceConfirmed:async(id,revision)=>{const invoice=await invoices.captureConfirmedBooking(id,revision);const pdf=await documents.getOrCreate(await invoices.getInternalDocumentSource(invoice.id),'invoice');await invoices.markDocumentReady(invoice.id,true,pdf.documentId,pdf.sourceHash);}});
 const person=PHASE2_REVIEW_IDENTITIES.customer,owner=PHASE2_REVIEW_IDENTITIES.owner;
 const actor={...person,verified:true,locale:'es'},ownerActor={...owner,verified:true,locale:'es'};
 const home={id:'phase2-test-home',ownerId:person.uid,name:'TEST Wohnung Rheinblick',type:'apartment',street:'Testweg',number:'1',postalCode:'8203',city:'Schaffhausen',rooms:2.5,areaM2:65,bathrooms:1,floor:'1',elevator:true,fragranceFree:false,pets:false,notes:'TEST: indicaciones sintéticas. No existe esta vivienda.',favoriteService:'moveout',archived:false,revision:1};
 for(const user of [person,owner])memory.values.set(C.profiles+'/'+user.uid,{id:user.uid,name:user.name,email:user.email,phone:'+41770000000',locale:'es',isTest:true,onboarding:{version:1,eligible:false,status:'completed'},revision:1});
 memory.values.set(C.properties+'/'+home.id,home);
 const made=await createConfirmedTestBookingFixture({locale:'es',now:PHASE2_REVIEW_CLOCK-2*3_600_000,requestedDate:'2026-12-06'});
 const price={totalCents:made.record.quote.totalCents,currency:'CHF',pricingVersion:made.record.quote.pricingVersion};
 function seed(id:string,reference:string,date:string,time:string,confirmed=true){
  const base=clone(confirmed?made.record:made.requested),start=new Date(date+'T'+time+':00+01:00').toISOString();
  const record:any={...base,bookingId:id,reference,ownerUid:person.uid,mode:'test',isTest:true,customer:{...base.customer,name:person.name,email:person.email,phone:'+41770000000'},scheduling:{status:confirmed?'confirmed':'requested',date,time,timeZone:'Europe/Zurich'},dashboard:{version:1,locale:'es',service:'moveout',propertySnapshot:clone(home),scopeSnapshot:{extras:[],notes:'TEST: cocina y ventanas. Sólo datos sintéticos.',selection:clone(base.selection)},price:clone(price),confirmedPrice:confirmed?clone(price):null,requestedStart:start,requiresCustomerAcceptance:false,isTest:true}};
  if(confirmed)record.payment={...record.payment,...paymentDeadlineSnapshot(record.confirmedAt,Date.parse(start),record.termsVersion),checkoutAvailableUntil:start};
  memory.values.set(C.bookings+'/'+id,record);return record;
 }
 const unpaid=seed('phase2-test-unpaid','KTESTPENDING','2026-12-06','10:00');
 seed('phase2-test-request','KTESTREQUEST','2026-12-07','11:00',false);
 const paid=seed('phase2-test-paid','KTESTRECEIVED','2026-12-10','10:00');
 const overdue=seed('phase2-test-overdue','KTESTOVERDUE','2026-12-05','23:00');
 // Still v4: a 22:00Z service was confirmed at 10:00Z (exactly12h), due10:00Z.
 overdue.payment={...overdue.payment,...paymentDeadlineSnapshot(overdue.confirmedAt,Date.parse('2026-12-05T22:00:00Z'),overdue.termsVersion)};memory.values.set(C.bookings+'/'+overdue.bookingId,overdue);
 for(const record of [unpaid,paid,overdue]){
  const invoice=await invoices.issue(ownerActor,record.bookingId,record.revision),document=await documents.getOrCreate(await invoices.getInternalDocumentSource(invoice.id),'invoice');
  await invoices.markDocumentReady(invoice.id,true,document.documentId,document.sourceHash);
  if(record.bookingId===paid.bookingId){await bankPayments.record(ownerActor,invoice.id,'e1849d44-dc25-4ae8-aa93-7ce241c9d500',{expectedRevision:record.revision,amountCents:invoice.totalCents,paidDate:'2026-12-05',method:'bank_transfer',reference:(await invoices.getInternalDocumentSource(invoice.id)).bankSnapshot!.paymentReference,receiptConfirmed:true,note:'TEST seed: received transfer; no real bank movement.'});}
 }
 for(const [index,state]of(['sent','delivered','bounced']as const).entries()){
  const record=memory.values.get(C.bookings+'/'+unpaid.bookingId),jobId=record.bookingId+':review-mail:'+state;
  if(state==='sent'){record.dashboard.paymentReadyJobId=jobId;memory.values.set(C.bookings+'/'+record.bookingId,record);}
  memory.values.set(C.mail+'/'+digest(jobId),{id:jobId,bookingId:record.bookingId,kind:state==='sent'?'payment_ready':'notification',status:'sent',createdAt:PHASE2_REVIEW_CLOCK-(3-index)*3_600_000,sentAt:PHASE2_REVIEW_CLOCK-(3-index)*3_600_000,actorName:'Antonio TEST',delivery:{state,at:PHASE2_REVIEW_CLOCK-(2-index)*3_600_000},notification:notificationForBooking(record,state==='sent'?'payment_requested':'support_reply',jobId,{paymentDueAt:record.payment.paymentDueAt,staffReply:'TEST: mensaje local, sin entrega externa.',staffContentLanguage:'es'})});
 }
 // Seeds are state setup, not an outbound delivery. Keep the sink empty for click proofs.
 for(const [key,job]of memory.values)if(key.startsWith(C.mail+'/')&&job.kind==='receipt')memory.values.set(key,{...job,status:'sent',sentAt:PHASE2_REVIEW_CLOCK});

 // Synthetic diagrams exercise real private manifests, signatures and image routes.
 // All storage below is confined to memory. The branded config is fabricated and
 // is never used to construct a provider adapter or make a Supabase request.
 const mediaRows=async()=>store.list(M.media),objects=new Map<string,{data:Buffer;generation:string}>();let generation=0;
 const hash=(data:Buffer)=>crypto.createHash('sha256').update(data).digest('hex');
 const mediaStore:ChatStore={get:store.get,conversations:async()=>[],messages:async()=>[],legacyMessages:async()=>[],propertyMedia:async propertyId=>(await mediaRows()).filter(row=>row.propertyId===propertyId),mediaCandidates:async(now,limit)=>(await mediaRows()).filter(row=>row.sweepAt<=now).slice(0,limit),transact:async(actor,operation,key,payload,work)=>store.transact(actor,operation,key,payload,async tx=>({data:await work(tx)}))};
 const storage:ChatMediaStorage={stat:async(path,expected)=>{const row=objects.get(path);return row&&(!expected||row.generation===expected)?{bytes:row.data.length,mime:'image/jpeg',sha256:hash(row.data),generation:row.generation}:null;},read:async(path,expected)=>{const row=objects.get(path);if(!row||row.generation!==expected)throw Error('LOCAL_TEST_OBJECT_MISSING');return Buffer.from(row.data);},remove:async(path,expected)=>{const row=objects.get(path);if(row&&(!expected||row.generation===expected))objects.delete(path);},copy:async(source,path,expected)=>{const prior=objects.get(path);if(prior)return{generation:prior.generation};const row=objects.get(source);if(!row||row.generation!==expected)throw Error('LOCAL_TEST_OBJECT_MISSING');const copy={data:Buffer.from(row.data),generation:hash(Buffer.from(String(++generation)))};objects.set(path,copy);return{generation:copy.generation};}};
 const mediaConfig=readChatMediaConfig({VERCEL_ENV:'preview',KRAKEN_CHAT_MEDIA_ENABLED:'true',KRAKEN_CHAT_MEDIA_PROVIDER:'supabase',KRAKEN_CHAT_MEDIA_BUCKET:'kraken-chat-private-test',KRAKEN_CHAT_MEDIA_SECRET:'phase2_local_test_signature_only_'.repeat(2),KRAKEN_CHAT_MEDIA_SUPABASE_URL:'https://abcdefghijklmnopqrst.supabase.co',KRAKEN_CHAT_MEDIA_SUPABASE_SECRET:'sb_secret_'+'fabricated_local_only_'.repeat(2)},{projectId:'kraken-chat-test',origin})!;
 const media=createChatMediaService({store:mediaStore,storage,config:mediaConfig,clock});
 const diagram=await readFile(fileURLToPath(new URL('../fixtures/phase2-private-photo.svg',import.meta.url)));
 for(const [index,color]of ['#e9f8f2','#e5f1fa'].entries()){
  const svg=Buffer.from(diagram.toString().replace('#e9f8f2',color)),full=await sharp(svg).jpeg({quality:85}).toBuffer(),thumb=await sharp(svg).resize({width:400}).jpeg({quality:82}).toBuffer(),id=String(index+1).padStart(32,'a');
  const object=(variant:string,data:Buffer,width:number,height:number)=>{const path=`chat/${person.uid}/${id}/${variant}.jpg`,stamp=hash(Buffer.from(String(++generation)));objects.set(path,{data,generation:stamp});return{path,generation:stamp,width,height,bytes:data.length,mime:'image/jpeg',sha256:hash(data)};};
  memory.values.set(M.media+'/'+id,{id,ownerUid:person.uid,conversationId:person.uid,uploaderUid:person.uid,bookingId:null,propertyId:home.id,state:'attached',nonce:'local-phase2-synthetic-photo-'+index,createdAt:clock(),reservationUntil:clock()+900000,quotaMonth:'2026-12',isTest:true,retentionUntil:null,sweepAt:clock()+600000,full:object('full',full,1000,640),thumbnail:object('thumb',thumb,400,256)});
 }
 for(const [key,row]of memory.values)if(key.startsWith(C.bookings+'/')){
  const {intakeSnapshot:_seedSnapshot,...sourceRecord}=row;const snapshot=bookingIntakeSnapshot(sourceRecord,'account');snapshot.customer.customerNumber='TEST-KD-10001';snapshot.customer.previousBookings=2;snapshot.notes.customer='TEST: cocina y ventanas. Por favor, use la entrada lateral.';snapshot.notes.access='TEST: timbre Keller, planta 1. Estas indicaciones son ficticias.';
  memory.values.set(key,{...row,intakeSnapshot:snapshot});
 }
 const fullRecord=memory.values.get(C.bookings+'/'+unpaid.bookingId),frozenPhotos=await media.snapshotBookingPhotos({record:fullRecord,actor,propertyId:home.id});
 memory.values.set(C.bookings+'/'+unpaid.bookingId,{...fullRecord,intakeSnapshot:{...fullRecord.intakeSnapshot,photos:frozenPhotos}});
 const legacy:any={...clone(made.requested),bookingId:'phase2-test-legacy-guest',reference:'KTESTLEGACYGUEST',mode:'test',isTest:true,customer:{...made.requested.customer,name:'TEST Legacy Guest',email:'legacy@example.test',phone:'+41770000001'},selection:{...clone(made.requested.selection),propertyType:'apartment',rooms:2.5,areaM2:65,bathrooms:1},scheduling:{status:'requested',date:'2026-12-09',time:'10:00',timeZone:'Europe/Zurich'}};delete legacy.ownerUid;delete legacy.dashboard;delete legacy.intakeSnapshot;memory.values.set(C.bookings+'/'+legacy.bookingId,legacy);
 // Change current account/home after the request, proving their saved copies stay original.
 memory.values.set(C.profiles+'/'+person.uid,{...memory.values.get(C.profiles+'/'+person.uid),name:'TEST Perfil actualizado',phone:'+41779999999'});
 memory.values.set(C.properties+'/'+home.id,{...home,street:'TEST Calle actualizada',rooms:4.5,revision:2});
 const dashboard={...service,load:async(who:any,options:any={})=>{const role=who.admin?'owner':'customer';counters.dashboardReads++;const fail=failures[role];if(fail.data>0){fail.data--;requests.push({role,phase:'dashboard',atMs:Math.round(performance.now()-started),result:fail.quota?'quota503':'unavailable503'});if(fail.quota)throw Object.assign(Error('TEST quota'),{code:8});throw new DashboardError('DASHBOARD_UNAVAILABLE',503);}requests.push({role,phase:'dashboard',atMs:Math.round(performance.now()-started),result:'ok'});return service.load(who,options);}};
 const auth={verifyIdToken:async(token:string,revoked:boolean)=>{if(!revoked)throw Error('REVOKED_CHECK_REQUIRED');const role=(Object.keys(PHASE2_REVIEW_IDENTITIES)as Array<'owner'|'customer'>).find(role=>phase2ReviewToken(role)===token);if(!role)throw Object.assign(Error('TEST invalid identity'),{code:'auth/invalid-id-token'});counters.authVerifications++;if(failures[role].auth>0){failures[role].auth--;requests.push({role,phase:'auth',atMs:Math.round(performance.now()-started),result:'network503'});throw Object.assign(Error('TEST auth network'),{code:'auth/network-request-failed'});}const user=PHASE2_REVIEW_IDENTITIES[role];return{...user,email_verified:true,locale:'es'};},getUser:async(uid:string)=>{const user=Object.values(PHASE2_REVIEW_IDENTITIES).find(user=>user.uid===uid);if(!user)throw Error('TEST identity missing');return{...user,emailVerified:true,disabled:false};}};
 return{media,mediaStore,storage,runtime:{dashboard,store:bookingStore,invoices,invoiceDocuments:documents,bankPayments,invoiceCash:createBookingInvoiceCash({invoices,store,mode:'test',clock}),origin,mode:'test'},auth,
  arm(role:'owner'|'customer',scenario:string){failures[role]={data:scenario==='retry'||scenario==='quota'?3:0,auth:scenario==='auth-network'?3:0,quota:scenario==='quota'};},
  state:()=>({testOnly:true,clock:new Date(PHASE2_REVIEW_CLOCK).toISOString(),termsVersion:unpaid.termsVersion,counts:{...counters},requests:clone(requests),localMail:clone(localMail),remainingFailures:clone(failures),productionConnections:0}),
  snapshot:()=>service.load(ownerActor),
  reviewPhotos:()=>({count:frozenPhotos.length,ids:frozenPhotos.map(photo=>photo.id),objectCount:objects.size,synthetic:true}),
 };
}
