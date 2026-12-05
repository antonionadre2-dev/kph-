import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
registerHooks({load(url,context,next){return url.endsWith('.css')?{format:'module',source:'export {};',shortCircuit:true}:next(url,context);}});
await import('./helpers/load-account-locales.mjs');
const {I18nProvider}=await import('../i18n.ts');
const {ChatProvider}=await import('../components/account/chat/ChatProvider.tsx');
const {BookingDetail}=await import('../components/account/CustomerDashboard.tsx');
const {default:AdminDashboard}=await import('../components/account/AdminDashboard.tsx');
const {customerText}=await import('../components/account/customerCopy.ts');
const {adminCopy}=await import('../components/account/adminCopy.ts');
const property={id:'test-home',ownerId:'test-customer',name:'TEST Home',type:'apartment',street:'TEST Street',number:'1',postalCode:'8203',city:'Schaffhausen',rooms:2.5,areaM2:65,bathrooms:1,floor:'1',elevator:true,fragranceFree:false,pets:false,notes:'',favoriteService:'regular',archived:false,revision:1};
const booking={id:'test-booking',reference:'K-TEST-HISTORY',customerId:'test-customer',service:'regular',propertySnapshot:property,scopeSnapshot:{extras:[],notes:''},price:{totalCents:10000,currency:'CHF',pricingVersion:'TEST'},confirmedPrice:{totalCents:10000,currency:'CHF',pricingVersion:'TEST'},requestedStart:'2026-12-01T09:00:00Z',confirmedStart:'2026-12-01T09:00:00Z',proposedStart:null,status:'completed',paymentStatus:'paid',refundStatus:'none',paidCents:10000,refundedCents:0,locale:'de',terms:{version:'TEST',acceptedAt:'2026-11-30T10:00:00Z'},createdAt:'2026-11-30T10:00:00Z',revision:1,isTest:true,requiresCustomerAcceptance:false};
const messages=[{id:'mail:transactional-outbox-id',bookingId:booking.id,author:'system',text:'SYSTEM OUTBOX NOTICE <script>not executable</script>',createdAt:'2026-12-01T10:00:00Z',delivery:'failed',locale:'de'},{id:'historical-text',bookingId:booking.id,author:'admin',text:'EXISTING BOOKING MESSAGE',createdAt:'2026-12-01T09:30:00Z',delivery:'sent',locale:'de'}];
const client=new Proxy({}, {get(){return()=>{throw Error('SSR must never subscribe or invoke a chat operation');};}});
const gateway=new Proxy({mode:'demo'},{get(target,key){return key in target?target[key]:()=>{throw Error('SSR must never invoke a booking operation');};}});
const capabilities={allowedCheckoutOrigins:[],messages:true,emailReplies:true,payments:false,refunds:false};
function render(role,language,enabled){
 const data={session:{uid:role==='admin'?'test-owner':'test-customer',role,name:'TEST Identity',email:'identity@example.test',locale:language},customers:[{id:'test-customer',name:'TEST Customer',email:'customer@example.test',phone:'',locale:language,isTest:true}],properties:[property],bookings:[role==='admin'?{...booking,isTest:false}:booking],messages,audit:[],capabilities};
 const element=role==='admin'?React.createElement(AdminDashboard,{data,gateway,tab:'orders',onTabChange(){},refresh:async()=>{},notify(){}}):React.createElement(BookingDetail,{booking,messages,capabilities,gateway,keys:new Map(),onClose(){},onRefresh:async()=>{},onRepeat(){}});
 return renderToStaticMarkup(React.createElement(I18nProvider,{initialLanguage:language},enabled?React.createElement(ChatProvider,{data,client,admin:role==='admin'},element):element));
}
test('customer chat keeps per-booking transactional notices and delivery labels read-only in six languages',()=>{
 for(const locale of ['de','en','es','pt','it','fr']){
  const html=render('customer',locale,true),card=html.match(/<section class="customer-conversation">([\s\S]*?)<\/section>/)?.[1];assert.ok(card);
  assert.match(card,/kr-chat-entry/);assert.match(card,/SYSTEM OUTBOX NOTICE &lt;script&gt;not executable&lt;\/script&gt;/);assert.match(card,/EXISTING BOOKING MESSAGE/);assert.ok(card.includes(customerText(locale,'Estado del servicio')));assert.ok(card.includes(customerText(locale,'No entregado · nos pondremos en contacto')));assert.doesNotMatch(card,/<form|<textarea|customer-message-send|<script>/);
 }
});
test('owner chat keeps per-booking system events and delivery labels without old compose or retry actions',()=>{
 for(const locale of ['de','es']){
  const html=render('admin',locale,true),card=html.match(/<section class="card admin-messages-card">([\s\S]*?)<\/section>/)?.[1];assert.ok(card);assert.match(card,/kr-chat-entry/);assert.match(card,/SYSTEM OUTBOX NOTICE/);assert.match(card,/EXISTING BOOKING MESSAGE/);assert.ok(card.includes(adminCopy(locale)('Sistema')));assert.ok(card.includes(adminCopy(locale)('Incidencia de envío')));assert.ok(card.includes(adminCopy(locale)('Enviado')));assert.ok(!card.includes(adminCopy(locale)('Entregado')),'provider acceptance must not claim delivery');assert.doesNotMatch(card,/<form|<textarea|Revisar reenvío|Versand prüfen/);
 }
});
test('without a chat provider the existing booking composers and owner retry control remain unchanged',()=>{
 const customer=render('customer','en',false),customerCard=customer.match(/<section class="customer-conversation">([\s\S]*?)<\/section>/)?.[1];assert.match(customerCard,/<form/);assert.match(customerCard,/<textarea/);assert.match(customerCard,/customer-message-send/);assert.doesNotMatch(customerCard,/kr-chat-entry/);
 const admin=render('admin','en',false),adminCard=admin.match(/<section class="card admin-messages-card">([\s\S]*?)<\/section>/)?.[1];assert.match(adminCard,/<form/);assert.match(adminCard,/<textarea/);assert.match(adminCard,/Review resend/);assert.doesNotMatch(adminCard,/kr-chat-entry/);
});
