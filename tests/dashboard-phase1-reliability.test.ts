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
test('three failures within a rolling five minutes notify once, even across server instances',async()=>{
 const f=monitor();await f.service.observe();f.setNow(f.now+1000);await f.service.observe();
 const second=createDashboardFailureMonitor(f.options);f.setNow(f.now+1000);assert.equal((await second.observe()).notice,'sent');assert.equal(f.messages.length,1);
 for(let i=0;i<20;i++)await f.service.observe();assert.equal(f.messages.length,1);
 f.setNow(f.now+3600001);for(let i=0;i<3;i++)await second.observe();assert.equal(f.messages.length,2);
 assert.equal(f.accepted.length,1,'a later rolling-hour claim is conservatively deduplicated for 24 hours');
 f.setNow(f.now+24*3600000);for(let i=0;i<3;i++)await second.observe();assert.equal(f.accepted.length,2);
 assert.ok(f.messages.every(row=>row.to==='owner@example.test'&&row.subject.startsWith('[TEST]')));
});
test('two cold outage processes across an hour boundary and datastore recovery share one stable provider envelope',async()=>{
 const f=monitor(false);f.setNow(Date.parse('2026-12-05T11:59:00Z'));for(let i=0;i<3;i++)await f.service.observe();
 f.setNow(Date.parse('2026-12-05T12:01:00Z'));const cold=createDashboardFailureMonitor(f.options);for(let i=0;i<3;i++)await cold.observe();
 const recovered=createDashboardFailureMonitor({...f.options,state:createFirestoreDashboardFailureState(f.db,'TEST')});for(let i=0;i<3;i++)await recovered.observe();
 assert.equal(f.messages.length,3);assert.equal(new Set(f.messages.map(row=>row.idempotencyKey)).size,1);assert.deepEqual(f.messages[0],f.messages[1]);assert.deepEqual(f.messages[0],f.messages[2]);assert.equal(f.accepted.length,1);
 assert.match(f.messages[0].text,/mismo servidor/);assert.match(f.messages[0].text,/24 horas/);assert.doesNotMatch(f.messages[0].text,/11:59|12:01|Aviso de la hora/);
});
test('old failures expire; rejected store uses a clearly reported warm-process fallback',async()=>{
 const f=monitor();await f.service.observe();f.setNow(f.now+300001);await f.service.observe();await f.service.observe();assert.equal(f.messages.length,0);await f.service.observe();assert.equal(f.messages.length,1);
 const g=monitor(false);await g.service.observe();await g.service.observe();const result=await g.service.observe();assert.equal(result.storage,'process');assert.equal(result.notice,'sent');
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
