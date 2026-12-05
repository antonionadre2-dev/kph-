import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {createServer} from 'node:http';
import {createChatStore,CHAT_COLLECTIONS as C} from '../server/chat-store.ts';
import {createChatService} from '../server/chat-service.ts';
import {createChatHandler} from '../server/chat-handler.ts';
import {createChatProductionAuth} from '../server/chat-production-runtime.ts';
import {createChatApplicationIntegration} from '../server/chat-integration.ts';
import {CHAT_TEST_MAIL_WEBHOOK} from '../server/chat-connected-routes.ts';
import {buildAdminWorkday,buildAdminUnansweredQueue} from '../server/dashboard-workday.ts';
import {readChatProductionServerConfig,CHAT_PRODUCTION_PROJECT,CHAT_PRODUCTION_DATABASE,CHAT_PRODUCTION_ORIGIN} from '../server/chat-production-config.ts';
import {createChatClient} from '../src/chat/client.ts';
import {customerTestDatabase} from './helpers/dashboard-customer-runtime.ts';
const stamp='2026-12-05T12:00:00.000Z',clock=()=>Date.parse(stamp);
const env={KRAKEN_CHAT_PRODUCTION_ENABLED:'true',VERCEL_ENV:'production',BOOKING_ENABLED:'true',PAYREXX_MODE:'live',BOOKING_FIREBASE_PROJECT_ID:CHAT_PRODUCTION_PROJECT,BOOKING_FIREBASE_DATABASE_ID:CHAT_PRODUCTION_DATABASE,APP_URL:CHAT_PRODUCTION_ORIGIN,BOOKING_TOKEN_SECRET:'phase5-local-static-secret-'.repeat(2)};
const owner={uid:'owner',email:'owner@example.test',name:'Local Owner',verified:true,admin:true,locale:'es'},customer={...owner,uid:'client',email:'client@example.test',name:'Client',admin:false};
function fixture(){
 const memory=customerTestDatabase();Object.assign(memory.db,{projectId:CHAT_PRODUCTION_PROJECT,databaseId:CHAT_PRODUCTION_DATABASE});
 const config=readChatProductionServerConfig(env)!,store=createChatStore(memory.db,config),chat=createChatService({store,mode:'live',productionConfig:config,clock});
 const put=(collection:string,id:string,value:any)=>memory.values.set(collection+'/'+id,structuredClone(value));
 const conversation=(uid:string,extra:any={})=>put(C.conversations,uid,{id:uid,ownerUid:uid,name:'Person '+uid,needsReply:true,isTest:false,updatedAt:stamp,lastText:'Local synthetic message',...extra});
 return{...memory,config,store,chat,put,conversation};
}
async function localServer(app:express.Express){const server=createServer(app);await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));return{origin:'http://127.0.0.1:'+(server.address() as any).port,close:async()=>{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}};}

test('chat-only canonical queue shares phase3 TEST/name/email rules, ordering and needsReply semantics without financial reads',async()=>{
 const f=fixture();
 f.conversation('later',{updatedAt:'2026-12-05T12:01:00.000Z',unreadAdmin:0});f.conversation('earlier',{updatedAt:'2026-12-04T12:00:00.000Z'});f.conversation('read-but-unanswered',{unreadAdmin:0});f.conversation('answered',{needsReply:false});
 f.conversation('test-flag',{isTest:true});f.conversation('test-name',{name:'  TEST customer'});f.conversation('test-profile');f.conversation('test-email');f.conversation('wrong-owner',{ownerUid:'someone-else'});f.conversation('unknown-env',{isTest:undefined});
 f.put('kraken_dashboard_profiles','test-profile',{id:'test-profile',name:'TEST old identity',email:'real@example.test',isTest:false});f.put('kraken_dashboard_profiles','test-email',{id:'test-email',name:'Regular',email:'TEST@EXAMPLE.COM',isTest:false});
 f.put('kraken_dashboard_profiles','later',{id:'later',name:'Person later',email:'later@example.test',isTest:false});
 f.put('kraken_bookings','financial-must-not-read',{ownerUid:'later',payment:{amountPaidCents:999999}});
 const rows=[...f.values].filter(([key])=>key.startsWith(C.conversations+'/')).map(([,row])=>row),profiles=[...f.values].filter(([key])=>key.startsWith('kraken_dashboard_profiles/')).map(([,row])=>row);
 const expected=buildAdminWorkday({records:[],bookings:[],conversations:rows,profiles,mailIncidentBookingIds:[],now:clock()});f.resetMetrics();const queue=await f.chat.adminQueue(owner);
 assert.equal(queue.version,1);assert.equal(queue.generatedAt,stamp);assert.equal(queue.unanswered,3);assert.deepEqual(queue.queue,expected.queues.unanswered);assert.deepEqual(queue.queue?.map(row=>row.customerId),['earlier','read-but-unanswered','later']);
 assert.equal(f.metrics.writes,0);assert.equal(f.metrics.reads.some(row=>row.collection==='kraken_bookings'||row.key?.startsWith('kraken_bookings/')),false);assert.equal(f.metrics.reads.some(row=>row.collection==='kraken_dashboard_profiles'),false);
 const conversationRead=f.metrics.reads.find(row=>row.collection===C.conversations);assert.equal(conversationRead.bound,501);assert.deepEqual(conversationRead.fields,['id','ownerUid','name','updatedAt','lastText','needsReply','isTest']);
 const profileReads=f.metrics.reads.filter(row=>row.key?.startsWith('kraken_dashboard_profiles/')).map(row=>row.key);assert.equal(profileReads.length,5);assert.equal(profileReads.some(key=>/\/(?:answered|test-flag|test-name|wrong-owner|unknown-env)$/.test(key)),false);
});

