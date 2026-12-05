import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import {createServer} from 'node:http';
import {customerTestDatabase} from './helpers/dashboard-customer-runtime.ts';
import {createDashboardStore} from '../server/dashboard-store.ts';
import {createChatService} from '../server/chat-service.ts';
import {CHAT_COLLECTIONS as C,chatMessagesPath,type ChatStore} from '../server/chat-store.ts';
import {createKnownChatCustomerResolver,createKnownChatRecipientDirectory} from '../server/chat-recipients.ts';
import {createChatHandler} from '../server/chat-handler.ts';
import {createChatClient} from '../src/chat/client.ts';
import {createChatEmailService,createChatTestEmailSink,CHAT_MAIL_JOBS,CHAT_EMAIL_DELAY_MS,type ChatEmailStore} from '../server/chat-email.ts';
import {buildAdminWorkday} from '../server/dashboard-workday.ts';
const initial=Date.parse('2026-12-05T12:00:00Z'),a={uid:'client-a',email:'ana@example.test',name:'Ana Keller',verified:true,admin:false,locale:'es'},b={...a,uid:'client-b',email:'bruno@example.test',name:'Bruno'},owner={...a,uid:'owner',email:'owner@example.test',name:'Antonio',admin:true};
const copy=<T>(value:T):T=>structuredClone(value);
function fixture(){
 const memory=customerTestDatabase(),dashboardStore=createDashboardStore(memory.db),authUsers=new Map<string,any>();let now=initial,authReads=0,messageReads=0;
 const entries=(collection:string)=>[...memory.values.entries()].filter(([key])=>key.startsWith(collection+'/')&&!key.slice(collection.length+1).includes('/')).map(([,value])=>copy(value));
 const get=async(collection:string,id:string)=>copy(memory.values.get(collection+'/'+id)||null);
 const store:ChatStore={get,conversations:async()=>entries(C.conversations),messages:async(uid,before)=>{messageReads++;return entries(chatMessagesPath(uid)).filter(row=>before===undefined||row.sequence<before).sort((x,y)=>y.sequence-x.sequence).slice(0,31);},legacyMessages:async()=>[],customerProfiles:async(after,limit=20)=>entries('kraken_dashboard_profiles').filter(row=>!after||row.id>after).sort((x,y)=>x.id.localeCompare(y.id)).slice(0,limit),ownerMedia:async(uid,after,limit=100)=>entries('kraken_chat_media').filter(row=>row.ownerUid===uid&&(!after||row.id>after)).sort((x,y)=>x.id.localeCompare(y.id)).slice(0,limit),transact:(actor,operation,key,payload,work)=>dashboardStore.transact(actor,'chat:'+operation,key,payload,async tx=>({data:await work(tx)}))};
 const auth={getUser:async(uid:string)=>{authReads++;const user=authUsers.get(uid);if(!user)throw Object.assign(Error('Local missing user'),{code:'auth/user-not-found'});return copy(user);}};
 const resolver=createKnownChatCustomerResolver(store,auth,true),directory=createKnownChatRecipientDirectory(store,resolver,true),chat=createChatService({store,mode:'test',clock:()=>now,resolveCustomer:resolver,recipientDirectory:directory});
 function user(person:any,extra:any={}){authUsers.set(person.uid,{uid:person.uid,email:person.email,displayName:person.name,emailVerified:true,disabled:false,...extra});memory.values.set('kraken_dashboard_profiles/'+person.uid,{id:person.uid,email:person.email,name:person.name,locale:person.locale||'es',isTest:true});}
 user(a);user(b);user(owner,{customClaims:{admin:true}});
 let mailLock=Promise.resolve();const mailStore:ChatEmailStore={get,due:async(at,limit)=>entries(CHAT_MAIL_JOBS).filter(row=>row.status==='queued'&&row.dueAt<=at).sort((x,y)=>x.dueAt-y.dueAt).slice(0,limit),pendingOwner:async limit=>entries(CHAT_MAIL_JOBS).filter(row=>row.status==='queued'&&row.audience==='owner').slice(0,limit),async transact(work){let unlock!:()=>void;const previous=mailLock;mailLock=new Promise(resolve=>unlock=resolve);await previous;try{const writes:any[]=[];const value=await work({get,set:(c,id,row)=>writes.push([c,id,row])});for(const[c,id,row]of writes)memory.values.set(c+'/'+id,copy(row));return value;}finally{unlock();}}};
 const sink=createChatTestEmailSink([owner.email,a.email,b.email]);const mailOptions={store:mailStore,sink,ownerEmail:owner.email,ownerLocale:'es' as const,origin:'http://127.0.0.1:4359',replyDomain:'reply.kraken.test',replySecret:'phase5-memory-reply-secret-no-provider-key',clock:()=>now};
 const email=createChatEmailService(mailOptions);
 function booking(id:string,uid=a.uid,reference='KPUBLIC234567'){memory.values.set('kraken_bookings/'+id,{bookingId:id,ownerUid:uid,mode:'test',reference});}
 return{...memory,store,chat,resolver,directory,auth,authUsers,user,entries,get,booking,mailStore,sink,mailOptions,email,advance:(ms:number)=>now+=ms,clock:()=>now,setTime:(at:number)=>now=at,counters:()=>({authReads,messageReads})};
}

