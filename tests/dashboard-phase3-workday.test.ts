import test from 'node:test';
import assert from 'node:assert/strict';
import {customerTestDatabase} from './helpers/dashboard-customer-runtime.ts';
import {createDashboardStore,DASHBOARD_COLLECTIONS as C} from '../server/dashboard-store.ts';
import {createFirestoreBookingStore,digest} from '../server/booking-store.ts';
import {createBookingService,validateAppointment} from '../server/booking.ts';
import {createDashboardService} from '../server/dashboard-service.ts';
import {createConfirmedTestBookingFixture} from '../reference/invoices-test-review/booking-fixture.ts';
import {bookingIntakeSnapshot} from '../server/booking-intake-snapshot.ts';
import {isTestBookingRecord} from '../server/booking-classification.ts';
import {adminBookingPresentation,buildAdminWorkday,zurichCalendarDay} from '../server/dashboard-workday.ts';
import {ADMIN_CUSTOMER_NOTES,buildAdminCustomerGroups} from '../server/dashboard-customers.ts';
import {bookingDTO} from '../server/dashboard-domain.ts';
import {seedStoredV2} from './helpers/legacy-booking.ts';

const now=Date.parse('2026-12-05T12:00:00Z'),clone=(value:any)=>structuredClone(value);
const owner={uid:'local-owner',email:'owner@example.test',name:'Antonio',verified:true,admin:true},a={uid:'client-a',email:'ana@example.test',name:'Ana Keller',verified:true,admin:false},b={uid:'client-b',email:'bruno@example.test',name:'Bruno Keller',verified:true,admin:false};
async function fixture(){
 const memory=customerTestDatabase(),store=createDashboardStore(memory.db),bookingStore=createFirestoreBookingStore(memory.db),sent:any[]=[];
 const core=createBookingService({store:bookingStore,origin:'https://local.example.test',mode:'live',clock:()=>now,tokenSecret:'phase3-local-memory-only-no-cloud-credentials',emailCollectionEnabled:true,sender:'sender@example.test',sendEmail:async message=>{sent.push(message);return{id:'00000000-0000-4000-8000-'+String(sent.length).padStart(12,'0')};}});
 const service=createDashboardService({store,bookingStore,bookingService:core,origin:'https://local.example.test',mode:'live',clock:()=>now,paymentReady:false,emailReady:true,emailReplies:true,allowedCheckoutOrigins:[],validateAppointment});
 const made=await createConfirmedTestBookingFixture({now:now-86400000,requestedDate:'2026-12-06',locale:'es'});
 for(const user of [a,b])memory.values.set(C.profiles+'/'+user.uid,{id:user.uid,email:user.email,name:user.name,phone:'+41770000000',locale:'es',revision:1,isTest:false});
 function record(id:string,{requested=false,start='2026-12-06T10:00:00+01:00',name=a.name,email=a.email,uid=a.uid,paid=false,archived=false}:any={}){
  const r=clone(requested?made.requested:made.record);delete r.intakeSnapshot;r.bookingId=id;r.reference='K'+id.toUpperCase();r.mode='live';r.isTest=false;r.ownerUid=uid;r.customer={...r.customer,name,email};
  const stamp=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Zurich',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(start)).split(' ');r.scheduling={status:requested?'requested':'confirmed',date:stamp[0],time:stamp[1],timeZone:'Europe/Zurich'};r.status=requested?'awaiting_confirmation':'confirmed';if(requested)delete r.confirmedAt;r.payment={...r.payment,status:paid?'paid':requested?'not_started':'awaiting_payment',amountPaidCents:paid?r.quote.totalCents:0,refundedCents:0};if(archived)r.dashboardAdmin={archived:true,archivedAt:now-1000,archivedBy:owner.uid};r.intakeSnapshot=bookingIntakeSnapshot(r,'public');memory.values.set(C.bookings+'/'+id,r);return r;
 }
 return{...memory,store,bookingStore,core,service,sent,record};
}

