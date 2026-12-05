import test from 'node:test';
import assert from 'node:assert/strict';
import {customerTestDatabase,createCustomerDashboardTestRuntime,CUSTOMER_TEST_CLOCK as NOW} from './helpers/dashboard-customer-runtime.ts';
import {createDashboardStore,DASHBOARD_COLLECTIONS as C} from '../server/dashboard-store.ts';
import {createDashboardAccountService,ACCOUNT_SETTINGS,ACCOUNT_DELETIONS,CHAT_CONVERSATIONS} from '../server/dashboard-account.ts';
import {createAccountDeletionService,createFirestoreAccountDeletionState,firebaseSelfDelete,accountDeletionFirebaseKey} from '../server/dashboard-account-deletion.ts';
import {customerCancellationQuote} from '../server/dashboard-customer-actions.ts';
import {intakeIdentityId,INTAKE_CUSTOMER_COLLECTION} from '../server/booking-intake-snapshot.ts';
import {createConnectedDashboardGateway} from '../src/dashboard/connected.ts';
import {createBookingService,validateAppointment} from '../server/booking.ts';
import {createDashboardService} from '../server/dashboard-service.ts';
import {createDashboardHandler} from '../server/dashboard.ts';
import express from 'express';
import {createServer} from 'node:http';
const actor={uid:'account-one',email:'person@example.test',name:'Ana',verified:true,admin:false};
const session={token:'ephemeral-not-persisted',authTime:NOW/1000};
function deletionFixture({authResult='deleted',photoFailures=0,clock=()=>NOW}:any={}){
 let deletion:any;const f=customerTestDatabase(),store=createDashboardStore(f.db),account=createDashboardAccountService({store,mode:'test',clock,resolveDeletion:uid=>deletion.resolveStatus(uid)});let authExists=true,deletedCalls=0,purges=0,photos=0;
 const state={purgeChat:async()=>({remaining:false}),get:async(uid:string)=>f.values.get(ACCOUNT_DELETIONS+'/'+uid)||null,mutate:async(uid:string,fn:any)=>{const next=fn(f.values.get(ACCOUNT_DELETIONS+'/'+uid));f.values.set(ACCOUNT_DELETIONS+'/'+uid,structuredClone(next));return next;},due:async()=>[...f.values.entries()].filter(([k,v])=>k.startsWith(ACCOUNT_DELETIONS+'/')&&['auth_pending','auth_unknown','auth_deleted','cleanup_pending'].includes(v.status)).map(([,v])=>v),purge:async()=>{purges++;f.values.delete(C.profiles+'/'+actor.uid);return{remaining:false};}};
 const getUser=async(uid:string)=>{if(!authExists)throw Object.assign(Error('missing'),{code:'auth/user-not-found'});return{uid,email:actor.email,emailVerified:true,disabled:false};};
 deletion=createAccountDeletionService({store,state,mode:'test',clock,getUser,deleteIdentity:async token=>{assert.equal(token,session.token);deletedCalls++;const outcome=typeof authResult==='function'?authResult():authResult;if(outcome==='deleted')authExists=false;return outcome;},removePhotos:async()=>{photos++;if(photos<=photoFailures)throw Error('local failure');return{remaining:0};}});
 f.values.set(C.profiles+'/'+actor.uid,{id:actor.uid,name:actor.name,email:actor.email});
 return{...f,store,account,state,deletion,counters:()=>({deletedCalls,purges,photos}),setAuthExists(v:boolean){authExists=v;}};
}

test('server cancellation calculation preserves exact 48/12 hour boundaries and original monetary basis',async()=>{
 const f=await createCustomerDashboardTestRuntime();const record=structuredClone(f.records.future);record.payment.amountPaidCents=record.payment.totalDueCents;record.payment.status='test_paid';const start=Date.parse('2026-12-17T09:00:00Z');
 for(const [hours,percent] of [[48,100],[47.999,50],[12,50],[11.999,0]]){const q=customerCancellationQuote(record,start-hours*3600000);assert.equal(q.eligible,true);assert.equal(q.refundPercent,percent);assert.equal(q.refundCents+q.retainedCents,q.paidCents);}
 const q=customerCancellationQuote(record,NOW),later=customerCancellationQuote(record,NOW+1000);assert.equal(q.quoteId,later.quoteId);record.payment.amountPaidCents='unknown';assert.equal(customerCancellationQuote(record,NOW).eligible,false);
});

