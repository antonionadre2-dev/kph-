import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {isChatCloudTestProjectId,readChatCloudTestBrowserConfig,matchingChatTestCapability} from '../src/chat/test-config.ts';
import {readChatCloudTestServerConfig,chatTestPublicCapability,assertChatCloudTestDatabase} from '../server/chat-test-config.ts';
import {createChatStore} from '../server/chat-store.ts';
import {createChatClient} from '../src/chat/client.ts';
import {createChatTestAuth,createConnectedChatTestHandlers,validChatTestCapture,chatTestFailureDiagnostic} from '../server/chat-test-runtime.ts';

const projectId='kraken-chat-test',origin='https://kraken-chat-test-preview.vercel.app',secret='fixture-capture-secret-only-not-a-credential';
const allowedEmails=['antonionadre2@gmail.com','antonionadre2+kraken-chat-test@gmail.com'];
const firebase={projectId,apiKey:'AIza'+'x'.repeat(35),authDomain:projectId+'.firebaseapp.com',appId:'1:1234567890:web:abc123'};
const serverEnv=():NodeJS.ProcessEnv=>({KRAKEN_CHAT_TEST_ENABLED:'true',KRAKEN_CHAT_TEST_PROJECT_ID:projectId,KRAKEN_CHAT_TEST_DATABASE_ID:'(default)',KRAKEN_CHAT_TEST_ORIGIN:origin,KRAKEN_CHAT_TEST_ALLOWED_EMAILS:JSON.stringify(allowedEmails),APP_URL:origin,BOOKING_ENABLED:'true',BOOKING_FIREBASE_PROJECT_ID:projectId,BOOKING_FIREBASE_DATABASE_ID:'(default)',BOOKING_TOKEN_SECRET:secret,PAYREXX_MODE:'test',FIREBASE_SERVICE_ACCOUNT_JSON:JSON.stringify({type:'service_account',project_id:projectId,client_email:'chat-server@'+projectId+'.iam.gserviceaccount.com',private_key:'-----BEGIN PRIVATE KEY-----\nSYNTHETIC UNIT TEST ONLY\n-----END PRIVATE KEY-----'})});
const browserEnv=()=>({VITE_KRAKEN_CHAT_TEST_ENABLED:'true',VITE_KRAKEN_CHAT_TEST_FIREBASE_CONFIG:JSON.stringify(firebase),VITE_KRAKEN_CHAT_TEST_ORIGIN:origin,VITE_KRAKEN_CHAT_TEST_DATABASE_ID:'(default)'});
const db=()=>({projectId,databaseId:'(default)',collection:()=>({})} as any);
const claims={uid:'test-customer',email:allowedEmails[1],email_verified:true,name:'TEST customer'},fresh={uid:'test-customer',email:allowedEmails[1],emailVerified:true,disabled:false,displayName:'TEST Customer'};

