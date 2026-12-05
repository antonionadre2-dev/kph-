import assert from 'node:assert/strict';
import path from 'node:path';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {startChrome} from './helpers/chrome-cdp.mjs';
import {createPhase5ReviewServer} from '../scripts/dashboard-phase5-test-server.ts';
import {PHASE5_REVIEW_IDENTITIES} from './helpers/dashboard-phase5-review-runtime.ts';
import {mergeChatConversations} from '../src/chat/state.ts';

const artifacts=path.resolve(process.env.KRAKEN_PHASE5_NAVIGATION_ARTIFACT_DIR||'../../dashboard-phase5-test-2026-12-05/navigation');
await mkdir(artifacts,{recursive:true});
const proof={testOnly:true,externalProviders:0,checks:[],screenshots:[],requests:[],responses:[],browserErrors:[],externalOrigins:[],failures:[],physicalDeviceTested:false};
const check=(passed,name,detail)=>{proof.checks.push({name,passed:Boolean(passed),...(detail===undefined?{}:{detail})});if(!passed)proof.failures.push({name,detail});};
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let preview,server,b,stage='source-regressions';
const responseWork=[];
try{
 // Evaluate the actual component's refresh signal against the inbox-window bug.
 // A new false row must invalidate it, while text/read changes must not scan again.
 const source=await readFile(new URL('../components/account/AdminDashboard.tsx',import.meta.url),'utf8');
 const expression=source.match(/const unansweredSignal=([^;]+);/)?.[1];
 assert.ok(expression,'AdminDashboard refresh signal is present');
 const signal=new Function('chat','return ('+expression.replace(/\s+as const/g,'')+');');
 const rows=Array.from({length:205},(_,n)=>({id:'client-'+String(n).padStart(3,'0'),needsReply:true,lastSequence:1,updatedAt:new Date(Date.UTC(2026,11,1,0,n)).toISOString(),lastText:'Question',customerReadSequence:1,adminReadSequence:0,unreadCustomer:0,unreadAdmin:1}));
 const inbox=rows.slice(-200).reverse(),answered={...rows[0],needsReply:false,lastSequence:2,updatedAt:'2026-12-05T12:00:00.000Z',lastText:'Reply'};
 const merged=mergeChatConversations(inbox,[answered,...inbox.slice(0,99)]);
 check(signal({conversations:inbox})!==signal({conversations:merged}),'newly observed answered row beyond latest200 invalidates canonical queue',{canonicalBefore:205,canonicalAfter:204,initialInbox:200,updatedInbox:merged.length});
 check(signal({conversations:inbox})===signal({conversations:inbox.map((row,n)=>n?row:{...row,lastText:'Another question',lastSequence:2,updatedAt:'2026-12-05T12:00:00.000Z',adminReadSequence:2,unreadAdmin:0})}),'text, time, sequence and read changes preserve refresh signal');
 check(signal({conversations:inbox})!==signal({conversations:inbox.map((row,n)=>n?row:{...row,needsReply:false})}),'known needsReply transition invalidates canonical queue');

 preview=await createPhase5ReviewServer(4396);server=await preview.listen();b=await startChrome();proof.origin=preview.origin;
 const responseById=new Map();
 b.on('Runtime.exceptionThrown',event=>proof.browserErrors.push(event.exceptionDetails?.exception?.description||event.exceptionDetails?.text));
 b.on('Network.requestWillBeSent',event=>{
  const url=new URL(event.request.url);if(!/^https?:$/.test(url.protocol))return;
  if(url.origin!==preview.origin)proof.externalOrigins.push(url.origin);
  if(!url.pathname.startsWith('/api/')&&!url.pathname.startsWith('/__phase5/'))return;
  let conversationId=url.searchParams.get('conversationId');
  if(event.request.postData&&url.pathname.includes('/chat/')){try{conversationId=JSON.parse(event.request.postData).conversationId||conversationId;}catch{}}
  proof.requests.push({stage,id:event.requestId,method:event.request.method,path:url.pathname,query:url.search,...(conversationId?{conversationId}:{})});
 });
 b.on('Network.responseReceived',event=>{
  const url=new URL(event.response.url);if(url.origin!==preview.origin||!url.pathname.startsWith('/api/'))return;
  const row={stage,id:event.requestId,path:url.pathname,status:event.response.status};proof.responses.push(row);responseById.set(event.requestId,row);
 });
 b.on('Network.loadingFinished',event=>{
  const row=responseById.get(event.requestId);
  if(!row||!['/api/kraken-dashboard/dashboard','/api/kraken-dashboard/chat/admin-queue'].includes(row.path))return;
  responseWork.push(b.send('Network.getResponseBody',{requestId:event.requestId}).then(result=>{row.body=JSON.parse(result.base64Encoded?Buffer.from(result.body,'base64').toString():result.body);}).catch(error=>{row.bodyError=String(error);}));
 });
 await b.send('Network.enable');
 const wait=(expression,timeout=20000)=>b.waitFor('Boolean('+expression+')',timeout);
 const click=expression=>b.evaluate(`(()=>{const node=${expression};if(!node)throw Error('MISSING_TARGET');node.click();return true})()`);
 const apiCount=path=>proof.requests.filter(row=>row.path===path).length;
 const summaryCount=()=>apiCount('/api/kraken-dashboard/chat/admin-queue');
 const dashboardCount=()=>apiCount('/api/kraken-dashboard/dashboard');
 async function networkSettled(){await pause(120);await Promise.allSettled(responseWork);}
 async function screenshot(name){const file=path.join(artifacts,name+'.png');await writeFile(file,await b.screenshot());proof.screenshots.push(file);}
 async function visit(query,width=1200,height=800){
  await b.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<768});
  await b.send('Emulation.setTouchEmulationEnabled',{enabled:width<768,maxTouchPoints:1});
  const setup=await fetch(preview.origin+'/__phase5/control',{method:'POST',headers:{'Content-Type':'application/json',Origin:preview.origin},body:JSON.stringify({reset:true,role:'owner',scenario:'normal'})});assert.equal(setup.status,200);
  await b.send('Page.navigate',{url:preview.origin+'/?'+query});
  await wait('document.querySelector(".kr-account")');await b.evaluate('document.fonts.ready.then(()=>true)');
 }
 const todayView=()=>b.evaluate(`(()=>({counts:[...document.querySelectorAll('.admin-workday-counters .admin-stat strong')].map(node=>node.textContent.trim()),generatedAt:document.querySelector('.admin-workday-updated')?.textContent.trim()}))()`);
 async function assertFinancials(before,name){const after=await todayView();check(JSON.stringify([after.counts[0],after.counts[1],after.counts[3],after.generatedAt])===JSON.stringify([before.counts[0],before.counts[1],before.counts[3],before.generatedAt]),name+': other operational counts and financial snapshot time unchanged',{before,after});}
 const state=()=>b.evaluate('window.__phase5Review.state()');
 const inject=author=>b.evaluate(`fetch('/__phase5/inject',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({author:${JSON.stringify(author)},text:'TEST navigation regression '+${JSON.stringify(author)}})}).then(async response=>{if(!response.ok)throw Error('LOCAL_INJECTION_FAILED');return response.json()})`);
 const navigate=tab=>b.evaluate('window.__phase5Review.navigate('+JSON.stringify('/admin?tab='+tab)+')');

 for(const width of[390,1200]){
  stage='owner-personal-'+width;const start=proof.requests.length;
  await visit('role=owner&personal=1&tab=home&lang=es',width,width===390?844:800);
  await wait('document.querySelector(".owner-personal-messages a")');await pause(1800);
  const entry=await b.evaluate(`(()=>{const node=document.querySelector('.owner-personal-messages a'),r=node.getBoundingClientRect();return{text:node.textContent.trim(),href:node.getAttribute('href'),width:r.width,height:r.height,visible:r.width>0&&r.height>0&&r.bottom>0&&r.top<innerHeight,chatLauncher:Boolean(document.querySelector('.kr-chat-launcher'))}})()`);
  check(entry.visible,'owner personal '+width+': message link visible',entry);
  check(!entry.chatLauncher,'owner personal '+width+': no personal chat launcher');
  check(proof.requests.slice(start).every(row=>!row.path.startsWith('/api/kraken-dashboard/chat')),'owner personal '+width+': no self chat API request',proof.requests.slice(start));
  await screenshot('owner-personal-'+width);
  await click('document.querySelector(".owner-personal-messages a")');await wait('document.querySelector(".kr-chat-inbox-row")');
  check(await b.evaluate('new URLSearchParams(location.search).get("tab")==="messages"&&!new URLSearchParams(location.search).has("personal")'),'owner personal '+width+': message link reaches admin inbox');
  check(proof.requests.slice(start).every(row=>row.conversationId!==PHASE5_REVIEW_IDENTITIES.owner.uid),'owner personal '+width+': no owner-to-self conversation request');
  await screenshot('owner-inbox-after-personal-'+width);
 }

 stage='today-initial';let summaries=summaryCount();
 await visit('role=owner&tab=today&lang=es');await wait('document.querySelectorAll(".admin-workday-counters .admin-stat").length===4');
 await b.waitFor('window.__phase5Review.testOnly===true');
 for(let n=0;n<80&&summaryCount()===summaries;n++)await pause(50);
 await networkSettled();await pause(1800);
 check(summaryCount()===summaries+1,'Today initial canonical summary requested once',{before:summaries,after:summaryCount()});
 const baseline=await todayView(),fullLoads=dashboardCount();summaries=summaryCount();
 check(baseline.counts[2]==='0','all TEST conversations excluded from canonical operational queue',baseline);
 check((await state()).conversations.find(row=>row.id===PHASE5_REVIEW_IDENTITIES.customer.uid).needsReply===true,'waiting customer is unanswered before repeated messages');
 await screenshot('today-initial-canonical');

 stage='same-waiting-customer';
 for(let n=0;n<2;n++){await inject('customer');await pause(1800);}
 const current=await state(),main=current.conversations.find(row=>row.id===current.mainConversationId);
 await b.evaluate('window.__phase5Review.client.read('+JSON.stringify(current.mainConversationId)+','+main.lastSequence+')');await pause(2600);
 check((await state()).conversations.find(row=>row.id===current.mainConversationId).needsReply===true,'mark-read preserves unanswered membership');
 check(summaryCount()===summaries,'repeated text and read events do not rescan canonical summary',{before:summaries,after:summaryCount()});
 check(dashboardCount()===fullLoads,'repeated text and read events do not reload full dashboard',{before:fullLoads,after:dashboardCount()});
 await assertFinancials(baseline,'repeated text/read');

 stage='needs-reply-transition';await inject('admin');
 for(let n=0;n<100&&summaryCount()===summaries;n++)await pause(50);
 await networkSettled();await pause(1800);
 check((await state()).conversations.find(row=>row.id===current.mainConversationId).needsReply===false,'admin reply clears unanswered membership');
 check(summaryCount()===summaries+1,'needsReply true to false requests one canonical summary',{before:summaries,after:summaryCount()});
 check(dashboardCount()===fullLoads,'needsReply transition does not reload full dashboard');
 await assertFinancials(baseline,'needsReply transition');summaries=summaryCount();
 await screenshot('today-after-admin-reply');

 stage='today-reentry';await navigate('messages');await wait('document.querySelector(".kr-chat-inbox-row")');await pause(1800);
 check(summaryCount()===summaries,'leaving Today does not fetch a summary');
 await navigate('today');await wait('document.querySelector(".admin-today")');
 for(let n=0;n<80&&summaryCount()===summaries;n++)await pause(50);
 await networkSettled();await pause(1800);
 check(summaryCount()===summaries+1,'returning to Today requests one fresh canonical summary with unchanged membership',{before:summaries,after:summaryCount()});
 check(dashboardCount()===fullLoads,'Today reentry does not reload full dashboard');
 await assertFinancials(baseline,'Today reentry');

 stage='queue-unavailable';summaries=summaryCount();
 await visit('role=owner&tab=today&lang=es&scenario=queue-unavailable');await wait('document.querySelector(".admin-workday-unknown")');
 await wait('[...document.querySelectorAll(".admin-today .admin-callout button")].some(node=>node.textContent.trim()==="Volver a intentar")');
 await networkSettled();const unavailable=await todayView(),failedFullLoads=dashboardCount();
 check(unavailable.counts[2]==='No disponible','503 displays unknown unanswered count',unavailable);
 check(proof.responses.some(row=>row.stage===stage&&row.path.endsWith('/admin-queue')&&row.status===503),'one intentional local summary failure observed');
 check(summaryCount()===summaries+1,'unavailable summary does not silently retry or reload dashboard');
 await screenshot('today-queue-unavailable');
 stage='queue-retry';await click('[...document.querySelectorAll(".admin-today .admin-callout button")].find(node=>node.textContent.trim()==="Volver a intentar")');
 await wait('!document.querySelector(".admin-workday-unknown")&&document.querySelectorAll(".admin-workday-counters .admin-stat strong")[2]?.textContent.trim()==="0"');
 await pause(1800);await networkSettled();
 check(summaryCount()===summaries+2,'retry requests one canonical summary and recovers',{before:summaries,after:summaryCount()});
 check(dashboardCount()===failedFullLoads,'queue retry does not reload full dashboard');
 await assertFinancials(unavailable,'queue retry');await screenshot('today-queue-recovered');

 check(proof.responses.filter(row=>row.path.endsWith('/admin-queue')&&row.status>=400).length===1,'only expected single503 summary response');
 check(proof.responses.filter(row=>row.path.endsWith('/admin-queue')&&row.status===200).every(row=>row.body?.data?.unanswered===0&&Array.isArray(row.body?.data?.queue)&&row.body.data.queue.length===0),'successful summaries retain truthful TEST queue zero');
 check(proof.responses.filter(row=>row.status>=400&&!row.path.endsWith('/admin-queue')).length===0,'no other API failures');
 check(proof.browserErrors.length===0,'zero browser JavaScript errors',proof.browserErrors);
 check(proof.externalOrigins.length===0,'zero external request origins',proof.externalOrigins);
 proof.passed=proof.failures.length===0;
}catch(error){proof.passed=false;proof.failure=String(error);if(b){const file=path.join(artifacts,'failure.png');await writeFile(file,await b.screenshot()).then(()=>proof.screenshots.push(file)).catch(()=>{});}}
finally{
 await Promise.allSettled(responseWork);await writeFile(path.join(artifacts,'proof.json'),JSON.stringify(proof,null,2)+'\n');
 if(b)await b.close();if(server){server.closeAllConnections?.();await new Promise(resolve=>server.close(resolve));}if(preview)await preview.close();
}
console.log(JSON.stringify({passed:proof.passed,checks:proof.checks.length,failures:proof.failures.length,browserErrors:proof.browserErrors.length,externalOrigins:proof.externalOrigins.length,artifacts,...(proof.failure?{failure:proof.failure}:{})}));
if(!proof.passed)process.exitCode=1;