test('own verified customer cancellation is CAS/idempotent and never calls refund or changes the accepted price',async()=>{
 const f=await createCustomerDashboardTestRuntime();const original=structuredClone(f.records.future);original.payment.amountPaidCents=original.payment.totalDueCents;original.payment.status='test_paid';f.values.set(C.bookings+'/'+original.bookingId,original);
 const q=await f.dashboard.cancellationQuote(f.actor,original.bookingId);
 await assert.rejects(f.dashboard.cancelBooking({...f.actor,uid:'other'},original.bookingId,original.revision,'cross-user-key',{confirmed:true,quoteId:q.quoteId}),{code:'NOT_FOUND'});
 await assert.rejects(f.dashboard.cancelBooking(f.actor,original.bookingId,original.revision,'wrong-quote-key',{confirmed:true,quoteId:'forged'}),{code:'CANCELLATION_QUOTE_CHANGED'});
 const result=await f.dashboard.cancelBooking(f.actor,original.bookingId,original.revision,'cancel-once-key',{confirmed:true,quoteId:q.quoteId,reason:'Changed plans'});await f.dashboard.after(result.effect);
 const saved=await f.bookingStore.get(original.bookingId);assert.equal(saved.status,'cancelled');assert.deepEqual(saved.payment,original.payment);assert.deepEqual(saved.quote,original.quote);assert.equal(saved.dashboard.customerCancellation.quote.refundCents,q.refundCents);assert.equal(f.providers.refund,0);
 assert.equal((await f.dashboard.cancelBooking(f.actor,original.bookingId,original.revision,'cancel-once-key',{confirmed:true,quoteId:q.quoteId,reason:'Changed plans'})).replay,true);
});

test('requesting another date preserves current appointment, payment and original intake',async()=>{
 const f=await createCustomerDashboardTestRuntime(),record=structuredClone(f.records.future);const result=await f.dashboard.requestDateChange(f.actor,record.bookingId,record.revision,'new-date-once-key',{requestedStart:'2026-12-18T09:00:00Z',note:'Please check availability'});await f.dashboard.after(result.effect);const saved=await f.bookingStore.get(record.bookingId);
 assert.deepEqual(saved.scheduling,record.scheduling);assert.deepEqual(saved.payment,record.payment);assert.deepEqual(saved.intakeSnapshot,record.intakeSnapshot);assert.equal(saved.dashboard.customerDateRequest.requestedStart,'2026-12-18T09:00:00.000Z');assert.equal(saved.status,record.status);
});

test('account number initializes once without counting a request; effective mail preference uses conversation plus CAS',async()=>{
 const f=deletionFixture();const settings=await f.account.read(actor);assert.match(settings.customerNumber!,/^TEST-KD-/);assert.equal((await f.account.read(actor)).customerNumber,settings.customerNumber);const identity=f.values.get(INTAKE_CUSTOMER_COLLECTION+'/'+intakeIdentityId('test',actor.email));assert.equal(identity.requestCount,0);
 f.values.set(CHAT_CONVERSATIONS+'/'+actor.uid,{id:actor.uid,ownerUid:actor.uid,isTest:true,emailNotifications:true,lastText:'Keep content'});
 await f.account.preferences(actor,1,'preferences-key-one',false);assert.equal((await f.account.read(actor)).emailNotifications,false);assert.equal(f.values.get(CHAT_CONVERSATIONS+'/'+actor.uid).lastText,'Keep content');
 await assert.rejects(f.account.preferences(actor,1,'stale-preference-key',true),{code:'REVISION_CONFLICT'});assert.equal((await f.account.read({...actor,admin:true})).deletion.reason,'STAFF_ACCOUNT');
});

