import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import express from 'express';
import {createDashboardHandler} from '../server/dashboard.ts';
import {DashboardError} from '../server/dashboard-domain.ts';

test('invoice routes reuse revoked-session verification, private headers, owner issue and existing mutation policy',async()=>{
 let checks=0,reads=0,writes=0,archives=0,capture=true;
 const pdf=Buffer.from('%PDF-1.4\nsynthetic private invoice\n%%EOF');
 const invoice={id:'invoice-one',number:'R-2026-0001',receiptReady:false,documentReady:true};
 const source={invoice,communicationLocale:'es'};
 const runtime:any={origin:'https://kraken.example',dashboard:{},store:{consumeRate:async()=>true},
  invoices:{list:async(actor:any)=>{reads++;assert.equal(actor.uid,'customer');return[invoice];},
   get:async(actor:any,id:string)=>{reads++;if(!['customer','owner'].includes(actor.uid)||id!==invoice.id)throw new DashboardError('NOT_FOUND',404);return invoice;},
   markDocumentReady:async()=>true,
   getDocumentSource:async(actor:any,id:string)=>{reads++;if(!['customer','owner'].includes(actor.uid)||id!==invoice.id)throw new DashboardError('NOT_FOUND',404);return source;},
   issue:async(actor:any,id:string,revision:number)=>{writes++;assert.equal(actor.admin,true);assert.equal(id,'booking-one');assert.equal(revision,3);return invoice;}},
  invoiceDocuments:{getOrCreate:async()=>{archives++;return{bytes:pdf,filename:'R-2026-0001-invoice-es.pdf'};}}};
 const app=express();app.use(express.json());app.use(createDashboardHandler({getRuntime:async()=>runtime,getAuth:async()=>({verifyIdToken:async(token:string,revoked:boolean)=>{
  checks++;assert.equal(revoked,true);const owner=token.startsWith('owner');return{uid:owner?'owner':'customer',email:owner?'owner@example.test':'customer@example.test',email_verified:!token.startsWith('unverified'),admin:owner};
 }}),validCapture:()=>capture}));
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');
 const address=server.address();assert.ok(address&&typeof address!=='string');const base=`http://127.0.0.1:${address.port}/api/kraken-dashboard/invoices`;
 const headers=(who='customer')=>({Authorization:'Bearer '+who+'-synthetic-token-0001'});
 const issue=(who='owner',body:any={bookingId:'booking-one',expectedRevision:3},extra:any={})=>fetch(base+'/issue',{method:'POST',headers:{...headers(who),Origin:runtime.origin,'Content-Type':'application/json','Idempotency-Key':'invoice-issue-synthetic-key','If-Match':'"3"',...extra},body:JSON.stringify(body)});
 try{
  assert.equal((await fetch(base)).status,401);assert.equal(reads,0);
  assert.equal((await fetch(base,{headers:headers('unverified')})).status,403);assert.equal(reads,0);
  const list=await fetch(base,{headers:headers()});assert.equal(list.status,200);assert.deepEqual(await list.json(),{data:[invoice]});assert.equal(writes,0);
  assert.equal(list.headers.get('cache-control'),'private, no-store');assert.equal(list.headers.get('referrer-policy'),'no-referrer');assert.equal(list.headers.get('x-robots-tag'),'noindex, nofollow');
  const document=await fetch(base+'/invoice-one/pdf',{headers:headers()});assert.equal(document.status,200);assert.equal(document.headers.get('content-type'),'application/pdf');assert.deepEqual(Buffer.from(await document.arrayBuffer()),pdf);assert.equal(writes,0);
  assert.equal((await fetch(base+'/invoice-one/receipt',{headers:headers()})).status,409);
  assert.equal((await fetch(base+'/other/pdf',{headers:headers()})).status,404);
  assert.equal((await issue('customer')).status,403);assert.equal(writes,0);
  assert.equal((await issue('owner',undefined,{Origin:'https://foreign.example'})).status,403);assert.equal(writes,0);
  capture=false;assert.equal((await issue()).status,403);capture=true;
  assert.equal((await issue('owner',{bookingId:'booking-one',expectedRevision:3,totalCents:1})).status,400);assert.equal(writes,0);
  assert.equal((await issue('owner',undefined,{'If-Match':'"2"'})).status,412);assert.equal(writes,0);
  const result=await issue();assert.equal(result.status,201);assert.deepEqual(await result.json(),{data:invoice});assert.equal(writes,1);assert.equal(archives,2);assert.ok(checks>=10);
 }finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});

test('authenticated invoice and receipt downloads follow the customer communication snapshot rather than administrator or request language',async()=>{
 let selected:string|undefined='es';const calls:Array<{kind:string;locale:string}>=[];
 const invoice={id:'TEST-R-2026-0001',number:'TEST-R-2026-0001',locale:'de',test:true,receiptReady:true,documentReady:true};
 const runtime:any={origin:'https://kraken.example',dashboard:{},store:{consumeRate:async()=>true},
  invoices:{getDocumentSource:async(actor:any)=>{assert.equal(actor.locale,'en');assert.equal(actor.admin,true);return{invoice,communicationLocale:selected};}},
  invoiceDocuments:{getForCommunication:async(_source:any,kind:string,locale:string)=>{calls.push({kind,locale});return{filename:`${invoice.number}-${kind}-${locale}.pdf`,bytes:Buffer.from('%PDF-1.4\nsynthetic authorized copy\n%%EOF')};}}};
 const app=express();app.use(createDashboardHandler({getRuntime:async()=>runtime,getAuth:async()=>({verifyIdToken:async()=>({uid:'staff',email:'staff@example.test',email_verified:true,admin:true,locale:'en'})}),validCapture:()=>true}));
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');const address=server.address();assert.ok(address&&typeof address!=='string');
 const base=`http://127.0.0.1:${address.port}/api/kraken-dashboard/invoices/${invoice.id}`;
 const headers={Authorization:'Bearer staff-synthetic-token-0001','Accept-Language':'en-US,en;q=0.9'};
 try{
  for(const locale of ['de','en','es','pt','it','fr']){selected=locale;for(const kind of ['pdf','receipt']){
   const response=await fetch(`${base}/${kind}?lang=en`,{headers});assert.equal(response.status,200);
   assert.ok(response.headers.get('content-disposition')!.endsWith(`-${locale}.pdf"`));
   assert.equal(calls.at(-1)!.locale,locale);assert.equal(calls.at(-1)!.kind,kind==='pdf'?'invoice':'receipt');
  }}
  const before=calls.length;selected=undefined;
  assert.equal((await fetch(base+'/pdf',{headers})).status,503);assert.equal(calls.length,before);
 }finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});