test('recipient directory includes known verified accounts without bookings or conversations and preserves separate UIDs sharing email',async()=>{
 const f=fixture();for(let n=0;n<45;n++)f.user({...a,uid:'person-'+String(n).padStart(3,'0'),email:n===1?'same@example.test':n===2?'same@example.test':`person${n}@example.test`,name:n===3?'Zoë García':'Person '+n});
 f.user({...a,uid:'disabled'}, {disabled:true});f.user({...a,uid:'unverified'}, {emailVerified:false});f.user({...a,uid:'changed'});f.authUsers.set('changed',{...f.authUsers.get('changed'),email:'another@example.test'});f.user({...a,uid:'wrong-mode'});f.values.set('kraken_dashboard_profiles/wrong-mode',{...f.values.get('kraken_dashboard_profiles/wrong-mode'),isTest:false});
 f.authUsers.set('unrelated-app',{uid:'unrelated-app',email:'outside@example.test',emailVerified:true,disabled:false});
 const all:any[]=[];let cursor:string|undefined;do{const page=await f.chat.recipients(owner,{cursor});assert.equal(page.complete,false);assert.equal(page.source,'known_accounts');assert.equal(page.limitation,'AUTH_DIRECTORY_NOT_CONFIGURED');assert.ok(page.customers.length<=20);all.push(...page.customers);cursor=page.nextCursor||undefined;}while(cursor);
 assert.equal(all.length,47);assert.equal(new Set(all.map(row=>row.id)).size,47);assert.equal(all.filter(row=>row.email==='same@example.test').length,2);assert.equal(all.some(row=>['owner','disabled','unverified','changed','wrong-mode','unrelated-app'].includes(row.id)),false);assert.equal(f.entries(C.conversations).length,0);assert.equal(f.entries(C.email).length,0);
 const found=await f.chat.recipients(owner,{query:'ZOE GARCIA'});assert.equal(found.customers.length,1);assert.equal(found.customers[0].id,'person-003');
 const first=await f.chat.recipients(owner);await assert.rejects(f.chat.recipients(owner,{query:'changed-query',cursor:first.nextCursor!}),{code:'INVALID_CHAT_CURSOR'});await assert.rejects(f.chat.recipients(a),{code:'FORBIDDEN'});
});

