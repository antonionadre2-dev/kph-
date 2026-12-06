import test from 'node:test';
import assert from 'node:assert/strict';
import {createDashboardFailureMonitor,createFirestoreDashboardFailureState} from '../server/dashboard-failure-alert.ts';
import {createDashboardHandler} from '../server/dashboard.ts';
import {DashboardError} from '../server/dashboard-domain.ts';
import {phase1MemoryFirestore} from './fixtures/phase1-memory-firestore.ts';

function monitor(durable=true){const f=phase1MemoryFirestore(),messages:any[]=[],accepted:any[]=[],providerKeys=new Map<string,{at:number;message:any;id:string}>();let now=Date.parse('2026-12-05T10:00:00Z');
 const options={state:durable?createFirestoreDashboardFailureState(f.db,'TEST'):undefined,send:async(message:any)=>{messages.push(message);const previous=providerKeys.get(message.idempotencyKey);if(previous&&now-previous.at<24*3600000){assert.deepEqual(message,previous.message,'provider idempotency requires byte-equivalent fields');return{id:previous.id};}const id='synthetic-email-'+accepted.length;accepted.push(message);providerKeys.set(message.idempotencyKey,{at:now,message,id});return{id};},from:'Kraken <kai@krakenpfm.ch>',recipient:'owner@example.test',allowedRecipients:['owner@example.test'],origin:'https://kraken-test.example',mode:'test' as const,clock:()=>now};
 return{...f,options,messages,accepted,setNow:(value:number)=>{now=value;},get now(){return now;},service:createDashboardFailureMonitor(options)};
}
test('three failures notify once across instances and a new rolling-hour claim is not suppressed for 24 hours',async()=>{
 const f=monitor();await f.service.observe();f.setNow(f.now+1000);await f.service.observe();
 const second=createDashboardFailureMonitor(f.options);f.setNow(f.now+1000);assert.equal((await second.observe()).notice,'sent');assert.equal(f.messages.length,1);
 const first=[...f.values.values()][0];assert.equal(first.lastNoticeAt,f.now);assert.match(first.lastNoticeId,/^[a-f0-9-]{36}$/);
 assert.ok(f.messages[0].idempotencyKey.endsWith(':hourly-v2:'+first.lastNoticeId));
 for(let i=0;i<20;i++)await f.service.observe();assert.equal(f.messages.length,1);
 f.setNow(f.now+3600001);for(let i=0;i<3;i++)await second.observe();assert.equal(f.messages.length,2);
 assert.equal(f.accepted.length,2,'each committed hour has its own key inside the same provider 24-hour window');
 assert.notEqual(f.messages[0].idempotencyKey,f.messages[1].idempotencyKey);
 const envelope=({idempotencyKey,...message}:any)=>message;
 assert.deepEqual(envelope(f.messages[0]),envelope(f.messages[1]),'the envelope is deterministic and contains no observation timestamp');
 await f.options.send(structuredClone(f.messages[1]));assert.equal(f.accepted.length,2,'a transport retry of the same envelope stays idempotent');
 assert.ok(f.messages.every(row=>row.to==='owner@example.test'&&row.subject.startsWith('[TEST]')));
});
test('the rolling cooldown crosses 12:59 and 13:01 without calendar-bucket duplicates',async()=>{
 const f=monitor();const start=Date.parse('2026-12-05T12:59:00Z');f.setNow(start);for(let i=0;i<3;i++)await f.service.observe();
 for(const at of [Date.parse('2026-12-05T13:01:00Z'),start+3600000-1]){
  f.setNow(at);const other=createDashboardFailureMonitor(f.options);for(let i=0;i<3;i++)await other.observe();assert.equal(f.messages.length,1);
 }
 f.setNow(start+3600000);assert.equal((await f.service.observe()).notice,'sent');assert.equal(f.accepted.length,2);
 assert.match(f.messages[0].text,/una hora/);assert.doesNotMatch(f.messages[0].text,/24 horas|12:59|13:01|Aviso de la hora/);
});
test('concurrent processes reserve only one persistent claim and one provider envelope',async()=>{
 const f=monitor(),services=Array.from({length:30},()=>createDashboardFailureMonitor(f.options));
 const results=await Promise.all(services.map(service=>service.observe()));
 assert.equal(results.filter(result=>result.notice==='sent').length,1);assert.equal(f.messages.length,1);assert.equal(f.accepted.length,1);
 assert.equal([...f.values.values()].length,1);const row=[...f.values.values()][0];assert.equal(row.failures.length,3);assert.equal(row.lastNoticeAt,f.now);
 assert.ok(f.messages[0].idempotencyKey.endsWith(row.lastNoticeId));
});
test('old failures expire and the five-minute boundary requires fresh observations',async()=>{
 const f=monitor();await f.service.observe();f.setNow(f.now+300001);await f.service.observe();await f.service.observe();assert.equal(f.messages.length,0);await f.service.observe();assert.equal(f.messages.length,1);
 const exact=monitor();await exact.service.observe();exact.setNow(exact.now+300000);await exact.service.observe();await exact.service.observe();assert.equal(exact.messages.length,0);await exact.service.observe();assert.equal(exact.messages.length,1);
});
test('cold outage processes never send without a durable reservation and report only local threshold observations',async()=>{
 const f=monitor(false);f.setNow(Date.parse('2026-12-05T12:59:00Z'));
 assert.deepEqual(await f.service.observe(),{observed:true,notice:'deferred',storage:'process',thresholdReached:false});
 await f.service.observe();const threshold=await f.service.observe();assert.ok('thresholdReached' in threshold);assert.equal(threshold.thresholdReached,true);
 f.setNow(Date.parse('2026-12-05T13:01:00Z'));const cold=createDashboardFailureMonitor(f.options);for(let i=0;i<20;i++)assert.equal((await cold.observe()).notice,'deferred');
 assert.equal(f.messages.length,0);assert.equal(f.values.size,0,'there is no invented durable queue or reservation during an outage');
 const recovered=createDashboardFailureMonitor({...f.options,state:createFirestoreDashboardFailureState(f.db,'TEST')});
 for(let i=0;i<3;i++)await recovered.observe();assert.equal(f.messages.length,1);assert.equal(f.accepted.length,1);
});
test('datastore failure and recovery preserve a claim made before the outage',async()=>{
 const f=monitor();const start=Date.parse('2026-12-05T12:59:00Z');f.setNow(start);for(let i=0;i<3;i++)await f.service.observe();
 const unavailable=createDashboardFailureMonitor({...f.options,state:{observe:async()=>{throw Error('PRIVATE STORE FAILURE');}}});
 f.setNow(start+120000);for(let i=0;i<10;i++)assert.equal((await unavailable.observe()).notice,'deferred');assert.equal(f.messages.length,1);
 const recovered=createDashboardFailureMonitor(f.options);for(let i=0;i<3;i++)assert.equal((await recovered.observe()).notice,'not_due');assert.equal(f.messages.length,1);
 f.setNow(start+3600000);for(let i=0;i<3;i++)await recovered.observe();assert.equal(f.accepted.length,2);
});
test('legacy lastNoticeAt keeps its rolling cooldown without a claim ID or calendar reset',async()=>{
 const f=monitor();await f.service.observe();const key=[...f.values.keys()][0],lastNoticeAt=f.now-1800000;
 f.values.set(key,{failures:[],lastNoticeAt,updatedAt:lastNoticeAt});
 for(let i=0;i<3;i++)await f.service.observe();assert.equal(f.messages.length,0);assert.equal(f.values.get(key).lastNoticeAt,lastNoticeAt);assert.equal(f.values.get(key).lastNoticeId,undefined);
 f.setNow(lastNoticeAt+3600000);for(let i=0;i<3;i++)await f.service.observe();assert.equal(f.messages.length,1);assert.equal(f.values.get(key).lastNoticeAt,f.now);assert.match(f.values.get(key).lastNoticeId,/^[a-f0-9-]{36}$/);
});
test('a future or malformed stored cooldown is never cleared to obtain a fresh provider key',async()=>{
 for(const previous of [{failures:[],lastNoticeAt:'unknown'},{failures:[NaN]},{failures:[],lastNoticeAt:1,lastNoticeId:'not-an-id'}]){
  const f=monitor();await f.service.observe();const key=[...f.values.keys()][0];f.values.set(key,previous);
  for(let i=0;i<3;i++)assert.equal((await f.service.observe()).notice,'deferred');assert.equal(f.messages.length,0);assert.deepEqual(f.values.get(key),previous);
 }
 const f=monitor();await f.service.observe();const key=[...f.values.keys()][0],future=f.now+3600000;f.values.set(key,{failures:[],lastNoticeAt:future});
 for(let i=0;i<3;i++)assert.equal((await f.service.observe()).notice,'not_due');assert.equal(f.messages.length,0);assert.equal(f.values.get(key).lastNoticeAt,future);
});
test('send timeout or an unknown provider response never frees the reserved hour or creates a new retry key',async()=>{
 for(const outcome of ['timeout-after-acceptance','unknown','empty-id']){
  const f=monitor(),send=outcome==='timeout-after-acceptance'?async(message:any)=>{await f.options.send(message);throw Error('PRIVATE TIMEOUT');}:async(message:any)=>{f.messages.push(message);return outcome==='unknown'?{}:{id:''};};
  const service=createDashboardFailureMonitor({...f.options,send});let result;for(let i=0;i<3;i++)result=await service.observe();
  assert.equal(result!.notice,'unknown');assert.equal(f.messages.length,1);const id=f.messages[0].idempotencyKey;
  const cold=createDashboardFailureMonitor({...f.options,send});for(let i=0;i<20;i++)await cold.observe();assert.equal(f.messages.length,1);assert.equal(f.messages[0].idempotencyKey,id);
  f.setNow(f.now+3600000);for(let i=0;i<3;i++)await cold.observe();assert.equal(f.messages.length,2);assert.notEqual(f.messages[1].idempotencyKey,id);
 }
});
test('malformed, process, stale and future claim shapes fail closed before calling the sender',async()=>{
 const f=monitor(),valid={notify:true,hour:Math.floor(f.now/3600000),storage:'durable',claimId:'a2588419-dc2d-456c-a9c7-6984053e397e',claimedAt:f.now};
 const malformed=[null,[],{},true,{...valid,notify:'true'},{...valid,storage:'process'},{...valid,hour:valid.hour+1},{...valid,claimId:'invented'},
  {...valid,claimId:undefined},{...valid,claimedAt:undefined},{...valid,claimedAt:f.now-1},{...valid,claimedAt:f.now+1},{...valid,claimedAt:f.now+.5},{...valid,claimedAt:NaN},
  {...valid,claimedAt:Infinity},{...valid,unexpected:true},{...valid,notify:false}];
 for(const value of malformed){const service=createDashboardFailureMonitor({...f.options,state:{observe:async()=>value as any}});assert.equal((await service.observe()).notice,'deferred');}
 assert.equal(f.messages.length,0);
 // Structural injection remains a trusted server-only test seam, not a browser capability.
 const trusted=createDashboardFailureMonitor({...f.options,state:{observe:async()=>valid as any}});assert.equal((await trusted.observe()).notice,'sent');assert.equal(f.messages.length,1);
});
test('invalid clocks do not contact the ledger and delayed committed claims are not sent after suspension',async()=>{
 const f=monitor();let ledgerCalls=0;
 for(const value of [NaN,Infinity,-1,1.5]){
  const service=createDashboardFailureMonitor({...f.options,clock:()=>value,state:{observe:async()=>{ledgerCalls++;throw Error('MUST NOT RUN');}}});assert.equal((await service.observe()).notice,'deferred');
 }
 assert.equal(ledgerCalls,0);assert.equal(f.messages.length,0);
 const durable=f.options.state!;let delay=true;
 const service=createDashboardFailureMonitor({...f.options,state:{async observe(now){const claim=await durable.observe(now);if(claim.notify&&delay)f.setNow(now+60001);return claim;}}});
 await service.observe();await service.observe();const claimedAt=f.now;assert.equal((await service.observe()).notice,'deferred');assert.equal(f.messages.length,0);assert.equal([...f.values.values()][0].lastNoticeAt,claimedAt);
 delay=false;for(let i=0;i<3;i++)assert.equal((await service.observe()).notice,'not_due');
 f.setNow(claimedAt+3600000);for(let i=0;i<3;i++)await service.observe();assert.equal(f.messages.length,1);
});
test('failure notices cannot choose an unapproved destination or origin and have stable provider keys',async()=>{
 const f=monitor();assert.throws(()=>createDashboardFailureMonitor({...f.options,recipient:'customer@example.test'}),/NOT_CONFIGURED/);
 assert.throws(()=>createDashboardFailureMonitor({...f.options,origin:'https://kraken-test.example/path'}),/NOT_CONFIGURED/);
 for(let i=0;i<3;i++)await f.service.observe();assert.match(f.messages[0].idempotencyKey,/^dashboard-health:/);assert.doesNotMatch(JSON.stringify(f.messages),/Bearer|uid|stack|password/i);
});
function handlerFixture(fail=false){let reads=0,rate=0,alerts=0;const runtime:any={origin:'https://kraken-test.example',store:{consumeRate:async()=>{rate++;return false;}},dashboard:{load:async()=>{reads++;if(fail)throw Object.assign(Error('TEST private details'),{code:8});return{session:{uid:'testOwner'}};}},dashboardFailure:{observe:async()=>{alerts++;}}};
 const handler=createDashboardHandler({getRuntime:async()=>runtime,getAuth:async()=>({verifyIdToken:async()=>({uid:'testOwner',email:'antonionadre2@gmail.com',email_verified:true})}),validCapture:()=>true});
 async function invoke(method='GET',path='/api/kraken-dashboard/dashboard'){
  const headers:any={Authorization:'Bearer synthetic.firebase.token.long-enough',Origin:runtime.origin,'Idempotency-Key':'test-phase1-key'};
  const res:any={statusCode:200,headers:{},set(value:any){Object.assign(this.headers,value);return this;},status(value:number){this.statusCode=value;return this;},json(body:any){this.body=body;return this;}};
  const original=console.error;console.error=()=>{};try{await handler({method,path,get:(name:string)=>headers[name],body:{},query:{},is:()=>true} as any,res,()=>{});}finally{console.error=original;}return res;
 }
 return{invoke,get stats(){return{reads,rate,alerts};}};
}
test('twenty ordinary TEST dashboard reads do not consume the mutation rate limiter',async()=>{
 const f=handlerFixture();for(let i=0;i<20;i++)assert.equal((await f.invoke()).statusCode,200);assert.deepEqual(f.stats,{reads:20,rate:0,alerts:0});
});
test('data-load failures report once per request, while a real mutation limit uses 429 and Retry-After',async()=>{
 const f=handlerFixture(true);for(let i=0;i<3;i++){const res=await f.invoke();assert.equal(res.statusCode,503);assert.equal(res.body.error.code,'DATA_SERVICE_QUOTA_EXCEEDED');assert.doesNotMatch(JSON.stringify(res.body),/private details/);}assert.equal(f.stats.alerts,3);
 const g=handlerFixture(),limited=await g.invoke('POST','/api/kraken-dashboard/profile');assert.equal(limited.statusCode,429);assert.equal(limited.headers['Retry-After'],'60');assert.equal(limited.body.error.message,'Bitte versuchen Sie es in einer Minute erneut.');assert.equal(g.stats.alerts,0);
});