test('canonical TEST classification includes current and immutable original identities without rewriting financial truth',()=>{
 for(const record of [{mode:'test'},{isTest:true},{dashboard:{isTest:true}},{customer:{name:'  test customer'}},{customer:{email:' TEST@EXAMPLE.COM '}},{customer:{name:'Ana'},intakeSnapshot:{customer:{name:'TEST original'}}},{intakeSnapshot:{customer:{email:'test@example.com'}}}])assert.equal(isTestBookingRecord(record),true);
 const actual={mode:'live',customer:{name:'Ana Keller',email:'ana@example.test'},payment:{amountPaidCents:56000}};assert.equal(isTestBookingRecord(actual),false);assert.deepEqual(actual,{mode:'live',customer:{name:'Ana Keller',email:'ana@example.test'},payment:{amountPaidCents:56000}});
});

test('server workday excludes TEST, archive and expired requests, preserves original status, and sorts all batches for UI five-by-five',async()=>{
 const f=await fixture();for(let i=0;i<12;i++)f.record('request'+i,{requested:true,start:'2026-12-'+String(6+i).padStart(2,'0')+'T10:00:00+01:00'});
 f.record('expired',{requested:true,start:'2026-12-04T10:00:00+01:00'});f.record('archived',{requested:true,archived:true});f.record('testname',{requested:true,name:' TEST fixture'});f.record('testemail',{requested:true,email:'test@example.com'});f.record('todaypaid',{start:'2026-12-05T10:00:00+01:00',paid:true});f.record('tomorrowunpaid');
 f.values.set('kraken_chat_conversations/'+a.uid,{id:a.uid,ownerUid:a.uid,name:a.name,isTest:false,needsReply:true,unreadAdmin:0,updatedAt:'2026-12-05T09:00:00Z',lastText:'Please reply'});
 f.values.set('kraken_chat_conversations/'+b.uid,{id:b.uid,ownerUid:b.uid,name:b.name,isTest:false,needsReply:false,unreadAdmin:5,updatedAt:'2026-12-05T08:00:00Z',lastText:'Already answered'});
 const data=await f.service.load(owner);assert.equal(data.adminWorkday.counts.unconfirmed,12);assert.equal(data.adminWorkday.queues.unconfirmed.length,12);assert.equal(data.adminWorkday.counts.unpaid,1);assert.equal(data.adminWorkday.counts.servicesTodayTomorrow,2);assert.equal(data.adminWorkday.counts.unanswered,1);assert.equal(data.adminWorkday.queues.unanswered[0].conversationId,a.uid);
 const expired=data.bookings.find(x=>x.id==='expired');assert.equal(expired.status,'requested');assert.equal(expired.adminPresentation.dateExpired,true);assert.equal(data.adminWorkday.agendaBookingIds.includes('expired'),false);assert.equal(data.bookings.find(x=>x.id==='testname').isTest,true);assert.equal(data.adminWorkday.queues.unconfirmed.includes('archived'),false);
});

test('unavailable conversation metadata does not invent zero unanswered or prevent other work queues',async()=>{
 const f=await fixture();f.record('request',{requested:true});f.store.adminConversations=async()=>{throw Error('isolated metadata unavailable');};const data=await f.service.load(owner);assert.equal(data.adminWorkday.counts.unconfirmed,1);assert.equal(data.adminWorkday.counts.unanswered,null);assert.equal(data.adminWorkday.queues.unanswered,null);
});

