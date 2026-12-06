import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {createConnectedTestDashboardAlertTransport,createConnectedTestDashboardFailureMonitor,DASHBOARD_CONNECTED_TEST_ALERT_SCOPE} from '../server/dashboard-failure-alert-connected-test.ts';
import {phase1MemoryFirestore} from './fixtures/phase1-memory-firestore.ts';

const scope=DASHBOARD_CONNECTED_TEST_ALERT_SCOPE,key='re_TEST_fake_key_for_dashboard_contract_only';
const providerId='9529fa2c-59dc-4683-9539-a77d37f47222',claimId='5acbc08b-bcfa-428f-9d79-433f42ab0660';
const hash=(value:string)=>crypto.createHash('sha256').update(value).digest('hex');
function fixture(){
 const memory=phase1MemoryFirestore(),db=Object.assign(memory.db,{projectId:scope.projectId,databaseId:scope.databaseId});
 const env:NodeJS.ProcessEnv={KRAKEN_DASHBOARD_TEST_ALERTS_ENABLED:'true',KRAKEN_CHAT_TEST_ENABLED:'true',KRAKEN_CHAT_TEST_EMAIL_ENABLED:'true',
  KRAKEN_CHAT_TEST_PROJECT_ID:scope.projectId,BOOKING_FIREBASE_PROJECT_ID:scope.projectId,KRAKEN_CHAT_TEST_DATABASE_ID:scope.databaseId,BOOKING_FIREBASE_DATABASE_ID:scope.databaseId,
  KRAKEN_CHAT_TEST_ORIGIN:scope.origin,APP_URL:scope.origin,PAYREXX_MODE:'test',BOOKING_ENABLED:'true',BOOKING_TOKEN_SECRET:'synthetic-capture-secret-'+ 'x'.repeat(32),
  FIREBASE_SERVICE_ACCOUNT_JSON:JSON.stringify({type:'service_account',project_id:scope.projectId,client_email:`unit@${scope.projectId}.iam.gserviceaccount.com`,private_key:'-----BEGIN PRIVATE KEY-----synthetic-not-a-key'}),
  KRAKEN_CHAT_TEST_ALLOWED_EMAILS:JSON.stringify([scope.recipient,'antonionadre2+kraken-chat-test@gmail.com']),KRAKEN_CHAT_TEST_OWNER_EMAIL:scope.recipient,
  KRAKEN_CHAT_TEST_EMAIL_FROM:'kai@krakenpfm.ch',KRAKEN_CHAT_TEST_REPLY_DOMAIN:'kraken-test.resend.app',KRAKEN_CHAT_TEST_RESEND_SEND_API_KEY:key};
 const message={from:'Kraken PFM TEST <kai@krakenpfm.ch>',to:scope.recipient,subject:'[TEST] Prueba de aviso técnico',text:'Prueba controlada con fallos simulados; no es una incidencia real.',html:'<p>Prueba controlada con fallos simulados; no es una incidencia real.</p>',
  idempotencyKey:`dashboard-health:${hash(scope.origin+':test').slice(0,20)}:hourly-v2:${claimId}`};
 return{...memory,db,env,message};
}
const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});

test('disabled monitor reads only its switch and never inspects env, database or provider',()=>{
 const accessed:string[]=[];const env=new Proxy({},{get(_target,name){accessed.push(String(name));if(name!=='KRAKEN_DASHBOARD_TEST_ALERTS_ENABLED')throw Error('UNEXPECTED_ENV_READ');return 'false';}});
 const db=new Proxy({},{get(){throw Error('UNEXPECTED_DATABASE_READ');}});
 assert.equal(createConnectedTestDashboardFailureMonitor({env:env as any,db:db as any,fetcher:async()=>{throw Error('UNEXPECTED_REQUEST');}}),undefined);
 assert.deepEqual(accessed,['KRAKEN_DASHBOARD_TEST_ALERTS_ENABLED']);
 const f=fixture();assert.throws(()=>createConnectedTestDashboardAlertTransport({...f,env:{...f.env,KRAKEN_DASHBOARD_TEST_ALERTS_ENABLED:'false'}}),{code:'DASHBOARD_TEST_ALERT_NOT_ENABLED'});
});

