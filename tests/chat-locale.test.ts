import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import {chatLocale,chatText} from '../src/chat/copy.ts';
import {resolveSiteLanguage} from '../src/locale.ts';
import {publicHref} from '../src/routing/site-paths.ts';
import {createChatService} from '../server/chat-service.ts';
import {CHAT_COLLECTIONS as C} from '../server/chat-store.ts';

test('actual German routing/default resolver produces a canonical chat payload and German owner copy',()=>{
  const pathname=publicHref('/de/dashboard?chat=1','de').split('?')[0];
  const resolved=resolveSiteLanguage({pathname,browserLanguage:'en-US'});
  assert.equal(resolved,'de-CH');
  assert.equal(chatLocale(resolved),'de');
  assert.equal(chatText(chatLocale(resolved),'send'),'Senden');
  assert.equal(chatText(chatLocale(resolved),'settings'),'Chat-Einstellungen');
  assert.equal(chatText(chatLocale(resolved),'messages'),'Nachrichten');
  for(const locale of ['de','en','es','pt','it','fr'])assert.equal(chatLocale(locale),locale);
  assert.equal(chatLocale('DE-ch'),'de');assert.equal(chatLocale('pt-PT'),'pt');
  assert.equal(chatLocale('unknown'),'de');assert.equal(chatLocale(null),'de');
});

test('new and retried regional-language messages pass the unchanged strict server locale boundary',async()=>{
  const conversation={id:'test-customer',ownerUid:'test-customer',isTest:true,historyImported:true,locale:'de',lastSequence:0,customerMessageCount:0,adminMessageCount:0,customerReadAdminCount:0,adminReadCustomerCount:0,needsReply:false};
  const created:any[]=[];let transactionCount=0;
  const store={get:async(name:string)=>name===C.conversations?conversation:null,transact:async(_actor:any,_operation:any,_key:any,_payload:any,work:any)=>{transactionCount++;return{replay:false,data:await work({get:async(name:string)=>name===C.conversations?conversation:null,set:()=>{},create:(name:string,_id:string,value:any)=>created.push({name,value})})};}}as any;
  const service=createChatService({store,mode:'test',clock:()=>Date.parse('2026-12-03T10:00:00Z')}),actor={uid:'test-owner',email:'owner@example.test',name:'TEST owner',verified:true,admin:true,locale:'de'};
  const input={conversationId:conversation.id,text:'Synthetic locale regression',locale:'de-CH'};
  await assert.rejects(service.send(actor,'raw-regional-locale',input),{code:'INVALID_LOCALE'});assert.equal(transactionCount,0);
  const first=await service.send(actor,'new-canonical-message',{...input,locale:chatLocale(input.locale)});
  assert.equal(first.locale,'de');assert.equal(first.channel,'Web');
  const pending={...input,locale:'de-CH'};
  const retry=await service.send(actor,'pending-regional-message',{...pending,locale:chatLocale(pending.locale)});
  assert.equal(retry.locale,'de');
  assert.ok(created.filter(row=>row.name.endsWith('/messages')).every(row=>row.value.locale==='de'));
});

test('actual booking message and new-date handlers preserve booking context while normalizing Swiss German',async()=>{
  // Exercise the private handlers themselves, following the existing privacy
  // tests' approach, without introducing production exports or a second payload.
  const source=ts.createSourceFile('CustomerDashboard.tsx',readFileSync(new URL('../components/account/CustomerDashboard.tsx',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const detail=source.statements.find((node):node is ts.FunctionDeclaration=>ts.isFunctionDeclaration(node)&&node.name?.text==='BookingDetail');
  assert.ok(detail?.body);
  const names=['send','requestNewDate'];
  const handlers=detail.body.statements.filter((node):node is ts.FunctionDeclaration=>ts.isFunctionDeclaration(node)&&Boolean(node.name&&names.includes(node.name.text)));
  assert.equal(handlers.length,2);
  const actionKey=source.statements.find((node):node is ts.FunctionDeclaration=>ts.isFunctionDeclaration(node)&&node.name?.text==='actionKey');assert.ok(actionKey);
  const javascript=ts.transpileModule([actionKey,...handlers].map(node=>node.getText(source)).join('\n'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
  const sent:any[]=[],booking={id:'test-booking',customerId:'test-customer',legacy:false,revision:3};let refreshes=0;
  const noop=()=>{};
  const actual=runInNewContext(javascript+'\n;({send,requestNewDate})',{
    crypto:webcrypto,chatLocale,booking,dateChangeAvailable:true,language:'de-CH',busy:null,capabilities:{messages:true},keys:new Map(),message:'Synthetic booking question',newDate:'2026-12-10',newTime:'10:00',
    chat:{client:{send:async(input:any,key:string)=>{sent.push({input,key});}}},
    gateway:{sendMessage:()=>assert.fail('Connected booking actions must use account chat')},
    FormData:class{get(name:string){return name==='requestedDate'?'2026-12-10':'10:00';}},requestedDate:()=> '2026-12-10T09:00:00Z',dateLabel:()=> '10.12.2026',
    t:(text:string)=>text,d:(key:string)=>key,onRefresh:async()=>{refreshes++;},errorMessage:(error:unknown)=>{throw error;},
    setBusy:noop,setError:noop,setFeedback:noop,setMessage:noop,setNewDate:noop,setNewTime:noop,setNewDateVisible:noop,
  })as {send(event:any):Promise<void>;requestNewDate(event:any):Promise<void>};
  const event={preventDefault:noop,currentTarget:{}};
  await actual.send(event);await actual.requestNewDate(event);
  assert.equal(sent.length,2);assert.equal(refreshes,2);
  for(const {input,key}of sent){assert.equal(input.locale,'de');assert.equal(input.conversationId,booking.customerId);assert.equal(input.bookingId,booking.id);assert.match(key,/^[a-f0-9-]{36}$/);}
  assert.equal(sent[0].input.text,'Synthetic booking question');assert.match(sent[1].input.text,/Solicitud de nueva fecha/);
  // The dedicated owner-request endpoint takes precedence; it stores the requested
  // appointment separately and must not also duplicate a chat message.
  const requests:any[]=[],dedicated=runInNewContext(javascript+'\n;({requestNewDate})',{
    crypto:webcrypto,chatLocale,booking,dateChangeAvailable:true,language:'de-CH',busy:null,capabilities:{messages:true},keys:new Map(),newDate:'2026-12-10',newTime:'10:00',
    chat:{client:{send:()=>assert.fail('Dedicated date request must not duplicate a chat message')}},
    gateway:{requestDateChange:async(id:string,revision:number,input:any,key:string)=>requests.push({id,revision,input,key}),sendMessage:()=>assert.fail('Dedicated date request must not use legacy message transport')},
    FormData:class{get(name:string){return name==='requestedDate'?'2026-12-10':'10:00';}},requestedDate:()=> '2026-12-10T09:00:00Z',dateLabel:()=> '10.12.2026',t:(text:string)=>text,d:(key:string)=>key,
    onRefresh:async()=>{refreshes++;},errorMessage:(error:unknown)=>{throw error;},setBusy:noop,setError:noop,setFeedback:noop,setNewDate:noop,setNewTime:noop,setNewDateVisible:noop,
  })as {requestNewDate(event:any):Promise<void>};
  await dedicated.requestNewDate(event);assert.equal(requests.length,1);assert.equal(refreshes,3);assert.equal(requests[0].id,booking.id);assert.equal(requests[0].revision,3);assert.equal(requests[0].input.requestedStart,'2026-12-10T09:00:00Z');assert.match(requests[0].key,/^[a-f0-9-]{36}$/);

});
