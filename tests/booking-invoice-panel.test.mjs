import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
registerHooks({load(url,context,nextLoad){return url.endsWith('.css')?{format:'module',source:'export {};',shortCircuit:true}:nextLoad(url,context);}});
await import('./helpers/load-account-locales.mjs');
const {default:InvoicePanel,invoiceMatchesFilter}=await import('../components/account/InvoicePanel.tsx');
const {invoicePanelText}=await import('../components/account/invoice-test-copy.ts');
const {fixture,booking,owner,customer}=await import('../integrations/invoices-test/tests/invoice-fixtures.ts');
const {dashboardTab}=await import('../components/account/DashboardShell.tsx');
const source=await fixture().service.issueForConfirmedBooking(owner,booking());
const names=Object.fromEntries(['de','en','es','pt','it','fr'].map(locale=>[locale,'Confirmed cleaning']));
const live={...source,test:false,number:'R-2026-0001',bookingId:'local-booking-1',customer:{...source.customer,name:'Local customer'},serviceAddress:{...source.serviceAddress,name:'Local customer'},serviceName:names,lines:source.lines.map(line=>({...line,description:names})),bookingRevision:1,canCheckout:true,documentReady:true};
const render=(invoice=live,props={})=>renderToStaticMarkup(React.createElement(InvoicePanel,{environment:'account',actor:customer,invoices:[invoice],initialInvoiceId:invoice.id,locale:'es',...props}));
const noop=async()=>{throw Error('No financial side effect on render');};

test('customer invoice filters and empty state are clear without exposing the owner customer-search',()=>{
 for(const locale of ['de','en','es','pt','it','fr']){
  const html=render(live,{locale,invoices:[],initialInvoiceId:undefined});
  assert.ok(html.includes(invoicePanelText(locale,'customerEmpty')));
  assert.doesNotMatch(html,/type="search"/);
 }
 assert.equal(invoiceMatchesFilter('overdue','open',true),true);
 assert.equal(invoiceMatchesFilter('partially_refunded','paid',true),true);
 assert.equal(invoiceMatchesFilter('cancelled','paid',true),false);
 assert.equal(invoiceMatchesFilter('overdue','open',false),false);
});

test('real invoice view offers online checkout from the authoritative payment capability in six languages',()=>{
 for(const locale of ['de','en','es','pt','it','fr']){
  const html=render(live,{locale,paymentDetails:{[live.id]:{onlineAvailable:true,bankDetailsVerified:false}},actions:{checkout:noop,download:noop}});
  const visible=html.replace(/<[^>]*>/g,' ');
  assert.doesNotMatch(visible,/\bTEST\b/);assert.ok(visible.includes(invoicePanelText(locale,'onlinePayLive')));
  assert.match(html,/iv-button-primary/);
  assert.ok(!visible.includes(invoicePanelText(locale,'notConfigured')));assert.ok(!visible.includes(invoicePanelText(locale,'qr')));assert.doesNotMatch(html,/IBAN|data:image/);
 }
});

test('explicit TEST invoices retain their isolated online checkout action in all six languages',()=>{
 const testInvoice={...live,test:true,number:'TEST-R-2026-0001'};
 for(const locale of ['de','en','es','pt','it','fr']){
  const html=render(testInvoice,{locale,paymentDetails:{[testInvoice.id]:{onlineAvailable:true}},actions:{checkout:noop}});
  assert.ok(html.includes(invoicePanelText(locale,'onlinePay')));
  assert.match(html,/iv-button-primary/);
  assert.match(html,/TEST/);
 }
});

test('paid invoices display only actual verification facts and authorized receipts, with no payment action or invented card/date',()=>{
 const paid={...live,status:'paid',canCheckout:false,receiptReady:true,paymentProof:{transactionId:'fixture-verified-transaction',amountCents:live.totalCents,verifiedAt:'2026-11-30T10:00:00Z'}};
 const html=render(paid,{actions:{download:noop,checkout:noop},paymentDetails:{[live.id]:{onlineAvailable:true}}});
 assert.ok(html.includes(invoicePanelText('es','verifiedAt')));assert.ok(html.includes(invoicePanelText('es','receipt')));assert.match(html,/Payrexx/);
 assert.ok(!html.includes(invoicePanelText('es','paymentDate')));assert.ok(!html.includes(invoicePanelText('es','onlinePayLive')));assert.doesNotMatch(html,/Tarjeta|no está conectado|no está disponible/);
 assert.ok(!render({...paid,receiptReady:false},{actions:{download:noop}}).includes(invoicePanelText('es','receipt')));
});

test('the invoice displays the verified provider method in every locale',()=>{
 const paid={...live,status:'paid',canCheckout:false,receiptReady:true,paymentProof:{transactionId:'42',amountCents:live.totalCents,verifiedAt:null,method:'twint'}};
 for(const locale of ['de','en','es','pt','it','fr'])assert.match(render(paid,{locale}),/TWINT/);
});