test('archive/unarchive works for legacy and paid orders without changing status, money, intake or quote',async()=>{
 const f=await fixture(),r=f.record('archivepaid',{paid:true});seedStoredV2(r);f.values.set(C.bookings+'/'+r.bookingId,r);const original=clone(r);
 await assert.rejects(f.service.admin(a,r.bookingId,r.revision,'client-archive-key',{type:'archive'}),{code:'FORBIDDEN'});
 await f.service.admin(owner,r.bookingId,r.revision,'archive-once-key',{type:'archive'});const saved=await f.bookingStore.get(r.bookingId);assert.equal(saved.dashboardAdmin.archived,true);assert.equal(saved.status,original.status);assert.deepEqual(saved.payment,original.payment);assert.deepEqual(saved.quote,original.quote);assert.deepEqual(saved.intakeSnapshot,original.intakeSnapshot);
 await f.service.admin(owner,r.bookingId,r.revision,'archive-once-key',{type:'archive'});assert.equal((await f.bookingStore.get(r.bookingId)).revision,saved.revision);
 await f.service.admin(owner,r.bookingId,saved.revision,'unarchive-once-key',{type:'unarchive'});assert.equal((await f.bookingStore.get(r.bookingId)).dashboardAdmin.archived,false);assert.equal(f.sent.length,0);
});

test('fixed paid completion requires explicit confirmation and queues one thank-you without hours or financial effects',async()=>{
 const f=await fixture(),r=f.record('completepaid',{paid:true});const originalPayment=clone(r.payment),originalQuote=clone(r.quote);
 assert.equal(adminBookingPresentation(r,now).canComplete,true);
 await assert.rejects(f.service.admin(owner,r.bookingId,r.revision,'complete-unconfirmed',{type:'complete_fixed'}),{code:'COMPLETE_NOT_ALLOWED'});
 const result=await f.service.admin(owner,r.bookingId,r.revision,'complete-fixed-once',{type:'complete_fixed',servicePerformedConfirmed:true,note:'Done locally'});await f.service.after(result.effect);await f.service.after(result.effect);
 const saved=await f.bookingStore.get(r.bookingId);assert.equal(saved.status,'completed');assert.equal(saved.scheduling.status,'completed');assert.equal(saved.dashboardExecution.actualHours,undefined);assert.deepEqual(saved.payment,originalPayment);assert.deepEqual(saved.quote,originalQuote);assert.equal(f.sent.length,1);assert.equal(f.sent[0].templateId,'service_completed');assert.match(f.sent[0].text,/Gracias/);
 assert.equal((await f.service.admin(owner,r.bookingId,r.revision,'complete-fixed-once',{type:'complete_fixed',servicePerformedConfirmed:true,note:'Done locally'})).replay,true);await assert.rejects(f.service.admin(owner,r.bookingId,saved.revision,'complete-fixed-again',{type:'complete_fixed',servicePerformedConfirmed:true}),{code:'COMPLETE_NOT_ALLOWED'});
 for(const mutation of [{payment:{...r.payment,amountPaidCents:0}},{quote:{...r.quote,priceType:'estimate'}},{customer:{...r.customer,name:'TEST order'}},{dashboardAdmin:{archived:true}}])assert.equal(adminBookingPresentation({...r,...mutation},now).canComplete,false);
});

test('customer groups deduplicate normalized email while preserving actual IDs, homes and booking ownership',async()=>{
 const f=await fixture(),first=f.record('owned'),guest=f.record('guest',{uid:undefined,paid:true});delete guest.ownerUid;f.values.set(C.bookings+'/guest',guest);
 f.values.set(C.profiles+'/duplicate',{id:'duplicate',email:' ANA@EXAMPLE.TEST ',name:'Ana duplicate',phone:'',locale:'de',isTest:false});f.values.set(C.properties+'/home-a',{id:'home-a',ownerId:a.uid,archived:false});f.values.set(C.properties+'/home-dup',{id:'home-dup',ownerId:'duplicate',archived:false});f.values.set(C.properties+'/home-b',{id:'home-b',ownerId:b.uid,archived:false});
 const data=await f.service.load(owner),group=data.adminCustomers.find(c=>c.email===a.email);assert.equal(data.adminCustomers.filter(c=>c.email===a.email).length,1);assert.deepEqual(group.accountUids,[a.uid,'duplicate']);assert.deepEqual(new Set(group.bookingIds),new Set(['owned','guest']));assert.deepEqual(group.propertyIds,['home-a','home-dup']);assert.equal(group.netPaidCents,guest.payment.amountPaidCents);assert.equal(group.internalNote.revision,1);
 const clientData=await f.service.load(a);assert.equal(clientData.adminCustomers,undefined);assert.equal(clientData.adminWorkday,undefined);assert.ok(clientData.bookings.every(x=>x.adminPresentation===undefined));assert.equal((await f.bookingStore.get(first.bookingId)).ownerUid,a.uid);assert.equal((await f.bookingStore.get(guest.bookingId)).ownerUid,undefined);
});

