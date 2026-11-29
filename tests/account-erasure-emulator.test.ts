/** Explicit local integration tests. No real credentials, public host or project are accepted. */
import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {createAccountDataHandlers} from '../server/account-data.ts';
import {createAccountAuthService} from '../server/account-auth-domain.ts';
import {createFirestoreAccountAuthStore} from '../server/account-auth-store.ts';
import {createDashboardStore,DASHBOARD_COLLECTIONS as C} from '../server/dashboard-store.ts';
import {createDashboardService} from '../server/dashboard-service.ts';
import {createFirestoreBookingStore} from '../server/booking-store.ts';
import {createBookingService,validateAppointment,BOOKING_TERMS_VERSION} from '../server/booking.ts';
import {calculatePrice,defaultSelection} from '../src/booking/pricing.ts';
import {selectedEmailSnapshot} from '../server/customer-notifications.ts';

const enabled=['true','demo-kraken-account-workflows'].includes(process.env.KRAKEN_ACCOUNT_EMULATOR_TEST||'');
const projectId='demo-kraken-account-workflows',origin='http://127.0.0.1:3074',secret='isolated-account-erasure-test-secret-more-than-32';
let app:any,db:any,auth:any;
async function emulators(){
 assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8099','Exact loopback Firestore emulator required');
 assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099','Exact loopback Auth emulator required');
 assert.equal(process.env.GCLOUD_PROJECT,projectId,'Only the explicit demo project is allowed');
 if(!app){const sdk=await import('firebase-admin/app'),firestore=await import('firebase-admin/firestore'),authentication=await import('firebase-admin/auth');const generated=crypto.generateKeyPairSync('rsa',{modulusLength:2048}),privateKey=generated.privateKey.export({type:'pkcs8',format:'pem'}).toString();const initialized=sdk.initializeApp({projectId,credential:sdk.cert({projectId,clientEmail:'emulator-only@demo-kraken-account-workflows.iam.gserviceaccount.com',privateKey})},'kraken-erasure-tests-'+crypto.randomUUID());try{db=firestore.getFirestore(initialized);auth=authentication.getAuth(initialized);app=initialized;}catch(error){await sdk.deleteApp(initialized);throw error;}}
 return{db,auth};
}
after(async()=>{if(app){const {deleteApp}=await import('firebase-admin/app');await deleteApp(app);}});
async function fixture(t:any,options:any={}){
 const {db,auth}=await emulators(),now=Date.now(),uid='erase-'+crypto.randomUUID(),email=uid+'@example.test',paths=new Set<string>();
 const foreignUid='foreign-'+uid,password='Local-only-password-2026!';
 const put=async(path:string,value:any)=>{paths.add(path);await db.doc(path).set(value);};
 await auth.createUser({uid,email,password,emailVerified:true,displayName:'Synthetic erasure subject'});
 const toolkit=async(method:string,value:any)=>{const response=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:'+method+'?key=local-demo-only',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(value),signal:AbortSignal.timeout(5000)});assert.equal(response.ok,true,'Local Auth operation must succeed');return response.json();};
 const signIn=await toolkit('signInWithPassword',{email,password,returnSecureToken:true}),claims=await auth.verifyIdToken(signIn.idToken,true);
 const provider:any={verifyIdToken:(value:string,revoked:boolean)=>auth.verifyIdToken(value,revoked),verifyPassword:async(address:string,value:string)=>{const reply=await toolkit('signInWithPassword',{email:address,password:value,returnSecureToken:true});return{uid:reply.localId,email:reply.email};},getUserByEmail:(value:string)=>auth.getUserByEmail(value),generatePasswordResetLink:()=>{throw Error('No mail or reset in erasure tests');},generateSignInWithEmailLink:()=>{throw Error('No mail in erasure tests');},confirmPasswordReset:()=>{throw Error('No password reset in erasure tests');},updatePassword:()=>{throw Error('No password update in erasure tests');},revokeRefreshTokens:(value:string)=>auth.revokeRefreshTokens(value)};
 const security=createAccountAuthService({store:createFirestoreAccountAuthStore(db),provider,secret,origin,clock:()=>now});
 const proof=await security.passwordAttempt({email,password},uid),session=await security.establish({mode:'password',ticket:proof.ticket,language:'de'},claims,uid,undefined);
 const dashboardStore=createDashboardStore(db,{accountErasureSecret:secret}),bookingStore=createFirestoreBookingStore(db),core=createBookingService({store:bookingStore,tokenSecret:secret,origin,mode:'test',clock:()=>now});
 const dashboard=createDashboardService({store:dashboardStore,bookingService:core,bookingStore,origin,mode:'test',paymentReady:false,emailReady:false,emailReplies:false,allowedCheckoutOrigins:[],validateAppointment,clock:()=>now});
 const actor={uid,email,name:'Synthetic erasure subject',verified:true,admin:false,locale:'de'};
 let guardCalls=0,invalidated=false;
 const handler=createAccountDataHandlers({getRuntime:async()=>({db,dashboard,origin}),getAuth:async()=>auth,guard:async(_req,value,options)=>{guardCalls++;assert.equal(options.recent,true);return security.guard(session.token,value,options);},invalidate:async(value,options)=>{assert.equal(value,uid);assert.equal(options?.deleting,true);await security.invalidate(value,options);invalidated=true;if(optionsHook)await optionsHook();},validCapture:req=>req.get('X-Test-Capture')==='synthetic-local-capture',env:{ACCOUNT_ERASURE_ENABLED:options.enabled===false?'false':'true',ACCOUNT_AUTH_SECRET:secret},clock:()=>now}).middleware;
 let optionsHook:(()=>Promise<void>)|undefined;
 async function invoke(path:string,method='GET',body:any={},extra:Record<string,string>={}){const headers:Record<string,string>={'authorization':'Bearer '+signIn.idToken,origin,'content-type':'application/json','x-test-capture':'synthetic-local-capture','x-kraken-language':'de',...Object.fromEntries(Object.entries(extra).map(([key,value])=>[key.toLowerCase(),value]))};const res:any={statusCode:200,headers:{},status(code:number){this.statusCode=code;return this;},set(value:any){Object.assign(this.headers,value);return this;},json(value:any){this.body=value;return this;},send(value:any){this.body=value;return this;}};await handler({path,method,body,get:(key:string)=>headers[key.toLowerCase()],is:(value:string)=>value==='application/json'&&headers['content-type']==='application/json'} as any,res,()=>{throw Error('Unexpected handler fallthrough');});return res;}
 const selection=defaultSelection('endOfTenancy'),quote=calculatePrice(selection),privateMarker='PRIVATE-'+uid,bookingId='booking-'+uid;
 const booking=(extra:any={})=>({bookingId,ownerUid:uid,reference:'LOCAL-'+uid,status:'completed',mode:'live',createdAt:now-7*86400000,confirmedAt:now-6*86400000,revision:1,selection,quote,quoteRevision:1,customer:{name:'Synthetic erasure subject',email,phone:'+41770000000',address:'Testweg 1',postalCode:'8203',city:'Schaffhausen'},notes:privateMarker,language:'de',languageSnapshot:selectedEmailSnapshot('de'),termsVersion:BOOKING_TERMS_VERSION,termsAcceptedAt:now-7*86400000,scheduling:{date:new Date(now-2*86400000).toISOString().slice(0,10),time:'10:00',timeZone:'Europe/Zurich',status:'completed'},payment:{model:'full_prepayment',status:'paid',totalDueCents:quote.totalCents,amountDueNowCents:quote.totalCents,amountPaidCents:quote.totalCents,refundedCents:0,outstandingCents:0,paidAt:now-6*86400000,transactionId:'local-only-transaction'},dashboard:{version:1,service:'moveout',internalNote:privateMarker},...extra});
 await put(C.profiles+'/'+uid,{id:uid,email,name:actor.name,phone:'+41770000000',locale:'de',revision:1});
 t.after(async()=>{
  // Clean up only identities/documents created by this fixture. Never reset the shared emulator.
  const ownedQueries=[[C.profiles,'id'],[C.properties,'ownerId'],[C.quotes,'ownerUid'],[C.messages,'ownerUid'],[C.operations,'ownerUid'],[C.effects,'ownerUid'],[C.audit,'ownerUid'],[C.customerNotes,'customerId'],['kraken_account_security','uid'],['kraken_account_auth_outbox','email']];
  for(const [name,field]of ownedQueries){for(const value of field==='email'?[email]:[uid,foreignUid]){const rows=await db.collection(name).where(field,'==',value).get();for(const row of rows.docs)paths.add(row.ref.path);}}
  for(const key of ['user:'+security.key(uid),'session:'+security.key(session.token),'device:'+security.key(uid+':'+session.device),'rate:'+security.key('password:email:'+email),'rate:'+security.key('password:ip:'+uid)])paths.add('kraken_account_security/'+key.replace(':','_'));
  paths.add('kraken_account_deletions/'+crypto.createHmac('sha256',secret).update(uid).digest('hex'));
  for(const path of paths)await db.doc(path).delete();try{await auth.deleteUser(uid);}catch(error:any){assert.equal(error.code,'auth/user-not-found');}
 });
 return{uid,foreignUid,email,now,db,auth,put,invoke,booking,bookingId,privateMarker,dashboard,actor,guardCalls:()=>guardCalls,invalidated:()=>invalidated,setInvalidateHook:(fn:()=>Promise<void>)=>{optionsHook=fn;}};
}

test('emulator: erasure is opt-in and foreign origins cannot change data or Firebase identities',{skip:!enabled},async t=>{
 const f=await fixture(t,{enabled:false});let res=await f.invoke('/api/kraken-dashboard/account/delete','POST',{confirmation:f.email});assert.equal(res.statusCode,503);assert.equal(res.body.error.code,'ACCOUNT_ERASURE_DISABLED');assert.ok((await f.db.doc(C.profiles+'/'+f.uid).get()).exists);assert.equal((await f.auth.getUser(f.uid)).uid,f.uid);assert.equal(f.invalidated(),false);
 const active=await fixture(t);res=await active.invoke('/api/kraken-dashboard/account/delete','POST',{confirmation:active.email},{Origin:'https://foreign.example.test'});assert.equal(res.statusCode,403);assert.equal(res.body.error.code,'CSRF_REQUIRED');assert.ok((await active.db.doc(C.profiles+'/'+active.uid).get()).exists);assert.equal((await active.auth.getUser(active.uid)).uid,active.uid);
});

test('emulator: account export follows property ownerId and never leaks foreign identities, internal notes or raw legacy staff fields',{skip:!enabled},async t=>{
 const f=await fixture(t),property={id:'home-'+f.uid,ownerId:f.uid,name:'Owned property',type:'apartment',street:'Testweg',number:'1',postalCode:'8203',city:'Schaffhausen',rooms:2.5,areaM2:65,bathrooms:1,floor:'',elevator:false,fragranceFree:false,pets:false,notes:'Customer note',favoriteService:'moveout',revision:1,archived:false};
 await f.put(C.properties+'/'+property.id,property);await f.put(C.properties+'/foreign-'+f.uid,{...property,id:'foreign-'+f.uid,ownerId:f.foreignUid,name:'FOREIGN PROPERTY SECRET'});await f.put(C.bookings+'/'+f.bookingId,f.booking());await f.put(C.customerNotes+'/'+f.uid,{customerId:f.uid,text:f.privateMarker,revision:1});
 await f.put('maintenance_requests/legacy-'+f.uid,{userId:f.uid,client:'Synthetic erasure subject',service:'window cleaning',status:'Completed',internalNotes:f.privateMarker,staffReview:f.privateMarker});await f.put('job_applications/application-'+f.uid,{userId:f.uid,name:'Synthetic applicant',position:'Cleaner',status:'Pending',message:'Customer application',internalNotes:f.privateMarker});
 const result=await f.invoke('/api/kraken-dashboard/account/export');assert.equal(result.statusCode,200);assert.equal(result.headers['Cache-Control'],'private, no-store');assert.match(result.headers['Content-Disposition'],/attachment/);const data=JSON.parse(result.body);assert.equal(data.properties.length,1);assert.equal(data.properties[0].ownerId,f.uid);assert.equal(data.bookings.length,1);assert.equal(result.body.includes('FOREIGN PROPERTY SECRET'),false);assert.equal(result.body.includes(f.privateMarker),true,'Customer original notes remain part of their own export');assert.equal('internalNote' in data.bookings[0],false);assert.equal('internalNotes' in data.maintenance_requests[0],false);assert.equal('staffReview' in data.maintenance_requests[0],false);assert.equal('internalNotes' in data.job_applications[0],false);assert.ok(f.guardCalls()>0);
});

test('emulator: confirmed erasure deletes only owned homes/ancillary mail and retains sanitized financial proof with revoked access',{skip:!enabled},async t=>{
 const f=await fixture(t),r=f.booking();r.selection={...r.selection,details:f.privateMarker};r.quote={...r.quote,lines:r.quote.lines.map((line:any)=>({...line,label:f.privateMarker}))};r.workSettlement={actualHours:3,billedHours:3,minimumHours:3,finalTotalCents:r.payment.totalDueCents,note:f.privateMarker};
 await f.put(C.bookings+'/'+f.bookingId,r);await f.put(C.properties+'/home-'+f.uid,{id:'home-'+f.uid,ownerId:f.uid,name:'Owned'});await f.put(C.properties+'/foreign-'+f.uid,{id:'foreign-'+f.uid,ownerId:f.foreignUid,name:'FOREIGN'});
 const draft='draft-'+f.uid,contact='contact-'+f.uid;
 for(const [path,value]of [
  ['kraken_recovery_drafts/'+draft,{id:draft,email:f.email,status:'active'}],['kraken_recovery_outbox/job-'+f.uid,{id:'job-'+f.uid,draft_id:draft,status:'queued',prepared:{to:f.email,text:f.privateMarker}}],['kraken_recovery_idempotency/pointer-'+f.uid,{draftId:draft}],
  ['contact_messages/'+contact,{id:contact,email:f.email,message:'Synthetic contact'}],['kraken_contact_outbox/job-'+f.uid,{recordId:contact,status:'queued',envelope:{to:f.email}}],['kraken_contact_idempotency/pointer-'+f.uid,{id:contact}],
  ['kraken_booking_outbox/mail-'+f.uid,{bookingId:f.bookingId,status:'sent',prepared:{to:f.email,text:f.privateMarker}}],['kraken_booking_idempotency/pointer-'+f.uid,{id:f.bookingId}],
  [C.customerNotes+'/note-'+f.uid,{customerId:f.uid,text:f.privateMarker}]
 ] as Array<[string,any]>)await f.put(path,value);
 const result=await f.invoke('/api/kraken-dashboard/account/delete','POST',{confirmation:f.email});assert.equal(result.statusCode,200);assert.deepEqual(result.body.data,{deleted:true,retainedFinancialRecords:1});assert.equal(f.invalidated(),true);await assert.rejects(f.auth.getUser(f.uid),{code:'auth/user-not-found'});
 assert.equal((await f.db.doc(C.profiles+'/'+f.uid).get()).exists,false);assert.equal((await f.db.doc(C.properties+'/home-'+f.uid).get()).exists,false);assert.equal((await f.db.doc(C.properties+'/foreign-'+f.uid).get()).exists,true);
 for(const collection of ['kraken_recovery_outbox','kraken_recovery_idempotency','kraken_contact_outbox','kraken_contact_idempotency','kraken_booking_outbox','kraken_booking_idempotency']){const id=(collection.endsWith('outbox')?'job-':'pointer-')+f.uid,path=collection+'/'+(collection==='kraken_booking_outbox'?'mail-'+f.uid:id);assert.equal((await f.db.doc(path).get()).exists,false,path);}
 const retained=(await f.db.doc(C.bookings+'/'+f.bookingId).get()).data();assert.equal(retained.tokenRevoked,true);assert.match(retained.ownerUid,/^erased:/);assert.equal(retained.payment.amountPaidCents,r.payment.amountPaidCents);assert.equal(retained.customer.phone,'');assert.equal(JSON.stringify(retained).includes(f.privateMarker),false);assert.equal('dashboard' in retained,false);assert.equal(retained.retention.financialOnly,true);
});

test('emulator: completed overpayment/refund obligations block deletion before any state or identity is removed',{skip:!enabled},async t=>{
 const f=await fixture(t),r=f.booking();r.workSettlement={finalTotalCents:r.payment.amountPaidCents-1000};await f.put(C.bookings+'/'+f.bookingId,r);const result=await f.invoke('/api/kraken-dashboard/account/delete','POST',{confirmation:f.email});assert.equal(result.statusCode,409);assert.equal(result.body.error.code,'OPEN_OBLIGATIONS');assert.ok((await f.db.doc(C.profiles+'/'+f.uid).get()).exists);assert.equal((await f.auth.getUser(f.uid)).uid,f.uid);assert.equal(f.invalidated(),false);
});

test('emulator: scheduled/uncertain provider mail cannot be silently orphaned by deleting its local job',{skip:!enabled},async t=>{
 for(const status of ['scheduled','cancelling','cancel_unknown']){
  const f=await fixture(t);await f.put(C.bookings+'/'+f.bookingId,f.booking());await f.put('kraken_booking_outbox/job-'+f.uid,{bookingId:f.bookingId,status,providerId:'synthetic-provider-id',prepared:{to:f.email}});const result=await f.invoke('/api/kraken-dashboard/account/delete','POST',{confirmation:f.email});assert.equal(result.statusCode,409,status);assert.equal(result.body.error.code,'ERASURE_REVIEW_REQUIRED',status);assert.ok((await f.db.doc('kraken_booking_outbox/job-'+f.uid).get()).exists);assert.equal((await f.auth.getUser(f.uid)).uid,f.uid);
 }
});

test('emulator: in-flight mutations cannot recreate an erased account while Firebase identity deletion is still pending',{skip:!enabled},async t=>{
 const f=await fixture(t);let entered!:()=>void,release!:()=>void;const committed=new Promise<void>(r=>{entered=r;}),gate=new Promise<void>(r=>{release=r;});f.setInvalidateHook(async()=>{entered();await gate;});
 const deleting=f.invoke('/api/kraken-dashboard/account/delete','POST',{confirmation:f.email});await committed;
 assert.equal((await f.auth.getUser(f.uid)).uid,f.uid,'Identity is intentionally still present in this race window');
 try{const attempts=await Promise.allSettled(Array.from({length:4},(_,i)=>f.dashboard.profile(f.actor,'inflight-erasure-key-'+i,{name:'Cannot recreate',phone:'',locale:'de'})));for(const attempt of attempts){assert.equal(attempt.status,'rejected');if(attempt.status==='rejected')assert.equal(attempt.reason.code,'ACCOUNT_DELETION_PENDING');}assert.equal((await f.db.doc(C.profiles+'/'+f.uid).get()).exists,false);}finally{release();}
 const result=await deleting;assert.equal(result.statusCode,200);await assert.rejects(f.auth.getUser(f.uid),{code:'auth/user-not-found'});
});

test('emulator: legacy contact email casing is handled for export/erasure without claiming foreign ownerUid records or exposing saved-quote access fields',{skip:!enabled},async t=>{
 const f=await fixture(t),ownContact='case-own-'+f.uid,foreignContact='case-foreign-'+f.uid,unrelatedContact='case-unrelated-'+f.uid,draft='case-draft-'+f.uid;
 await f.put('contact_messages/'+ownContact,{id:ownContact,email:f.email.toUpperCase(),name:'Own uppercase contact',message:'Own message',reference:'KCT-LOCAL',turnstileToken:'PRIVATE_ACCESS_CAPABILITY',internalNotes:'PRIVATE_STAFF_NOTE'});
 await f.put('contact_messages/'+foreignContact,{id:foreignContact,email:f.email.toUpperCase(),ownerUid:f.foreignUid,name:'Foreign-owned same-email contact',message:'FOREIGN_OWNER_SECRET'});
 await f.put('contact_messages/'+unrelatedContact,{id:unrelatedContact,email:'unrelated-'+f.email,name:'Unrelated contact',message:'UNRELATED_CONTACT_SECRET'});
 await f.put('kraken_recovery_drafts/'+draft,{id:draft,email:f.email,selection:{service:'moving',details:'My saved quote'},status:'active',language:'de',emailHash:'PRIVATE_EMAIL_HASH',accessHash:'PRIVATE_ACCESS_CAPABILITY',idempotencyKey:'PRIVATE_CAPTURE_KEY',token:'PRIVATE_ACCESS_CAPABILITY'});
 const exported=await f.invoke('/api/kraken-dashboard/account/export');assert.equal(exported.statusCode,200);const data=JSON.parse(exported.body);assert.equal(data.contacts.length,1);assert.equal(data.contacts[0].id,ownContact);assert.equal(data.savedQuotes.length,1);assert.equal(data.savedQuotes[0].id,draft);
 for(const secret of ['PRIVATE_ACCESS_CAPABILITY','PRIVATE_EMAIL_HASH','PRIVATE_CAPTURE_KEY','PRIVATE_STAFF_NOTE','FOREIGN_OWNER_SECRET','UNRELATED_CONTACT_SECRET'])assert.equal(exported.body.includes(secret),false,secret);
 const deleted=await f.invoke('/api/kraken-dashboard/account/delete','POST',{confirmation:f.email});assert.equal(deleted.statusCode,200);assert.equal((await f.db.doc('contact_messages/'+ownContact).get()).exists,false);assert.equal((await f.db.doc('contact_messages/'+foreignContact).get()).exists,true);assert.equal((await f.db.doc('contact_messages/'+unrelatedContact).get()).exists,true);assert.equal((await f.db.doc('kraken_recovery_drafts/'+draft).get()).exists,false);
});

test('emulator: malformed raw Firebase tokens return neutral 401 before session guard or data access',{skip:!enabled},async t=>{
 const f=await fixture(t),badToken='not.a.valid.emulator.token.with.required.length';
 for(const [path,method]of [['export','GET'],['delete','POST']]){const result=await f.invoke('/api/kraken-dashboard/account/'+path,method,{confirmation:f.email},{Authorization:'Bearer '+badToken});assert.equal(result.statusCode,401);assert.equal(result.body.error.code,'SESSION_REQUIRED');assert.equal(JSON.stringify(result.body).includes(badToken),false);}
 assert.equal(f.guardCalls(),0);assert.equal(f.invalidated(),false);assert.ok((await f.db.doc(C.profiles+'/'+f.uid).get()).exists);assert.equal((await f.auth.getUser(f.uid)).uid,f.uid);
});
