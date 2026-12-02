import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import postcss from 'postcss';
import ts from 'typescript';

// Render-only fixtures never authenticate, write customer data, send mail or call Payrexx.
registerHooks({ load(url, context, nextLoad) { return url.endsWith('.css') ? { format:'module', source:'export {};', shortCircuit:true } : nextLoad(url, context); } });
await import('./helpers/load-account-locales.mjs');
const { default: CustomerDashboard } = await import('../components/account/CustomerDashboard.tsx');
const { I18nProvider } = await import('../i18n.ts');
const { customerText, customerError, customerCopySources } = await import('../components/account/customerCopy.ts');
const { GatewayError } = await import('../src/dashboard/domain.ts');
const property = { id:'local-home', ownerId:'local-customer', name:'Fixture Home', type:'apartment', street:'Synthetic Street', number:'1', postalCode:'8203', city:'Schaffhausen', rooms:2.5, areaM2:65, bathrooms:1, floor:'1', elevator:true, fragranceFree:true, pets:false, notes:'', favoriteService:'regular', archived:false, revision:1 };
const booking = { id:'local-booking', reference:'LOCAL-REQUEST', customerId:'local-customer', service:'regular', propertySnapshot:property, scopeSnapshot:{ extras:[], notes:'' }, price:{ totalCents:10000, currency:'CHF', pricingVersion:'local-fixture' }, confirmedPrice:null, requestedStart:'2026-12-01T10:00:00+01:00', confirmedStart:null, proposedStart:null, status:'requested', paymentStatus:'not_requested', refundStatus:'none', paidCents:0, refundedCents:0, locale:'de', terms:{ version:'local-v3', acceptedAt:'2026-11-28T10:00:00Z' }, createdAt:'2026-11-28T10:00:00Z', revision:1, isTest:true, requiresCustomerAcceptance:false };
function render(tab = 'home', overrides = {}, language = 'de') {
  const data = { session:{ uid:'local-customer', role:'customer', name:'Local Customer', email:'customer@example.test', locale:'de' }, customers:[{ id:'local-customer', name:'Local Customer', email:'customer@example.test', phone:'+41770000000', locale:'de', isTest:true }], properties:[property], bookings:[booking], messages:[], audit:[], capabilities:{ allowedCheckoutOrigins:[], messages:true, emailReplies:true, payments:false, paymentReady:false }, ...overrides };
  const gateway = new Proxy({ mode:'live' }, { get(target,key) { return key in target ? target[key] : () => { throw Error('Rendering must not invoke a business operation'); }; } });
  return renderToStaticMarkup(React.createElement(I18nProvider, { initialLanguage:language }, React.createElement(CustomerDashboard, { data, gateway, tab, onTabChange() {}, refresh:async () => {}, notify() {} })));
}

test('customer views render real locale catalogues in all six languages with German fallback', () => {
  assert.equal(new Set(customerCopySources).size, customerCopySources.length);
  for (const language of ['de','en','es','fr','it','pt']) {
    for (const source of customerCopySources) assert.ok(customerText(language, source).trim(), `${language}:${source}`);
    assert.ok(render('home', {}, language).includes(customerText(language, 'Tu hogar, ya preparado.')));
    assert.ok(render('properties', {}, language).includes(customerText(language, 'Mis viviendas')));
  }
  assert.equal(customerText('de-CH','Mis encargos'), customerText('de','Mis encargos'));
  assert.equal(customerText('unsupported','Mis encargos'), customerText('de','Mis encargos'));
});

test('every customer tab renders supplied private data without invoking gateway operations', () => {
  for (const tab of ['home','properties','bookings','account']) {
    const html = render(tab);
    assert.match(html, /<h1>/);
    assert.doesNotMatch(html, /Eventos TEST|simulatePayment|simulateRefund|role-switch|KRAKEN_DASHBOARD_CONFIG/);
  }
});

