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

test('optional onboarding DTO accepts legacy absence and versioned preferences but rejects malformed eligible state',async()=>{
 for(const response of [data,...[null,'completed','dismissed'].map(status=>({...data,onboarding:{version:1,eligible:status===null,status}}))]){
  const gateway=createHttpGateway({origin,expectedUid:'uid-one',getIdToken:async()=>'synthetic-token',signOut:async()=>{},fetchImpl:async()=>Response.json({data:response})});assert.deepEqual(await gateway.load(),response);
 }
 for(const onboarding of [null,{}, {version:1,eligible:true}, {version:1,eligible:'true',status:null}, {version:2,eligible:true,status:null}, {version:1,eligible:true,status:'pending'}, {version:1,eligible:true,status:null,uid:'other'}]){
  const gateway=createHttpGateway({origin,expectedUid:'uid-one',getIdToken:async()=>'synthetic-token',signOut:async()=>{},fetchImpl:async()=>Response.json({data:{...data,onboarding}})});await assert.rejects(gateway.load(),{code:'INVALID_SERVER_DATA'});
 }
});

test('onboarding uses the own-account profile endpoint and retains the idempotency key after an uncertain write',async()=>{
 const requests:any[]=[];let fail=true;
 const gateway=createHttpGateway({origin,expectedUid:'uid-one',getIdToken:async()=>'synthetic-token',signOut:async()=>{},fetchImpl:async(input,init)=>{
  requests.push({url:String(input),method:init?.method,body:JSON.parse(String(init?.body)),headers:new Headers(init?.headers)});
  if(fail){fail=false;throw Error('isolated response loss');}return Response.json({data:null});
 }});
 await assert.rejects(gateway.markOnboardingEligible!(),{code:'NETWORK_ERROR'});await gateway.markOnboardingEligible!();
 assert.equal(requests[0].headers.get('Idempotency-Key'),requests[1].headers.get('Idempotency-Key'));
 await gateway.writeOnboarding!(1,'completed');
 assert.deepEqual(requests.map(row=>row.body),[{input:{onboardingRegistration:true}},{input:{onboardingRegistration:true}},{input:{onboarding:{version:1,status:'completed'}}}]);
 assert.ok(requests.every(row=>row.url===origin+'/api/kraken-dashboard/profile'&&row.method==='PATCH'&&row.headers.get('Authorization')==='Bearer synthetic-token'));
 await assert.rejects(gateway.writeOnboarding!(2 as any,'completed'),{code:'INVALID_ONBOARDING'});assert.equal(requests.length,3);
});

test('an identity switch during onboarding capture cannot write another account preference',async()=>{
 let identity:any={uid:'uid-one',getIdToken:async()=>'synthetic-token'};const calls:string[]=[];
 const gateway=createConnectedDashboardGateway({uid:'uid-one',origin,currentIdentity:()=>identity,signOut:async()=>{},fetcher:async(input)=>{calls.push(String(input));identity={uid:'uid-two'};return Response.json({});}});
 await assert.rejects(gateway.writeOnboarding!(1,'dismissed'),{code:'SESSION_CHANGED'});assert.deepEqual(calls,[origin+'/api/booking/config']);
});

test('financial response namespace is a trusted constructor option with strict LIVE/TEST matching and unchanged HTTPS requirements',async()=>{
 const options={getIdToken:async()=>'synthetic-token',signOut:async()=>{}};
 for(const unsafe of ['http://krakenpfm.ch','http://preview.example.test','http://127.0.0.1.example.test','https://user:secret@preview.example.test'])assert.throws(()=>createHttpGateway({...options,origin:unsafe,allowLoopbackHttp:true,expectedIsTest:true}),{code:'HTTPS_REQUIRED'});
 assert.ok(createHttpGateway({...options,origin:'https://private-preview.example.test',expectedIsTest:true}));
 assert.ok(createConnectedDashboardGateway({uid:'uid-one',currentIdentity:()=>({uid:'uid-one',getIdToken:options.getIdToken}),signOut:options.signOut,origin:'https://private-preview.example.test',expectedIsTest:true}));
 for(const hostname of ['127.0.0.1','localhost','[::1]'])assert.ok(createHttpGateway({...options,origin:`http://${hostname}:4359`,allowLoopbackHttp:true,expectedIsTest:true}));
 for(const expected of [false,true])for(const actual of [false,true]){
  const origin='https://private-preview.example.test';
  const price={totalCents:45000,currency:'CHF',pricingVersion:'local'};
  const quote:any={id:'quote-one',price,expiresAt:'2026-12-30T10:00:00Z',propertyRevision:1,requiresReview:false,isTest:actual};
  const booking:any={id:'booking-one',customerId:'uid-one',isTest:actual,revision:1,paidCents:0,refundedCents:0,price,confirmedPrice:null};
  // Omitted configuration is always LIVE; enabling TEST is an explicit fixture constructor call.
  const gateway=createHttpGateway({...options,origin,...(expected?{expectedIsTest:true}:{}),fetchImpl:async input=>Response.json({data:String(input).endsWith('/quotes')?quote:String(input).endsWith('/bookings')?booking:{url:null,isTest:actual,message:'No money moved'}})});
  if(expected===actual){assert.equal((await gateway.quote({} as any)).isTest,expected);assert.equal((await gateway.requestBooking({} as any,'namespace-booking-key')).isTest,expected);assert.equal((await gateway.checkout('booking-one',1,'namespace-checkout-key')).isTest,expected);}
  else{await assert.rejects(gateway.quote({} as any),{code:'INVALID_QUOTE_RESPONSE'});await assert.rejects(gateway.requestBooking({} as any,'namespace-booking-key'),{code:'INVALID_BOOKING_RESPONSE'});await assert.rejects(gateway.checkout('booking-one',1,'namespace-checkout-key'),{code:'INVALID_CHECKOUT_RESPONSE'});}
 }
});