test('deletion requires explicit recent own authentication and protects staff',async()=>{
 const f=deletionFixture();await assert.rejects(f.deletion.remove({...actor,admin:true},1,'staff-delete-key',true,session),{code:'STAFF_ACCOUNT'});await assert.rejects(f.deletion.remove(actor,1,'not-confirmed-key',false,session),{code:'CONFIRMATION_REQUIRED'});
 assert.equal((await f.deletion.remove(actor,1,'too-old-auth-key',true,{...session,authTime:NOW/1000-301})).status,'verification_required');assert.equal(f.counters().deletedCalls,0);assert.equal(f.values.has(ACCOUNT_DELETIONS+'/'+actor.uid),false);
});

test('Auth rejection never purges; uncertain deletion is resolved by read-only lookup, never a background delete',async()=>{
 const rejected=deletionFixture({authResult:'rejected'});await assert.rejects(rejected.deletion.remove(actor,1,'rejected-delete-key',true,session),{code:'ACCOUNT_DELETE_AUTH_FAILED_AFTER_CHAT_PURGE'});assert.equal(rejected.counters().purges,0);assert.ok(rejected.values.has(C.profiles+'/'+actor.uid));
 const uncertain=deletionFixture({authResult:'unknown'});assert.equal((await uncertain.deletion.remove(actor,1,'unknown-delete-key',true,session)).status,'verification_pending');await uncertain.deletion.maintenance();assert.equal(uncertain.counters().deletedCalls,1);assert.equal(uncertain.counters().purges,0);uncertain.setAuthExists(false);await uncertain.deletion.maintenance();assert.equal((await uncertain.state.get(actor.uid)).status,'deleted');assert.equal(uncertain.counters().deletedCalls,1);
});

test('photo failure leaves durable cleanup with stale-session write denial; retry retains financial and independent booking data',async()=>{
 const f=deletionFixture({photoFailures:1});f.values.set(C.bookings+'/retained',{ownerUid:actor.uid,payment:{amountPaidCents:100},intakeSnapshot:{photos:[{id:'retained-booking-copy'}]}});
 assert.equal((await f.deletion.remove(actor,1,'delete-cleanup-key',true,session)).status,'cleanup_pending');await assert.rejects(f.store.transact(actor.uid,'profile:update','old-session-write',{},async()=>({data:null})),{code:'ACCOUNT_UNAVAILABLE'});
 await f.deletion.maintenance();assert.equal((await f.state.get(actor.uid)).status,'deleted');assert.equal(f.values.get(C.bookings+'/retained').payment.amountPaidCents,100);assert.ok(f.values.get(C.bookings+'/retained').intakeSnapshot.photos.length);assert.equal(f.counters().deletedCalls,1);assert.equal(JSON.stringify([...f.values.values()]).includes(session.token),false);
});

test('self-delete REST adapter confines token to official request and rejects provider uncertainty safely',async()=>{
 const requests:any[]=[];const adapter=firebaseSelfDelete('public-test-key',async(url:any,options:any)=>{requests.push({url,options});return new Response('{}',{status:200});});assert.equal(await adapter(session.token),'deleted');assert.equal(new URL(requests[0].url).hostname,'identitytoolkit.googleapis.com');assert.equal(JSON.parse(requests[0].options.body).idToken,session.token);
 assert.equal(await firebaseSelfDelete('public-test-key',async()=>new Response(JSON.stringify({error:{message:'CREDENTIAL_TOO_OLD_LOGIN_AGAIN'}}),{status:400}))(session.token),'verification_required');assert.equal(await firebaseSelfDelete('public-test-key',async()=>{throw Error('timeout');})(session.token),'unknown');
});

test('connected deletion permits only confirmed same-user sign-out race, never account switch',async()=>{
 let identity:any={uid:actor.uid,getIdToken:async()=>session.token};let switchTo:any=null;
 const fetcher:any=async(url:any)=>{if(String(url).endsWith('/api/booking/config'))return new Response('{}');identity=switchTo;return new Response(JSON.stringify({data:{uid:actor.uid,status:'deleted'}}));};
 const gateway=createConnectedDashboardGateway({uid:actor.uid,currentIdentity:()=>identity,signOut:async()=>{},origin:'https://local.example.test',fetcher});assert.equal((await gateway.deleteAccount!(1,true,'delete-race-key-one')).status,'deleted');
 identity={uid:actor.uid,getIdToken:async()=>session.token};switchTo={uid:'different-user'};await assert.rejects(gateway.deleteAccount!(1,true,'delete-race-key-two'),{code:'SESSION_CHANGED'});
});

