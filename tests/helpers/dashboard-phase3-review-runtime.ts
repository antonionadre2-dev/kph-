/** Explicit loopback QA: LIVE business semantics with synthetic records in memory.
 * No Firebase SDK, Supabase adapter, Payrexx or Resend transport is constructed. */
import crypto from 'node:crypto';
import sharp from 'sharp';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {customerTestDatabase} from './dashboard-customer-runtime.ts';
import {createDashboardStore,DASHBOARD_COLLECTIONS as D} from '../../server/dashboard-store.ts';
import {createFirestoreBookingStore} from '../../server/booking-store.ts';
import {createBookingService,validateAppointment} from '../../server/booking.ts';
import {createDashboardService} from '../../server/dashboard-service.ts';
import {DashboardError,canonicalHash} from '../../server/dashboard-domain.ts';
import {bookingIntakeSnapshot} from '../../server/booking-intake-snapshot.ts';
import {createConfirmedTestBookingFixture} from '../../reference/invoices-test-review/booking-fixture.ts';
import {paymentDeadlineSnapshot} from '../../src/booking/paymentDeadline.ts';
import {createChatService} from '../../server/chat-service.ts';
import {CHAT_COLLECTIONS as C,chatMessagesPath,type ChatStore} from '../../server/chat-store.ts';
import {readChatProductionServerConfig,CHAT_PRODUCTION_PROJECT,CHAT_PRODUCTION_DATABASE,CHAT_PRODUCTION_ORIGIN,CHAT_PRODUCTION_SUPABASE_URL} from '../../server/chat-production-config.ts';
import {createChatMediaService,CHAT_MEDIA_COLLECTIONS as M,type ChatMediaStorage} from '../../server/chat-media-service.ts';
import {readChatMediaConfig} from '../../server/chat-media-config.ts';

export const PHASE3_REVIEW_CLOCK=Date.parse('2026-12-05T12:00:00Z');
export const PHASE3_REVIEW_IDENTITIES={
 owner:{uid:'phase3-local-owner',email:'owner@example.test',name:'Antonio',admin:true},
 customer:{uid:'phase3-anna-main',email:'anna@example.test',name:'Anna Keller',admin:false},
 second:{uid:'phase3-anna-second',email:'ANNA@EXAMPLE.TEST',name:'Anna K.',admin:false},
 daniel:{uid:'phase3-daniel',email:'daniel@example.test',name:'Daniel Roth',admin:false},
} as const;
export type Phase3ReviewRole=keyof typeof PHASE3_REVIEW_IDENTITIES;
export const phase3ReviewToken=(role:Phase3ReviewRole)=>'phase3-'+role+'-local-memory-token-only';
const clone=<T>(value:T):T=>structuredClone(value);

