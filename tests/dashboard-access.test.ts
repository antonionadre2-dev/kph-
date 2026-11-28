import test from 'node:test';
import assert from 'node:assert/strict';
import {createDashboardAccessHandler} from '../server/dashboard-access.ts';
const origin='https://kraken.example',key='synthetic_access_request_123456';
function fixture({enabled=true,person={uid:'synthetic-uid',disabled:false} as any,schedule=true,capture=true}={}){
  const jobs=new Map<string,any>(),calls:any[]=[];const work:Promise<unknown>[]=[];
  const runtime={origin,customerAccess:enabled,store:{consumeRate:async()=>true,isEmailSuppressed:async()=>false,addMail:async(job:any)=>{if(jobs.has(job.id))return false;jobs.set(job.id,job);return true;}},service:{runDue:async(input:any)=>{calls.push(['dispatch',input.jobId]);return {};}}};
  const handler=createDashboardAccessHandler({getRuntime:async()=>runtime,getAuth:async()=>({getUserByEmail:async()=>{calls.push(['lookup']);if(!person)throw Object.assign(new Error('absent'),{code:'auth/user-not-found'});return person;}}),validCapture:()=>capture,schedule:promise=>{work.push(promise);return schedule;},clock:()=>Date.parse('2026-11-28T15:00:00Z')});
  const invoke=async({method='POST',path='/api/kraken-dashboard/access-requests',requestOrigin=origin,body={email:'synthetic@example.test',locale:'es'},idempotencyKey=key}={})=>{
    let status=200,result:any;const req={path,method,body,get:(name:string)=>({'Origin':requestOrigin,'Idempotency-Key':idempotencyKey}[name]),is:()=>true,socket:{remoteAddress:'127.0.0.1'}};
    const res={set:()=>res,status:(value:number)=>{status=value;return res;},json:(value:any)=>{result=value;return res;}};
    await handler(req as any,res as any,()=>{});await Promise.all(work);return {status,result};
  };return {invoke,calls,jobs};
}
test('email access reports an actual disabled configuration without looking up a recipient',async()=>{const f=fixture({enabled:false});assert.deepEqual(await f.invoke({method:'GET',path:'/api/kraken-dashboard/access/config'}),{status:200,result:{data:{enabled:false}}});assert.equal((await f.invoke()).status,503);assert.equal(f.calls.length,0);});
test('untrusted origin and missing signed capture cannot request account links',async()=>{for(const options of [{capture:false},{}]){const f=fixture(options);assert.equal((await f.invoke(options.capture===false?{}:{requestOrigin:'https://evil.example'})).status,403);assert.equal(f.calls.length,0);}});
test('registered, missing and disabled accounts return the identical neutral response',async()=>{const responses=[];for(const person of [{uid:'synthetic-uid',disabled:false},null,{uid:'synthetic-uid',disabled:true}]){const f=fixture({person});responses.push(await f.invoke());assert.equal(f.jobs.size,person&&!person.disabled?1:0);}assert.deepEqual(responses[0],responses[1]);assert.deepEqual(responses[1],responses[2]);assert.equal(responses[0].status,202);});
test('same link request persists and dispatches once using the existing localized outbox',async()=>{const f=fixture();await f.invoke();await f.invoke();assert.equal(f.jobs.size,1);assert.equal(f.calls.filter(item=>item[0]==='dispatch').length,1);const job=[...f.jobs.values()][0];assert.equal(job.accessProvider,'firebase');assert.equal(job.bookingId,null);assert.equal(job.notification.renderData.accessType,'firebase_email_link');assert.equal(job.notification.languageSnapshot.language,'es');});
test('without a reserved serverless lifecycle there is no recipient lookup or message job',async()=>{const f=fixture({schedule:false});assert.equal((await f.invoke()).status,503);assert.equal(f.calls.length,0);assert.equal(f.jobs.size,0);});
test('account-link input cannot smuggle a role, UID, unrelated language or unknown field',async()=>{for(const body of [{email:'synthetic@example.test',locale:'es',uid:'other'}, {email:'bad',locale:'es'}, {email:'synthetic@example.test',locale:'xx'}]){const f=fixture();assert.equal((await f.invoke({body} as any)).status,400);assert.equal(f.calls.length,0);}});