test('actual customer HTTP routes expose server quote and enforce fresh CAS/foreign-UID denial',async()=>{
 const f=await createCustomerDashboardTestRuntime(),app=express();app.use(express.json());app.use(createDashboardHandler({getRuntime:async()=>f.runtime,getAuth:async()=>f.auth,validCapture:()=>true,clock:()=>NOW}));const server=createServer(app);await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));const address=server.address() as any,origin='http://127.0.0.1:'+address.port;
 try{const quote=await fetch(origin+'/api/kraken-dashboard/bookings/test-future-one/cancellation-quote',{headers:{Authorization:'Bearer '+f.token}});assert.equal(quote.status,200);const body:any=await quote.json();assert.equal(body.data.bookingId,'test-future-one');const fail=await fetch(origin+'/api/kraken-dashboard/bookings/test-future-one/date-requests',{method:'POST',headers:{Authorization:'Bearer '+f.token,Origin:f.runtime.origin,'Content-Type':'application/json','Idempotency-Key':'date-http-missing-cas'},body:JSON.stringify({expectedRevision:f.records.future.revision,requestedStart:'2026-12-18T09:00:00Z'})});assert.equal(fail.status,412);}finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});

test('chat deletion preparation requires explicit continuation and erases every child before a single Auth request',async()=>{
 const f=deletionFixture();let remaining=true,chatPurges=0;f.state.purgeChat=async()=>{chatPurges++;return{remaining:remaining&&(remaining=false,true)};};
 const first=await f.deletion.remove(actor,1,'prepare-multiple-batches',true,session);assert.equal(first.status,'preparing');assert.equal(f.counters().deletedCalls,0);assert.equal((await f.account.read(actor)).deletion.stage,'preparing');
 await assert.rejects(f.account.preferences(actor,1,'preference-while-preparing',false),{code:'ACCOUNT_UNAVAILABLE'});
 await f.deletion.maintenance();assert.equal(f.counters().deletedCalls,0);
 const final=await f.deletion.remove(actor,1,'prepare-multiple-batches',true,session);assert.equal(final.status,'deleted');assert.equal(f.counters().deletedCalls,1);assert.ok(chatPurges>=2);
});

test('Firestore deletion adapter paginates subcollection children and preserves other customers and legal contracts',async()=>{
 const rows=new Map<string,any>();const uid=actor.uid;for(let n=0;n<205;n++)rows.set(`kraken_chat_conversations/${uid}/messages/m${String(n).padStart(3,'0')}`,{text:'private'});rows.set(`kraken_chat_conversations/${uid}`,{name:actor.name});rows.set('kraken_chat_conversations/other/messages/keep',{text:'Other person'});rows.set('kraken_bookings/legal',{ownerUid:uid,payment:{amountPaidCents:25000}});rows.set('kraken_dashboard_properties/home',{ownerId:uid});rows.set('kraken_dashboard_properties/other-home',{ownerId:'other'});rows.set('kraken_dashboard_profiles/'+uid,{name:actor.name});
 const ref=(path:string):any=>({path,id:path.split('/').at(-1),collection:(name:string)=>query(path+'/'+name),delete:async()=>{rows.delete(path);}});
 const query=(path:string,filters:any[]=[],bound=1000):any=>({doc:(id:string)=>ref(path+'/'+id),where:(field:string,op:string,value:any)=>query(path,[...filters,[field,op,value]],bound),limit:(value:number)=>query(path,filters,value),get:async()=>({docs:[...rows.entries()].filter(([key,value])=>key.startsWith(path+'/')&&key.slice(path.length+1).indexOf('/')<0&&filters.every(([field,op,wanted])=>op==='in'?wanted.includes(value[field]):value[field]===wanted)).slice(0,bound).map(([key,value])=>({id:ref(key).id,ref:ref(key),data:()=>value}))})});
 const db:any={collection:query,batch:()=>{const operations:any[]=[];return{delete:(r:any)=>operations.push(()=>rows.delete(r.path)),commit:async()=>operations.forEach(operation=>operation())};}};
 const state=createFirestoreAccountDeletionState(db);assert.equal((await state.purgeChat(uid)).remaining,true);assert.equal([...rows.keys()].filter(k=>k.startsWith(`kraken_chat_conversations/${uid}/messages/`)).length,105);assert.equal((await state.purgeChat(uid)).remaining,true);assert.equal((await state.purgeChat(uid)).remaining,false);assert.equal([...rows.keys()].some(k=>k.startsWith(`kraken_chat_conversations/${uid}`)),false);assert.ok(rows.has('kraken_chat_conversations/other/messages/keep'));
 assert.equal((await state.purge(uid)).remaining,false);assert.ok(rows.has('kraken_bookings/legal'));assert.ok(rows.has('kraken_dashboard_properties/other-home'));assert.equal(rows.has('kraken_dashboard_properties/home'),false);assert.equal(rows.has('kraken_dashboard_profiles/'+uid),false);
});

