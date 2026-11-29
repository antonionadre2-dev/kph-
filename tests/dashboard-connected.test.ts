import test from 'node:test';
import assert from 'node:assert/strict';
import {createConnectedDashboardGateway} from '../src/dashboard/connected.ts';
import {createHttpGateway} from '../src/dashboard/http.ts';
const origin='https://kraken.example';
const data={session:{uid:'uid-one',role:'customer',name:'Synthetic',email:'synthetic@example.test',locale:'en'},customers:[],properties:[],bookings:[],messages:[],audit:[],capabilities:{allowedCheckoutOrigins:['https://verified-merchant.payrexx.com']}};
test('identity switching while reading the token cannot send the request for a different customer',async()=>{
  let identity:any={uid:'uid-one',getIdToken:async()=>{identity={uid:'uid-two'};return 'synthetic-token';}},calls=0;
  const gateway=createConnectedDashboardGateway({uid:'uid-one',origin,currentIdentity:()=>identity,signOut:async()=>{},fetcher:async()=>{calls++;return Response.json({data});}});
  await assert.rejects(gateway.load(),{code:'SESSION_CHANGED'});assert.equal(calls,0);
});
test('an account switch during capture bootstrap prevents the business mutation',async()=>{
  let identity:any={uid:'uid-one',getIdToken:async()=>'synthetic-token'};const calls:string[]=[];
  const gateway=createConnectedDashboardGateway({uid:'uid-one',origin,currentIdentity:()=>identity,signOut:async()=>{},fetcher:async(input)=>{calls.push(String(input));identity={uid:'uid-two'};return Response.json({});}});
  await assert.rejects(gateway.sendMessage('booking-one','synthetic message','synthetic-key-one'),{code:'SESSION_CHANGED'});assert.deepEqual(calls,[origin+'/api/booking/config']);
});
test('connected load rejects a server session for another UID and a dangerous checkout capability',async()=>{
  for(const response of [{...data,session:{...data.session,uid:'other'}},{...data,capabilities:{allowedCheckoutOrigins:['https://user:secret@verified-merchant.payrexx.com']}}]){
    const gateway=createHttpGateway({origin,expectedUid:'uid-one',getIdToken:async()=>'synthetic-token',signOut:async()=>{},fetchImpl:async()=>Response.json({data:response})});await assert.rejects(gateway.load());
  }
});
test('checkout allows only the exact verified HTTPS origin and never turns a redirect into paid',async()=>{
  for(const checkoutUrl of ['https://verified-merchant.payrexx.com/checkout','https://verified-merchant.payrexx.com.evil.example/checkout','https://user:secret@verified-merchant.payrexx.com/checkout','http://verified-merchant.payrexx.com/checkout']){
    let count=0;const gateway=createHttpGateway({origin,expectedUid:'uid-one',getIdToken:async()=>'synthetic-token',signOut:async()=>{},fetchImpl:async()=>Response.json({data:count++===0?data:{url:checkoutUrl,isTest:false,message:'provider intent created'}})});
    await gateway.load();if(checkoutUrl==='https://verified-merchant.payrexx.com/checkout')assert.equal((await gateway.checkout('booking-one',1,'synthetic-key-one')).url,checkoutUrl);else await assert.rejects(gateway.checkout('booking-one',1,'synthetic-key-one'));
  }
});
test('uncertain property save reuses its in-memory idempotency key and never automatically retries',async()=>{
  const keys:string[]=[];let attempt=0;const gateway=createHttpGateway({origin,getIdToken:async()=>'synthetic-token',signOut:async()=>{},fetchImpl:async(_input,init)=>{keys.push(new Headers(init?.headers).get('Idempotency-Key')!);if(attempt++===0)throw new Error('isolated transport failure');return Response.json({data:{id:'new-home'}});}});
  const property:any={name:'Synthetic home'};await assert.rejects(gateway.saveProperty(property),{code:'NETWORK_ERROR'});assert.equal(keys.length,1);await gateway.saveProperty(property);assert.equal(keys.length,2);assert.equal(keys[0],keys[1]);
});
test('dashboard IDs and production transport reject traversal and non-loopback HTTP',async()=>{
  assert.throws(()=>createHttpGateway({origin:'http://kraken.example',allowLoopbackHttp:true,getIdToken:async()=>'synthetic-token',signOut:async()=>{}}));
  const gateway=createHttpGateway({origin,getIdToken:async()=>'synthetic-token',signOut:async()=>{},fetchImpl:async()=>{throw new Error('No request expected');}});
  await assert.rejects(gateway.sendMessage('../admin','synthetic','synthetic-key-one'),{code:'INVALID_ID'});
});

test('optional contact inbox is compatible with older payloads and accepted only as an admin array',async()=>{
 for(const response of [data,{...data,session:{...data.session,role:'admin'},contactEnquiries:[]}]){
  const gateway=createHttpGateway({origin,expectedUid:'uid-one',getIdToken:async()=>'synthetic-token',signOut:async()=>{},fetchImpl:async()=>Response.json({data:response})});assert.deepEqual(await gateway.load(),response);
 }
 for(const response of [{...data,contactEnquiries:[]},{...data,session:{...data.session,role:'admin'},contactEnquiries:{secret:'not-an-array'}}]){
  const gateway=createHttpGateway({origin,expectedUid:'uid-one',getIdToken:async()=>'synthetic-token',signOut:async()=>{},fetchImpl:async()=>Response.json({data:response})});await assert.rejects(gateway.load(),{code:'INVALID_SERVER_DATA'});
 }
});