test('selecting a known account opens its sole UID thread without sending, and staff can never talk to themselves',async()=>{
 const f=fixture();const before=f.counters().authReads;const thread=await f.chat.load(owner,{conversationId:a.uid});assert.equal(thread.conversations.some(row=>row.id===a.uid),true);assert.equal(thread.messages.length,0);assert.ok(f.counters().authReads>before);assert.equal(f.entries(C.email).length,0);
 await f.chat.load(a);assert.equal(f.entries(C.conversations).filter(row=>row.id===a.uid).length,1);
 f.values.set(C.conversations+'/'+owner.uid,{...await f.get(C.conversations,a.uid),id:owner.uid,ownerUid:owner.uid,historyImported:true});
 await assert.rejects(f.chat.load(owner,{conversationId:owner.uid}),{code:'NOT_FOUND'});await assert.rejects(f.chat.send(owner,'self-send-denied',{conversationId:owner.uid,text:'self'}),{code:'NOT_FOUND'});await assert.rejects(f.chat.markRead(owner,'self-read-denied',{conversationId:owner.uid,sequence:0}),{code:'NOT_FOUND'});await assert.rejects(f.chat.conversationPhotos(owner,{conversationId:owner.uid}),{code:'NOT_FOUND'});
});

test('server freezes public booking references for Web, quoted replies and historical API reads without trusting browser labels',async()=>{
 const f=fixture();await f.chat.load(a);f.booking('internal-id-a',a.uid,'K23456789ABCD');f.booking('other-customer',b.uid,'KOTHER2345678');
 const message=await f.chat.send(a,'reference-message-key',{conversationId:a.uid,text:'Please check my service',bookingId:'internal-id-a'});assert.equal(message.bookingReference,'K23456789ABCD');const reply=await f.chat.send(owner,'reference-reply-key',{conversationId:a.uid,text:'Confirmed',bookingId:'internal-id-a',replyToMessageId:message.id});assert.equal(reply.replyTo?.bookingReference,'K23456789ABCD');
 await assert.rejects(f.chat.send(a,'reference-forgery',{conversationId:a.uid,text:'Forgery',bookingId:'internal-id-a',bookingReference:'KFORGED'}),{code:'INVALID_BODY'});await assert.rejects(f.chat.send(a,'reference-other-customer',{conversationId:a.uid,text:'Forbidden',bookingId:'other-customer'}),{code:'NOT_FOUND'});
 const historical=copy(message);delete historical.bookingReference;f.values.set(chatMessagesPath(a.uid)+'/'+message.id,historical);assert.equal((await f.chat.load(a)).messages.find(row=>row.id===message.id)?.bookingReference,'K23456789ABCD');assert.equal((await f.get(chatMessagesPath(a.uid),message.id)).bookingReference,undefined);
});