test('date/cancellation owner notices are durable, scoped to allowlisted owner, and dispatched only once',async()=>{
 const f=await createCustomerDashboardTestRuntime(),sent:any[]=[];
 const core=createBookingService({store:f.bookingStore,origin:f.runtime.origin,mode:'test',clock:()=>NOW,tokenSecret:'phase4-local-memory-only-not-a-provider-key',emailCollectionEnabled:true,sender:'sender@example.test',urgentPaymentOwner:{recipient:'owner@example.test',allowedRecipients:['owner@example.test'],locale:'es'},sendEmail:async message=>{sent.push(message);return{id:'00000000-0000-4000-8000-'+String(sent.length).padStart(12,'0')};}});
 const dashboard=createDashboardService({store:f.store,bookingService:core,bookingStore:f.bookingStore,origin:f.runtime.origin,mode:'test',clock:()=>NOW,paymentReady:false,emailReady:true,emailReplies:true,allowedCheckoutOrigins:[],validateAppointment});
 const record=f.records.future;const changed=await dashboard.requestDateChange(f.actor,record.bookingId,record.revision,'owner-date-once-key',{requestedStart:'2026-12-18T09:00:00Z',note:'New date requested'});
 assert.equal(sent.length,0);await dashboard.after(changed.effect);await dashboard.after(changed.effect);assert.equal(sent.length,1);assert.equal(sent[0].to,'owner@example.test');assert.match(sent[0].text,/la actual sigue vigente/);
 const q=await dashboard.cancellationQuote(f.actor,record.bookingId);const cancelled=await dashboard.cancelBooking(f.actor,record.bookingId,q.revision,'owner-cancel-once-key',{quoteId:q.quoteId,confirmed:true});await dashboard.after(cancelled.effect);await dashboard.after(cancelled.effect);
 assert.equal(sent.filter(message=>message.to==='owner@example.test').length,2);assert.match(sent.find(message=>message.subject.includes('Encargo cancelado')).text,/pendiente de revisión/);assert.equal(f.providers.refund,0);
});

