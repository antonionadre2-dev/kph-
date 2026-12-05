import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
registerHooks({load(url,context,next){return url.endsWith('.css')?{format:'module',source:'export {};',shortCircuit:true}:next(url,context);}});
await import('./helpers/load-account-locales.mjs');
const {default:AdminDashboard,agendaDayLabel}=await import('../components/account/AdminDashboard.tsx');
const {default:AdminCustomerDetail}=await import('../components/account/AdminCustomerDetail.tsx');
const {I18nProvider}=await import('../i18n.ts');
const {phase3Text,phase3OrderCount}=await import('../components/account/phase3-copy.ts');
const home={id:'home-qa',ownerId:'customer-qa',name:'QA home',type:'apartment',street:'Fixtureweg',number:'1',postalCode:'8203',city:'Schaffhausen',rooms:2.5,areaM2:65,bathrooms:1,floor:'1',elevator:true,pets:false,fragranceFree:false,notes:'Synthetic fixture',favoriteService:'regular',archived:false,revision:1};
function order(id,extra={}){return{id,reference:'KQA'+id.toUpperCase(),customerId:'customer-qa',service:'regular',propertySnapshot:home,scopeSnapshot:{extras:[],notes:''},price:{totalCents:10000,currency:'CHF',pricingVersion:'qa'},confirmedPrice:{totalCents:10000,currency:'CHF',pricingVersion:'qa'},requestedStart:'2026-12-05T10:00:00.000Z',confirmedStart:'2026-12-05T10:00:00.000Z',proposedStart:null,status:'confirmed',paymentStatus:'paid',refundStatus:'none',paidCents:10000,refundedCents:0,locale:'de',terms:{version:'qa-original-terms',acceptedAt:'2026-12-01T10:00:00.000Z'},createdAt:'2026-12-01T10:00:00.000Z',revision:1,isTest:false,requiresCustomerAcceptance:false,adminPresentation:{archived:false,archivedAt:null,dateExpired:false,canComplete:false},intakeSnapshot:{version:1,source:'account',capturedAt:'2026-12-01T10:00:00.000Z',customer:{name:'Anna QA',email:'qa@example.test',phone:'+41770000000',locale:'de',accountAtRequest:true,customerNumber:'KD-10001',previousBookings:0},address:{street:'Fixtureweg',number:'1',postalCode:'8203',city:'Schaffhausen',floor:'1',elevator:true},home:{type:'apartment',rooms:2.5,areaM2:65,bathrooms:1,pets:false,fragranceFree:false},service:{id:'regular',frequency:'weekly',hours:2.5,extras:[],materials:false,selection:null},notes:{customer:null,access:null},photos:[]},...extra};}
const workday={version:1,generatedAt:'2026-12-05T12:00:00.000Z',timeZone:'Europe/Zurich',today:'2026-12-05',tomorrow:'2026-12-06',counts:{unconfirmed:0,unpaid:0,unanswered:0,servicesTodayTomorrow:0},queues:{unconfirmed:[],unpaid:[],unanswered:[],servicesTodayTomorrow:[]},agendaBookingIds:[],mailIncidentBookingIds:[]};
const group={id:'group-qa',email:'qa@example.test',name:'Antonio QA',phone:'+41770000000',locale:'de',customerIds:['old-uid','new-uid'],accountUids:['old-uid','new-uid'],bookingIds:['real'],propertyIds:[home.id],netPaidCents:7500,isTest:false,internalNote:{text:'Private staff note <never public>',revision:1,updatedAt:null,updatedByName:null}};
const gateway=new Proxy({mode:'live'},{get(target,key){if(key in target)return target[key];return()=>{throw Error('SSR must not perform an operation');};}});
function data(overrides={}){return{session:{uid:'owner-qa',role:'admin',name:'QA owner',email:'owner@example.test',locale:'de'},customers:[{id:'old-uid',name:'Old profile',email:'qa@example.test',phone:'',locale:'de',isTest:false},{id:'new-uid',name:'New profile',email:'qa@example.test',phone:'',locale:'de',isTest:false}],properties:[home],bookings:[order('real')],messages:[],audit:[],adminWorkday:structuredClone(workday),adminCustomers:[group],capabilities:{allowedCheckoutOrigins:[],messages:false,refunds:false},...overrides};}
function render(tab='today',overrides={},language='es',linked){const previous=globalThis.window;if(linked)globalThis.window={location:{search:'?tab='+tab+'&bookingId='+linked,origin:'http://127.0.0.1:4357'}};try{return renderToStaticMarkup(React.createElement(I18nProvider,{initialLanguage:language},React.createElement(AdminDashboard,{data:data(overrides),gateway,tab,onTabChange(){},refresh:async()=>{},notify(){}})));}finally{if(previous===undefined)delete globalThis.window;else globalThis.window=previous;}}
test('Today uses four server counters and caps each queue at five without rendering the full detail rail',()=>{
 const unconfirmed=Array.from({length:7},(_,i)=>order('unconfirmed'+i,{status:'requested'})),unpaid=Array.from({length:7},(_,i)=>order('unpaid'+i,{paymentStatus:'awaiting_payment',paidCents:0})),services=Array.from({length:7},(_,i)=>order('service'+i));
 const messages=Array.from({length:7},(_,i)=>({conversationId:'conversation-'+i,customerId:'customer-'+i,name:'Message customer '+i,updatedAt:'2026-12-05T12:00:00.000Z',lastText:'Synthetic message '+i}));
 const projected={...workday,counts:{unconfirmed:7,unpaid:7,unanswered:7,servicesTodayTomorrow:7},queues:{unconfirmed:unconfirmed.map(b=>b.id),unpaid:unpaid.map(b=>b.id),unanswered:messages,servicesTodayTomorrow:services.map(b=>b.id)}};
 const html=render('today',{bookings:[...unconfirmed,...unpaid,...services],adminWorkday:projected});
 assert.equal((html.match(/class="card admin-stat"/g)||[]).length,4);assert.equal((html.match(/class="card admin-workday-queue"/g)||[]).length,4);assert.equal((html.match(/class="button secondary admin-queue-more"/g)||[]).length,4);
 assert.match(html,/KQAUNCONFIRMED4/);assert.doesNotMatch(html,/KQAUNCONFIRMED5|KQAUNPAID5|KQASERVICE5|Message customer 5|admin-booking-snapshot|class="admin-rail"/);
});
test('unknown message availability is not presented as zero messages',()=>{
 const html=render('today',{adminWorkday:{...workday,counts:{...workday.counts,unanswered:null},queues:{...workday.queues,unanswered:null}}},'de');
 assert.match(html,/admin-workday-unknown">Nicht verfügbar/);assert.match(html,/Nachrichten konnten nicht geprüft werden/);assert.match(html,/Nachrichten öffnen/);
});
test('TEST, archived and expired orders keep distinct default visibility and commercial status untouched',()=>{
 const testOrder=order('hidden-test',{isTest:true}),archived=order('hidden-archive',{adminPresentation:{archived:true,archivedAt:workday.generatedAt,dateExpired:false,canComplete:false}}),expired=order('expired',{status:'requested',adminPresentation:{archived:false,archivedAt:null,dateExpired:true,canComplete:false}});
 const html=render('orders',{bookings:[order('real'),testOrder,archived,expired]});
 assert.doesNotMatch(html,/KQAHIDDEN-TEST|KQAHIDDEN-ARCHIVE/);assert.match(html,/KQAEXPIRED/);assert.match(html,/Fecha vencida/);assert.match(html,/Mostrar TEST/);assert.match(html,/Archivados/);assert.equal(expired.status,'requested');
 const history=render('orders',{bookings:[archived]},'es',archived.id);assert.match(history,/Restaurar/);assert.match(history,/Archivado<\/span>/);
});
test('an archived or TEST row cannot appear in urgent call/payment cards',()=>{
 const archived=order('archived',{adminPresentation:{archived:true,archivedAt:workday.generatedAt,dateExpired:false,canComplete:false}}),testOrder=order('test',{isTest:true});
 const alerts=[archived,testOrder].map(b=>({id:'alert-'+b.id,bookingId:b.id,reference:b.reference,kind:'unpaid_service_48h',appointmentStart:b.requestedStart,canResendPaymentLink:true}));
 assert.doesNotMatch(render('today',{bookings:[archived,testOrder],adminAlerts:alerts}),/class="admin-urgent-alert"/);
});
test('urgent cards also use five-row pages while preserving direct contact actions',()=>{
 const bookings=Array.from({length:7},(_,i)=>order('urgent'+i));const alerts=bookings.map(b=>({id:'alert-'+b.id,bookingId:b.id,reference:b.reference,kind:'unpaid_service_48h',appointmentStart:b.requestedStart,canResendPaymentLink:true}));
 const html=render('today',{bookings,adminAlerts:alerts});assert.equal((html.match(/class="admin-urgent-alert"/g)||[]).length,5);assert.match(html,/KQAURGENT4/);assert.doesNotMatch(html,/KQAURGENT5/);assert.match(html,/href="tel:\+41770000000"/);assert.match(html,/Ver más/);
});
test('agenda has exact German and Spanish weekday, punctuation and prepositions in Zurich',()=>{
 assert.equal(agendaDayLabel('2026-12-05','es'),'Sábado, 5 de diciembre de 2026');assert.equal(agendaDayLabel('2026-12-05','de'),'Samstag, 5. Dezember 2026');assert.equal(agendaDayLabel('2026-03-29','de'),'Sonntag, 29. März 2026');
 const late=order('late',{requestedStart:'2026-12-04T23:30:00.000Z',confirmedStart:'2026-12-04T23:30:00.000Z'});const html=render('agenda',{bookings:[late],adminWorkday:{...workday,agendaBookingIds:[late.id]}},'es');assert.match(html,/Sábado, 5 de diciembre de 2026/);assert.match(html,/00:30/);assert.doesNotMatch(html,/5 De Diciembre De/);
});
test('customer cards use the server email groups without merging original identities and use singular order text',()=>{
 const html=render('customers');assert.equal((html.match(/class="card admin-client-card"/g)||[]).length,1);assert.match(html,/Antonio QA/);assert.match(html,/1 encargo/);assert.doesNotMatch(html,/1 encargos|Old profile|New profile/);assert.deepEqual(group.customerIds,['old-uid','new-uid']);
 assert.equal(phase3OrderCount('de',1),'1 Auftrag');assert.equal(phase3OrderCount('de',2),'2 Aufträge');
});
test('customer detail includes protected homes, validated net receipts and escaped staff-only notes without operations',()=>{
 const html=renderToStaticMarkup(React.createElement(I18nProvider,{initialLanguage:'es'},React.createElement(AdminCustomerDetail,{customer:group,data:data(),gateway,language:'es',onClose(){},onOpenBooking(){},refresh:async()=>{},notify(){}})));
 assert.match(html,/Pagado tras devoluciones/);assert.match(html,/75,00/);assert.match(html,/QA home/);assert.match(html,/KQAREAL/);assert.match(html,/Private staff note &lt;never public&gt;/);assert.match(html,/No se envían al cliente/);assert.match(html,/Guardar nota/);assert.doesNotMatch(html,/http[^\s"]+\.jpg|<never public>/);
});
test('legacy orders still expose reversible archiving without adding financial mutations',()=>{
 const html=render('orders',{bookings:[order('legacy',{legacy:true})]});assert.match(html,/>Archivar<\/button>/);assert.doesNotMatch(html,/>Cancelar encargo<|>Servicio realizado<|>Registrar horas y finalizar</);
 const completed=render('orders',{bookings:[order('paid-fixed',{adminPresentation:{archived:false,archivedAt:null,dateExpired:false,canComplete:true}})]});assert.match(completed,/>Servicio realizado<\/button>/);
});
test('phase 3 labels have complete six-language copy and a German fallback',()=>{
 for(const locale of ['de','en','es','pt','it','fr'])for(const key of ['unconfirmed','unpaid','unanswered','services','archived','expired','showTest','performedConfirmed','internalNotes'])assert.ok(phase3Text(locale,key).trim());
 assert.equal(phase3Text('invalid','showTest'),phase3Text('de','showTest'));
});
