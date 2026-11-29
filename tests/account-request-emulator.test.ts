/** Real HTTP + local Firebase integration. No Payrexx adapter or public service is created. */
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import {initializeApp as adminApp,cert,deleteApp as deleteAdminApp} from 'firebase-admin/app';
import {getAuth as adminAuth} from 'firebase-admin/auth';
import {getFirestore} from 'firebase-admin/firestore';
import {initializeApp,deleteApp} from 'firebase/app';
import {getAuth,connectAuthEmulator,signInWithEmailAndPassword,signOut} from 'firebase/auth';
import {createAccountAuthHandlers} from '../server/account-auth.ts';
import {createDashboardHandler} from '../server/dashboard.ts';
import {createDashboardStore,DASHBOARD_COLLECTIONS as C} from '../server/dashboard-store.ts';
import {createDashboardService} from '../server/dashboard-service.ts';
import {createFirestoreBookingStore} from '../server/booking-store.ts';
import {createBookingService,validateAppointment,BOOKING_TERMS_VERSION} from '../server/booking.ts';
import {createConnectedDashboardGateway} from '../src/dashboard/connected.ts';
import {calculatePrice,defaultSelection,PRICING_VERSION} from '../src/booking/pricing.ts';
import {cleanPreferences,scopeFromProperty,cleanScope} from '../components/account/workflowActions.ts';
import type {Locale,PropertyInput} from '../src/dashboard/types.ts';

const project='demo-kraken-account-workflows',requested=process.env.KRAKEN_ACCOUNT_EMULATOR_TEST;
if(requested&&(requested!==project||process.env.GCLOUD_PROJECT!==project||process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099'||process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8099'))throw Error('EXPLICIT_LOCAL_DEMO_EMULATORS_REQUIRED');
const skip=!requested?'Requires the explicitly named loopback Auth/Firestore demo emulators.':false;

