import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createPhase5ReviewServer} from '../scripts/dashboard-phase5-test-server.ts';
import {PHASE5_REVIEW_IDENTITIES as users,phase5ReviewToken} from './helpers/dashboard-phase5-review-runtime.ts';
let preview:Awaited<ReturnType<typeof createPhase5ReviewServer>>,server:any;
before(async()=>{preview=await createPhase5ReviewServer(4402);server=await preview.listen();});
after(async()=>{server?.close();await preview?.close();});
async function request(path:string,{role='owner',method='GET',body,key,token}:{role?:'owner'|'customer'|'daniel';method?:string;body?:unknown;key?:string;token?:string}={}){
 const response=await fetch(preview.origin+path,{method,headers:{Authorization:'Bearer '+(token||phase5ReviewToken(role)),...(method!=='GET'?{'Content-Type':'application/json','Origin':preview.origin,'Cookie':'phase5_test_capture=local-only','Idempotency-Key':key||crypto.randomUUID()}:{} )},...(body===undefined?{}:{body:JSON.stringify(body)})});return{status:response.status,value:await response.json()};
}
test('Phase5 uses real paginated API: exactly200 messages in30-message pages, private scoped metadata only',async()=>{
 let before:number|undefined,all:any[]=[];const pages:number[]=[];
 do{const result=await request('/api/kraken-dashboard/chat?'+new URLSearchParams({conversationId:users.customer.uid,...(before?{before:String(before)}:{})}));assert.equal(result.status,200);const page=result.value.data;assert.ok(page.messages.length<=30);pages.push(page.messages.length);all.push(...page.messages);before=page.hasMore?page.nextBefore:undefined;}while(before);
 assert.deepEqual(pages,[30,30,30,30,30,30,20]);assert.equal(all.length,200);assert.equal(new Set(all.map(row=>row.id)).size,200);assert.deepEqual(all.map(row=>row.sequence).sort((a,b)=>a-b),Array.from({length:200},(_,i)=>i+1));assert.ok(all.some(row=>row.photos?.length===5));assert.ok(all.some(row=>row.replyTo));assert.ok(all.some(row=>row.channel==='E-Mail'));assert.doesNotMatch(JSON.stringify(all),/token=|\/full\.jpg|\/thumb\.jpg/);
});
test('staff directory searches and paginates known registered TEST users, never treats contacts as accounts',async()=>{
 const found:any[]=[];let cursor:string|undefined;do{const result=await request('/api/kraken-dashboard/chat/recipients?'+new URLSearchParams(cursor?{cursor}:{}));assert.equal(result.status,200);assert.equal(result.value.data.source,'known_accounts');assert.equal(result.value.data.complete,false);assert.equal(result.value.data.limitation,'AUTH_DIRECTORY_NOT_CONFIGURED');found.push(...result.value.data.customers);cursor=result.value.data.nextCursor||undefined;}while(cursor);
 assert.equal(new Set(found.map(row=>row.id)).size,found.length);assert.equal(found.length,70);assert.ok(found.some(row=>row.id==='phase5-registered-067'));for(const uid of['phase5-registered-068','phase5-no-auth','phase5-unverified','phase5-disabled',users.owner.uid])assert.ok(!found.some(row=>row.id===uid));
 const search=await request('/api/kraken-dashboard/chat/recipients?query=KUNDE%2006');assert.equal(search.status,200);assert.equal(search.value.data.customers.length,8);assert.ok(search.value.data.customers.every((row:any)=>row.name.startsWith('TEST Kunde 06')));
 assert.equal((await request('/api/kraken-dashboard/chat/recipients',{role:'customer'})).status,403);
});
test('whole-conversation gallery returns old photos beyond last30 without persistent URLs and denies another customer',async()=>{
 let cursor:string|undefined;const photos:any[]=[];do{const result=await request('/api/kraken-dashboard/chat/photos?'+new URLSearchParams({conversationId:users.customer.uid,...(cursor?{cursor}:{})}));assert.equal(result.status,200);assert.ok(result.value.data.photos.length<=20);photos.push(...result.value.data.photos);cursor=result.value.data.nextCursor||undefined;}while(cursor);
 assert.equal(photos.length,36);assert.equal(new Set(photos.map(row=>row.id)).size,36);assert.ok(photos.every(row=>Object.keys(row).every(key=>['id','width','height','label'].includes(key))));
 const latest=await request('/api/kraken-dashboard/chat?conversationId='+users.customer.uid);const latestIds=latest.value.data.messages.flatMap((row:any)=>row.photos||[]).map((row:any)=>row.id);assert.ok(photos.some(photo=>!latestIds.includes(photo.id)));
 assert.equal((await request('/api/kraken-dashboard/chat?conversationId='+users.customer.uid,{role:'daniel'})).status,404);assert.equal((await request('/api/kraken-dashboard/chat/photos?conversationId='+users.customer.uid,{role:'daniel'})).status,404);assert.equal((await request('/api/kraken-dashboard/chat/media/'+photos[0].id+'/access',{role:'daniel'})).status,404);
});
test('selecting a registered client creates an empty conversation and sending/replying uses one immutable thread',async()=>{
 const uid='phase5-registered-003',before=await request('/__phase5/state');assert.equal(before.value.externalProviders,0);
 const empty=await request('/api/kraken-dashboard/chat?conversationId='+uid);assert.equal(empty.status,200);assert.equal(empty.value.data.messages.length,0);assert.equal(empty.value.data.conversations.filter((row:any)=>row.id===uid).length,1);
 const repeated=await request('/api/kraken-dashboard/chat?conversationId='+uid);assert.equal(repeated.value.data.messages.length,0);
 const key='phase5-owner-empty-thread-once',body={conversationId:uid,text:'TEST · Guten Tag.',locale:'de'};const sent=await request('/api/kraken-dashboard/chat/messages',{method:'POST',body,key});assert.equal(sent.status,200);const retry=await request('/api/kraken-dashboard/chat/messages',{method:'POST',body,key});assert.equal(retry.value.data.id,sent.value.data.id);assert.equal(sent.value.data.conversationId,uid);
 const reply=await request('/api/kraken-dashboard/chat/messages',{method:'POST',token:uid+'-phase5-memory-token',body:{conversationId:uid,text:'TEST · Vielen Dank.',locale:'de',replyToMessageId:sent.value.data.id},key:'phase5-customer-reply-once'});assert.equal(reply.status,200);assert.equal(reply.value.data.conversationId,uid);assert.equal(reply.value.data.replyTo.id,sent.value.data.id);const thread=await request('/api/kraken-dashboard/chat?conversationId='+uid,{token:uid+'-phase5-memory-token'});assert.equal(thread.value.data.messages.length,2);
 const after=await request('/__phase5/state');assert.equal(after.value.counts.localMail,0);assert.equal(after.value.externalProviders,0);
});
test('synthetic incoming message advances the same conversation once and cannot be injected cross-origin',async()=>{
 const denied=await fetch(preview.origin+'/__phase5/inject',{method:'POST',headers:{'Origin':'https://other.example.test','Content-Type':'application/json'},body:'{}'});assert.equal(denied.status,403);
 const result=await request('/__phase5/inject',{method:'POST',body:{author:'customer',text:'TEST · Neue Nachricht'}});assert.equal(result.status,200);assert.equal(result.value.data.sequence,201);assert.equal(result.value.data.conversationId,users.customer.uid);const page=await request('/api/kraken-dashboard/chat?conversationId='+users.customer.uid);assert.equal(page.value.data.messages.at(-1).sequence,201);assert.equal(page.value.data.conversations.find((row:any)=>row.id===users.customer.uid).needsReply,true);
});