test('account HTTP boundary scopes settings and requires CAS, CSRF, explicit confirmation and recent reauthentication',async()=>{
 const f=await createCustomerDashboardTestRuntime();let authDeletes=0;
 const state={get:async(uid:string)=>f.values.get(ACCOUNT_DELETIONS+'/'+uid)||null,mutate:async(uid:string,work:any)=>{const row=work(f.values.get(ACCOUNT_DELETIONS+'/'+uid));f.values.set(ACCOUNT_DELETIONS+'/'+uid,row);return row;},purgeChat:async()=>({remaining:false}),purge:async()=>({remaining:false}),due:async()=>[]};
 const account=createDashboardAccountService({store:f.store,mode:'test',clock:()=>NOW});const accountDeletion=createAccountDeletionService({store:f.store,state,mode:'test',clock:()=>NOW,getUser:f.auth.getUser,deleteIdentity:async()=>{authDeletes++;return'deleted';},removePhotos:async()=>({remaining:0})});
 const app=express();app.use(express.json());app.use(createDashboardHandler({getRuntime:async()=>({...f.runtime,account,accountDeletion,accountDeletionState:state}),getAuth:async()=>f.auth,validCapture:()=>true,clock:()=>NOW}));const server=createServer(app);await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+(server.address() as any).port;
 const headers:any={Authorization:'Bearer '+f.token,Origin:f.runtime.origin,'Content-Type':'application/json','Idempotency-Key':'account-http-write-key','If-Match':'"1"'};
 try{
  const settings=await fetch(origin+'/api/kraken-dashboard/account',{headers:{Authorization:headers.Authorization}});assert.equal(settings.status,200);assert.match((await settings.json()).data.customerNumber,/^TEST-KD-/);
  const missingCsrf=await fetch(origin+'/api/kraken-dashboard/account/preferences',{method:'PATCH',headers:{...headers,Origin:'https://other.example.test'},body:JSON.stringify({expectedRevision:1,emailNotifications:false})});assert.equal(missingCsrf.status,403);
  const changed=await fetch(origin+'/api/kraken-dashboard/account/preferences',{method:'PATCH',headers,body:JSON.stringify({expectedRevision:1,emailNotifications:false})});assert.equal(changed.status,200);
  const forged=await fetch(origin+'/api/kraken-dashboard/account/delete',{method:'POST',headers:{...headers,'Idempotency-Key':'forged-owner-deletion','If-Match':'"2"'},body:JSON.stringify({expectedRevision:2,confirmed:true,uid:'somebody-else'})});assert.equal(forged.status,400);
  const recent=await fetch(origin+'/api/kraken-dashboard/account/delete',{method:'POST',headers:{...headers,'Idempotency-Key':'old-auth-deletion','If-Match':'"2"'},body:JSON.stringify({expectedRevision:2,confirmed:true})});assert.equal(recent.status,200);assert.equal((await recent.json()).data.status,'verification_required');assert.equal(authDeletes,0);
  f.values.set(ACCOUNT_DELETIONS+'/'+f.actor.uid,{id:f.actor.uid,ownerUid:f.actor.uid,mode:'test',status:'chat_pending',expectedRevision:2});
  const pendingSettings=await fetch(origin+'/api/kraken-dashboard/account',{headers:{Authorization:headers.Authorization}});assert.equal(pendingSettings.status,200);assert.equal((await pendingSettings.json()).data.deletion.stage,'preparing');
  const pendingDashboard=await fetch(origin+'/api/kraken-dashboard/dashboard',{headers:{Authorization:headers.Authorization}});assert.equal(pendingDashboard.status,200);
 }finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});

test('fresh explicit retry can continue the same intent after a definite Auth rejection, but not after uncertainty',async()=>{
 const f=deletionFixture({authResult:'verification_required'});assert.equal((await f.deletion.remove(actor,1,'fresh-retry-original-key',true,session)).status,'verification_required');assert.equal((await f.deletion.remove(actor,1,'fresh-retry-original-key',true,session)).status,'verification_required');assert.equal(f.counters().deletedCalls,2);
 const uncertain=deletionFixture({authResult:'unknown'});await uncertain.deletion.remove(actor,1,'uncertain-once-only-key',true,session);await uncertain.deletion.remove(actor,1,'uncertain-once-only-key',true,session);assert.equal(uncertain.counters().deletedCalls,1);
});

