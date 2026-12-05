import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
registerHooks({load(url,context,next){return url.endsWith('.css')?{format:'module',source:'export {};',shortCircuit:true}:next(url,context);}});
await import('./helpers/load-account-locales.mjs');
const {I18nProvider}=await import('../i18n.ts');
const {default:Progress,customerProgressState}=await import('../components/account/CustomerBookingProgress.tsx');
const {default:Cancellation}=await import('../components/account/CustomerCancellation.tsx');
const {phase4Text}=await import('../components/account/phase4-copy.ts');
const property={id:'home',ownerId:'customer',name:'Synthetic home',type:'apartment',street:'Synthetic street',number:'1',postalCode:'8203',city:'Schaffhausen',rooms:2.5,areaM2:65,bathrooms:1,floor:'1',elevator:false,fragranceFree:false,pets:false,notes:'',favoriteService:'moveout',archived:false,revision:1};
const booking={id:'booking',reference:'LOCAL-REQUEST',customerId:'customer',service:'moveout',propertySnapshot:property,scopeSnapshot:{extras:[],notes:''},price:{totalCents:45000,currency:'CHF',pricingVersion:'fixture'},confirmedPrice:null,requestedStart:'2027-01-10T09:00:00Z',confirmedStart:null,proposedStart:null,status:'requested',paymentStatus:'not_requested',refundStatus:'none',paidCents:0,refundedCents:0,locale:'de',terms:{version:'fixture',acceptedAt:'2026-12-05T09:00:00Z'},createdAt:'2026-12-05T09:00:00Z',revision:1,isTest:true,requiresCustomerAcceptance:false};
const render=(element,language='de')=>renderToStaticMarkup(React.createElement(I18nProvider,{initialLanguage:language},element));
test('customer progress reflects persisted request, proposal, confirmed payment and completion without doing business operations',()=>{
 assert.deepEqual(customerProgressState(booking),{stage:1,done:false,stopped:false,message:'waitConfirmation'});
 assert.equal(customerProgressState({...booking,status:'date_proposed'}).message,'reviewProposal');
 assert.equal(customerProgressState({...booking,status:'confirmed',confirmedPrice:booking.price,confirmedStart:'2027-01-10T09:00:00Z'}).stage,2);
 assert.equal(customerProgressState({...booking,status:'confirmed',paymentStatus:'processing'}).message,'processingNext');
 assert.equal(customerProgressState({...booking,status:'confirmed',paymentStatus:'paid',paidCents:45000}).message,'paidNext');
 assert.equal(customerProgressState({...booking,status:'completed',paymentStatus:'paid',paidCents:45000}).done,true);
 assert.equal(customerProgressState({...booking,status:'cancelled'}).stopped,true);
});
test('progress and critical new customer messages are localized formally in six languages with German fallback',()=>{
 for(const language of ['de','en','es','fr','it','pt']){const html=render(React.createElement(Progress,{booking,language}),language);assert.equal((html.match(/<li /g)||[]).length,4);assert.equal((html.match(/aria-current="step"/g)||[]).length,1);for(const key of ['request','confirmation','payment','service'])assert.ok(html.includes(phase4Text(language,key)));for(const key of ['reviewTerms','discardTitle','cancelConfirmed','dateRequestSent'])assert.ok(phase4Text(language,key).length>10);}
 assert.equal(phase4Text('unsupported','reviewTerms'),phase4Text('de','reviewTerms'));assert.match(phase4Text('de','reviewTerms'),/Ich/);assert.match(phase4Text('es','dateRequestSent'),/Su petición/);
});
test('cancellation has no monetary preview, consent or operation before requesting the server calculation',()=>{
 let calls=0;const gateway={cancellationQuote(){calls++;throw Error('SSR must not quote');},cancelBooking(){calls++;throw Error('SSR must not cancel');}};
 for(const language of ['de','es']){const html=render(React.createElement(Cancellation,{booking,gateway,language,keys:new Map(),disabled:false,onBusy(){},onCancelled:async()=>{}}),language);assert.ok(html.includes(phase4Text(language,'cancelReview')));assert.doesNotMatch(html,/CHF|type="checkbox"|100 %|50 %|confirmed/);}
 assert.equal(calls,0);for(const status of ['completed','cancelled'])assert.doesNotMatch(render(React.createElement(Cancellation,{booking:{...booking,status},gateway,language:'es',keys:new Map(),disabled:false,onBusy(){},onCancelled:async()=>{}})), /customer-cancel-order/);
});

test('confirmed unpaid detail offers invoice payment navigation without opening unverified LIVE checkout',async()=>{
 const {BookingDetail}=await import('../components/account/CustomerDashboard.tsx');
 let operations=0;const gateway=new Proxy({mode:'live'},{get(target,key){return key in target?target[key]:()=>{operations++;throw Error('SSR must not mutate a booking');};}});
 const active={...booking,isTest:false,status:'confirmed',confirmedPrice:booking.price,confirmedStart:'2027-01-10T09:00:00Z',paymentStatus:'awaiting_payment'};
 const html=render(React.createElement(BookingDetail,{booking:active,messages:[],capabilities:{invoices:true,payments:true,paymentReady:true},gateway,keys:new Map(),onClose(){},onRefresh:async()=>{},onRepeat(){},onInvoices(){}}),'es');
 assert.match(html,/Ver factura y pago/);assert.doesNotMatch(html,/Continuar al pago/);assert.match(html,/customer-booking-progress/);assert.equal(operations,0);
});