export async function createPhase3ReviewRuntime(origin:string){
 if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin))throw Error('LOOPBACK_REVIEW_ONLY');
 const memory=customerTestDatabase(),store=createDashboardStore(memory.db),bookingStore=createFirestoreBookingStore(memory.db),clock=()=>PHASE3_REVIEW_CLOCK;
 const counts={dashboardReads:0,authVerifications:0,localMail:0,paymentAttemptsBlocked:0,chatReadFailures:0};
 const localMail:{to:string;subject:string;status:string}[]=[],requests:any[]=[];
 let unavailableConversations=false,failNextRead=false;
 const sendEmail=async(message:any)=>{const to=String(message.to||'');if(!/^[^\s@<>]+@example\.test$/i.test(to)&&to!=='test@example.com')throw Error('SYNTHETIC_LOCAL_RECIPIENT_REQUIRED');counts.localMail++;localMail.push({to,subject:String(message.subject||''),status:'LOCAL SINK ONLY — not delivered externally'});return{id:'phase3-local-mail-'+counts.localMail};};
 const payment={create:async()=>{counts.paymentAttemptsBlocked++;throw Error('LOCAL_PAYMENTS_DISABLED');},verify:async()=>{throw Error('LOCAL_PAYMENTS_DISABLED');},refund:async()=>{counts.paymentAttemptsBlocked++;throw Error('LOCAL_REFUNDS_DISABLED');}};
 // LIVE mail templates require HTTPS. This reserved .test origin is rendered
 // only into the local sink and is never fetched; browser/API origin stays loopback.
 const core=createBookingService({store:bookingStore,mode:'live',origin:'https://phase3-review.example.test',clock,tokenSecret:'phase3-local-memory-only-not-a-production-credential',payment,sendEmail,emailCollectionEnabled:true,paymentNotificationsEnabled:false,sender:'review@example.test'});
 const originalConversations=(store as any).adminConversations?.bind(store);
 (store as any).adminConversations=async()=>{if(unavailableConversations)throw new DashboardError('LOCAL_CHAT_UNAVAILABLE',503);return originalConversations?originalConversations():store.list(C.conversations);};
 const dashboardService=createDashboardService({store,bookingStore,bookingService:core,origin,mode:'live',paymentReady:false,emailReady:true,emailReplies:true,allowedCheckoutOrigins:[],validateAppointment,clock,invoicesEnabled:false});
 const actor=(role:Phase3ReviewRole)=>({...PHASE3_REVIEW_IDENTITIES[role],verified:true,locale:'es'});
 const seed=(collection:string,id:string,value:any)=>memory.values.set(collection+'/'+id,clone(value));
 const entries=(collection:string)=>[...memory.values].filter(([key])=>key.startsWith(collection+'/')&&!key.slice(collection.length+1).includes('/')).map(([,row])=>clone(row));
 for(const user of Object.values(PHASE3_REVIEW_IDENTITIES).filter(user=>!user.admin))seed(D.profiles,user.uid,{id:user.uid,name:user.name,email:user.email,phone:'+41770000011',locale:'es',isTest:false,revision:1,onboarding:{version:1,status:'completed',eligible:false}});
 const house={id:'phase3-home-main',ownerId:PHASE3_REVIEW_IDENTITIES.customer.uid,name:'Rheinblick',type:'apartment',street:'Beispielweg',number:'3',postalCode:'8203',city:'Schaffhausen',rooms:2.5,areaM2:65,bathrooms:1,floor:'1',elevator:true,fragranceFree:false,pets:false,notes:'Synthetic access instructions: side door.',favoriteService:'moveout',archived:false,revision:1};
 const secondHouse={...house,id:'phase3-home-second',ownerId:PHASE3_REVIEW_IDENTITIES.second.uid,name:'Altstadt',street:'Musterweg',number:'8',rooms:3.5,areaM2:80};
 const danielHouse={...house,id:'phase3-home-daniel',ownerId:PHASE3_REVIEW_IDENTITIES.daniel.uid,name:'Gartenwohnung',street:'Fiktivweg',number:'12'};
 for(const home of[house,secondHouse,danielHouse])seed(D.properties,home.id,home);
 const made=await createConfirmedTestBookingFixture({locale:'es',now:Date.parse('2026-12-02T10:00:00Z'),requestedDate:'2026-12-10'});
 function booking(id:string,role:Phase3ReviewRole,date:string,time:string,options:{confirmed?:boolean;paid?:boolean;archived?:boolean;testName?:boolean;testEmail?:boolean;rawTest?:boolean;completed?:boolean}={}){
  const person=PHASE3_REVIEW_IDENTITIES[role],home=role==='second'?secondHouse:role==='daniel'?danielHouse:house,confirmed=options.confirmed===true,start=new Date(date+'T'+time+':00+01:00').toISOString();
  const original=clone(confirmed?made.record:made.requested),price={totalCents:original.quote.totalCents,currency:'CHF',pricingVersion:original.quote.pricingVersion};
  const record:any={...original,bookingId:id,reference:'K2026'+canonicalHash({id}).slice(0,8).toUpperCase().replace(/[01IO]/g,'A'),mode:options.rawTest?'test':'live',isTest:options.rawTest===true,ownerUid:person.uid,customer:{name:options.testName?'TEST Sample':person.name,email:options.testEmail?'test@example.com':person.email,phone:'+41770000011',address:home.street+' '+home.number,postalCode:home.postalCode,city:home.city},scheduling:{status:options.completed?'completed':confirmed?'confirmed':'requested',date,time,timeZone:'Europe/Zurich'},dashboard:{version:1,locale:'es',service:'moveout',propertySnapshot:clone(home),scopeSnapshot:{extras:['oven'],notes:'Synthetic request note for '+person.name,selection:clone(original.selection)},price,confirmedPrice:confirmed?price:null,requestedStart:start,requiresCustomerAcceptance:false,isTest:options.rawTest===true}};
  if(confirmed){record.confirmedAt=Date.parse('2026-12-02T10:00:00Z');record.payment={...record.payment,...paymentDeadlineSnapshot(record.confirmedAt,Date.parse(start),record.termsVersion),checkoutAvailableUntil:start};}
  if(options.paid)record.payment={...record.payment,status:'paid',amountPaidCents:record.quote.totalCents,totalDueCents:record.quote.totalCents,amountDueNowCents:0,outstandingCents:0,refundedCents:0};
  if(options.completed){record.status='completed';record.dashboardExecution={completedAt:PHASE3_REVIEW_CLOCK-86400000};}
  if(options.archived)record.dashboardAdmin={archived:true,archivedAt:PHASE3_REVIEW_CLOCK-86400000,archivedBy:PHASE3_REVIEW_IDENTITIES.owner.uid};
  delete record.intakeSnapshot;record.intakeSnapshot=bookingIntakeSnapshot(record,'account');record.intakeSnapshot.customer.customerNumber=role==='daniel'?'KD-10002':'KD-10001';record.intakeSnapshot.customer.previousBookings=1;seed(D.bookings,id,record);return record;
 }
 for(let n=1;n<=9;n++)booking('phase3-request-future-'+n,n>6?'daniel':n%2===0?'second':'customer','2026-12-'+String(6+n).padStart(2,'0'),'10:00');
 booking('phase3-request-expired-1','customer','2026-12-04','10:00');booking('phase3-request-expired-2','daniel','2026-12-03','10:00');
 const paidToday=booking('phase3-paid-today','customer','2026-12-05','10:00',{confirmed:true,paid:true});
 booking('phase3-paid-tomorrow','daniel','2026-12-06','10:00',{confirmed:true,paid:true});
 booking('phase3-unpaid-future-1','customer','2026-12-07','11:00',{confirmed:true});booking('phase3-unpaid-future-2','daniel','2026-12-08','10:00',{confirmed:true});
 booking('phase3-archived','customer','2026-12-09','10:00',{confirmed:true,paid:true,archived:true});
 booking('phase3-test-prefix','customer','2026-12-07','10:00',{testName:true});booking('phase3-test-email','daniel','2026-12-07','10:00',{testEmail:true});booking('phase3-test-raw','customer','2026-12-07','10:00',{rawTest:true});
 const groupOnly={...PHASE3_REVIEW_IDENTITIES.daniel,uid:'phase3-single-booking-customer',email:'single@example.test',name:'Clara Meier'};seed(D.profiles,groupOnly.uid,{id:groupOnly.uid,name:groupOnly.name,email:groupOnly.email,phone:'',locale:'de',isTest:false,revision:1});
 const one=booking('phase3-single-booking','daniel','2026-12-18','10:00');one.ownerUid=groupOnly.uid;one.customer={...one.customer,name:groupOnly.name,email:groupOnly.email};delete one.intakeSnapshot;one.intakeSnapshot=bookingIntakeSnapshot(one,'account');one.intakeSnapshot.customer.customerNumber='KD-10003';seed(D.bookings,one.bookingId,one);
 seed(D.mail,'phase3-incidence-live',{id:'phase3-incident-live',bookingId:'phase3-unpaid-future-1',kind:'request',status:'sent',createdAt:clock()-10000,delivery:{state:'bounced',at:clock()-5000}});
 seed(D.mail,'phase3-incidence-test',{id:'phase3-incident-test',bookingId:'phase3-test-prefix',kind:'request',status:'sent',createdAt:clock()-10000,delivery:{state:'bounced',at:clock()-5000}});

 // The pure capability factories use fabricated local signing strings. Their
 // production IDs are public constants; no connected runtime/provider is used.
 const config=readChatProductionServerConfig({KRAKEN_CHAT_PRODUCTION_ENABLED:'true',VERCEL_ENV:'production',BOOKING_FIREBASE_PROJECT_ID:CHAT_PRODUCTION_PROJECT,BOOKING_FIREBASE_DATABASE_ID:CHAT_PRODUCTION_DATABASE,APP_URL:CHAT_PRODUCTION_ORIGIN,BOOKING_ENABLED:'true',PAYREXX_MODE:'live',BOOKING_TOKEN_SECRET:'fabricated-local-memory-secret-'.repeat(2)})!;
 const chatStore:ChatStore={get:store.get,conversations:async()=>entries(C.conversations).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)),messages:async(uid,before)=>entries(chatMessagesPath(uid)).filter(m=>before===undefined||m.sequence<before).sort((a,b)=>b.sequence-a.sequence).slice(0,31),legacyMessages:async()=>[],propertyMedia:async id=>entries(M.media).filter(row=>row.propertyId===id),mediaCandidates:async(now,limit)=>entries(M.media).filter(row=>row.sweepAt<=now).slice(0,limit),transact:async(actor,operation,key,payload,work)=>store.transact(actor,operation,key,payload,async tx=>({data:await work(tx)}))};
 const realChat=createChatService({store:chatStore,mode:'live',productionConfig:config,clock,resolveCustomer:async uid=>{const role=(Object.keys(PHASE3_REVIEW_IDENTITIES)as Phase3ReviewRole[]).find(role=>PHASE3_REVIEW_IDENTITIES[role].uid===uid);if(!role||role==='owner')throw new DashboardError('NOT_FOUND',404);return actor(role);}});
 for(const role of['customer','daniel']as const){const person=PHASE3_REVIEW_IDENTITIES[role];seed(C.conversations,person.uid,{id:person.uid,ownerUid:person.uid,name:person.name,locale:'es',lastText:role==='customer'?'¿Pueden confirmar la hora de llegada?':'Gracias por confirmar el servicio.',updatedAt:new Date(clock()-300000).toISOString(),lastSequence:1,customerReadSequence:1,adminReadSequence:0,unreadCustomer:0,unreadAdmin:1,needsReply:role==='customer',lastAuthor:'customer',isTest:false,historyImported:true,emailNotifications:false,customerMessageCount:1,adminMessageCount:0,customerReadAdminCount:0,adminReadCustomerCount:0});seed(C.private,person.uid,{ownerUid:person.uid,email:person.email,name:person.name,isTest:false});seed(chatMessagesPath(person.uid),'m_000000000001',{id:'m_000000000001',conversationId:person.uid,ownerUid:person.uid,author:'customer',text:role==='customer'?'¿Pueden confirmar la hora de llegada?':'Gracias por confirmar el servicio.',bookingId:role==='customer'?paidToday.bookingId:'phase3-paid-tomorrow',createdAt:new Date(clock()-300000).toISOString(),sequence:1,channel:'Web',locale:'es',isTest:false,customerMessageCount:1,adminMessageCount:0});}
 const chat={...realChat,markRead:async(...args:Parameters<typeof realChat.markRead>)=>{if(failNextRead){failNextRead=false;counts.chatReadFailures++;throw new DashboardError('LOCAL_READ_FAILURE',503);}return realChat.markRead(...args);}};
 const objects=new Map<string,{data:Buffer;generation:string}>();let generation=0;
 const hash=(data:Buffer)=>crypto.createHash('sha256').update(data).digest('hex');
 const storage:ChatMediaStorage={stat:async(path,expected)=>{const row=objects.get(path);return row&&(!expected||row.generation===expected)?{bytes:row.data.length,mime:'image/jpeg',sha256:hash(row.data),generation:row.generation}:null;},read:async(path,expected)=>{const row=objects.get(path);if(!row||row.generation!==expected)throw Error('LOCAL_OBJECT_MISSING');return Buffer.from(row.data);},remove:async(path,expected)=>{const row=objects.get(path);if(row&&(!expected||row.generation===expected))objects.delete(path);},copy:async(source,path,expected)=>{const old=objects.get(path);if(old)return{generation:old.generation};const row=objects.get(source);if(!row||row.generation!==expected)throw Error('LOCAL_OBJECT_MISSING');const copy={data:Buffer.from(row.data),generation:hash(Buffer.from(String(++generation)))};objects.set(path,copy);return{generation:copy.generation};}};
 const mediaConfig=readChatMediaConfig({VERCEL_ENV:'production',KRAKEN_CHAT_MEDIA_ENABLED:'true',KRAKEN_CHAT_MEDIA_PROVIDER:'supabase',KRAKEN_CHAT_MEDIA_BUCKET:'kraken-chat-private-production',KRAKEN_CHAT_MEDIA_SECRET:'phase3-local-signature-only_'.repeat(2),KRAKEN_CHAT_MEDIA_SUPABASE_URL:CHAT_PRODUCTION_SUPABASE_URL,KRAKEN_CHAT_MEDIA_SUPABASE_SECRET:'sb_secret_'+'fabricated_local_only_'.repeat(2)},config)!;
 const media=createChatMediaService({store:chatStore,storage,config:mediaConfig,clock});
 const diagram=await readFile(fileURLToPath(new URL('../fixtures/phase2-private-photo.svg',import.meta.url)));
 for(const [index,home]of[house,secondHouse,danielHouse].entries()){
  const full=await sharp(diagram).jpeg({quality:85}).toBuffer(),thumb=await sharp(diagram).resize({width:400}).jpeg({quality:82}).toBuffer(),id=String(index+1).padStart(32,'b');
  const object=(variant:string,data:Buffer,width:number,height:number)=>{const path=`chat/${home.ownerId}/${id}/${variant}.jpg`,stamp=hash(Buffer.from(String(++generation)));objects.set(path,{data,generation:stamp});return{path,generation:stamp,width,height,bytes:data.length,mime:'image/jpeg',sha256:hash(data)};};seed(M.media,id,{id,ownerUid:home.ownerId,conversationId:home.ownerId,uploaderUid:home.ownerId,bookingId:null,propertyId:home.id,state:'attached',nonce:'phase3-local-synthetic-photo-'+index,createdAt:clock(),reservationUntil:clock()+900000,quotaMonth:'2026-12',isTest:false,retentionUntil:null,sweepAt:clock()+600000,full:object('full',full,1000,640),thumbnail:object('thumb',thumb,400,256)});
 }
 const frozen=await media.snapshotBookingPhotos({record:paidToday,actor:actor('customer'),propertyId:house.id});seed(D.bookings,paidToday.bookingId,{...paidToday,intakeSnapshot:{...paidToday.intakeSnapshot,photos:frozen}});
 const dashboard={...dashboardService,load:async(who:any,options:any={})=>{counts.dashboardReads++;return dashboardService.load(who,options);}};
 const auth={verifyIdToken:async(token:string,revoked:boolean)=>{if(!revoked)throw Error('REVOKED_CHECK_REQUIRED');const role=(Object.keys(PHASE3_REVIEW_IDENTITIES)as Phase3ReviewRole[]).find(role=>phase3ReviewToken(role)===token);if(!role)throw Object.assign(Error('LOCAL_INVALID_IDENTITY'),{code:'auth/invalid-id-token'});counts.authVerifications++;return{...PHASE3_REVIEW_IDENTITIES[role],email_verified:true,locale:'es'};},getUser:async(uid:string)=>{const user=Object.values(PHASE3_REVIEW_IDENTITIES).find(user=>user.uid===uid);if(!user)throw Object.assign(Error('LOCAL_USER_MISSING'),{code:'auth/user-not-found'});return{...user,emailVerified:true,disabled:false};}};
 return{store,bookingStore,core,media,chat,config,auth,actor,runtime:{dashboard,store:bookingStore,origin,mode:'live'},
  arm(_role:'owner'|'customer',scenario:string){unavailableConversations=scenario==='chat-unavailable';failNextRead=scenario==='read-fail';},
  state:()=>({testOnly:true,allDataSynthetic:true,businessSemantics:'live-memory-only',clock:new Date(clock()).toISOString(),counts:{...counts},localMail:clone(localMail),requests:clone(requests),externalProviders:0,photos:objects.size,records:entries(D.bookings).map(row=>({id:row.bookingId,name:row.customer.name,email:row.customer.email,mode:row.mode,archived:row.dashboardAdmin?.archived===true})),chat:entries(C.conversations).map(row=>({id:row.id,needsReply:row.needsReply,unreadAdmin:row.unreadAdmin})),unavailableConversations,failNextRead}),
  snapshot:()=>dashboard.load(actor('owner')),
 };
}