test('TEST transport and monitor reject production, alternate scopes, inherited generic providers and invalid mail settings',()=>{
 const f=fixture();
 for(const change of [{VERCEL_ENV:'production'},{PAYREXX_MODE:'live'},{RESEND_API_KEY:key},{RESEND_SCHEDULING_API_KEY:key},{PAYREXX_INSTANCE:'production'},
  {KRAKEN_CHAT_TEST_PROJECT_ID:'vivid-kite-477020-h6',BOOKING_FIREBASE_PROJECT_ID:'vivid-kite-477020-h6'},
  {KRAKEN_CHAT_TEST_PROJECT_ID:'kraken-chat-test-20261203',BOOKING_FIREBASE_PROJECT_ID:'kraken-chat-test-20261203'},
  {KRAKEN_CHAT_TEST_ORIGIN:'https://krakenpfm.ch',APP_URL:'https://krakenpfm.ch'},{KRAKEN_CHAT_TEST_ORIGIN:'https://another-test.vercel.app',APP_URL:'https://another-test.vercel.app'},
  {KRAKEN_CHAT_TEST_DATABASE_ID:'chat-test-other',BOOKING_FIREBASE_DATABASE_ID:'chat-test-other'},
  {KRAKEN_CHAT_TEST_EMAIL_ENABLED:'false'},{KRAKEN_CHAT_TEST_OWNER_EMAIL:'antonionadre2+kraken-chat-test@gmail.com'},
  {KRAKEN_CHAT_TEST_EMAIL_FROM:'mail@unapproved.example'},{KRAKEN_CHAT_TEST_RESEND_SEND_API_KEY:''}]){
  assert.throws(()=>createConnectedTestDashboardAlertTransport({...f,env:{...f.env,...change}}));
  assert.throws(()=>createConnectedTestDashboardFailureMonitor({...f,env:{...f.env,...change}}));
 }
 for(const change of [{projectId:'vivid-kite-477020-h6'},{databaseId:'unapproved'}])assert.throws(()=>createConnectedTestDashboardAlertTransport({...f,db:{...f.db,...change}}));
});

test('transport sends only the primary owner to fixed Resend API with isolated headers and unchanged idempotency',async()=>{
 const f=fixture(),requests:any[]=[];
 // A receive/full-access key is neither required nor read by this sender.
 Object.defineProperty(f.env,'KRAKEN_CHAT_TEST_RESEND_RECEIVE_API_KEY',{get(){throw Error('FULL_ACCESS_MUST_NOT_BE_READ');}});
 const send=createConnectedTestDashboardAlertTransport({...f,fetcher:async(url,init)=>{requests.push({url,init});return json({id:providerId});}});
 assert.deepEqual(await send(f.message),{id:providerId});assert.equal(requests.length,1);const {url,init}=requests[0];
 assert.equal(url,'https://api.resend.com/emails');assert.equal(init.method,'POST');assert.equal(init.redirect,'error');assert.ok(init.signal instanceof AbortSignal);
 assert.equal(init.headers.Authorization,'Bearer '+key);assert.equal(init.headers['Idempotency-Key'],f.message.idempotencyKey);
 const body=JSON.parse(init.body);assert.deepEqual(body.to,[scope.recipient]);assert.equal(body.from,f.message.from);assert.equal(body.subject,f.message.subject);
 assert.equal(body.headers['Auto-Submitted'],'auto-generated');assert.deepEqual(body.tags,[{name:'environment',value:'kraken_chat_test'},{name:'kind',value:'dashboard_failure_test'}]);
 assert.equal(f.env.RESEND_API_KEY,undefined);assert.equal(f.env.BOOKING_EMAIL_FROM,undefined);assert.equal(f.values.size,0,'checking suppression never writes a ledger or outbox');
});