test('canonical queue does not silently truncate to inbox latest200, stays unknown on incomplete/unavailable reads and excludes TEST rows in TEST mode',async()=>{
 const f=fixture();for(let n=0;n<205;n++)f.conversation('client-'+String(n).padStart(3,'0'));assert.equal((await f.chat.adminQueue(owner)).unanswered,205);
 for(let n=205;n<501;n++)f.conversation('client-'+String(n).padStart(3,'0'));assert.deepEqual(await f.chat.adminQueue(owner),{version:1,generatedAt:stamp,unanswered:null,queue:null});
 const absent={...f.store,adminConversations:undefined};assert.equal((await createChatService({store:absent,mode:'test',clock}).adminQueue(owner)).unanswered,null);
 const failed={...f.store,adminConversations:async()=>{throw Error('Local unavailable metadata');}};assert.equal((await createChatService({store:failed,mode:'test',clock}).adminQueue(owner)).queue,null);
 const profileFailed={...f.store,adminConversations:async()=>[{id:'client',ownerUid:'client',isTest:false,needsReply:true}],get:async(c:string,id:string)=>{if(c==='kraken_dashboard_profiles')throw Error('Local profile unavailable');return f.store.get(c,id);}};
 assert.equal((await createChatService({store:profileFailed,mode:'test',clock}).adminQueue(owner)).unanswered,null);
 const testOnly={...f.store,adminConversations:async()=>[{id:'client',ownerUid:'client',isTest:true,needsReply:true}]};assert.equal((await createChatService({store:testOnly,mode:'test',clock}).adminQueue(owner)).unanswered,0);
 assert.equal(buildAdminUnansweredQueue(null,[]),null);await assert.rejects(f.chat.adminQueue(customer),{code:'FORBIDDEN'});await assert.rejects(f.chat.adminQueue({...owner,verified:false}),{code:'SESSION_REQUIRED'});
});

test('queue HTTP read requires current verified staff and never accepts customer/forged roles, changed identity or browser membership',async()=>{
 const f=fixture();f.conversation('client');let fresh:any={uid:owner.uid,email:owner.email,emailVerified:true,disabled:false,customClaims:{admin:true}},authReads=0;
 const auth=createChatProductionAuth({verifyIdToken:async()=>({uid:owner.uid,email:owner.email,email_verified:true,admin:true}),getUser:async()=>{authReads++;return fresh;}});
 const app=express();app.use(createChatHandler({getRuntime:async()=>({chat:f.chat,mode:'live',config:f.config,origin:CHAT_PRODUCTION_ORIGIN}),getAuth:async()=>auth,validCapture:()=>{throw Error('No CSRF/capture needed for this read');}}));const local=await localServer(app),url=local.origin+'/api/kraken-dashboard/chat/admin-queue',headers={Authorization:'Bearer phase5-local-token-valid-123456'};
 try{
  assert.equal((await fetch(url)).status,401);assert.equal(authReads,0);assert.equal((await fetch(url,{headers})).status,200);assert.equal(authReads,1);
  fresh={...fresh,customClaims:{admin:false}};assert.equal((await fetch(url,{headers})).status,403);
  fresh={...fresh,email:'changed@example.test',customClaims:{admin:true}};assert.equal((await fetch(url,{headers})).status,401);
  fresh={...fresh,email:owner.email,emailVerified:false};assert.equal((await fetch(url,{headers})).status,401);
  fresh={...fresh,emailVerified:true,disabled:true};assert.equal((await fetch(url,{headers})).status,401);
  fresh={...fresh,disabled:false};assert.equal((await fetch(url+'?conversationId=somebody-else&admin=true',{headers})).status,400);
  assert.equal(f.metrics.writes,0);assert.equal(f.metrics.reads.some(row=>row.collection==='kraken_bookings'),false);
 }finally{await local.close();}
});