test('cloud TEST is opt-in and preserves an unconfigured production build/server',()=>{
  assert.equal(readChatCloudTestServerConfig({APP_URL:'https://krakenpfm.ch'}),null);
  assert.equal(readChatCloudTestBrowserConfig({},'https://krakenpfm.ch'),null);
  assert.equal(isChatCloudTestProjectId('vivid-kite-477020-h6'),false);
  assert.equal(isChatCloudTestProjectId('demo-kraken-chat-phase1'),false);
  assert.equal(isChatCloudTestProjectId(projectId),true);
  assert.equal(isChatCloudTestProjectId('kraken-chat-test-20261203'),true);
});
test('TEST server binds project, database, service account, origin and explicit recipients',()=>{
  const config=readChatCloudTestServerConfig(serverEnv())!;
  assert.deepEqual(config.allowedEmails,allowedEmails);assert.ok(Object.isFrozen(config));
  const publicConfig=chatTestPublicCapability(config);assert.equal(publicConfig.environment,'connected-test');
  assert.equal('allowedEmails'in publicConfig,false);assert.equal(JSON.stringify(publicConfig).includes('private_key'),false);
  assert.doesNotThrow(()=>assertChatCloudTestDatabase(config,db()));
  assert.throws(()=>assertChatCloudTestDatabase({...config},db()));
  assert.throws(()=>assertChatCloudTestDatabase(config,{projectId:'vivid-kite-477020-h6',databaseId:'(default)'}));
  assert.throws(()=>assertChatCloudTestDatabase(config,{projectId,databaseId:'production'}));
  assert.doesNotThrow(()=>createChatStore(db(),config));
  assert.throws(()=>createChatStore(db(),{...config}));
});
test('cloud TEST refuses production hosts, mismatched databases, real providers and implicit credentials',()=>{
  for(const invalid of [
    {APP_URL:'https://krakenpfm.ch',KRAKEN_CHAT_TEST_ORIGIN:'https://krakenpfm.ch'},
    {VERCEL_ENV:'production'},{FIRESTORE_EMULATOR_HOST:'127.0.0.1:8189'},{FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9199'},
    {KRAKEN_CHAT_TEST_PROJECT_ID:'vivid-kite-477020-h6'},{BOOKING_FIREBASE_PROJECT_ID:'vivid-kite-477020-h6'},
    {BOOKING_FIREBASE_DATABASE_ID:'old-named-database'},{KRAKEN_CHAT_TEST_DATABASE_ID:''},
    {APP_URL:'https://other-preview.vercel.app'},{BOOKING_ENABLED:'false'},{BOOKING_TOKEN_SECRET:'short'},
    {PAYREXX_MODE:'live'},{PAYREXX_API_SECRET:'synthetic-existing-key'},{PAYREXX_INSTANCE:'krakenpfm'},
    {RESEND_API_KEY:'synthetic-existing-key'},{RESEND_SCHEDULING_API_KEY:'synthetic-existing-key'},
    {FIREBASE_SERVICE_ACCOUNT_JSON:''},{FIREBASE_SERVICE_ACCOUNT_JSON:JSON.stringify({type:'service_account',project_id:'vivid-kite-477020-h6',client_email:'foreign@example.test',private_key:'-----BEGIN PRIVATE KEY-----'})},
    {KRAKEN_CHAT_TEST_ALLOWED_EMAILS:'[]'},{KRAKEN_CHAT_TEST_ALLOWED_EMAILS:'["invalid"]'},
    {KRAKEN_CHAT_TEST_ALLOWED_EMAILS:JSON.stringify([allowedEmails[0],allowedEmails[0]])},
  ])assert.throws(()=>readChatCloudTestServerConfig({...serverEnv(),...invalid}));
});
test('public TEST config accepts only safe Firebase options and matches the server capability exactly',()=>{
  const config=readChatCloudTestBrowserConfig(browserEnv(),origin)!;
  assert.equal(matchingChatTestCapability(config,chatTestPublicCapability(readChatCloudTestServerConfig(serverEnv())!)),true);
  assert.equal(matchingChatTestCapability(config,{...config,projectId:'vivid-kite-477020-h6'}),false);
  assert.equal(matchingChatTestCapability(config,{...config,origin:'https://other.vercel.app'}),false);
  for(const env of [
    {...browserEnv(),VITE_KRAKEN_CHAT_TEST_DATABASE_ID:''},
    {...browserEnv(),VITE_KRAKEN_CHAT_TEST_FIREBASE_CONFIG:JSON.stringify({...firebase,private_key:'NEVER PUBLIC'})},
    {...browserEnv(),VITE_KRAKEN_CHAT_TEST_FIREBASE_CONFIG:JSON.stringify({...firebase,projectId:'vivid-kite-477020-h6'})},
    {...browserEnv(),VITE_KRAKEN_CHAT_TEST_FIREBASE_CONFIG:JSON.stringify({...firebase,authDomain:'vivid-kite-477020-h6.firebaseapp.com'})},
  ])assert.throws(()=>readChatCloudTestBrowserConfig(env,origin));
  assert.throws(()=>readChatCloudTestBrowserConfig(browserEnv(),'https://krakenpfm.ch'));
});
test('connected browser client cannot switch projects, origins or mix a mock/emulator identity',()=>{
  const config=readChatCloudTestBrowserConfig(browserEnv(),origin)!,options={uid:claims.uid,identity:()=>({uid:claims.uid,getIdToken:async()=>'synthetic-test-token'}),origin,app:{options:firebase} as any,connectedTest:config};
  assert.doesNotThrow(()=>createChatClient(options));
  for(const invalid of [{origin:'https://krakenpfm.ch'},{origin:'https://other.vercel.app'},{app:{options:{...firebase,projectId:'vivid-kite-477020-h6'}} as any},{databaseId:'other'},{emulatorHost:'127.0.0.1:8189'},{mockUserToken:{sub:claims.uid}}])assert.throws(()=>createChatClient({...options,...invalid}));
});
test('connected Auth verifies revocation and current verified allowed identity before returning claims',async()=>{
  const calls:any[]=[];
  const auth=createChatTestAuth({verifyIdToken:async(token,revoked)=>{calls.push([token,revoked]);return claims;},getUser:async uid=>{calls.push(uid);return fresh;}},allowedEmails);
  const result=await auth.verifyIdToken('private-synthetic-token',true);assert.equal(result.name,'TEST Customer');assert.equal(result.admin,false);assert.deepEqual(calls,[['private-synthetic-token',true],claims.uid]);
  const unexpectedClaim=createChatTestAuth({verifyIdToken:async()=>({...claims,admin:true}),getUser:async()=>fresh},allowedEmails);
  await assert.rejects(unexpectedClaim.verifyIdToken('private-synthetic-token',true),{code:'CHAT_TEST_ACCOUNT_FORBIDDEN'});
  await assert.rejects(auth.verifyIdToken('private-synthetic-token',false),{code:'SESSION_REQUIRED'});
  for(const invalid of [{...fresh,disabled:true},{...fresh,emailVerified:false},{...fresh,email:'unknown@example.test'},{...fresh,uid:'other-user'}]){
    const closed=createChatTestAuth({verifyIdToken:async()=>claims,getUser:async()=>invalid},allowedEmails);
    await assert.rejects(closed.verifyIdToken('private-synthetic-token',true));
  }
  const stale=createChatTestAuth({verifyIdToken:async()=>({...claims,email:allowedEmails[0]}),getUser:async()=>fresh},allowedEmails);
  await assert.rejects(stale.verifyIdToken('private-synthetic-token',true),{code:'SESSION_REQUIRED'});
});
test('connected runtime refuses a production DB even if a TEST flag was set',async()=>{
  const handlers=createConnectedChatTestHandlers({env:serverEnv(),getBookingRuntime:async()=>({service:{},mode:'test',origin,secret,db:{projectId:'vivid-kite-477020-h6',databaseId:'(default)'}}),getFirebaseAuth:async()=>({})});
  await assert.rejects(handlers.getRuntime(),/CHAT_TEST_DATABASE_MISMATCH/);
  const wrongAuth=createConnectedChatTestHandlers({env:serverEnv(),getBookingRuntime:async()=>({service:{},mode:'test',origin,secret,db:db()}),getFirebaseAuth:async()=>({app:{options:{projectId:'vivid-kite-477020-h6'}}})});
  await assert.rejects(wrongAuth.getRuntime(),{code:'CHAT_TEST_PROJECT_MISMATCH'});
});
test('TEST diagnostics distinguish initialization, token verification and fresh user failures without leaking private fields',async()=>{
  const sensitive='PRIVATE-CREDENTIAL-SENTINEL';
  const error=Object.assign(new Error('permission denied '+sensitive),{code:'auth/insufficient-permission',token:sensitive,email:sensitive,stack:sensitive});
  const entry=chatTestFailureDiagnostic('user_lookup',error);
  assert.equal(entry.error.code,'auth/insufficient-permission');assert.equal(entry.category.permission,true);assert.equal(JSON.stringify(entry).includes(sensitive),false);
  const unrecognized=chatTestFailureDiagnostic('token_verify',{name:sensitive,code:sensitive,message:sensitive,details:{private_key:sensitive}});
  assert.equal(unrecognized.error.name,null);assert.equal(unrecognized.error.code,null);assert.equal(JSON.stringify(unrecognized).includes(sensitive),false);
  const events:any[]=[];
  const tokenAuth=createChatTestAuth({verifyIdToken:async()=>{throw error;},getUser:async()=>fresh},allowedEmails,value=>events.push(value));
  await assert.rejects(tokenAuth.verifyIdToken('synthetic-private-token',true));assert.equal(events.at(-1).phase,'token_verify');
  const freshAuth=createChatTestAuth({verifyIdToken:async()=>claims,getUser:async()=>{throw error;}},allowedEmails,value=>events.push(value));
  await assert.rejects(freshAuth.verifyIdToken('synthetic-private-token',true));assert.equal(events.at(-1).phase,'user_lookup');
  const identityAuth=createChatTestAuth({verifyIdToken:async()=>({...claims,email:allowedEmails[0]}),getUser:async()=>fresh},allowedEmails,value=>events.push(value));
  await assert.rejects(identityAuth.verifyIdToken('synthetic-private-token',true));assert.equal(events.at(-1).phase,'identity_check');
  const runtime=createConnectedChatTestHandlers({env:serverEnv(),getBookingRuntime:async()=>{throw error;},onDiagnostic:value=>events.push(value)});
  await assert.rejects(runtime.getRuntime());assert.equal(events.at(-1).phase,'booking');
  assert.equal(JSON.stringify(events).includes(sensitive),false);
  const disabled=createConnectedChatTestHandlers({env:{},getBookingRuntime:async()=>assert.fail(),onDiagnostic:()=>assert.fail()});
  await assert.rejects(disabled.getRuntime(),{code:'CHAT_TEST_ONLY'});
});
test('server capability exposes no secret, legacy messages are closed and mail routes remain mountable',async()=>{
  const handlers=createConnectedChatTestHandlers({env:serverEnv(),getBookingRuntime:async()=>({service:{},mode:'test',origin,secret,db:db()}),getFirebaseAuth:async()=>({verifyIdToken:async()=>claims,getUser:async()=>fresh})});
  assert.equal((await handlers.getRuntime()).auth.getUser instanceof Function,true);
  const response=()=>({statusCode:200,headers:null as any,body:null as any,set(value:any){this.headers=value;return this;},status(value:number){this.statusCode=value;return this;},json(value:any){this.body=value;return this;}});
  const configResponse=response();await handlers.middleware({path:'/api/kraken-dashboard/chat/config',method:'GET'}as any,configResponse as any,()=>assert.fail());assert.equal(configResponse.body.data.projectId,projectId);
  assert.equal(JSON.stringify(configResponse.body).includes('private_key'),false);
  const legacy=response();await handlers.middleware({path:'/api/kraken-dashboard/bookings/test-booking/messages',method:'POST',get:()=> 'Bearer synthetic-test-token-long-enough'}as any,legacy as any,()=>assert.fail());assert.equal(legacy.statusCode,409);assert.equal(legacy.body.error.code,'CHAT_USE_CONVERSATION');
  let next=0;await handlers.middleware({path:'/api/kraken-dashboard/chat/email/webhook',method:'POST'}as any,response()as any,()=>{next++;});assert.equal(next,1);
  await handlers.middleware({path:'/api/kraken-dashboard/chat/email/maintenance',method:'GET'}as any,response()as any,()=>{next++;});assert.equal(next,2);
  const unregistered=response();await handlers.middleware({path:'/api/kraken-dashboard/chat/maintenance',method:'GET',get:()=>''}as any,unregistered as any,()=>assert.fail());assert.equal(unregistered.statusCode,401);
  const disabled=createConnectedChatTestHandlers({env:{},getBookingRuntime:async()=>assert.fail()});await disabled.middleware({path:'/api/kraken-dashboard/chat/config',method:'GET'}as any,response()as any,()=>{next++;});assert.equal(next,3);
});
test('every connected TEST response is noindex, while the disabled production middleware leaves headers alone',async()=>{
  const handlers=createConnectedChatTestHandlers({env:serverEnv(),getBookingRuntime:async()=>assert.fail()});
  const response=()=>({headers:{}as Record<string,string>,set(value:Record<string,string>){Object.assign(this.headers,value);return this;}});
  for(const path of['/','/login','/dashboard','/assets/example.js','/api/booking/config']){
    const result=response();let delegated=false;
    await handlers.middleware({path,method:'GET'}as any,result as any,()=>{delegated=true;});
    assert.equal(delegated,true);assert.equal(result.headers['X-Robots-Tag'],'noindex, nofollow');
  }
  const disabled=createConnectedChatTestHandlers({env:{},getBookingRuntime:async()=>assert.fail()}),production=response();
  await disabled.middleware({path:'/',method:'GET'}as any,production as any,()=>{});assert.deepEqual(production.headers,{});
});
test('all legacy dashboard APIs are TEST-allowlisted before delegation and old operator/public booking APIs are closed',async()=>{
  let activeClaims:any=claims,activeUser:any=fresh,delegations=0;
  const handlers=createConnectedChatTestHandlers({env:serverEnv(),getBookingRuntime:async()=>({service:{},mode:'test',origin,secret,db:db()}),getFirebaseAuth:async()=>({verifyIdToken:async()=>activeClaims,getUser:async()=>activeUser})});
  const request=(path:string,method='GET',token=true)=>({path,method,get:()=>token?'Bearer synthetic-test-token-long-enough':''})as any;
  const response=()=>({statusCode:200,body:null as any,set(){return this;},status(value:number){this.statusCode=value;return this;},json(value:any){this.body=value;return this;}});
  const next=()=>{delegations++;};
  const own=response();await handlers.middleware(request('/api/kraken-dashboard/dashboard'),own as any,next);assert.equal(delegations,1);
  for(const email of['kai@krakenpfm.ch','antonio.nadre@anotherstar.com','unknown@example.test']){
    activeClaims={...claims,email,admin:true};activeUser={...fresh,email};
    const blocked=response();await handlers.middleware(request('/api/kraken-dashboard/dashboard'),blocked as any,next);assert.equal(blocked.statusCode,403);assert.equal(delegations,1);
  }
  activeClaims={...claims,admin:true};activeUser=fresh;
  const aliasAdmin=response();await handlers.middleware(request('/api/kraken-dashboard/invoices'),aliasAdmin as any,next);assert.equal(aliasAdmin.statusCode,403);assert.equal(delegations,1);
  const anonymous=response();await handlers.middleware(request('/api/kraken-dashboard/profile','PATCH',false),anonymous as any,next);assert.equal(anonymous.statusCode,401);
  for(const[path,method]of[['/api/booking/operator/bookings','GET'],['/api/booking/create','POST'],['/api/booking/requests','POST'],['/api/customer/access','POST'],['/api/recovery/capture','POST'],['/api/bookings/activity','GET']]){
    const blocked=response();await handlers.middleware(request(path,method),blocked as any,next);assert.equal(blocked.statusCode,403);assert.equal(blocked.body.error.code,'CHAT_TEST_CHAT_ONLY');
  }
  await handlers.middleware(request('/api/booking/config'),response()as any,next);
  await handlers.middleware(request('/api/kraken-dashboard/access/config'),response()as any,next);assert.equal(delegations,3);
});
test('only the connected preview with a verified booking mail policy can open the exact booking routes',async()=>{
  const env={...serverEnv(),KRAKEN_BOOKING_TEST_EMAIL_ENABLED:'true'};
  const request=(path:string,method:string)=>({path,method,get:()=>''}) as any;
  const response=()=>({statusCode:200,set(){return this;},status(value:number){this.statusCode=value;return this;},json(){return this;}});
  for(const bookingTestEmail of [undefined,{allowsRecipient:()=>true}]){
    let delegations=0;
    const handler=createConnectedChatTestHandlers({env,getBookingRuntime:async()=>({mode:'test',bookingTestEmail})});
    for(const [path,method] of [['/api/booking/requests','POST'],['/api/booking/requests/test-reference','GET']]){
      const result=response();
      await handler.middleware(request(path,method),result as any,()=>{delegations++;});
      assert.equal(result.statusCode,bookingTestEmail?200:403);
    }
    for(const [path,method] of [['/api/booking/requests/test-reference/checkout','POST'],['/api/booking/requests/test-reference','DELETE'],['/api/recovery/capture','POST']]){
      const result=response();
      await handler.middleware(request(path,method),result as any,()=>{delegations++;});
      assert.equal(result.statusCode,403);
    }
    assert.equal(delegations,bookingTestEmail?2:0);
  }
});
test('capture validates the existing signed expiry without accepting tamper or cross-secret cookies',()=>{
  const now=Date.parse('2026-12-03T12:00:00Z'),nonce='a'.repeat(32),value=nonce+'.'+(now+3600000),signature=crypto.createHmac('sha256',secret).update(value).digest('base64url'),request={get:()=>`kraken_capture=${value}.${signature}`};
  assert.equal(validChatTestCapture(request as any,secret,now),true);
  assert.equal(validChatTestCapture(request as any,secret,now+3600000),false);
  assert.equal(validChatTestCapture(request as any,'other-secret-synthetic-long-enough',now),false);
  assert.equal(validChatTestCapture({get:()=>`kraken_capture=${value}.tampered`}as any,secret,now),false);
});