test('Resend UUID v7 acceptance does not loosen v4 reservation IDs or malformed provider IDs',async()=>{
 const f=fixture(),v7='01a24bfc-3ecf-7d9e-aa21-45e9ee326859';let requests=0;
 const send=createConnectedTestDashboardAlertTransport({...f,fetcher:async()=>{requests++;return json({id:v7});}});
 assert.deepEqual(await send(f.message),{id:v7});assert.equal(requests,1);
 await assert.rejects(send({...f.message,idempotencyKey:f.message.idempotencyKey.replace(claimId,v7)}),{code:'DASHBOARD_TEST_ALERT_MESSAGE_INVALID'});
 assert.equal(requests,1,'accepting the provider UUID must not authorize a differently shaped reservation');
 for(const id of [v7+'x',v7.replace('-7d9e-','-0d9e-'),v7.replace('-aa21-','-0a21-'),'00000000-0000-0000-0000-000000000000']){
  const malformed=createConnectedTestDashboardAlertTransport({...f,fetcher:async()=>json({id})});
  await assert.rejects(malformed(f.message),{code:'DASHBOARD_TEST_ALERT_OUTCOME_UNKNOWN'});
 }
});

test('recipient, sender, body and key tampering cannot reach the network or suppression datastore',async()=>{
 const f=fixture();let requests=0,reads=0;
 const originalCollection=f.db.collection;f.db.collection=(name:string)=>{const collection=originalCollection(name);return{...collection,doc:(id:string)=>{const ref=collection.doc(id);return{...ref,get:async()=>{reads++;return ref.get();}};}};};
 const send=createConnectedTestDashboardAlertTransport({...f,fetcher:async()=>{requests++;return json({id:providerId});}});
 const invalid=[null,[],{}, {...f.message,to:'customer@example.com'},{...f.message,to:'antonionadre2+kraken-chat-test@gmail.com'},
  {...f.message,from:'Other <kai@krakenpfm.ch>'},{...f.message,subject:'No TEST label'},{...f.message,subject:'[TEST] header\ninjection'},
  {...f.message,subject:'[TEST] '+'s'.repeat(200)},{...f.message,text:''},{...f.message,text:'x'.repeat(16001)},
  {...f.message,html:''},{...f.message,html:'x'.repeat(32001)},{...f.message,attachments:[]},{...f.message,replyTo:'someone@example.com'},
  {...f.message,idempotencyKey:'chat-test:'+'a'.repeat(64)},{...f.message,idempotencyKey:f.message.idempotencyKey.replace(':hourly-v2:',':stable-v1:')},
  {...f.message,idempotencyKey:f.message.idempotencyKey.replace(hash(scope.origin+':test').slice(0,20),'f'.repeat(20))},{...f.message,idempotencyKey:f.message.idempotencyKey+'-extra'}];
 for(const message of invalid)await assert.rejects(send(message),{code:'DASHBOARD_TEST_ALERT_MESSAGE_INVALID'});
 assert.equal(requests,0);assert.equal(reads,0);
});

test('both existing TEST chat and booking suppression prevent delivery',async()=>{
 for(const collection of ['kraken_chat_email_suppressions','kraken_booking_email_suppressions']){
  const f=fixture();f.values.set(collection+'/'+hash(scope.recipient),{isTest:true});let requests=0;
  const send=createConnectedTestDashboardAlertTransport({...f,fetcher:async()=>{requests++;return json({id:providerId});}});
  await assert.rejects(send(f.message),{code:'DASHBOARD_TEST_ALERT_RECIPIENT_SUPPRESSED'});assert.equal(requests,0);
 }
});

test('unavailable suppression fails closed before delivery without leaking datastore details',async()=>{
 const f=fixture(),collection=f.db.collection;let requests=0;
 f.db.collection=(name:string)=>name==='kraken_booking_email_suppressions'?{doc:()=>({get:async()=>{throw Error('PRIVATE DATABASE FAILURE');}})}:collection(name);
 const send=createConnectedTestDashboardAlertTransport({...f,fetcher:async()=>{requests++;return json({id:providerId});}});
 await assert.rejects(send(f.message),(error:any)=>error.code==='DASHBOARD_TEST_ALERT_SUPPRESSION_UNAVAILABLE'&&error.definitelyNotSent===true&&!error.message.includes('PRIVATE'));
 assert.equal(requests,0);
});

