import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import {initializeApp as adminApp,cert,deleteApp as deleteAdminApp} from 'firebase-admin/app';
import {getAuth as adminAuth} from 'firebase-admin/auth';
import {getFirestore} from 'firebase-admin/firestore';
import {initializeApp,deleteApp} from 'firebase/app';
import {getAuth,connectAuthEmulator,createUserWithEmailAndPassword,signInWithEmailAndPassword,signInWithEmailLink,signOut} from 'firebase/auth';
import {createAccountAuthHandlers} from '../server/account-auth.ts';
import {createFirestoreAccountAuthStore} from '../server/account-auth-store.ts';

const project='demo-kraken-account-workflows';
const requested=process.env.KRAKEN_ACCOUNT_EMULATOR_TEST;
if(requested&&(requested!==project||process.env.GCLOUD_PROJECT!==project||process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099'||process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8099'))throw Error('EXPLICIT_LOCAL_DEMO_EMULATORS_REQUIRED');

test('real local Auth/Firestore: password SDK exchange, reset revocation and one-use email login', {skip:!requested?'Requires the explicitly named local demo emulators; never runs on a real project.':false,timeout:45000},async()=>{
 const id=crypto.randomBytes(8).toString('hex'),prefix='auth_integration_'+id+'_',email=`auth-integration-${id}@example.test`,oldPassword='SyntheticOld123!',newPassword='SyntheticNew123!';
 const rsa=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
 const admin=adminApp({projectId:project,credential:cert({projectId:project,clientEmail:'emulator-only@demo-kraken-account-workflows.iam.gserviceaccount.com',privateKey:rsa.privateKey.export({type:'pkcs8',format:'pem'}).toString()})},'account-security-'+id);
 const auth=adminAuth(admin),db=getFirestore(admin);
 // Real emulator transactions with unique collection namespaces: no fixture or
 // queued email belonging to another concurrent QA session is queried or reset.
 const isolatedDb={collection:(name:string)=>db.collection(prefix+name),runTransaction:db.runTransaction.bind(db)} as any;
 const store=createFirestoreAccountAuthStore(isolatedDb),messages:any[]=[];
 const app=express();app.use(express.json());const listener=app.listen(0,'127.0.0.1');await new Promise<void>(resolve=>listener.once('listening',resolve));
 const origin='http://127.0.0.1:'+(listener.address() as any).port;
 const env={ACCOUNT_SECURITY_ENABLED:'true',ACCOUNT_SECURITY_TEST_MODE:'true',ACCOUNT_AUTH_WEB_API_KEY:'demo-local-only',ACCOUNT_AUTH_SECRET:'synthetic-emulator-account-secret-morethan32',ACCOUNT_EMAIL_LINK_ENABLED:'true',ACCOUNT_PASSWORD_RESET_ENABLED:'true',FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9099',FIRESTORE_EMULATOR_HOST:'127.0.0.1:8099'};
 const security=createAccountAuthHandlers({getRuntime:async()=>({db:isolatedDb,origin}),getStore:async()=>store,getAuth:async()=>auth,env,sendMail:async message=>{messages.push(message);}});
 app.use(security.middleware);
 app.get('/protected',async(req,res)=>{try{const jwt=(req.get('Authorization')||'').replace(/^Bearer /,'');const claims=await auth.verifyIdToken(jwt,true);const session=await security.guard(req,claims);res.json({uid:session.uid});}catch{res.status(401).json({denied:true});}});
 const client=initializeApp({apiKey:'demo-local-only',projectId:project,authDomain:project+'.firebaseapp.com'},'account-client-'+id),sdk=getAuth(client);connectAuthEmulator(sdk,'http://127.0.0.1:9099',{disableWarnings:true});
 let uid='',csrf='';const jar=new Map<string,string>();
 async function call(path:string,body?:Record<string,unknown>,jwt?:string){const headers:Record<string,string>={Accept:'application/json',Origin:origin};if(jar.size)headers.Cookie=[...jar].map(([k,v])=>k+'='+v).join('; ');if(body){headers['Content-Type']='application/json';headers['X-CSRF-Token']=csrf;headers['Idempotency-Key']=crypto.randomUUID();}if(jwt)headers.Authorization='Bearer '+jwt;const response=await fetch(origin+path,{method:body?'POST':'GET',headers,...(body?{body:JSON.stringify(body)}:{})});for(const item of response.headers.getSetCookie()){const [name,...value]=item.split(';')[0].split('=');jar.set(name,value.join('='));}return{status:response.status,data:await response.json()};}
 async function mail(kind:string){for(let i=0;i<100;i++){const found=messages.find(item=>item.kind===kind);if(found)return found;await new Promise(resolve=>setTimeout(resolve,25));}throw Error('LOCAL_CAPTURE_NOT_READY');}
 async function login(password:string){const proof=await call('/api/kraken-dashboard/auth/password-attempt',{email,password});assert.equal(proof.status,200);const result=await signInWithEmailAndPassword(sdk,email,password),jwt=await result.user.getIdToken(true);const exchange=await call('/api/kraken-dashboard/auth/session',{mode:'password',ticket:proof.data.data.ticket,language:'de'},jwt);assert.equal(exchange.status,200);assert.equal(exchange.data.data.role,'customer');return jwt;}
 try{
  const created=await createUserWithEmailAndPassword(sdk,email,oldPassword);uid=created.user.uid;await auth.updateUser(uid,{emailVerified:true});await signOut(sdk);
  csrf=(await call('/api/kraken-dashboard/auth/config')).data.data.csrf;
  let jwt=await login(oldPassword);assert.equal((await call('/protected',undefined,jwt)).status,200);
  const reset=await call('/api/kraken-dashboard/auth/reset-request',{email,language:'de'});assert.equal(reset.status,202);const resetToken=new URL((await mail('password_reset')).url).hash.slice(7);
  await new Promise(resolve=>setTimeout(resolve,1100));
  assert.equal((await call('/api/kraken-dashboard/auth/reset-complete',{token:resetToken,password:newPassword})).status,200);
  assert.equal((await call('/api/kraken-dashboard/auth/reset-complete',{token:resetToken,password:newPassword})).status,404);
  assert.equal((await call('/protected',undefined,jwt)).status,401);
  assert.equal((await call('/api/kraken-dashboard/auth/password-attempt',{email,password:oldPassword})).status,401);
  jwt=await login(newPassword);assert.equal((await call('/protected',undefined,jwt)).status,200);
  await new Promise(resolve=>setTimeout(resolve,1100));
  assert.equal((await call('/api/kraken-dashboard/auth/logout-all',{},jwt)).status,200);assert.equal((await call('/protected',undefined,jwt)).status,401);await assert.rejects(auth.verifyIdToken(jwt,true));await signOut(sdk);
  assert.equal((await call('/api/kraken-dashboard/auth/email-link-request',{email,language:'es'})).status,202);const emailToken=new URL((await mail('email_link')).url).hash.slice(7);
  const redeem=await call('/api/kraken-dashboard/auth/email-link-redeem',{email,token:emailToken});assert.equal(redeem.status,200);assert.equal((await call('/api/kraken-dashboard/auth/email-link-redeem',{email,token:emailToken})).status,404);
  const signed=await signInWithEmailLink(sdk,email,redeem.data.data.providerLink);jwt=await signed.user.getIdToken(true);assert.equal((await call('/api/kraken-dashboard/auth/session',{mode:'email',ticket:redeem.data.data.ticket,language:'es'},jwt)).status,200);assert.equal((await call('/protected',undefined,jwt)).status,200);
 }finally{
  await signOut(sdk);await deleteApp(client);if(uid)await auth.deleteUser(uid);
  for(const name of ['kraken_account_security','kraken_account_auth_outbox']){const docs=await db.collection(prefix+name).get();for(const item of docs.docs)await item.ref.delete();}
  listener.closeAllConnections();await new Promise<void>(resolve=>listener.close(()=>resolve()));await db.terminate();await deleteAdminApp(admin);
 }
});
