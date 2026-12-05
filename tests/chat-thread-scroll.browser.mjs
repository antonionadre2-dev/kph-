import path from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';
import {startChrome} from './helpers/chrome-cdp.mjs';
import {createPhase5ReviewServer} from '../scripts/dashboard-phase5-test-server.ts';

const artifacts=path.resolve(process.env.KRAKEN_CHAT_SCROLL_ARTIFACT_DIR||'../../dashboard-phase5-test-2026-12-05/scroll');
await mkdir(artifacts,{recursive:true});
const preview=await createPhase5ReviewServer(4397),server=await preview.listen(),browser=await startChrome();
const proof={testOnly:true,origin:preview.origin,externalProviders:0,checks:[],measurements:[],errors:[],externalOrigins:[],failedRequests:[],passed:false};
browser.on('Runtime.exceptionThrown',event=>proof.errors.push(event.exceptionDetails?.exception?.description||event.exceptionDetails?.text));
browser.on('Network.requestWillBeSent',event=>{const url=new URL(event.request.url);if(/^https?:$/.test(url.protocol)&&url.origin!==preview.origin)proof.externalOrigins.push(url.origin);});
browser.on('Network.responseReceived',event=>{if(event.response.status>=400)proof.failedRequests.push({status:event.response.status,url:event.response.url});});
await browser.send('Network.enable');
// Delay only authorized local media responses, after history has already rendered.
// The viewport double exercises the real keyboard listeners without claiming a physical device.
await browser.send('Page.addScriptToEvaluateOnNewDocument',{source:String.raw`(()=>{const original=fetch;window.__scrollMedia={delay:0,pending:0,delayed:0};window.fetch=async function(input,init){const response=await original.call(this,input,init);if(/\/media\/[a-f0-9]+\/access(?:$|\?)/.test(String(input))&&window.__scrollMedia.delay){window.__scrollMedia.pending++;window.__scrollMedia.delayed++;await new Promise(resolve=>setTimeout(resolve,window.__scrollMedia.delay));window.__scrollMedia.pending--;}return response;};let height=null,top=0;class Viewport extends EventTarget{get height(){return height??innerHeight}get width(){return innerWidth}get offsetTop(){return top}get offsetLeft(){return 0}get pageTop(){return scrollY+top}get pageLeft(){return 0}get scale(){return 1}}const viewport=new Viewport;Object.defineProperty(window,'visualViewport',{configurable:true,value:viewport});window.__scrollKeyboard=(value=null,offset=0)=>{height=value;top=offset;viewport.dispatchEvent(new Event('resize'));viewport.dispatchEvent(new Event('scroll'));};window.addEventListener('resize',()=>viewport.dispatchEvent(new Event('resize')));})();`});
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const wait=expression=>browser.waitFor('Boolean('+expression+')',20000);
const evaluate=expression=>browser.evaluate(expression);
const click=selector=>evaluate(`(()=>{const node=document.querySelector(${JSON.stringify(selector)});if(!node)throw Error('MISSING_TARGET');node.click();return true})()`);
const snapshot=`(()=>{const log=document.querySelector('.kr-chat-log'),top=log.getBoundingClientRect().top,node=[...log.querySelectorAll('[data-message-id]')].find(node=>node.getBoundingClientRect().bottom>=top);return{id:node?.dataset.messageId,offset:node?.getBoundingClientRect().top-top,count:log.querySelectorAll('[data-message-id]').length,top:log.scrollTop,height:log.scrollHeight,distance:log.scrollHeight-log.scrollTop-log.clientHeight}})()`;
const distance=`(()=>{const log=document.querySelector('.kr-chat-log');return log.scrollHeight-log.scrollTop-log.clientHeight})()`;
function check(value,name,detail){proof.checks.push({name,passed:Boolean(value),detail});}
async function visit(role,width,height){
 await browser.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<768||height<500});
 await browser.send('Emulation.setTouchEmulationEnabled',{enabled:width<768||height<500,maxTouchPoints:1});
 await browser.send('Page.navigate',{url:preview.origin+'/?role='+role+'&lang=es&tab='+(role==='owner'?'messages':'home')});
 if(role==='owner'){await wait('document.querySelector(".kr-chat-inbox-row")');await click('[data-conversation-id="phase4-anna-main"]');}
 await wait('document.querySelectorAll(".kr-chat-log [data-message-id]").length>=30');
 await evaluate('document.fonts.ready.then(()=>true)');await pause(250);
 await wait('[...document.querySelectorAll(".kr-chat-log img")].every(img=>img.complete&&img.naturalWidth>0)');
}
try{
 for(const[role,width,height]of[['owner',1200,668],['customer',390,844],['customer',844,390]]){
  const name=role+' '+width+'x'+height;await visit(role,width,height);
  check((await evaluate(distance))<=2,name+' initially follows loaded photos',await evaluate(snapshot));
  await evaluate('document.querySelector(".kr-chat-log").scrollTop=0');await pause(100);
  const anchor=await evaluate(snapshot);await evaluate('window.__scrollMedia.delay=800');await click('.kr-chat-earlier');
  await wait('document.querySelectorAll(".kr-chat-log [data-message-id]").length>='+String(anchor.count+30));
  const offset=()=>evaluate(`(()=>{const log=document.querySelector('.kr-chat-log'),node=log.querySelector('[data-message-id="${anchor.id}"]');return node.getBoundingClientRect().top-log.getBoundingClientRect().top})()`);
  await pause(100);const beforePhotos=await offset();await wait('window.__scrollMedia.delayed>0&&window.__scrollMedia.pending===0');await pause(250);const afterPhotos=await offset();
  proof.measurements.push({name,anchor,beforePhotos,afterPhotos,media:await evaluate('window.__scrollMedia')});
  check(Math.abs(beforePhotos-anchor.offset)<=2,name+' preserves anchor before photo response',{before:anchor.offset,after:beforePhotos});
  check(Math.abs(afterPhotos-anchor.offset)<=2,name+' preserves anchor after delayed photo layout',{before:anchor.offset,after:afterPhotos});
  await evaluate('window.__scrollMedia.delay=0');
  for(let page=0;page<8;page++){if(!await evaluate('Boolean(document.querySelector(".kr-chat-earlier"))'))break;const count=await evaluate('document.querySelectorAll(".kr-chat-log [data-message-id]").length');await click('.kr-chat-earlier');await wait('document.querySelectorAll(".kr-chat-log [data-message-id]").length>'+count);await pause(60);}
  check(await evaluate('document.querySelectorAll(".kr-chat-log [data-message-id]").length===200'),name+' loads full history without duplicates');await pause(250);
  await evaluate('document.querySelector(".kr-chat-log").scrollTop=0');await pause(100);const before=await evaluate(snapshot);
  await evaluate(`fetch('/__phase5/inject',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({author:'${role==='owner'?'customer':'admin'}',text:'TEST · Scroll regression '+${JSON.stringify(name)}})}).then(response=>{if(!response.ok)throw Error('INJECTION_FAILED');return response.json()})`);
  await wait('document.querySelector(".kr-chat-new-messages")');const after=await evaluate(snapshot);check(Math.abs(after.top-before.top)<=2,name+' incoming message preserves reader position',{before,after});
  await click('.kr-chat-new-messages');await pause(450);const latest=await evaluate(snapshot);proof.measurements.push({name,latest});check(latest.distance<=2,name+' new-message button reaches latest within450ms',latest);
  await writeFile(path.join(artifacts,role+'-'+width+'x'+height+'.png'),await browser.screenshot());
  if(role==='customer'){
   await evaluate('window.__scrollKeyboard(210,12)');await pause(180);
   const keyboard=await evaluate(`(()=>{const composer=document.querySelector('.kr-chat-composer').getBoundingClientRect();return{top:composer.top,bottom:composer.bottom,distance:${distance}}})()`);
   proof.measurements.push({name,keyboard});check(keyboard.top>=11&&keyboard.bottom<=223,name+' keyboard remains responsive with composer visible',keyboard);
   await evaluate('window.__scrollKeyboard()');await pause(100);await click('.kr-chat-header-actions button');await wait('!document.querySelector(".kr-chat-dialog[open]")');
   check(await evaluate('Boolean(document.querySelector("footer")?.getBoundingClientRect().height)'),name+' closes chat and restores page');
  }
  // Avoid cached history making the next case skip the initial last30 page.
  await evaluate('localStorage.clear()');await evaluate(`fetch('/__phase5/control',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({reset:true,role:'owner'})}).then(response=>response.ok)`);
 }
 check(proof.errors.length===0,'zero browser exceptions',proof.errors);check(proof.externalOrigins.length===0,'zero external origins',proof.externalOrigins);check(proof.failedRequests.length===0,'zero failed local resources',proof.failedRequests);proof.passed=proof.checks.every(check=>check.passed);
}catch(error){proof.failure=String(error);await writeFile(path.join(artifacts,'failure.png'),await browser.screenshot()).catch(()=>{});}
finally{await writeFile(path.join(artifacts,'proof.json'),JSON.stringify(proof,null,2)+'\n');await browser.close();server.closeAllConnections?.();server.close();await preview.close();}
console.log(JSON.stringify({passed:proof.passed,checks:proof.checks.length,errors:proof.errors.length,artifacts,failure:proof.failure}));if(!proof.passed)process.exitCode=1;
