import test from 'node:test';
import assert from 'node:assert/strict';
import { checkedAvailabilityMonth, createAvailabilityAdminClient } from '../src/availability/admin-contract.ts';

const day={date:'2026-12-10',dayType:'freeDay',startsAt:'2026-12-10T08:00:00.000Z',endsAt:'2026-12-10T18:00:00.000Z',blocked:false,booked:false,slots:[{id:'local-slot',zone:'ZH',startsAt:'2026-12-10T09:00:00.000Z',endsAt:'2026-12-10T10:00:00.000Z',postalCodes:['8004'],scope:'LOCAL TEST',closed:false,usable:false}]};
const calendar={month:'2026-12',zone:'ZH',days:[day]};
const publish={action:'publish' as const,date:day.date,zone:'ZH' as const,start:'10:00',end:'11:00',postalCodes:['8004'],scope:'LOCAL TEST'};
const original={uid:'local-admin',async getIdToken(){return 'LOCAL-SYNTHETIC-TOKEN';}};
const base={uid:original.uid,identity:()=>original,origin:'https://krakenpfm.ch'};

test('calendar response belongs to the requested month/zone and preserves booked and unusable state',()=>{
 const value=checkedAvailabilityMonth(calendar,'2026-12','ZH');
 assert.equal(value.days[0].booked,false);assert.equal(value.days[0].slots[0].usable,false);
 for(const changed of [{...calendar,month:'2027-01'},{...calendar,zone:'WI'},{...calendar,days:[day,day]},
  {...calendar,days:[{...day,date:'2026-12-32'}]},{...calendar,days:[{...day,booked:'false'}]},
  {...calendar,days:[{...day,slots:[{...day.slots[0],postalCodes:['0000']}]}]},
  {...calendar,days:[{...day,slots:[{...day.slots[0],zone:'SH'}]}]},
  {...calendar,days:[{...day,slots:[{...day.slots[0],usable:'true'}]}]}])assert.throws(()=>checkedAvailabilityMonth(changed,'2026-12','ZH'),{code:'INVALID_SERVER_DATA'});
 const unavailable=checkedAvailabilityMonth({...calendar,days:[{...day,dayType:'postNight',startsAt:null,endsAt:null,unavailableReason:'rest_limit',slots:[]}]},'2026-12','ZH');
 assert.equal(unavailable.days[0].startsAt,null);assert.equal(unavailable.days[0].unavailableReason,'rest_limit');
});

test('reads are private same-origin GETs and mutations require capture before Bearer POST',async()=>{
 const calls:Array<{url:URL;init:RequestInit}>=[];
 const client=createAvailabilityAdminClient({...base,fetcher:async(input,init)=>{const url=new URL(String(input));calls.push({url,init:init!});return Response.json({data:init?.method==='POST'?{ok:true}:calendar});}});
 await client.calendar('2026-12','ZH');await client.mutate(publish);
 assert.deepEqual(calls.map(c=>[c.init.method,c.url.pathname]),[['GET','/api/kraken-dashboard/availability'],['GET','/api/booking/config'],['POST','/api/kraken-dashboard/availability']]);
 assert.equal(calls[0].url.search,'?month=2026-12&zone=ZH');assert.deepEqual(JSON.parse(String(calls[2].init.body)),publish);
 for(const row of calls){assert.equal(row.url.origin,base.origin);assert.equal(row.init.credentials,'same-origin');assert.equal(row.init.cache,'no-store');assert.equal(row.init.redirect,'error');}
 assert.equal((calls[2].init.headers as any).Authorization,'Bearer LOCAL-SYNTHETIC-TOKEN');assert.ok((calls[2].init.headers as any)['Idempotency-Key']);
});

test('identity changes while priming capture prevent the mutation and after JSON discard the data',async()=>{
 let identity=original,posts=0;
 const client=createAvailabilityAdminClient({...base,identity:()=>identity,fetcher:async(_input,init)=>{if(init?.method==='POST')posts++;identity={...original,uid:'another-admin'};return Response.json({data:calendar});}});
 await assert.rejects(client.mutate(publish),{code:'SESSION_CHANGED'});assert.equal(posts,0);
 identity=original;
 const read=createAvailabilityAdminClient({...base,identity:()=>identity,fetcher:async()=>({ok:true,json:async()=>{identity={...original,uid:'another-admin'};return {data:calendar};}} as Response)});
 await assert.rejects(read.calendar('2026-12','ZH'),{code:'SESSION_CHANGED'});
});