test('private customer notes require staff, current CAS and idempotency, never enter customer DTOs',async()=>{
 const f=await fixture();f.record('note');const group=(await f.service.load(owner)).adminCustomers.find(c=>c.email===a.email);
 await assert.rejects(f.service.customerNote(a,group.id,1,'denied-note-key',{text:'secret'}),{code:'FORBIDDEN'});
 await f.service.customerNote(owner,group.id,1,'first-note-key',{text:'Private owner note'});await f.service.customerNote(owner,group.id,1,'first-note-key',{text:'Private owner note'});await assert.rejects(f.service.customerNote(owner,group.id,1,'stale-note-key',{text:'Overwrite'}),{code:'REVISION_CONFLICT'});
 const refreshed=(await f.service.load(owner)).adminCustomers.find(c=>c.id===group.id);assert.equal(refreshed.internalNote.text,'Private owner note');assert.equal(refreshed.internalNote.revision,2);assert.equal(refreshed.internalNote.updatedByName,'Antonio');assert.ok(f.values.has(ADMIN_CUSTOMER_NOTES+'/live_'+group.id));assert.equal(JSON.stringify(await f.service.load(a)).includes('Private owner note'),false);await assert.rejects(f.service.customerNote(owner,'customer_'+'f'.repeat(40),1,'unknown-group-note',{text:'No group'}),{code:'NOT_FOUND'});
});

test('customer money aggregates report invalid legacy amounts as unknown, never fake zero or disable other queues',async()=>{
 const f=await fixture(),r=f.record('bad-money');r.payment.amountPaidCents='not-a-number';f.values.set(C.bookings+'/bad-money',r);const data=await f.service.load(owner);assert.equal(data.adminCustomers.find(c=>c.email===a.email).netPaidCents,null);assert.ok(data.adminWorkday);
});

test('calendar keys use Europe/Zurich across midnight and the DST boundary independent of host timezone',()=>{
 assert.equal(zurichCalendarDay('2026-12-04T23:30:00Z'),'2026-12-05');assert.equal(zurichCalendarDay('2026-10-24T22:30:00Z'),'2026-10-25');assert.equal(new Intl.DateTimeFormat('de-CH',{dateStyle:'full',timeZone:'Europe/Zurich'}).format(new Date('2026-12-05T12:00:00Z')),'Samstag, 5. Dezember 2026');assert.equal(new Intl.DateTimeFormat('es-CH',{dateStyle:'full',timeZone:'Europe/Zurich'}).format(new Date('2026-12-05T12:00:00Z')),'sábado, 5 de diciembre de 2026');
});

test('archiving remains private staff workflow rather than customer-facing activity',async()=>{
 const f=await fixture(),r=f.record('privatearchive');await f.service.admin(owner,r.bookingId,r.revision,'private-archive-key',{type:'archive'});
 assert.ok((await f.service.load(owner)).audit.some(event=>event.action==='archive'));const personal=await f.service.load(a);assert.equal(personal.audit.some(event=>['archive','unarchive'].includes(event.action)),false);assert.equal(personal.bookings[0].adminPresentation,undefined);await assert.rejects(f.service.admin({...owner,verified:false},r.bookingId,r.revision,'unverified-admin-key',{type:'archive'}),{code:'FORBIDDEN'});
});

