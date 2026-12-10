// node --import tsx --test tests/calculator-handover.browser.mjs
// Uses actual React calculator with local API stubs; never creates a real booking or payment.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {startChrome} from './helpers/chrome-cdp.mjs';
import {createHandoverFixture} from './helpers/calculator-handover-fixture.mjs';
import {bookingText} from '../src/booking/uiCopy.ts';
const evidence=process.env.KRAKEN_F1_EVIDENCE_DIR;
test('handover availability, safe manual requests, access flag and consent work in the actual calculator',async()=>{
 const fixture=process.env.KRAKEN_F1_FIXTURE_ORIGIN?null:await createHandoverFixture();
 const origin=process.env.KRAKEN_F1_FIXTURE_ORIGIN||fixture.origin;
 let browser;const results=[];
 try{
  if(evidence)await mkdir(evidence,{recursive:true});browser=await startChrome({lowMemory:true});
  const frame=()=>browser.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  const click=async(selector)=>{await browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);await frame();};
  const value=async(id,text)=>{await browser.evaluate(`(()=>{const e=document.getElementById(${JSON.stringify(id)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(text)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`);await frame();};
  const requests=()=>browser.evaluate('window.__fixture.requests.filter(r=>r.path==="/api/booking/requests"&&r.method==="POST")');
  const step=()=>browser.evaluate('document.querySelector(".kr-calc-step-panel")?.dataset.step');
  const boot=async(language,width,height,mode)=>{await browser.viewport(width,height);await browser.send('Page.navigate',{url:origin+'/offerte?lang='+language+'&mode='+mode});await browser.waitFor('!!document.querySelector(".kr-handover")');await frame();};
  for(const language of ['de','en','es','fr','it','pt'])for(const [width,height] of [[390,844],[1440,900]]){
   await boot(language,width,height,'selected');
   await browser.waitFor('document.querySelectorAll(".kr-handover-slot input").length===1');
   const slot=await browser.evaluate('window.__fixture.slot');
   assert.equal(await browser.evaluate('document.querySelector(".kr-handover-slot input").checked'),false,'availability is never preselected');
   await click('.kr-handover-slot input');
   if(language==='de'&&width===390){
    await value('kr-calc-postal','8001');
    await browser.waitFor('!!document.querySelector(".kr-handover-slot input")');
    assert.equal(await browser.evaluate('document.querySelector(".kr-handover-slot input").checked'),false,'editing postcode invalidates the selected slot');
    await click('.kr-calc-footer-next');assert.equal(await step(),'1','no stale choice may pass review validation');
    await click('.kr-handover-slot input');
   }
   await click('#kr-calc-resident-parking');await click('.kr-calc-footer-next');
   assert.equal(await step(),'2');
   const text=await browser.evaluate('document.body.innerText');
   assert.ok(text.includes(bookingText(language,'payToday')));assert.ok(text.includes(bookingText(language,'payWhenConfirmed')));
   assert.ok(text.includes(bookingText(language,'residentParkingOnly')));
   assert.equal(await browser.evaluate('document.querySelectorAll(".kr-calc-payment-overview time").length'),0,'unconfirmed request has no calculated payment deadline');
   assert.equal((await requests()).length,0);await click('#kr-calc-final-consent');
   assert.equal((await requests()).length,0,'checking the legal box must never submit the request');
   if(evidence&&['de','es'].includes(language)){
    await browser.evaluate('document.querySelector(".kr-calc-step-title")?.scrollIntoView({block:"start"})');
    await writeFile(path.join(evidence,language+'-'+width+'-review.png'),await browser.screenshot());
   }
   await click('.kr-calc-main-submit button[type="submit"]');await browser.waitFor('window.__fixture.requests.some(r=>r.path==="/api/booking/requests"&&r.method==="POST")');
   const submitted=(await requests())[0].data;
   assert.equal(submitted.confirmAvailableSlot,undefined);
   assert.deepEqual(submitted.handover,await browser.evaluate('({date:window.__fixture.handover.date,time:"10:00"})'));
   assert.equal(submitted.requestedDate,slot.date);assert.equal(submitted.requestedTime,slot.time);assert.equal(submitted.residentParkingOnly,true);
   assert.equal(submitted.language,language);assert.ok(submitted.termsHash);assert.ok(submitted.idempotencyKey);
   await browser.waitFor('document.querySelector(".kr-calc-step-panel")?.dataset.step==="1"');
   assert.equal(await browser.evaluate('document.getElementById("kr-calc-name").value'),'TEST Anna Muster','conflict preserves entered contact data');
   results.push({language,width,height,scenario:'selected-slot-and-conflict',consentPosts:0,fixturePosts:1});
  }
  for(const [mode,reason] of [['no-fit','handoverNoFit'],['no-window','handoverNoWindow'],['unknown','handoverUnknown']]){
   await boot('de',390,844,mode);
   if(mode!=='unknown'){
    await browser.waitFor(`document.querySelector('.kr-handover').innerText.includes(${JSON.stringify(bookingText('de',reason))})`);
    await browser.evaluate('Array.from(document.querySelectorAll(".kr-handover-choice input")).at(-1).click()');await frame();
   }
   await click('.kr-calc-footer-next');assert.equal(await step(),'2');
   assert.ok((await browser.evaluate('document.body.innerText')).includes(bookingText('de','handoverPending')));
   await click('#kr-calc-final-consent');assert.equal((await requests()).length,0);
   await click('.kr-calc-main-submit button[type="submit"]');await browser.waitFor('window.__fixture.requests.some(r=>r.method==="POST")');
   const payload=(await requests())[0].data;
   assert.equal(payload.handover.flexible,true);assert.equal(payload.requestedDate,undefined);assert.equal(payload.requestedTime,undefined);assert.equal(payload.residentParkingOnly,undefined);
   if(mode==='unknown')assert.deepEqual(payload.handover,{unknown:true,flexible:true});else assert.equal(payload.handover.time,'10:00');
   results.push({language:'de',width:390,height:844,scenario:mode,consentPosts:0,fixturePosts:1});
  }
  for(const [mode,width] of [['auto',390],['auto',1440],['auto-conflict',390]]){
   await boot('es',width,844,mode);
   await browser.waitFor('document.querySelectorAll(".kr-handover-slot input").length===1');
   await click('.kr-handover-slot input');
   await click('.kr-calc-footer-next');
   assert.equal(await step(),'2');
   const submit='.kr-calc-main-submit button[type="submit"]';
   assert.equal(await browser.evaluate(`document.querySelector(${JSON.stringify(submit)}).textContent.trim()`),bookingText('es','autoConfirmSubmit'));
   await click('#kr-calc-final-consent');
   assert.equal((await requests()).length,0);
   await click(submit);
   await browser.waitFor('window.__fixture.requests.some(r=>r.path==="/api/booking/requests"&&r.method==="POST")');
   const payload=(await requests())[0].data;
   assert.equal(payload.confirmAvailableSlot,true);
   assert.equal(payload.expectedSlotEndsAt,await browser.evaluate('window.__fixture.slot.endsAt'));
   if(mode==='auto-conflict'){
    await browser.waitFor('document.querySelector(".kr-calc-step-panel")?.dataset.step==="1"');
    await browser.waitFor('document.querySelectorAll(".kr-handover-slot input").length===0');
    assert.ok((await browser.evaluate('document.body.innerText')).includes(bookingText('es','autoConfirmSlotTaken')));
    assert.equal(await browser.evaluate('document.getElementById("kr-calc-name").value'),'TEST Anna Muster');
   }else{
    await browser.waitFor('Boolean(document.querySelector("#kr-calc-result-title"))');
    assert.equal(await browser.evaluate('document.querySelector("#kr-calc-result-title").textContent'),bookingText('es','appointmentConfirmed'));
    assert.ok(await browser.evaluate('Boolean(document.querySelector(".kr-calc-payment-card"))'));
    assert.ok((await browser.evaluate('document.body.innerText')).includes(bookingText('es','confirmedPayNext')));
    assert.equal(await browser.evaluate('document.querySelector(".kr-calc-payment-card button.kr-calc-primary").disabled'),true,'Payment still requires a separate action');
   }
   results.push({language:'es',width,height:844,scenario:mode,consentPosts:0,fixturePosts:1});
  }
  await boot('es',390,844,'auto-unknown');
  await click('.kr-calc-footer-next');assert.equal(await step(),'2');
  await click('#kr-calc-final-consent');
  await click('.kr-calc-main-submit button[type="submit"]');
  await browser.waitFor('window.__fixture.requests.some(r=>r.method==="POST")');
  const flexible=(await requests())[0].data;
  assert.deepEqual(flexible.handover,{unknown:true,flexible:true});
  assert.equal(flexible.confirmAvailableSlot,undefined);
  assert.equal(flexible.expectedSlotEndsAt,undefined);
  assert.equal(fixture?.rejectedHttpMutations||0,0);assert.equal(await browser.evaluate('window.__fixture.externalMutations'),0);
 }finally{
  if(evidence)await writeFile(path.join(evidence,'calculator-f1-e-f3.json'),JSON.stringify({fixture:'actual React UI with local API stubs',outboundCustomerMutations:0,realPayments:0,results},null,2));
  await browser?.close();await fixture?.close();
 }
});