test('all shared photos are paginated from private manifests beyond the last 30 messages, with deleted/expired/unrelated images absent',async()=>{
 const f=fixture();await f.chat.load(a);await f.chat.load(b);const base=await f.get(C.conversations,a.uid);f.values.set(C.conversations+'/'+a.uid,{...base,lastSequence:200});
 for(let sequence=1;sequence<=200;sequence++)f.values.set(chatMessagesPath(a.uid)+'/m_'+String(sequence).padStart(12,'0'),{id:'m_'+String(sequence).padStart(12,'0'),conversationId:a.uid,ownerUid:a.uid,isTest:true,sequence,text:'Local history',author:'customer',createdAt:new Date(initial).toISOString(),bookingId:null,channel:'Web',locale:'es'});
 for(let n=1;n<=30;n++){const id=n.toString(16).padStart(32,'0'),messageId='m_'+String(n+2).padStart(12,'0'),message=await f.get(chatMessagesPath(a.uid),messageId);const photo={id,width:100,height:80};f.values.set(chatMessagesPath(a.uid)+'/'+messageId,{...message,...(n===30?{ownerUid:b.uid}:{}),photos:[photo]});f.values.set('kraken_chat_media/'+id,{id,ownerUid:a.uid,conversationId:a.uid,isTest:n!==29,state:n===26?'deleted':'attached',messageId,propertyId:n===27?'home-a':null,purpose:n===27?'property_photo':undefined,retentionUntil:n===28?initial-1:initial+86400000,full:{path:'PRIVATE_OBJECT_PATH',width:100,height:80},thumbnail:{path:'PRIVATE_THUMB_PATH'}});}
 const beforeReads=f.counters().messageReads;const first=await f.chat.conversationPhotos(owner,{conversationId:a.uid});assert.equal(first.photos.length,20);assert.ok(first.nextCursor);const next=await f.chat.conversationPhotos(a,{conversationId:a.uid,cursor:first.nextCursor!});assert.equal(next.photos.length,5);assert.equal(next.nextCursor,null);assert.equal(new Set([...first.photos,...next.photos].map(row=>row.id)).size,25);assert.equal(f.counters().messageReads,beforeReads);assert.doesNotMatch(JSON.stringify(first),/PRIVATE_|token|https:|object|nonce/);
 await assert.rejects(f.chat.conversationPhotos(b,{conversationId:a.uid}),{code:'NOT_FOUND'});await assert.rejects(f.chat.conversationPhotos(owner,{conversationId:b.uid,cursor:first.nextCursor!}),{code:'INVALID_CHAT_CURSOR'});
 f.values.set('kraken_account_deletions/'+owner.uid,{mode:'test',status:'auth_deleted'});await assert.rejects(f.chat.conversationPhotos(owner,{conversationId:a.uid}),{code:'ACCOUNT_DELETION_IN_PROGRESS'});f.values.delete('kraken_account_deletions/'+owner.uid);
 f.values.set('kraken_account_deletions/'+a.uid,{mode:'test',status:'chat_pending'});await assert.rejects(f.chat.conversationPhotos(owner,{conversationId:a.uid}),{code:'ACCOUNT_DELETION_IN_PROGRESS'});
});

test('empty chat has no after-hours acknowledgement; sent customer message adds it once only with Zurich hours',async()=>{
 const f=fixture();f.setTime(Date.parse('2026-12-05T19:00:00Z'));assert.equal((await f.chat.load(a)).messages.length,0);const input={conversationId:a.uid,text:'Outside contact hours',locale:'es'};await f.chat.send(a,'after-hours-once',input);await f.chat.send(a,'after-hours-once',input);await f.chat.send(a,'after-hours-next',{...input,text:'Another message'});const rows=f.entries(chatMessagesPath(a.uid));assert.equal(rows.filter(row=>row.author==='system').length,1);assert.equal(rows[0].author,'customer');assert.match(rows[1].text,/09:00/);
 const day=fixture();day.setTime(Date.parse('2026-12-06T08:00:00Z'));await day.chat.send(a,'open-hours-message',{conversationId:a.uid,text:'09:00 Zurich'});assert.equal(day.entries(chatMessagesPath(a.uid)).filter(row=>row.author==='system').length,0);
});

test('owner digest remains one per ten minutes across customers and Hoy counts unanswered even after reading',async()=>{
 const f=fixture();await Promise.all([f.chat.load(a),f.chat.load(b)]);const messages=await Promise.all([f.chat.send(a,'digest-alice-first',{conversationId:a.uid,text:'First'}),f.chat.send(b,'digest-bruno-first',{conversationId:b.uid,text:'Second'})]);f.advance(CHAT_EMAIL_DELAY_MS);await Promise.all([f.email.runDue(),f.email.runDue()]);assert.equal(f.sink.messages.length,1);assert.equal(f.sink.messages[0].to,owner.email);
 await f.chat.send(a,'digest-alice-second',{conversationId:a.uid,text:'Next message'});f.advance(CHAT_EMAIL_DELAY_MS-1);await f.email.runDue();assert.equal(f.sink.messages.length,1);f.advance(1);await f.email.runDue();assert.equal(f.sink.messages.length,2);
 await f.chat.markRead(owner,'owner-read-no-answer',{conversationId:b.uid,sequence:messages[1].sequence});const conversations=f.entries(C.conversations).map(row=>({...row,isTest:false}));const workday=buildAdminWorkday({records:[],bookings:[],profiles:[{id:a.uid,email:a.email,name:a.name},{id:b.uid,email:b.email,name:b.name}],conversations,mailIncidentBookingIds:[],now:f.clock()});assert.equal(workday.counts.unanswered,2);
 await f.chat.send(owner,'owner-actual-answer',{conversationId:b.uid,text:'An actual answer'});const answered=await f.get(C.conversations,b.uid);assert.equal(answered.needsReply,false);
});