test('actual HTTP note boundary enforces authentication, staff, CSRF, If-Match and concurrent CAS; customer JSON contains no staff fields',async()=>{
 const {default:express}=await import('express'),{createServer}=await import('node:http'),{createDashboardHandler}=await import('../server/dashboard.ts');const f=await fixture();f.record('httprequest',{requested:true});const group=(await f.service.load(owner)).adminCustomers.find(c=>c.email===a.email)!;
 const identities:Record<string,any>={'owner-local-token-000000000000':owner,'customer-local-token-00000000':a,'other-local-token-00000000000':b,'unverified-local-token-000000':{...owner,verified:false}};
 const auth={verifyIdToken:async(token:string,revoked:boolean)=>{assert.equal(revoked,true);const person=identities[token];if(!person)throw Object.assign(Error('invalid'),{code:'auth/invalid-id-token'});return{uid:person.uid,email:person.email,name:person.name,email_verified:person.verified,admin:person.admin};},getUser:async(uid:string)=>{const person=[owner,a,b].find(row=>row.uid===uid)!;return{uid,email:person.email,emailVerified:true,disabled:false};}};
 const app=express();app.use(express.json());let origin='';app.use(createDashboardHandler({getRuntime:async()=>({dashboard:f.service,store:f.bookingStore,origin,mode:'live'}),getAuth:async()=>auth,validCapture:req=>req.get('x-local-capture')==='yes',clock:()=>now}));const server=createServer(app);await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));origin='http://127.0.0.1:'+(server.address() as any).port;
 const route='/api/kraken-dashboard/admin/customers/'+group.id+'/notes';
 async function request(path=route,{token='owner-local-token-000000000000',method='PATCH',key='http-cas-note-key',revision=1,body={text:'Private HTTP note',expectedRevision:1},capture=true,match=true}:any={}){const headers:any={'Content-Type':'application/json',Origin:origin,'Idempotency-Key':key};if(token)headers.Authorization='Bearer '+token;if(capture)headers['x-local-capture']='yes';if(match)headers['If-Match']='"'+revision+'"';const response=await fetch(origin+path,{method,headers,...(method==='GET'?{}:{body:JSON.stringify(body)})});return{status:response.status,json:await response.json()};}
 try{
  assert.equal((await request(route,{token:''})).status,401);assert.equal((await request(route,{token:'customer-local-token-00000000'})).status,403);assert.equal((await request(route,{token:'unverified-local-token-000000'})).status,403);assert.equal((await request(route,{capture:false})).status,403);assert.equal((await request(route,{match:false})).status,412);
  const results=await Promise.all([request(route,{key:'http-concurrent-a',body:{text:'Private concurrent A',expectedRevision:1}}),request(route,{key:'http-concurrent-b',body:{text:'Private concurrent B',expectedRevision:1}})]);assert.deepEqual(results.map(row=>row.status).sort(),[200,409]);
  const winner=results[0].status===200?'A':'B',again=await request(route,{key:'http-concurrent-'+winner.toLowerCase(),body:{text:'Private concurrent '+winner,expectedRevision:1}});assert.equal(again.status,200);
  const customer=await request('/api/kraken-dashboard/dashboard',{method:'GET',token:'customer-local-token-00000000'});assert.equal(customer.status,200);assert.equal(customer.json.data.adminCustomers,undefined);assert.equal(customer.json.data.adminWorkday,undefined);assert.ok(customer.json.data.bookings.every((booking:any)=>booking.adminPresentation===undefined));assert.equal(JSON.stringify(customer.json).includes('Private concurrent'),false);
  const deniedArchive=await request('/api/kraken-dashboard/admin/bookings/httprequest/actions',{token:'other-local-token-00000000000',method:'POST',body:{expectedRevision:1,action:{type:'archive',admin:true}}});assert.equal(deniedArchive.status,403);assert.equal((await f.bookingStore.get('httprequest')).dashboardAdmin,undefined);
 }finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});
