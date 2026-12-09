import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const result=await build({stdin:{resolveDir:root,loader:'tsx',contents:`import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';import Summary from './components/CalculatorPaymentSummary.tsx';import {bookingText} from './src/booking/uiCopy.ts';import {calculatePrice,defaultSelection} from './src/booking/pricing.ts';export {bookingText};export const amount=calculatePrice(defaultSelection('endOfTenancy')).totalCents;export const render=(language,booking,amountOverride=amount,amountLabel)=>renderToStaticMarkup(<Summary language={language} booking={booking} amount={amountOverride} amountLabel={amountLabel} money={c=>'CHF '+(c/100).toFixed(2)}/>);`},write:false,bundle:true,platform:'node',format:'cjs',packages:'external',loader:{'.css':'empty'},logLevel:'silent'});
const module={exports:{}};new Function('require','module','exports',result.outputFiles[0].text)(createRequire(path.join(root,'package.json')),module,module.exports);
const {render,bookingText,amount}=module.exports;
const plain=html=>html.replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&#x27;/g,"'").replace(/&#x2F;/g,'/').replace(/\s+/g,' ');
test('all six summaries separate zero due today and engine amount after confirmation without inventing a deadline',()=>{
 for(const lang of ['de','en','es','fr','it','pt']){
  const html=render(lang),text=plain(html);
  assert.ok(text.includes(bookingText(lang,'payToday')));assert.ok(text.includes(bookingText(lang,'payWhenConfirmed')));
  assert.match(html,/CHF 0\.00/);assert.ok(text.includes('CHF '+(amount/100).toFixed(2)));
  assert.ok(text.includes(bookingText(lang,'payLinkAfter')));assert.ok(text.includes(bookingText(lang,'payRulePending')));
  assert.match(html,/href="[^"]*\/terms[^\"]*#agb-4-1"/);assert.doesNotMatch(html,/<time\b|807|48 Stunden|drei Tagen|three days|2027-01/);
  assert.doesNotMatch(render(lang,{payment:{amountPaidCents:0,paymentDueAt:'2027-01-12T10:00:00.000Z'}}),/<time\b/,'unconfirmed input must not create a deadline');
 }
});
test('confirmed summaries display exact persisted deadline and authoritative outstanding amount, not a new clock calculation',()=>{
 const deadline='2027-01-12T10:17:00.000Z';
 for(const language of ['de','en','es','fr','it','pt']){
  const booking={confirmedAt:Date.parse('2027-01-09T09:00:00Z'),payment:{model:'full_prepayment',amountPaidCents:12500,outstandingCents:amount-12500,paymentDueAt:deadline}};
  const html=render(language,booking),text=plain(html);
  assert.ok(html.includes('dateTime="'+deadline+'"'));assert.ok(text.includes('CHF '+((amount-12500)/100).toFixed(2)));
  assert.ok(text.includes(bookingText(language,'payBy')));assert.doesNotMatch(text,new RegExp(bookingText(language,'payToday')));
  assert.doesNotMatch(render(language,{...booking,payment:{...booking.payment,paymentDueAt:'invalid'}}),/<time\b/);
 }
 assert.ok(plain(render('de',null,null)).includes(bookingText('de','individual')),'a personal quote must not invent an amount');
});

test('request-only price qualifiers remain alongside the amount without changing the engine value',()=>{const html=render('de',null,25000,'ab CHF 250.00');assert.match(html,/ab CHF 250\.00/);assert.match(html,/CHF 0\.00/);const estimate=render('en',null,13200,'Estimate: CHF 132.00');assert.match(estimate,/Estimate: CHF 132\.00/);});