test('browser queue contract validates canonical count/queue agreement and unknown availability without deriving a count',async()=>{
 let response:any={version:1,generatedAt:stamp,unanswered:null,queue:null},path='';const person={uid:owner.uid,getIdToken:async()=>'local-token'};
 const client=createChatClient({uid:owner.uid,identity:()=>person,origin:'http://127.0.0.1:4359',app:{options:{projectId:'demo-kraken-chat-phase5'}} as any,fetcher:async(input:any)=>{path=String(input);return Response.json({data:response});}});
 assert.equal((await client.adminQueue!()).unanswered,null);assert.match(path,/\/chat\/admin-queue$/);response={...response,unanswered:0,queue:[]};assert.equal((await client.adminQueue!()).unanswered,0);
 response={...response,unanswered:1};await assert.rejects(client.adminQueue!(),{code:'INVALID_SERVER_DATA'});response={...response,unanswered:null};await assert.rejects(client.adminQueue!(),{code:'INVALID_SERVER_DATA'});
 response={...response,unanswered:1,queue:[{conversationId:'client',customerId:'other',name:'Other',updatedAt:stamp,lastText:'x'}]};await assert.rejects(client.adminQueue!(),{code:'INVALID_SERVER_DATA'});
});

test('LIVE inbound webhook returns static503 before body parsing/auth/runtime/providers with email both enabled and disabled',async()=>{
 for(const extra of[{}, {KRAKEN_CHAT_PRODUCTION_EMAIL_ENABLED:'true'}, {KRAKEN_CHAT_PRODUCTION_SCHEDULER_ENABLED:'true'}]){
  let runtimeCalls=0,bodyParserCalls=0,authenticatedCalls=0;
  const integration=createChatApplicationIntegration({env:{...env,...extra},getBookingRuntime:async()=>{runtimeCalls++;throw Error('Runtime must not initialize');}}),early:any[]=[];
  integration.mountEarly({use:(...args:any[])=>early.push(args),get:()=>{},post:()=>{}} as any);
  const exact=early[0][0];let status=0,result:any;const request:any={path:CHAT_TEST_MAIL_WEBHOOK};Object.defineProperty(request,'body',{get(){throw Error('Request body must not be read');}});
  exact(request,{set(){return this;},status(value:number){status=value;return this;},json(value:any){result=value;return this;}},()=>{throw Error('Exact route must not fall through');});assert.equal(status,503);assert.equal(result.error.code,'CHAT_RECEIVING_NOT_CONFIGURED');assert.equal(runtimeCalls,0);let passed=0;exact({path:CHAT_TEST_MAIL_WEBHOOK+'/extra'},{} as any,()=>passed++);assert.equal(passed,1);
  const app=express();integration.mountEarly(app);app.use((_req,_res,next)=>{bodyParserCalls++;next();});app.use(express.json({limit:'1b'}));app.use((_req,_res,next)=>{authenticatedCalls++;next();});integration.mountAuthenticated(app);const local=await localServer(app);
  try{for(const method of['GET','POST','PUT']){const response=await fetch(local.origin+CHAT_TEST_MAIL_WEBHOOK,{method,...(method==='GET'?{}:{headers:{'Content-Type':'application/json'},body:'{malformed-not-even-json-and-larger-than-limit'})});assert.equal(response.status,503);assert.equal((await response.json()).error.code,'CHAT_RECEIVING_NOT_CONFIGURED');assert.match(response.headers.get('Cache-Control')||'',/no-store/);}assert.equal(runtimeCalls,0);assert.equal(bodyParserCalls,0);assert.equal(authenticatedCalls,0);}finally{await local.close();}
 }
});