test('capture rejection never reaches the state-changing endpoint',async()=>{
 let calls=0;const client=createAvailabilityAdminClient({...base,fetcher:async()=>{calls++;return Response.json({}, {status:503});}});
 await assert.rejects(client.mutate(publish),{code:'MUTATION_POLICY_REQUIRED'});assert.equal(calls,1);
});

test('whole-request deadlines bound a stalled identity and JSON read without late operations',async()=>{
 let calls=0,release:((v:string)=>void)|undefined;
 const client=createAvailabilityAdminClient({...base,timeoutMs:10,identity:()=>({...original,getIdToken:()=>new Promise(resolve=>{release=resolve;})}),fetcher:async()=>{calls++;return Response.json({data:calendar});}});
 await assert.rejects(client.mutate(publish),{code:'REQUEST_ABORTED'});release?.('LOCAL-LATE-TOKEN');await new Promise(resolve=>setTimeout(resolve,5));assert.equal(calls,0);
 const body=createAvailabilityAdminClient({...base,timeoutMs:10,fetcher:async()=>({ok:true,json:()=>new Promise(()=>{})} as Response)});
 await assert.rejects(body.calendar('2026-12','ZH'),{code:'REQUEST_ABORTED'});
});

test('unknown POST outcome is not retried automatically; an explicit retry retains its idempotency key',async()=>{
 const keys:string[]=[];const client=createAvailabilityAdminClient({...base,fetcher:async(_input,init)=>{
  if(init?.method==='POST'){keys.push((init.headers as any)['Idempotency-Key']);if(keys.length===1)throw Error('LOCAL transport interruption');return Response.json({data:{ok:true}});}
  return Response.json({});
 }});
 await assert.rejects(client.mutate(publish),{code:'AVAILABILITY_UNAVAILABLE'});assert.equal(keys.length,1);
 await client.mutate(publish);assert.deepEqual(keys,[keys[0],keys[0]]);
});

test('import preview and confirmation are separate requests, preserving the reviewed text and nonce',async()=>{
 const bodies:any[]=[];const preview={shifts:[{date:day.date,startsAt:day.startsAt,endsAt:day.endsAt}],conflicts:[{date:day.date,reference:'LOCAL-TEST-CONFLICT'}],confirmation:'LOCAL-REVIEW-NONCE'};
 const client=createAvailabilityAdminClient({...base,fetcher:async(_input,init)=>{if(init?.method!=='POST')return Response.json({});const body=JSON.parse(String(init.body));bodies.push(body);return Response.json({data:body.action==='preview_import'?preview:{created:1,existing:0,conflicts:preview.conflicts}});}});
 const first=await client.previewImport('2026-12',day.date);assert.equal(bodies.length,1);assert.deepEqual(first,preview);
 const confirmed=await client.confirmImport('2026-12',day.date,first.confirmation);assert.equal(confirmed.created,1);assert.deepEqual(confirmed.conflicts,preview.conflicts);
 assert.deepEqual(bodies,[{action:'preview_import',month:'2026-12',text:day.date},{action:'confirm_import',month:'2026-12',text:day.date,confirmation:preview.confirmation}]);
});

test('structured conflict errors retain safe references while rejecting raw server messages',async()=>{
 const client=createAvailabilityAdminClient({...base,fetcher:async(_input,init)=>init?.method==='POST'?Response.json({error:{code:'AVAILABILITY_BOOKING_CONFLICT',message:'PRIVATE SERVER ERROR',conflicts:[{date:day.date,reference:'LOCAL-TEST-CONFLICT'}]}},{status:409}):Response.json({})});
 await assert.rejects(client.mutate(publish),(error:any)=>{assert.equal(error.code,'AVAILABILITY_BOOKING_CONFLICT');assert.equal(error.conflicts[0].reference,'LOCAL-TEST-CONFLICT');assert.doesNotMatch(error.message,/PRIVATE/);return true;});
});