function signed(event:any,secret:string){const raw=Buffer.from(JSON.stringify(event)),timestamp=String(Math.floor(Date.now()/1000)),id='local_'+crypto.randomUUID(),signature=crypto.createHmac('sha256',Buffer.from(secret.slice(6),'base64')).update(`${id}.${timestamp}.${raw}`).digest('base64');return{raw,headers:{'svix-id':id,'svix-timestamp':timestamp,'svix-signature':'v1,'+signature}};}

test('email replies retain the signed public booking context and one UID thread while another booking gets a different route',async()=>{
 const f=fixture();await f.chat.load(a);f.booking('internal-a',a.uid,'KAAA23456789');f.booking('internal-b',a.uid,'KBBB23456789');await f.chat.send(owner,'email-booking-a',{conversationId:a.uid,text:'Confirm A',bookingId:'internal-a'});f.advance(CHAT_EMAIL_DELAY_MS);await f.email.runDue();const routeA=f.sink.messages[0].replyTo!;assert.match(f.sink.messages[0].text,/KAAA23456789/);assert.doesNotMatch(f.sink.messages[0].text,/#internal-a/);
 await f.chat.send(owner,'email-booking-b',{conversationId:a.uid,text:'Confirm B',bookingId:'internal-b'});f.advance(CHAT_EMAIL_DELAY_MS);await f.email.runDue();assert.notEqual(routeA,f.sink.messages[1].replyTo);
 const emailId=crypto.randomUUID(),secret='whsec_'+Buffer.from('phase5-local-webhook-secret-only').toString('base64'),event={type:'email.received',data:{email_id:emailId,from:a.email,to:[routeA]}};
 const inbound=createChatEmailService({...f.mailOptions,webhookSecret:secret,fetchReceived:async()=>({id:emailId,from:a.email,to:[routeA],text:'Reply about A',headers:{'auto-submitted':'no'}}),verifyInboundSender:async()=>true,identity:async uid=>({uid,email:a.email,emailVerified:true,disabled:false,name:a.name}),appendInbound:f.chat.send});const proof=signed(event,secret);await inbound.receive(proof.raw,proof.headers);await inbound.receive(proof.raw,proof.headers);
 const messages=f.entries(chatMessagesPath(a.uid));assert.equal(messages.length,3);assert.equal(messages[2].channel,'E-Mail');assert.equal(messages[2].bookingId,'internal-a');assert.equal(messages[2].bookingReference,'KAAA23456789');assert.equal(f.entries(C.conversations).filter(row=>row.ownerUid===a.uid).length,1);
 f.booking('internal-a',b.uid,'KAAA23456789');await assert.rejects(inbound.receive(proof.raw,proof.headers),{code:'CHAT_REPLY_NOT_AUTHORIZED'});
});

test('new read endpoints enforce actual HTTP staff scope, cursor binding and authenticated media access',async()=>{
 const f=fixture();const app=express();app.use(express.json());app.use(createChatHandler({getRuntime:async()=>({chat:f.chat,mode:'test',origin:'http://127.0.0.1'}),getAuth:async()=>({verifyIdToken:async(token:string,revoked:boolean)=>{assert.equal(revoked,true);const person=token==='owner-local-token-valid-12345'?owner:a;return{uid:person.uid,email:person.email,email_verified:true,admin:person.admin,name:person.name};}}),validCapture:()=>true}));const server=createServer(app);await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+(server.address() as any).port+'/api/kraken-dashboard/chat';
 try{assert.equal((await fetch(base+'/recipients')).status,401);assert.equal((await fetch(base+'/recipients',{headers:{Authorization:'Bearer customer-local-token-valid-12345'}})).status,403);const page=await fetch(base+'/recipients?query=ana',{headers:{Authorization:'Bearer owner-local-token-valid-12345'}});assert.equal(page.status,200);assert.equal((await page.json()).data.customers[0].id,a.uid);const malformed=await fetch(base+'/photos?conversationId='+a.uid+'&cursor=bad',{headers:{Authorization:'Bearer owner-local-token-valid-12345'}});assert.equal(malformed.status,404);}finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});

test('browser API validates recipient namespace and photo refs and rejects results after UID changes',async()=>{
 let person:any={uid:owner.uid,getIdToken:async()=>'local-token'},response:any={customers:[{id:a.uid,name:a.name,email:a.email,locale:'es',isTest:true}],nextCursor:null,complete:false,source:'known_accounts',limitation:'AUTH_DIRECTORY_NOT_CONFIGURED'};
 const client=createChatClient({uid:owner.uid,identity:()=>person,origin:'http://127.0.0.1:4359',app:{options:{projectId:'demo-kraken-chat-phase5'}} as any,fetcher:async()=>Response.json({data:response})});assert.equal((await client.recipients!()).customers[0].id,a.uid);response.customers[0].isTest=false;await assert.rejects(client.recipients!(),{code:'INVALID_SERVER_DATA'});response={photos:[{id:'a'.repeat(32),width:100,height:80,src:'PRIVATE_URL'}],nextCursor:null};await assert.rejects(client.media!.conversationPhotos!(a.uid),{code:'INVALID_SERVER_DATA'});
 const changed=createChatClient({uid:owner.uid,identity:()=>person,origin:'http://127.0.0.1:4359',app:{options:{projectId:'demo-kraken-chat-phase5'}} as any,fetcher:async()=>{person={uid:b.uid,getIdToken:async()=>'other-token'};return Response.json({data:response});}});await assert.rejects(changed.recipients!(),{code:'SESSION_CHANGED'});
});

test('a search with no match in the first 200 profiles continues safely to a matching account on the next page',async()=>{
 const f=fixture();for(let n=0;n<250;n++)f.user({...a,uid:'person-'+String(n).padStart(3,'0'),name:'Account '+n,email:`account${n}@example.test`});f.user({...a,uid:'z-late-match',name:'Needle Account',email:'needle@example.test'});
 const first=await f.chat.recipients(owner,{query:'needle'});assert.deepEqual(first.customers,[]);assert.ok(first.nextCursor);assert.equal(first.complete,false);const next=await f.chat.recipients(owner,{query:'needle',cursor:first.nextCursor!});assert.deepEqual(next.customers.map(row=>row.id),['z-late-match']);assert.equal(next.nextCursor,null);assert.equal(next.complete,false);assert.equal(f.counters().authReads,1);
});

test('an email digest spanning two bookings never assigns a reply to an arbitrary booking',async()=>{
 const f=fixture();await f.chat.load(a);f.booking('batch-a',a.uid,'KAAA23456789');f.booking('batch-b',a.uid,'KBBB23456789');await f.chat.send(owner,'email-mixed-a',{conversationId:a.uid,text:'A',bookingId:'batch-a'});await f.chat.send(owner,'email-mixed-b',{conversationId:a.uid,text:'B',bookingId:'batch-b'});f.advance(CHAT_EMAIL_DELAY_MS);await f.email.runDue();assert.equal(f.sink.messages.length,1);assert.match(f.sink.messages[0].text,/KAAA23456789/);assert.match(f.sink.messages[0].text,/KBBB23456789/);const route=f.entries('kraken_chat_reply_routes')[0];assert.equal(route.ownerUid,a.uid);assert.equal(route.bookingId,null);assert.equal(route.bookingReference,null);
});