test('the customer view never uses matching email to adopt another UID or its records', () => {
  const html = render('home', {
    session:{ uid:'different-uid', role:'customer', name:'Current session', email:'customer@example.test', locale:'de' },
    customers:[{ id:'local-customer', name:'Foreign private name', email:'customer@example.test', phone:'+41770000000', locale:'de', isTest:true }],
    properties:[{ ...property, name:'FOREIGN PRIVATE HOME' }],
    bookings:[{ ...booking, reference:'FOREIGN-PRIVATE-ORDER' }],
  }, 'en');
  assert.match(html, /Current session/);
  assert.doesNotMatch(html, /Foreign private name|FOREIGN PRIVATE HOME|FOREIGN-PRIVATE-ORDER/);
});

test('incomplete historical property measurements are shown as unknown rather than real zeros', () => {
  const html = render('properties', { properties:[{ ...property, rooms:0, areaM2:0, bathrooms:0, snapshotIncomplete:true }] }, 'en');
  assert.match(html, /Property details still to complete/);
  assert.doesNotMatch(html, />0[^<]*rooms|>0[^<]*m²|>0[^<]*bathroom/);
});

test('guest calculator remains available in the active language and profile phone is required', () => {
  assert.match(render('home', {}, 'es'), /href="\/es\/offerte"/);
  assert.match(render('account', {}, 'en'), /type="tel"[^>]*required=""/);
  assert.match(render('account', {}, 'en'), /readOnly=""[^>]*autoComplete="email"|readOnly=""/);
});

test('stable server error codes are translated without echoing untrusted server messages', () => {
  for (const language of ['de','en','es','fr','it','pt']) {
    const t = (source, params) => customerText(language, source, params);
    for (const code of ['PROFILE_PHONE_REQUIRED','EMAIL_VERIFICATION_REQUIRED','SESSION_REQUIRED','NETWORK_ERROR']) {
      assert.ok(customerError(new GatewayError(code,'DO NOT ECHO PRIVATE SERVER CONTENT'), t).trim());
      assert.doesNotMatch(customerError(new GatewayError(code,'DO NOT ECHO PRIVATE SERVER CONTENT'), t), /DO NOT ECHO/);
    }
    assert.doesNotMatch(customerError(new Error('UNRECOGNIZED PRIVATE CONTENT'), t), /UNRECOGNIZED/);
  }
});

test('all literal customer translation calls exist in the locale catalogue', () => {
  const source = readFileSync(new URL('../components/account/CustomerDashboard.tsx', import.meta.url), 'utf8');
  const ast = ts.createSourceFile('CustomerDashboard.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const known = new Set(customerCopySources);
  let count = 0;
  function visit(node) {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 't' && node.arguments[0] && ts.isStringLiteral(node.arguments[0])) {
      assert.ok(known.has(node.arguments[0].text), node.arguments[0].text); count++;
    }
    ts.forEachChild(node,visit);
  }
  visit(ast); assert.ok(count > 150);
});

test('customer CSS cannot change public page selectors', () => {
  const css = postcss.parse(readFileSync(new URL('../components/account/customer.css', import.meta.url),'utf8'));
  css.walkRules(rule => { for (const selector of rule.selectors) assert.ok(selector.trim().startsWith('.kr-account '), selector); });
});

test('construction history uses the construction label in each language and is never relabelled as move-out cleaning', () => {
  for (const locale of ['de','en','es','fr','it','pt']) {
    const html = render('bookings', { bookings:[{ ...booking, service:'construction', propertySnapshot:{ ...property, favoriteService:'construction' }, scopeSnapshot:{ extras:[], notes:'Saved construction scope', selection:{ service:'construction', mode:'area', level:'light', areaM2:65, hours:0, cementM2:0, filmWindows:0, slatBlinds:0, extraArea:false } } }] }, locale);
    assert.ok(html.includes(customerText(locale,'Limpieza de fin de obra')));
    assert.ok(!html.includes(customerText(locale,'Limpieza de fin de alquiler')));
  }
});