async function fixture(t:any,language:Locale){
 for(const host of ['http://127.0.0.1:9099/','http://127.0.0.1:8099/']){const response=await fetch(host,{signal:AbortSignal.timeout(2000)});assert.equal(response.status,200,'Required local emulator is not ready');}
 const id=crypto.randomBytes(8).toString('hex'),prefix='request_integration_'+id+'_',email=`request-${id}@example.test`,uid='request-'+id,password='SyntheticOnly123!',secret='synthetic-request-workflow-secret-at-least-32';
 const rsa=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
 const admin=adminApp({projectId:project,credential:cert({projectId:project,clientEmail:'emulator-only@demo-kraken-account-workflows.iam.gserviceaccount.com',privateKey:rsa.privateKey.export({type:'pkcs8',format:'pem'}).toString()})},'request-backend-'+id),auth=adminAuth(admin),db=getFirestore(admin);
 // The prefix prevents this fixture from seeing or resetting another local QA session.
 const isolated={collection:(name:string)=>db.collection(prefix+name),runTransaction:db.runTransaction.bind(db)} as any;
 const app=express();app.use(express.json({limit:'32kb'}));const server=app.listen(0,'127.0.0.1');await new Promise<void>(resolve=>server.once('listening',resolve));const origin='http://127.0.0.1:'+(server.address() as any).port;
 const bookingStore=createFirestoreBookingStore(isolated),core=createBookingService({store:bookingStore,tokenSecret:secret,origin,mode:'test'}),dashboard=createDashboardService({store:createDashboardStore(isolated,{accountErasureSecret:secret}),bookingStore,bookingService:core,origin,mode:'test',paymentReady:false,emailReady:false,emailReplies:false,allowedCheckoutOrigins:[],validateAppointment});
 const runtime={db:isolated,store:bookingStore,service:core,dashboard,origin,mode:'test',secret,paymentReady:false,emailReady:false},getRuntime=async()=>runtime,getAuthSdk=async()=>auth;
 const validCapture=(req:any)=>String(req.get('cookie')||'').split(';').some((cookie:string)=>cookie.trim()==='kraken_test_capture=synthetic-local-only');
 const security=createAccountAuthHandlers({getRuntime,getAuth:getAuthSdk,validCapture,env:{ACCOUNT_SECURITY_ENABLED:'true',ACCOUNT_SECURITY_TEST_MODE:'true',ACCOUNT_AUTH_WEB_API_KEY:'demo-local-only',ACCOUNT_AUTH_SECRET:secret,FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9099'}});
 const dashboardHandler=createDashboardHandler({getRuntime,getAuth:getAuthSdk,validCapture,accountGuard:security.guard});
 app.get('/api/booking/config',(_req,res)=>{res.cookie('kraken_test_capture','synthetic-local-only',{httpOnly:true,sameSite:'strict'});res.json({available:true,mode:'test',paymentReady:false,termsVersion:BOOKING_TERMS_VERSION});});app.use(security.middleware);app.use((req,res,next)=>req.path.startsWith('/api/kraken-dashboard/')?dashboardHandler(req,res,next):next());
 const client=initializeApp({apiKey:'demo-local-only',projectId:project,authDomain:project+'.firebaseapp.com'},'request-client-'+id),sdk=getAuth(client);connectAuthEmulator(sdk,'http://127.0.0.1:9099',{disableWarnings:true});
 const jar=new Map<string,string>();let csrf='',token='';const requests:Array<{path:string;status:number;language:string|null}>=[];
 const fetcher:typeof fetch=async(input,init:RequestInit={})=>{const url=new URL(String(input));assert.equal(url.origin,origin,'Gateway must never leave its owned HTTP server');const headers=new Headers(init.headers);if(jar.size)headers.set('Cookie',[...jar].map(([k,v])=>k+'='+v).join('; '));if(init.method&&init.method!=='GET')headers.set('Origin',origin);const response=await fetch(url,{...init,headers,redirect:'error'});for(const item of response.headers.getSetCookie()){const [name,...value]=item.split(';')[0].split('=');jar.set(name,value.join('='));}requests.push({path:url.pathname,status:response.status,language:headers.get('X-Kraken-Language')});return response;};
 async function call(path:string,body?:any){const headers:Record<string,string>={Accept:'application/json','X-Kraken-Language':language};if(body){headers['Content-Type']='application/json';headers['X-CSRF-Token']=csrf;headers['Idempotency-Key']=crypto.randomUUID();}if(token)headers.Authorization='Bearer '+token;const response=await fetcher(origin+path,{method:body?'POST':'GET',headers,...(body?{body:JSON.stringify(body)}:{})});return{status:response.status,body:await response.json()};}
 async function createIdentity(){await auth.createUser({uid,email,password,emailVerified:true,displayName:'TEST local workflow'});}
 async function login(){csrf=(await call('/api/kraken-dashboard/auth/config')).body.data.csrf;const proof=await call('/api/kraken-dashboard/auth/password-attempt',{email,password,language});assert.equal(proof.status,200);const signed=await signInWithEmailAndPassword(sdk,email,password);token=await signed.user.getIdToken(true);const session=await call('/api/kraken-dashboard/auth/session',{mode:'password',ticket:proof.body.data.ticket,language});assert.equal(session.status,200);assert.equal(session.body.data.role,'customer');assert.ok(jar.get('kraken_local_account_session'));}
 const gateway=createConnectedDashboardGateway({uid,currentIdentity:()=>sdk.currentUser,signOut:async()=>signOut(sdk),origin,allowLoopbackHttp:true,allowTestMode:true,getLanguage:()=>language,fetcher});
 t.after(async()=>{
  await signOut(sdk);await deleteApp(client);server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));
  let timer:ReturnType<typeof setTimeout>|undefined;
  const cleanup=(async()=>{try{await auth.deleteUser(uid);}catch(error:any){assert.equal(error.code,'auth/user-not-found');}for(const name of [...Object.values(C),'kraken_account_security','kraken_account_auth_outbox','kraken_booking_idempotency','kraken_booking_rates','kraken_booking_recovery','kraken_booking_email_suppressions','contact_messages','kraken_account_deletions']){const docs=await db.collection(prefix+name).get();for(const doc of docs.docs)await doc.ref.delete();}})();
  try{await Promise.race([cleanup,new Promise<never>((_resolve,reject)=>{timer=setTimeout(()=>reject(Error('Local emulator cleanup deadline exceeded')),6000);})]);}finally{if(timer)clearTimeout(timer);await db.terminate();await deleteAdminApp(admin);}
 });
 return{id,prefix,uid,email,auth,db:isolated,core,dashboard,gateway,createIdentity,login,call,requests};
}

for(const language of ['de','es'] as const)test(`real HTTP ${language}: password proof/session, editable cleaning preferences and canonical request complete without a payment provider`,{skip,timeout:45000},async t=>{
 const f=await fixture(t,language);await f.createIdentity();const start=performance.now();await f.login();await f.gateway.load();await f.gateway.updateProfile({name:language==='de'?'TEST Kunde':'TEST Cliente',phone:'+41770000000',locale:language});
 const regular={...defaultSelection('regular'),frequency:'weekly',hours:4,oven:true,fridge:false} as const;
 const input:PropertyInput={name:language==='de'?'Meine Testwohnung':'Mi vivienda de prueba',type:'apartment',street:'Testweg',number:'7',postalCode:'8203',city:'Schaffhausen',rooms:2.5,areaM2:65,bathrooms:1,floor:'1',elevator:true,fragranceFree:false,pets:false,notes:'Synthetic customer note',favoriteService:'regular',preferences:cleanPreferences({extras:['oven'],includedAreas:['Kitchen'],excludedAreas:['Balcony'],frequency:'weekly',important:'Use my products',selection:regular})};
 const saved=await f.gateway.saveProperty(input),data=await f.gateway.load(),home=data.properties.find(p=>p.id===saved.id)!;assert.equal(home.ownerId,f.uid);assert.deepEqual(home.preferences?.extras,['oven']);
 const scope=scopeFromProperty(home);assert.equal(scope.frequency,'weekly');assert.deepEqual(scope.includedAreas,['Kitchen']);assert.equal(scope.important,'Use my products');scope.extras=['fridge'];scope.selection={...regular,oven:false,fridge:true};scope.important='Edited for this request';const editable=cleanScope(scope),quote=await f.gateway.quote({propertyId:home.id,service:'regular',scope:editable,locale:language});assert.equal(quote.price.totalCents,calculatePrice(scope.selection).totalCents);assert.equal(quote.isTest,true);
 const requestedStart=new Date(Date.now()+7*86400000).toISOString().slice(0,10)+'T09:00:00.000Z';const booking=await f.gateway.requestBooking({propertyId:home.id,service:'regular',scope:editable,locale:language,quoteId:quote.id,requestedStart,termsVersion:BOOKING_TERMS_VERSION,acceptTerms:true},crypto.randomUUID());
 const persisted=(await f.db.collection(C.bookings).doc(booking.id).get()).data();assert.equal(persisted.ownerUid,f.uid);assert.equal(persisted.customer.email,f.email);assert.equal(persisted.customer.phone,'+41770000000');assert.equal(persisted.language,language);assert.equal(persisted.payment.amountPaidCents,0);assert.equal(persisted.checkout,undefined);assert.deepEqual(persisted.dashboard.scopeSnapshot.extras,['fridge']);assert.equal(persisted.dashboard.scopeSnapshot.important,'Edited for this request');assert.deepEqual((await f.gateway.load()).properties.find(p=>p.id===home.id)?.preferences?.extras,['oven']);
 const denied=await f.call('/api/kraken-dashboard/admin/cash?month=2026-11');assert.equal(denied.status,403);assert.equal(denied.body.error.code,'FORBIDDEN');const elapsed=performance.now()-start;assert.ok(elapsed<60000,`Local API flow took ${elapsed}ms`);assert.ok(f.requests.filter(r=>r.path.startsWith('/api/kraken-dashboard/')).every(r=>r.language===language));
 t.diagnostic(JSON.stringify({language,elapsedMs:Math.round(elapsed),scope:'Real local HTTP/API flow; not a browser or human-entry timing',paymentProvider:'disconnected',requestId:booking.id}));
});

test('real HTTP E4: verified guest adoption imports unknown home fields honestly, requires completion, and never steals an existing owner UID',{skip,timeout:45000},async t=>{
 const f=await fixture(t,'es'),selection=defaultSelection('windows'),requestedDate=new Date(Date.now()+7*86400000).toISOString().slice(0,10);
 const guest=await f.core.create({selection,customer:{name:'TEST Guest',email:f.email,phone:'+41770000000',address:'Actualweg 9',postalCode:'8203',city:'Schaffhausen'},requestedDate,requestedTime:'10:00',language:'es',notes:'Synthetic pre-account guest',termsAccepted:true,termsVersion:BOOKING_TERMS_VERSION,pricingVersion:PRICING_VERSION,acceptedTotalCents:calculatePrice(selection).totalCents,idempotencyKey:'guest-'+f.id});
 const original=(await f.db.collection(C.bookings).doc(guest.bookingId).get()).data(),foreignId='owned-elsewhere-'+f.id;await f.db.collection(C.bookings).doc(foreignId).set({...original,bookingId:foreignId,reference:'LOCAL-FOREIGN-'+f.id,ownerUid:'another-verified-uid'});
 await f.createIdentity();await f.login();const data=await f.gateway.load(),home=data.properties[0];assert.equal(data.bookings.length,1);assert.equal(data.bookings[0].id,guest.bookingId);assert.equal(home.street,'Actualweg');assert.equal(home.number,'9');assert.equal(home.favoriteService,'windows');assert.equal(home.snapshotIncomplete,true);assert.equal(home.areaM2,0);assert.ok(home.incompleteFields?.includes('rooms'));assert.equal((await f.db.collection(C.bookings).doc(foreignId).get()).data().ownerUid,'another-verified-uid');
 const scope={extras:[],notes:'Same actual windows',selection};await assert.rejects(f.gateway.quote({propertyId:home.id,service:'windows',scope,locale:'es'}),{code:'PROPERTY_INCOMPLETE'});await assert.rejects(f.gateway.previewCancellation!(foreignId),{code:'NOT_FOUND'});
 const completion:PropertyInput={name:home.name,type:'house',street:home.street,number:home.number,postalCode:home.postalCode,city:home.city,rooms:3.5,areaM2:90,bathrooms:2,floor:'0',elevator:false,fragranceFree:false,pets:false,notes:'Explicitly completed by the synthetic customer',favoriteService:'windows'};
 await f.gateway.saveProperty(completion,home.id,home.revision);const completed=(await f.gateway.load()).properties[0];assert.equal(completed.snapshotIncomplete,undefined);assert.equal(completed.rooms,3.5);assert.equal(completed.areaM2,90);assert.equal(completed.bathrooms,2);const quote=await f.gateway.quote({propertyId:home.id,service:'windows',scope,locale:'es'});assert.equal(quote.price.totalCents,calculatePrice(selection).totalCents);assert.equal((await f.gateway.load()).properties.length,1);assert.equal((await f.db.collection(C.bookings).doc(foreignId).get()).data().ownerUid,'another-verified-uid');
 t.diagnostic(JSON.stringify({language:'es',guestId:guest.bookingId,partialImported:true,completionRequired:true,foreignOwnerPreserved:true,paymentProvider:'disconnected'}));
});
