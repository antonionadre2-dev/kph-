import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import postcss from 'postcss';

// SSR verifies only component output. CSS is tested separately; no provider or business requests run.
registerHooks({ load(url, context, nextLoad) { return url.endsWith('.css') ? { format: 'module', source: 'export {};', shortCircuit: true } : nextLoad(url, context); } });
await import('./helpers/load-account-locales.mjs');
const { default: AdminDashboard } = await import('../components/account/AdminDashboard.tsx');
const { I18nProvider } = await import('../i18n.ts');
const { adminCopy, ADMIN_COPY_KEYS } = await import('../components/account/adminCopy.ts');

const property = { id: 'local-home', ownerId: 'local-customer', name: 'Local fixture', type: 'apartment', street: 'Synthetic Street', number: '1', postalCode: '8203', city: 'Schaffhausen', rooms: 2.5, areaM2: 65, bathrooms: 1, floor: '1', elevator: true, fragranceFree: false, pets: false, notes: '', favoriteService: 'regular', archived: false, revision: 1 };
function booking(overrides = {}) { return { id: 'local-order', reference: 'LOCAL-ORDER', customerId: 'local-customer', service: 'regular', propertySnapshot: { ...property }, scopeSnapshot: { extras: [], notes: '' }, price: { totalCents: 10000, currency: 'CHF', pricingVersion: 'local-fixture' }, confirmedPrice: { totalCents: 10000, currency: 'CHF', pricingVersion: 'local-fixture' }, requestedStart: '2026-12-01T10:00:00+01:00', confirmedStart: '2026-12-01T10:00:00+01:00', proposedStart: null, status: 'confirmed', paymentStatus: 'paid', refundStatus: 'none', paidCents: 10000, refundedCents: 0, locale: 'de', terms: { version: 'local-v3', acceptedAt: '2026-11-28T10:00:00Z' }, createdAt: '2026-11-28T10:00:00Z', revision: 1, isTest: false, requiresCustomerAcceptance: false, ...overrides }; }
function render(tab = 'today', overrides = {}, language = 'de') {
  const data = { session: { uid: 'local-owner', role: 'admin', name: 'Local owner', email: 'owner@example.test', locale: 'de' }, customers: [{ id: 'local-customer', name: 'Local customer', email: 'customer@example.test', phone: '', locale: 'de', isTest: true }], properties: [property], bookings: [booking()], messages: [], audit: [], capabilities: { allowedCheckoutOrigins: [], messages: true, emailReplies: true, refunds: true }, ...overrides };
  const gateway = new Proxy({ mode: 'live' }, { get(target, key) { if (key in target) return target[key]; return () => { throw Error('A render must not call a business operation'); }; } });
  const props = { data, gateway, tab, onTabChange() {}, refresh: async () => {}, notify() {} };
  return renderToStaticMarkup(React.createElement(I18nProvider, { initialLanguage: language }, React.createElement(AdminDashboard, props)));
}

test('owner views use six real locale catalogues and German fallback without a hardcoded owner name', () => {
  assert.equal(new Set(ADMIN_COPY_KEYS).size, ADMIN_COPY_KEYS.length);
  for (const locale of ['de', 'en', 'es', 'pt', 'it', 'fr']) {
    const t = adminCopy(locale);
    for (const key of ADMIN_COPY_KEYS) assert.ok(t(key).trim(), locale + ':' + key);
    assert.ok(render('today', {}, locale).includes(t('Tu jornada de trabajo.')));
    assert.doesNotMatch(render('today', {}, locale), /Buenos días, Antonio/);
  }
  assert.equal(adminCopy('de-CH')('Por confirmar'), adminCopy('de')('Por confirmar'));
  assert.equal(adminCopy('invalid')('Por confirmar'), adminCopy('de')('Por confirmar'));
});

test('every owner section renders from supplied private data without executing operations', () => {
  for (const tab of ['today', 'orders', 'agenda', 'customers', 'cash', 'messages', 'settings']) {
    const html = render(tab);
    assert.match(html, /<h1>/);
    assert.doesNotMatch(html, /role-switch|Eventos TEST|simulatePayment|simulateRefund/);
  }
});

test('construction keeps its real service identity and an unpriced request stays for review in all six languages', () => {
  for (const locale of ['de', 'en', 'es', 'fr', 'it', 'pt']) {
    const html = render('orders', { bookings: [booking({ service: 'construction', price: { totalCents: null, currency: 'CHF', pricingVersion: 'local' }, confirmedPrice: null, status: 'requested', paymentStatus: 'not_requested', paidCents: 0 })] }, locale);
    assert.ok(html.includes(adminCopy(locale)('Limpieza de fin de obra')));
    assert.ok(!html.includes(adminCopy(locale)('Limpieza de mudanza')));
    assert.match(html, /<img[^>]+src="\/calculator-approved\/assets\/kraken-emoji-construction\.svg"/);
  }
});

