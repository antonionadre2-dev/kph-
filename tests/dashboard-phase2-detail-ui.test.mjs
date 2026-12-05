import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
registerHooks({load(url,context,next){return url.endsWith('.css')?{format:'module',source:'export {};',shortCircuit:true}:next(url,context);}});
await import('./helpers/load-account-locales.mjs');
const {default:AdminDashboard}=await import('../components/account/AdminDashboard.tsx');
const {default:AdminBookingSnapshot,bookingDetailSnapshot}=await import('../components/account/AdminBookingSnapshot.tsx');
const {I18nProvider}=await import('../i18n.ts');
const home={id:'test-home',ownerId:'test-customer',name:'Test home',type:'apartment',street:'Originalstrasse',number:'12',postalCode:'8203',city:'Schaffhausen',rooms:2.5,areaM2:65,bathrooms:1,floor:'2',elevator:true,pets:false,fragranceFree:false,notes:'Original access notes',favoriteService:'regular',archived:false,revision:1};
const snapshot={version:1,source:'account',capturedAt:'2026-12-05T10:00:00.000Z',customer:{name:'Original request customer',phone:'+41 77 000 00 00',email:'original@example.test',locale:'fr',accountAtRequest:true,customerNumber:'TEST-KD-10001',previousBookings:2},address:{street:'Originalstrasse',number:'12',postalCode:'8203',city:'Schaffhausen',floor:'2',elevator:true},home:{type:'apartment',rooms:2.5,areaM2:65,bathrooms:1,pets:false,fragranceFree:false},service:{id:'regular',frequency:'weekly',hours:2.5,extras:['oven'],materials:false,selection:{service:'regular',frequency:'weekly',hours:2.5,materials:false,oven:true,fridge:false,ironingHours:0}},notes:{customer:'Keep the original customer note',access:'Ring the original doorbell'},photos:[]};
const booking={id:'test-booking',reference:'KTESTSNAPSHOT',customerId:'test-customer',service:'regular',propertySnapshot:home,scopeSnapshot:{extras:['oven'],notes:'Keep the original customer note'},price:{totalCents:13000,currency:'CHF',pricingVersion:'test'},confirmedPrice:{totalCents:13000,currency:'CHF',pricingVersion:'test'},requestedStart:'2026-12-08T10:00:00.000Z',confirmedStart:'2026-12-08T10:00:00.000Z',proposedStart:null,status:'confirmed',paymentStatus:'awaiting_payment',refundStatus:'none',paidCents:0,refundedCents:0,locale:'fr',terms:{version:'test-original-terms',acceptedAt:'2026-12-05T10:00:00.000Z'},createdAt:'2026-12-05T10:00:00.000Z',revision:1,isTest:false,requiresCustomerAcceptance:false,intakeSnapshot:snapshot};
function render(order=booking,language='es'){
 const data={session:{uid:'test-owner',role:'admin',name:'Test owner',email:'owner@example.test',locale:language},customers:[{id:'test-customer',name:'Changed profile name',email:'changed@example.test',phone:'+41779999999',locale:'de',isTest:true}],properties:[{...home,street:'Changedstrasse'}],bookings:[order],messages:[],audit:[{id:'test-audit',bookingId:order.id,action:'requested',actor:'test-customer',actorName:'Original request customer',createdAt:order.createdAt,isTest:true}],capabilities:{allowedCheckoutOrigins:[],messages:false,refunds:false}};
 const gateway=new Proxy({mode:'live'},{get(target,key){if(key in target)return target[key];return()=>{throw Error('Rendering may not change an order');};}});
 return renderToStaticMarkup(React.createElement(I18nProvider,{initialLanguage:language},React.createElement(AdminDashboard,{data,gateway,tab:'orders',onTabChange(){},refresh:async()=>{},notify(){}})));
}
test('owner detail retains request contact even when current account and home change',()=>{
 const html=render();assert.match(html,/Original request customer/);assert.match(html,/original@example\.test/);assert.match(html,/href="tel:\+41770000000"/);assert.match(html,/href="https:\/\/wa.me\/41770000000"/);assert.match(html,/TEST-KD-10001/);assert.match(html,/<dt>Encargos anteriores<\/dt><dd>2<\/dd>/);
 assert.doesNotMatch(html,/Changed profile name|changed@example|41779999999|Changedstrasse/);
 assert.match(html,/Copiar correo/);assert.match(html,/query=Originalstrasse%2012%2C%208203%20Schaffhausen/);
});
test('detail shows all sections open in requested order with address once and original terms',()=>{
 const html=render();const sections=['customer','address','home','service','notes','photos','dates','terms'];let prior=-1;
 for(const key of sections){const index=html.indexOf('admin-intake-'+key+'"');assert.ok(index>prior,key);prior=index;}
 assert.doesNotMatch(html,/<details|<summary/);assert.equal(html.split('Originalstrasse 12').length-1,1);assert.match(html,/test-original-terms/);assert.match(html,/2026-12-05T10:00:00.000Z/);assert.match(html,/Keep the original customer note/);assert.match(html,/Ring the original doorbell/);
 assert.ok(html.indexOf('admin-audit')>html.indexOf('admin-intake-terms'));
});
test('one missing measurement never hides other saved values and unknown booleans are not false',()=>{
 const incomplete=structuredClone(booking);incomplete.intakeSnapshot.home.areaM2=null;incomplete.intakeSnapshot.home.pets=null;incomplete.intakeSnapshot.address.elevator=null;
 const html=render(incomplete,'de');assert.match(html,/<dt>Zimmer<\/dt><dd>2.5<\/dd>/);assert.match(html,/<dt>Wohnfläche<\/dt><dd><span class="admin-not-provided">Nicht angegeben<\/span>/);assert.match(html,/<dt>Bäder<\/dt><dd>1<\/dd>/);assert.match(html,/<dt>Haustiere<\/dt><dd><span class="admin-not-provided">Nicht angegeben<\/span>/);assert.match(html,/<dt>Lift<\/dt><dd><span class="admin-not-provided">Nicht angegeben<\/span>/);assert.doesNotMatch(html,/—|>0 m²</);
});
test('legacy fallback preserves known room and bathroom values without inventing current contact',()=>{
 const legacy={...booking,intakeSnapshot:undefined,propertySnapshot:{...home,areaM2:0,snapshotIncomplete:true}};const projected=bookingDetailSnapshot(legacy);
 assert.equal(projected.home.rooms,2.5);assert.equal(projected.home.bathrooms,1);assert.equal(projected.home.areaM2,null);assert.equal(projected.home.pets,null);assert.equal(projected.customer.email,null);assert.equal(projected.customer.name,null);
});
test('fixed-price defaults do not become invented booked hours in legacy rows',()=>{
 const order={...booking,intakeSnapshot:undefined,scopeSnapshot:{extras:[],notes:'',selection:{service:'endOfTenancy',mode:'fixed',hours:3,rooms:2.5,areaM2:65,bathrooms:1,propertyType:'apartment'}}};
 assert.equal(bookingDetailSnapshot(order).service.hours,null);order.scopeSnapshot.selection.mode='hourly';assert.equal(bookingDetailSnapshot(order).service.hours,3);
});
test('notes/photo indicators reflect only the saved booking copy, without inventing thumbnails',()=>{
 let html=render();assert.match(html,/aria-label="Tiene indicaciones"/);assert.doesNotMatch(html,/aria-label="Tiene fotos"|class="kr-chat-photo-tile"/);
 const withPhotos=structuredClone(booking);withPhotos.intakeSnapshot.photos=[{id:'a'.repeat(32),width:1200,height:800}];html=render(withPhotos);assert.match(html,/aria-label="Tiene fotos"/);assert.doesNotMatch(html,/https?:[^\s"]+\.jpg|class="kr-chat-photo-tile"/);
});
test('new contact/map/retry controls keep 44px sizing scoped to the account',()=>{
 const css=readFileSync(new URL('../components/account/admin.css',import.meta.url),'utf8');assert.match(css,/\.kr-account \.admin-intake-contact-actions \.button,[\s\S]*?min-height: 44px/);assert.match(css,/\.kr-account \.admin-intake-photos \.kr-chat-private-photos button \{ min-width: 44px; min-height: 44px; \}/);
});