test('transport classifies rejected, malformed, oversized and uncertain responses without retry or provider data leaks',async()=>{
 const cases=[{response:()=>json({private:'SECRET'},403),code:'DASHBOARD_TEST_ALERT_PROVIDER_REJECTED',definite:true},
  {response:()=>json({},429),code:'DASHBOARD_TEST_ALERT_PROVIDER_REJECTED',definite:true},
  ...[()=>json({},500),()=>json({id:'not-a-provider-id'}),()=>json({}),()=>new Response('not json'),()=>json({id:providerId,oversized:'x'.repeat(16385)})].map(response=>({response,code:'DASHBOARD_TEST_ALERT_OUTCOME_UNKNOWN',definite:false}))];
 for(const item of cases){const f=fixture();let calls=0;const send=createConnectedTestDashboardAlertTransport({...f,fetcher:async()=>{calls++;return item.response();}});
  await assert.rejects(send(f.message),(error:any)=>error.code===item.code&&error.definitelyNotSent===item.definite&&!error.message.includes('SECRET'));assert.equal(calls,1);
 }
 for(const error of [new DOMException('PRIVATE timeout','TimeoutError'),Error('PRIVATE network detail')]){
  const f=fixture();let calls=0;const send=createConnectedTestDashboardAlertTransport({...f,fetcher:async()=>{calls++;throw error;}});
  await assert.rejects(send(f.message),(caught:any)=>caught.code==='DASHBOARD_TEST_ALERT_OUTCOME_UNKNOWN'&&!caught.message.includes('PRIVATE'));assert.equal(calls,1);
 }
});

test('committed hourly monitor shares the exact TEST scope and provider retries retain one envelope',async()=>{
 const f=fixture(),accepted=new Map<string,string>(),requests:any[]=[];let now=Date.parse('2026-12-06T09:00:00Z');
 const fetcher:typeof fetch=async(_url,init)=>{const key=(init!.headers as Record<string,string>)['Idempotency-Key'],body=String(init!.body);requests.push({key,body});if(accepted.has(key))assert.equal(accepted.get(key),body);else accepted.set(key,body);return json({id:providerId});};
 const monitor=createConnectedTestDashboardFailureMonitor({...f,clock:()=>now,fetcher})!;
 await monitor.observe();await monitor.observe();assert.equal((await monitor.observe()).notice,'sent');assert.equal(requests.length,1);
 const ledger=f.values.get('kraken_dashboard_health/'+hash(scope.origin+':test'));assert.equal(ledger.lastNoticeAt,now);assert.ok(requests[0].key.endsWith(ledger.lastNoticeId));
 const transport=createConnectedTestDashboardAlertTransport({...f,fetcher}),body=JSON.parse(requests[0].body);
 await transport({from:body.from,to:body.to[0],subject:body.subject,text:body.text,html:body.html,idempotencyKey:requests[0].key});assert.equal(accepted.size,1);
 const cold=createConnectedTestDashboardFailureMonitor({...f,clock:()=>now,fetcher})!;for(let i=0;i<20;i++)await cold.observe();assert.equal(requests.length,2);
 now+=3600000;await cold.observe();await cold.observe();assert.equal((await cold.observe()).notice,'sent');assert.equal(accepted.size,2);assert.equal(f.env.RESEND_API_KEY,undefined);
});

test('uncertain provider acceptance consumes the durable hour and does not retry on later failures',async()=>{
 const f=fixture();let calls=0;const now=Date.parse('2026-12-06T09:00:00Z');
 const monitor=createConnectedTestDashboardFailureMonitor({...f,clock:()=>now,fetcher:async()=>{calls++;throw Error('PRIVATE uncertain outcome');}})!;
 await monitor.observe();await monitor.observe();assert.equal((await monitor.observe()).notice,'unknown');for(let i=0;i<20;i++)await monitor.observe();assert.equal(calls,1);
 const row=f.values.get('kraken_dashboard_health/'+hash(scope.origin+':test'));assert.equal(row.lastNoticeAt,now);assert.ok(row.lastNoticeId);
});