test('cash excludes TEST captures and keeps queued refunds out of completed refund totals', () => {
  const html = render('cash', { bookings: [booking({ refundStatus: 'processing', refundedCents: 2000 }), booking({ id: 'local-test-order', reference: 'LOCAL-TEST', isTest: true, paidCents: 999999, price: { totalCents: 999999, currency: 'CHF', pricingVersion: 'local' }, confirmedPrice: { totalCents: 999999, currency: 'CHF', pricingVersion: 'local' } })] }, 'en');
  assert.match(html, /100\.00/); assert.match(html, /20\.00/); assert.match(html, /80\.00/);
  assert.doesNotMatch(html, /9[’',]999\.99|LOCAL-TEST/);
  assert.match(html, /1<!-- --> <!-- -->refunds in progress|1 refunds in progress/);
});

test('cash refuses inconsistent financial data instead of showing fabricated balances', () => {
  const html = render('cash', { bookings: [booking({ refundedCents: 10001 })] }, 'en');
  assert.match(html, /financial record is inconsistent/);
  assert.doesNotMatch(html, /admin-cash-stats/);
});

test('legacy bookings keep history visible with no financial, workflow or message mutation controls', () => {
  const html = render('orders', { bookings: [booking({ legacy: true, propertySnapshot: { ...property, rooms: 0, areaM2: 0, bathrooms: 0, snapshotIncomplete: true } })] }, 'en');
  assert.match(html, /Historical order/); assert.match(html, /LOCAL-ORDER/);
  assert.doesNotMatch(html, />Start service<|>Cancel order<|>Record message<|>Record hours and complete</);
  assert.match(html, /<dt>Rooms<\/dt><dd><span class="admin-not-provided">Not provided<\/span>/);
  assert.doesNotMatch(html, /— rooms|<details/);
});

test('message/refund controls reflect disabled server capabilities and never call sent mail delivered', () => {
  const html = render('orders', { capabilities: { allowedCheckoutOrigins: [], messages: false, emailReplies: false, refunds: false }, messages: [{ id: 'local-message', bookingId: 'local-order', author: 'admin', text: 'Local fixture message', createdAt: '2026-11-28T10:00:00Z', locale: 'de', delivery: 'sent' }] }, 'en');
  assert.match(html, />Sent</); assert.doesNotMatch(html, />Delivered</);
  assert.match(html, /Messaging is not configured yet/);
  assert.match(html, /Refunds are not configured yet/);
  assert.match(html, /<textarea[^>]+disabled=""/);
});

test('Today renders only server-projected urgent alerts and offers confirmation before a payment resend',()=>{
 const order=booking({isTest:false,paymentStatus:'awaiting_payment',paidCents:0});
 order.intakeSnapshot={version:1,source:'account',capturedAt:order.createdAt,customer:{name:'Original synthetic customer',email:'original@example.test',phone:'+41 77 000 00 00',locale:'de',accountAtRequest:true,customerNumber:'TEST-KD-10001',previousBookings:0},address:{street:'Synthetic Street',number:'1',postalCode:'8203',city:'Schaffhausen',floor:null,elevator:null},home:{type:'apartment',rooms:2.5,areaM2:65,bathrooms:1,pets:null,fragranceFree:null},service:{id:'regular',frequency:null,hours:null,extras:[],materials:null,selection:null},notes:{customer:null,access:null},photos:[]};
 const alert={id:'synthetic-alert',kind:'unpaid_service_48h',bookingId:order.id,reference:order.reference,appointmentStart:order.confirmedStart,canResendPaymentLink:true};
 const data={bookings:[order],customers:[{id:'local-customer',name:'Synthetic customer',email:'customer@example.test',phone:'+41 77 000 00 00',locale:'de',isTest:true}],adminAlerts:[alert]};
 for(const language of ['de','es']){
  const html=render('today',data,language);assert.ok(html.includes(adminCopy(language)('Servicio en menos de 48 h sin pagar')));assert.match(html,/href="tel:\+41770000000"/);assert.match(html,/href="https:\/\/wa.me\/41770000000"/);assert.ok(html.includes(adminCopy(language)('Reenviar enlace de pago')));
  assert.doesNotMatch(render('today',{...data,adminAlerts:[]},language),/admin-urgent-alert/);
 }
});
test('order activity shows named actors and mail delivery while the incident filter remains available',()=>{
 const event={id:'synthetic-mail',bookingId:'local-order',actor:'internal-actor-uid-should-never-render',actorName:'Antonio',action:'mail_delivery',mailType:'payment_reminder',delivery:'bounced',createdAt:'2026-12-01T08:00:00Z',isTest:true};
 const html=render('orders',{audit:[event]},'es');assert.match(html,/Antonio/);assert.doesNotMatch(html,/internal-actor-uid-should-never-render/);assert.match(html,/Recordatorio de pago/);assert.match(html,/Rebotado/);
 assert.ok(html.includes('Rebotado'));assert.doesNotMatch(html,/internal-actor-uid-should-never-render/);
 const unknown=render('orders',{audit:[{...event,actorName:undefined}]},'es');assert.doesNotMatch(unknown,/internal-actor-uid-should-never-render/);
});

test('refund review shows the server-authorised allowance instead of inventing the whole net capture as refundable', () => {
  const html = render('orders', { bookings: [booking({ paidCents: 10000, refundedCents: 2000, refundableAllowanceCents: 3000 })] }, 'en');
  const card = html.match(/<section class="card admin-refund-card">([\s\S]*?)<\/section>/)?.[1];
  assert.ok(card);
  assert.match(card, /Amount authorised under the terms:/);
  assert.match(card, /30\.00/);
  assert.doesNotMatch(card, /80\.00|100\.00|Captured minus completed refunds/);
});

test('zero allowance explains why another refund cannot be requested while unknown allowance stays unknown', () => {
  const zero = render('orders', { bookings: [booking({ refundableAllowanceCents: 0, refundStatus: 'processing' })] }, 'en');
  const card = zero.match(/<section class="card admin-refund-card">([\s\S]*?)<\/section>/)?.[1];
  assert.ok(card); assert.match(card, /0\.00/);
  assert.match(card, /No authorised amount is currently available for a new refund request/);
  assert.match(card, /<button[^>]+disabled=""/);
  const unknown = render('orders', { bookings: [booking({ refundableAllowanceCents: null })] }, 'en');
  const unknownCard = unknown.match(/<section class="card admin-refund-card">([\s\S]*?)<\/section>/)?.[1];
  assert.ok(unknownCard); assert.match(unknownCard, /For review/);
  assert.doesNotMatch(unknownCard, /CHF\s*0\.00/);
});

test('admin CSS cannot alter public-page selectors', () => {
  const source = readFileSync(new URL('../components/account/admin.css', import.meta.url), 'utf8');
  postcss.parse(source).walkRules(rule => { for (const selector of rule.selectors) assert.ok(selector.trim().startsWith('.kr-account '), selector); });
});

test('contact inbox renders six languages with explicit request semantics and manual email/phone links only',()=>{
 const contact={id:'local-contact',reference:'KCT-'+'A'.repeat(20),name:'Synthetic contact',email:'contact@example.test',phone:'+41 77 000 00 00',service:'windows',postalCode:'8203',message:'Synthetic request\nSecond line',subject:'Original enquiry',locale:'fr',channel:'phone',effectiveChannel:'email',createdAt:'2026-11-28T10:00:00.000Z'};
 for(const language of ['de','en','es','fr','it','pt']){
  const html=render('messages',{bookings:[],customers:[],properties:[],contactEnquiries:[contact]},language),t=adminCopy(language);
  assert.ok(html.includes(t('Consultas de Contacto')),language);assert.ok(html.includes(t('Consultas recibidas desde el formulario. No son reservas ni confirman fechas o pagos.')),language);assert.ok(html.includes('Synthetic contact'));assert.ok(html.includes(contact.reference));assert.match(html,/href="mailto:contact%40example.test"/);assert.match(html,/href="tel:\+41770000000"/);
  const inbox=html.match(/<section class="admin-contact-enquiries"[\s\S]*?<\/section>/)?.[0]||'';assert.ok(inbox);assert.doesNotMatch(inbox,/<form|<button|aria-pressed|Registrar mensaje|paymentStatus|verified/);assert.ok(inbox.includes('Français'));
 }
});

test('contact inbox escapes content, preserves absent historical data, and is hidden for customer sessions',()=>{
 const contact={id:'legacy-contact',reference:null,name:'<script>name</script>',email:'person?bcc=other@example.test',phone:'',service:null,postalCode:'',message:'<img src=x onerror=alert(1)>',subject:'Original <subject>',locale:'de',channel:null,effectiveChannel:null,createdAt:null};
 const html=render('messages',{bookings:[],contactEnquiries:[contact]},'es');assert.match(html,/&lt;script&gt;name&lt;\/script&gt;/);assert.match(html,/&lt;img src=x onerror=alert\(1\)&gt;/);assert.doesNotMatch(html,/<script>|<img src=x|href="mailto:[^"]*\?bcc=/);assert.match(html,/href="mailto:person%3Fbcc%3Dother%40example.test"/);assert.match(html,/Sin fecha registrada/);
 const denied=render('messages',{session:{uid:'local-customer',role:'customer',name:'Customer',email:'customer@example.test',locale:'es'},contactEnquiries:[contact]},'es');assert.doesNotMatch(denied,/admin-contact-enquiries|Original &lt;subject&gt;|person%3Fbcc/);
 assert.match(render('messages',{bookings:[],contactEnquiries:[]},'es'),/Todavía no hay consultas de Contacto/);
});

test('the owner personal-area projection drops the staff contact inbox without changing source data',async()=>{
 const {personalDashboardData}=await import('../components/account/DashboardShell.tsx');
 const data={session:{uid:'owner',role:'admin',name:'Owner',email:'owner@example.test',locale:'de'},customers:[],properties:[],bookings:[],messages:[],audit:[],contactEnquiries:[{id:'staff-only-contact',message:'Private contact enquiry'}]};
 const personal=personalDashboardData(data);assert.equal(Object.hasOwn(personal,'contactEnquiries'),false);assert.equal(data.contactEnquiries.length,1);
});