test('TEST checkout requires both explicit isolated configuration and server TEST capability, while live cannot accept a TEST response',async()=>{
 const quote={id:'quote',price:{totalCents:100,currency:'CHF'},isTest:true},checkout={url:'https://verified-merchant.payrexx.com/test',isTest:true,message:'TEST checkout'},testData={...data,capabilities:{...data.capabilities,testMode:true}};
 for(const allowTestMode of [false,true]){
  let mutations=0;const gateway=createHttpGateway({origin,allowTestMode,getIdToken:async()=>'synthetic-token',signOut:async()=>{},fetchImpl:async(input)=>{const path=new URL(String(input)).pathname;if(path.endsWith('/dashboard'))return Response.json({data:testData});mutations++;return Response.json({data:path.endsWith('/quotes')?quote:checkout});}});await gateway.load();
  if(allowTestMode){assert.equal((await gateway.quote({} as any)).isTest,true);assert.equal((await gateway.checkout('booking',1,'synthetic-test-key')).isTest,true);assert.equal(mutations,2);}else{await assert.rejects(gateway.checkout('booking',1,'synthetic-test-key'),{code:'TEST_ENVIRONMENT_REQUIRED'});assert.equal(mutations,0);}
 }
 const isolated=createHttpGateway({origin,allowTestMode:true,getIdToken:async()=>'synthetic-token',signOut:async()=>{},fetchImpl:async()=>Response.json({data})});await assert.rejects(isolated.load(),{code:'TEST_ENVIRONMENT_REQUIRED'});
 const live=createHttpGateway({origin,getIdToken:async()=>'synthetic-token',signOut:async()=>{},fetchImpl:async()=>Response.json({data:checkout})});await assert.rejects(live.checkout('booking',1,'synthetic-live-key'),{code:'INVALID_CHECKOUT_RESPONSE'});
});

test('document downloads stay authenticated and same-origin, enforce MIME and propagate structured access failures',async()=>{
 const calls:any[]=[];let kind='pdf';const gateway=createHttpGateway({origin,getIdToken:async()=>'private-test-token',signOut:async()=>{},fetchImpl:async(input,init)=>{calls.push({url:String(input),headers:new Headers(init?.headers),init});if(kind==='error')return Response.json({error:{code:'FORBIDDEN',message:'Restricted'}},{status:403});if(kind==='bad')return new Response('<html>not pdf</html>',{headers:{'Content-Type':'text/html'}});return new Response(kind==='pdf'?'%PDF-synthetic':'reference,amount\r\nTEST,1.00',{headers:{'Content-Type':kind==='pdf'?'application/pdf':'text/csv; charset=utf-8'}});}});
 assert.equal((await gateway.receipt!('booking-one')).type,'application/pdf');kind='csv';assert.ok((await gateway.exportCash!('2026-11')).type.startsWith('text/csv'));for(const call of calls){assert.equal(new URL(call.url).origin,origin);assert.equal(call.headers.get('Authorization'),'Bearer private-test-token');assert.equal(call.init.cache,'no-store');assert.equal(call.init.redirect,'error');}
 kind='bad';await assert.rejects(gateway.receipt!('booking-one'),{code:'INVALID_DOCUMENT_RESPONSE'});kind='error';await assert.rejects(gateway.receipt!('booking-one'),{code:'FORBIDDEN'});const before=calls.length;await assert.rejects(gateway.exportCash!('2026-13'),{code:'INVALID_MONTH'});assert.equal(calls.length,before);
});

test('new customer and note mutations transmit exact reviewed cents, revision and stable caller idempotency',async()=>{
 const calls:any[]=[];const gateway=createHttpGateway({origin,getIdToken:async()=>'private-test-token',signOut:async()=>{},fetchImpl:async(input,init)=>{calls.push({url:new URL(String(input)),body:JSON.parse(String(init?.body)),headers:new Headers(init?.headers)});return Response.json({data:null});}});
 await gateway.cancelBooking!('booking-one',4,{reason:'Synthetic cancel',refundCents:10000,retainedCents:5000},'same-review-key');await gateway.requestDateChange!('booking-one',4,{requestedStart:'2026-12-10T10:00:00Z',message:'Synthetic date'},'date-review-key');await gateway.saveCustomerNote!('guest:abcdef','Private note',1,'private-note-key');
 assert.deepEqual(calls[0].body,{input:{reason:'Synthetic cancel',refundCents:10000,retainedCents:5000},expectedRevision:4});assert.equal(calls[0].headers.get('If-Match'),'"4"');assert.equal(calls[0].headers.get('Idempotency-Key'),'same-review-key');assert.ok(calls[2].url.pathname.includes('guest%3Aabcdef'));assert.equal(calls[2].body.expectedRevision,1);
});

test('the dashboard sends the current page language on every request without recreating the gateway',async()=>{
 let language='es';const headers:string[]=[];const gateway=createHttpGateway({origin,getLanguage:()=>language,getIdToken:async()=>'private-test-token',signOut:async()=>{},fetchImpl:async(_input,init)=>{headers.push(new Headers(init?.headers).get('X-Kraken-Language')!);return Response.json({data});}});await gateway.load();language='fr';await gateway.load();language='unknown';await gateway.load();assert.deepEqual(headers,['es','fr','de']);
});