test('uncertain Auth response recovers after a five-minute matching-user read, with no automatic second deletion',async()=>{
 let now=NOW,calls=0;const f=deletionFixture({clock:()=>now,authResult:()=>++calls===1?'unknown':'deleted'});
 assert.equal((await f.deletion.remove(actor,1,'unknown-recover-grace-key',true,session)).status,'verification_pending');const intent=await f.state.get(actor.uid);assert.equal(intent.authPendingAt,NOW);assert.equal(intent.authUnknownAt,NOW);assert.equal(typeof intent.emailDigest,'string');assert.equal(JSON.stringify(intent).includes(actor.email),false);
 now+=299999;await f.deletion.maintenance();assert.equal((await f.state.get(actor.uid)).status,'auth_unknown');assert.equal(f.counters().deletedCalls,1);assert.equal((await f.account.read(actor)).deletion.stage,'confirming');
 now+=1;const settings=await f.account.read(actor);assert.equal((await f.state.get(actor.uid)).status,'auth_failed');assert.equal(settings.deletion.reason,'ACCOUNT_DELETE_AUTH_FAILED_AFTER_CHAT_PURGE');assert.equal(settings.deletion.eligible,true);assert.equal(settings.deletion.stage,undefined);assert.equal(f.counters().deletedCalls,1);assert.equal(f.counters().purges,0);
 await f.deletion.maintenance();assert.equal(f.counters().deletedCalls,1);assert.equal((await f.deletion.remove(actor,1,'unknown-recover-grace-key',true,{...session,authTime:now/1000})).status,'deleted');assert.equal(f.counters().deletedCalls,2);
});

test('uncertain Auth result never resolves active if the current email does not match the original verified identity',async()=>{
 let now=NOW;const f=deletionFixture({clock:()=>now,authResult:'unknown'});await f.deletion.remove(actor,1,'unknown-mismatch-grace',true,session);await f.state.mutate(actor.uid,(row:any)=>({...row,emailDigest:'different-identity'}));now+=600000;await f.deletion.maintenance();assert.equal((await f.state.get(actor.uid)).status,'auth_unknown');assert.equal(f.counters().deletedCalls,1);assert.equal(f.counters().purges,0);
});

test('self-delete key selection is bound to matching production or branded TEST configuration and otherwise disables deletion',async()=>{
 assert.equal(typeof accountDeletionFirebaseKey({},'vivid-kite-477020-h6','https://krakenpfm.ch'),'string');assert.equal(accountDeletionFirebaseKey({},'kraken-chat-test','https://preview.example.test'),null);
 const project='kraken-chat-test',origin='https://preview.example.test',apiKey='AIza'+'a'.repeat(30),firebase={projectId:project,apiKey,authDomain:project+'.firebaseapp.com',appId:'1:123456:web:abcdef'};
 const env:any={KRAKEN_CHAT_TEST_ENABLED:'true',BOOKING_FIREBASE_PROJECT_ID:project,KRAKEN_CHAT_TEST_PROJECT_ID:project,KRAKEN_CHAT_TEST_DATABASE_ID:'(default)',BOOKING_FIREBASE_DATABASE_ID:'(default)',KRAKEN_CHAT_TEST_ORIGIN:origin,APP_URL:origin,PAYREXX_MODE:'test',BOOKING_ENABLED:'true',BOOKING_TOKEN_SECRET:'local-public-config-test-only-secret-length',FIREBASE_SERVICE_ACCOUNT_JSON:JSON.stringify({type:'service_account',project_id:project,client_email:'local@'+project+'.iam.gserviceaccount.com',private_key:'-----BEGIN PRIVATE KEY-----synthetic-local-only'}),KRAKEN_CHAT_TEST_ALLOWED_EMAILS:JSON.stringify(['person@example.test']),VITE_KRAKEN_CHAT_TEST_ENABLED:'true',VITE_KRAKEN_CHAT_TEST_ORIGIN:origin,VITE_KRAKEN_CHAT_TEST_DATABASE_ID:'(default)',VITE_KRAKEN_CHAT_TEST_FIREBASE_CONFIG:JSON.stringify(firebase)};
 assert.equal(accountDeletionFirebaseKey(env,project,origin),apiKey);assert.equal(accountDeletionFirebaseKey({...env,VITE_KRAKEN_CHAT_TEST_FIREBASE_CONFIG:JSON.stringify({...firebase,projectId:'kraken-chat-test-other'})},project,origin),null);
 const f=deletionFixture(),disabled=createDashboardAccountService({store:f.store,mode:'test',deletionAvailable:false,clock:()=>NOW});const settings=await disabled.read(actor);assert.equal(settings.deletion.eligible,false);assert.equal(settings.deletion.reason,'ACCOUNT_UNAVAILABLE');
});