test('a real account distinguishes genuine TEST documents and only enables the optional invoice route with capability',()=>{
 const testInvoice={...live,test:true,number:'TEST-R-2026-0001'};
 assert.match(render(testInvoice),/TEST/);
 assert.equal(dashboardTab('?tab=invoices',false,false),'home');assert.equal(dashboardTab('?tab=invoices',false,true),'invoices');assert.equal(dashboardTab('?tab=cash',true,false),'cash');
});

test('owner cash totals never mix TEST receipts into real revenue',()=>{
 const paid={...live,status:'paid',canCheckout:false,paymentProof:{transactionId:'live-proof',amountCents:live.totalCents,verifiedAt:null}};
 const synthetic={...paid,id:'synthetic-invoice',test:true,number:'TEST-R-2026-0002',totalCents:90000,lines:paid.lines.map(line=>({...line,unitCents:90000,totalCents:90000})),paymentProof:{transactionId:'test-proof',amountCents:90000,verifiedAt:null}};
 const cashSummary={version:1,month:'2026-11',basis:'issued_at',currency:'CHF',mode:'live',generatedAt:'2026-12-05T10:00:00Z',invoiceIds:[paid.id],totals:{receivedCents:45000,pendingCents:0,overdueCents:0,refundedCents:0},excludedTest:1,excludedReview:0};
 const html=render(paid,{actor:owner,invoices:[paid,synthetic],cashSummary,initialInvoiceId:undefined});
 const stats=html.slice(html.indexOf('iv-stat-grid'),html.indexOf('iv-filter-bar'));
 assert.ok(stats.includes('450'));assert.ok(!stats.includes('900'));assert.ok(!stats.includes('1.350'));assert.ok(!stats.includes('1,350'));
 assert.ok(html.includes(invoicePanelText('es','realTotals')));assert.ok(html.includes(synthetic.number));
});

test('account cash never invents financial totals from client invoice rows without server summary',()=>{const html=render(live,{actor:owner,initialInvoiceId:undefined});assert.ok(!html.includes('iv-stat-grid'));});


test('loading invoices show a stable skeleton rather than a visible loading sentence',()=>{
 const html=render(live,{loading:true});assert.match(html,/iv-loading-skeleton/);assert.match(html,/iv-skeleton-totals/);assert.equal((html.match(/class="iv-skeleton-row"/g)||[]).length,5);
});


test('cash note follows the authoritative server mode in all six languages without inferring financial mode or totals from rows',async()=>{
 const {phase1InvoiceText}=await import('../components/account/phase1-invoice-copy.ts');
 const synthetic={...live,test:true,number:'TEST-R-2026-0001',totalCents:90000};
 const cashSummary={version:1,month:'2026-12',basis:'issued_at',currency:'CHF',mode:'test',generatedAt:'2026-12-05T12:00:00Z',invoiceIds:[synthetic.id],totals:{receivedCents:56000,pendingCents:112000,overdueCents:56000,refundedCents:0},excludedTest:0,excludedReview:0};
 for(const locale of ['de','en','es','pt','it','fr']){
  const html=render(synthetic,{actor:owner,invoices:[synthetic],cashSummary,locale,initialInvoiceId:undefined});
  assert.ok(html.includes(phase1InvoiceText(locale,'testTotals')));assert.ok(!html.includes(invoicePanelText(locale,'realTotals')));
  const liveHtml=render(synthetic,{actor:owner,invoices:[synthetic],cashSummary:{...cashSummary,mode:'live'},locale,initialInvoiceId:undefined});
  assert.ok(liveHtml.includes(invoicePanelText(locale,'realTotals')));assert.ok(!liveHtml.includes(phase1InvoiceText(locale,'testTotals')));
 }
});

test('missing runtime online availability never invents a payment action',()=>{
 for(const details of [{}, {onlineAvailable:false}]){
  const html=render(live,{paymentDetails:{[live.id]:details},actions:{checkout:noop}});
  assert.ok(!html.includes(invoicePanelText('es','onlinePayLive')));
 }
});

test('bank instructions issued are visible in both invoice panels and never render as a receipt', async () => {
 const {paymentPageText} = await import('../src/invoicing/payment-page-copy.ts');
 const issued = {...live, paymentInstructionsIssued: true};
 for (const locale of ['de','en','es','pt','it','fr']) {
  for (const actor of [owner,customer]) {
   const tag = paymentPageText(locale,'instructionsIssued');
   const html=render(issued,{actor,locale,actions:{download:noop}});
   assert.ok(html.includes(tag));
   assert.ok(html.includes(paymentPageText(locale,'instructionsHint')));
   assert.ok(!html.includes(invoicePanelText(locale,'receipt')));
   const list=render(issued,{actor,locale,initialInvoiceId:undefined});
   assert.ok(list.includes(tag));
   assert.ok(!render(live,{actor,locale}).includes(tag));
   const paid={...issued,status:'paid',receiptReady:true,paymentProof:{transactionId:'42',amountCents:live.totalCents,verifiedAt:null}};
   assert.ok(!render(paid,{actor,locale}).includes(tag));
  }
 }
});
