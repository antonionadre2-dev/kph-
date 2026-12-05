import assert from 'node:assert/strict';
import path from 'node:path';
import {mkdir,readFile,statfs,writeFile} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {startChrome} from './helpers/chrome-cdp.mjs';
import {createPhase6ReviewServer} from '../scripts/dashboard-phase6-test-server.ts';
import './helpers/load-account-locales.mjs';
import {onboardingCopy} from '../components/account/onboarding/onboarding.copy.ts';
import {onboardingPreferenceNotice} from '../src/dashboard/onboarding.ts';
import {accountSettingsText} from '../components/account/account-settings-copy.ts';

const artifacts=path.resolve(process.env.KRAKEN_PHASE6_ARTIFACT_DIR||'../../dashboard-phase6-test-2026-12-05/browser');
const locales=['de','en','es','pt','it','fr'];
const sizes=[[1440,900],[1200,668],[390,844],[844,390]];
const ids=['new-request','homes','orders','invoices','chat','account'];
const tabs={'new-request':'home',homes:'properties',orders:'bookings',invoices:'invoices',chat:'home',account:'account'};
const uid='phase4-anna-main';
const lifecycleOnly=process.env.KRAKEN_PHASE6_LIFECYCLE_ONLY==='1';
const proof={testOnly:true,lowMemoryBrowser:true,storage:{},externalProviders:0,physicalDeviceTested:false,matrix:[],measurements:[],checks:[],screenshots:[],requests:[],responses:[],browserErrors:[],externalRequests:[],failures:[]};
const geometryStage=value=>value?.startsWith('matrix-')||value?.startsWith('narrow-');
if(lifecycleOnly){
 const sourcePath=path.join(artifacts,'proof-geometry-pass.json'),source=JSON.parse(await readFile(sourcePath,'utf8'));
 const geometryChecks=source.checks.filter(row=>geometryStage(row.name));
 assert.equal(source.matrix.length,25);assert.equal(source.measurements.length,150);assert.ok(geometryChecks.every(row=>row.passed),'preserved geometry must be entirely clean');
 Object.assign(proof,{matrix:source.matrix,measurements:source.measurements,checks:geometryChecks,
  screenshots:source.screenshots.filter(file=>/^(?:de|en|es|pt|it|fr)-\d+x\d+-(?:welcome|new-request|homes|orders|invoices|chat|account)\.png$/.test(path.basename(file))),
  requests:source.requests.filter(row=>geometryStage(row.stage)),responses:source.responses.filter(row=>geometryStage(row.stage)),
  geometryProvenance:{source:sourcePath,caseCount:source.matrix.length,measuredSteps:source.measurements.length,checks:geometryChecks.length,reusedOnlyStages:['matrix-*','narrow-*'],excludedLifecycleFailure:source.failure,sourceBrowserErrors:source.browserErrors.length,sourceExternalRequests:source.externalRequests.length},
 });
}
const baseline={checks:proof.checks.length,requests:proof.requests.length,responses:proof.responses.length,screenshots:proof.screenshots.length};
const check=(passed,name,detail)=>{const row={name,passed:Boolean(passed),...(detail===undefined?{}:{detail})};proof.checks.push(row);if(!passed)proof.failures.push(row);};
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const near=(a,b,tolerance=1.1)=>Math.abs(a-b)<=tolerance;
const contains=(outer,inner)=>Boolean(outer&&inner&&outer.left<=inner.left+1&&outer.top<=inner.top+1&&outer.right>=inner.right-1&&outer.bottom>=inner.bottom-1);
const intersects=(a,b)=>Boolean(a&&b&&Math.min(a.right,b.right)-Math.max(a.left,b.left)>.5&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>.5);
const inViewport=(r,width,height)=>Boolean(r&&r.width>0&&r.height>0&&r.left>=-.5&&r.top>=-.5&&r.right<=width+.5&&r.bottom<=height+.5);
let preview,server,b,stage='startup',documentVersion=0;const pendingScreenshots=[];
await mkdir(artifacts,{recursive:true});
const disk=async()=>{const info=await statfs(artifacts);return{freeBytes:info.bavail*info.bsize,availableMiB:Math.round(info.bavail*info.bsize/1048576)};};
try{
 proof.storage.beforeChrome=await disk();
 preview=await createPhase6ReviewServer(4404);server=await preview.listen();b=await startChrome({lowMemory:true});proof.origin=preview.origin;
 b.on('Page.frameNavigated',event=>{if(!event.frame.parentId)documentVersion++;});
 b.on('Runtime.exceptionThrown',event=>proof.browserErrors.push({stage,error:event.exceptionDetails?.exception?.description||event.exceptionDetails?.text}));
 b.on('Runtime.consoleAPICalled',event=>{if(event.type==='error')proof.browserErrors.push({stage,error:event.args?.map(arg=>arg.value||arg.description||'').join(' ')});});
 b.on('Network.requestWillBeSent',event=>{
  let url;try{url=new URL(event.request.url);}catch{return;}
  if(/^https?:$/.test(url.protocol)&&url.origin!==preview.origin)proof.externalRequests.push({stage,url:url.href});
  if(url.origin===preview.origin&&(url.pathname.startsWith('/api/')||url.pathname.startsWith('/__phase5/'))){
   const row={stage,id:event.requestId,method:event.request.method,path:url.pathname,query:url.search};
   if(url.pathname==='/api/kraken-dashboard/profile'&&event.request.postData)row.input=JSON.parse(event.request.postData);
   proof.requests.push(row);
  }
 });
 b.on('Network.responseReceived',event=>{const url=new URL(event.response.url);if(url.origin===preview.origin&&url.pathname.startsWith('/api/'))proof.responses.push({stage,id:event.requestId,path:url.pathname,status:event.response.status});});
 await b.send('Network.enable');
 const wait=(expression,timeout=20000)=>b.waitFor('Boolean('+expression+')',timeout);
 const click=expression=>b.evaluate(`(()=>{const node=${expression};if(!node)throw Error('MISSING_CLICK_TARGET');node.click();return true})()`);
 const byText=(text,selector='button')=>`[...document.querySelectorAll(${JSON.stringify(selector)})].find(node=>node.textContent.trim()===${JSON.stringify(text)})`;
 const state=()=>fetch(preview.origin+'/__phase5/state').then(response=>response.json());
 const preference=async()=>{const current=await state();return current.profilePreferences.find(row=>(row.id||row.uid)===uid)?.onboarding??null;};
 const profileWrites=()=>proof.requests.filter(row=>row.method==='PATCH'&&row.path==='/api/kraken-dashboard/profile');
 const screenshot=async name=>{const file=path.join(artifacts,name+'.png'),data=await b.screenshot();if(lifecycleOnly)pendingScreenshots.push({file,data});else await writeFile(file,data);proof.screenshots.push(file);await checkpoint(name);};
 const checkpoint=async name=>{if(!lifecycleOnly)return;const storage=await disk();const row={stage,name,checks:proof.checks.length-baseline.checks,failures:proof.failures.length,storage};(proof.lifecycleCheckpoints??=[]).push(row);try{await writeFile(path.join(artifacts,'proof-lifecycle-checkpoint.json'),JSON.stringify({testOnly:true,physicalDeviceTested:false,stage,geometryProvenance:proof.geometryProvenance,checks:proof.checks.slice(baseline.checks),failures:proof.failures,browserErrors:proof.browserErrors,externalRequests:proof.externalRequests,checkpoints:proof.lifecycleCheckpoints},null,2)+'\n');}catch(error){(proof.checkpointWarnings??=[]).push({stage,error:String(error)});}console.log(JSON.stringify({checkpoint:name,lifecycleChecks:row.checks,failures:row.failures,availableMiB:storage.availableMiB}));};
 async function key(name){const code={ArrowRight:39,ArrowLeft:37,Escape:27,Tab:9}[name];await b.send('Input.dispatchKeyEvent',{type:'keyDown',key:name,code:name,windowsVirtualKeyCode:code});await b.send('Input.dispatchKeyEvent',{type:'keyUp',key:name,code:name,windowsVirtualKeyCode:code});}
 async function viewport(width,height){await b.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<1001});await b.send('Emulation.setTouchEmulationEnabled',{enabled:width<1001,maxTouchPoints:1});}
 async function reset(scenario='normal'){
  const response=await fetch(preview.origin+'/__phase5/control',{method:'POST',headers:{'Content-Type':'application/json',Origin:preview.origin},body:JSON.stringify({reset:true,role:'customer',scenario})});assert.equal(response.status,200);
 }
 async function newDocument(method,options){const before=documentVersion;await b.send(method,options);const deadline=Date.now()+10000;while(documentVersion===before&&Date.now()<deadline)await pause(20);assert.ok(documentVersion>before,'new document committed');await wait('window.__phase5Review?.testOnly===true&&document.readyState==="complete"');}
 async function visit(locale,width,height,{scenario='normal',extra='',fresh=true,welcome=true}={}){
  await viewport(width,height);if(fresh){await reset(scenario);await b.send('Storage.clearDataForOrigin',{origin:preview.origin,storageTypes:'local_storage,session_storage'});}
  await newDocument('Page.navigate',{url:preview.origin+'/?role=customer&lang='+locale+'&tab=home&scenario='+scenario+extra});
  await wait('document.querySelector(".customer-area-shell")');await b.evaluate('document.fonts.ready.then(()=>true)');
  if(welcome)await wait('document.querySelector(".ko-dialog[open] .ko-panel-welcome")');
  await pause(80);
 }
 async function readyStep(id){await wait(`document.querySelector('.ko-dialog[open] .ko-panel[data-tour-step=${JSON.stringify(id)}]')?.dataset.tourState==='ready'`);await pause(90);}
 async function start(locale){await click(byText(onboardingCopy[locale].start,'.ko-dialog[open] button'));await readyStep('new-request');}
 async function closed(){await wait('!document.querySelector(".ko-dialog[open]")');await pause(100);}
 async function saved(status){const deadline=Date.now()+6000;do{if((await preference())?.status===status)return;await pause(40);}while(Date.now()<deadline);throw Error('PROFILE_PREFERENCE_NOT_SAVED:'+status);}
 const metricsExpression=`(()=>{
  const visible=node=>{if(!node)return false;const r=node.getBoundingClientRect(),s=getComputedStyle(node);return r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden'&&Number(s.opacity)>0;};
  const bounds=node=>{if(!node)return null;const r=node.getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height};};
  const panel=document.querySelector('.ko-dialog[open] .ko-panel'),id=panel?.dataset.tourStep;
  const mobile=document.querySelector('.customer-bottom-nav'),mobileTarget=mobile?.querySelector('[data-kraken-tour="nav-'+id+'"]');
  const target=visible(mobileTarget)?mobileTarget:[...document.querySelectorAll('[data-kraken-tour="'+(id==='new-request'?'new-request':'nav-'+id)+'"]')].find(visible);
  const description=panel?.querySelector('.ko-description'),style=description?getComputedStyle(description):null;
  const arrow=document.querySelector('.ko-dialog[open] .ko-arrow');
  const controls=[...panel.querySelectorAll('button')].filter(visible).map(node=>({text:node.textContent.trim(),label:node.getAttribute('aria-label'),classes:node.className,disabled:node.disabled,rect:bounds(node)}));
  const range=document.createRange();if(description)range.selectNodeContents(description);const lines=description?[...new Set([...range.getClientRects()].map(r=>Math.round(r.top*10)/10))].length:0;
  return{width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth,bodyScrollWidth:document.body.scrollWidth,step:id,tourState:panel?.dataset.tourState,title:panel?.querySelector('h2')?.textContent.trim(),body:description?.textContent.trim(),progress:panel?.querySelector('.ko-progress')?.textContent.trim(),panel:bounds(panel),panelClientHeight:panel?.clientHeight,panelScrollHeight:panel?.scrollHeight,panelClientWidth:panel?.clientWidth,panelScrollWidth:panel?.scrollWidth,target:bounds(target),targetTag:target?.tagName,targetId:target?.getAttribute('data-kraken-tour'),targetText:target?.innerText.trim(),mobileTargetUsed:visible(mobileTarget),spotlight:bounds(document.querySelector('.ko-spotlight')),bottomNav:visible(mobile)?bounds(mobile):null,bottomNavButtons:visible(mobile)?[...mobile.querySelectorAll('button')].map(node=>({text:node.innerText.trim(),rect:bounds(node)})):[],chatLauncher:visible(document.querySelector('.kr-chat-launcher'))?bounds(document.querySelector('.kr-chat-launcher')):null,arrow:bounds(arrow),arrowVisible:visible(arrow),placement:panel?.dataset.placement,description:bounds(description),descriptionLines:lines,descriptionLineHeight:parseFloat(style?.lineHeight||'0'),descriptionClientWidth:description?.clientWidth,descriptionScrollWidth:description?.scrollWidth,descriptionClientHeight:description?.clientHeight,descriptionScrollHeight:description?.scrollHeight,dots:[...panel.querySelectorAll('.ko-dot')].map(node=>({label:node.getAttribute('aria-label'),current:node.getAttribute('aria-current'),rect:bounds(node)})),controls,tab:new URLSearchParams(location.search).get('tab'),openChat:Boolean(document.querySelector('.kr-chat-dialog[open]')),activeInside:panel?.contains(document.activeElement)};
 })()`;
 async function measure(locale,width,height,id,{shot=true}={}){
  await readyStep(id);const m=await b.evaluate(metricsExpression);m.locale=locale;m.stage=stage;proof.measurements.push(m);
  const label=stage+' / '+id,copy=onboardingCopy[locale],index=copy.steps.findIndex(step=>step.id===id),step=copy.steps[index];
  check(m.targetTag==='BUTTON',label+': highlights actual button',m.targetId);
  check(!intersects(m.target,m.chatLauncher),label+': floating chat launcher does not obscure target',{target:m.target,launcher:m.chatLauncher});
  check(contains(m.spotlight,m.target),label+': spotlight contains target',{spotlight:m.spotlight,target:m.target});
  check(inViewport(m.target,width,height),label+': target visible in viewport',m.target);
  check(near(m.panel.width,Math.min(320,width-24)),label+': compact 320px bubble',m.panel.width);
  check(inViewport(m.panel,width,height),label+': bubble remains in viewport',m.panel);
  check(m.scrollWidth<=width+1&&m.bodyScrollWidth<=width+1,label+': no horizontal page overflow',{html:m.scrollWidth,body:m.bodyScrollWidth});
  check(m.panelScrollWidth<=m.panelClientWidth+1&&m.panelScrollHeight<=m.panelClientHeight+1,label+': no bubble overflow',{client:m.panelClientHeight,scroll:m.panelScrollHeight});
  check(m.descriptionLines>=1&&m.descriptionLines<=4,label+': description uses at most four lines',m.descriptionLines);
  check(m.descriptionScrollWidth<=m.descriptionClientWidth+1&&m.descriptionScrollHeight<=m.descriptionClientHeight+1,label+': description remains uncut');
  check(!intersects(m.panel,m.target),label+': bubble does not cover highlighted button',{panel:m.panel,target:m.target});
  check(!intersects(m.panel,m.bottomNav),label+': bubble clears entire mobile navigation',{panel:m.panel,nav:m.bottomNav});
  check(m.bottomNavButtons.every(button=>inViewport(button.rect,width,height)&&contains(m.bottomNav,button.rect)&&button.rect.width>=43.5&&button.rect.height>=43.5),label+': every mobile navigation control fits viewport and 44px target',m.bottomNavButtons);
  check(m.arrowVisible&&inViewport(m.arrow,width,height)&&m.placement!=='center',label+': directional arrow visible',{arrow:m.arrow,placement:m.placement});
  check(m.controls.every(control=>control.rect.width>=43.5&&control.rect.height>=43.5),label+': every tour control has 44px target',m.controls.filter(control=>control.rect.width<43.5||control.rect.height<43.5));
  check(m.title===step.title&&m.body===step.description,label+': localized step labels',{title:m.title,body:m.body});
  check(m.controls.some(control=>control.classes.includes('ko-skip')&&control.text===copy.skip)&&m.controls.some(control=>control.classes.includes('ko-secondary')&&control.text===copy.previous)&&m.controls.some(control=>control.classes.includes('ko-primary')&&control.text===(index===5?copy.finish:copy.next))&&m.controls.some(control=>control.classes.includes('ko-close')&&control.label===copy.close),label+': localized control labels');
  check(m.dots.length===6&&m.dots[index]?.current==='step'&&m.dots.every((dot,n)=>dot.label===copy.goToStep.replace('{step}',String(n+1)).replace('{title}',copy.steps[n].title)),label+': localized progress dots');
  check(m.progress===copy.stepOf.replace('{current}',String(index+1)).replace('{total}','6'),label+': localized progress count',m.progress);
  check(m.tab===tabs[id],label+': expected route',m.tab);
  check(!m.openChat,label+': tour leaves chat closed');
  check(m.activeInside,label+': keyboard focus remains in tour');
  if(shot)await screenshot(locale+'-'+width+'x'+height+'-'+id);
  return m;
 }
 async function fullTour(locale,width,height,{complete=true}={}){
  for(let index=0;index<ids.length;index++){
   await measure(locale,width,height,ids[index]);
   if(index<ids.length-1||complete){await click('document.querySelector(".ko-dialog[open] .ko-navigation .ko-primary")');if(index<ids.length-1)await readyStep(ids[index+1]);}
  }
  if(complete){await closed();await saved('completed');}
 }

 if(!lifecycleOnly){
 for(const locale of locales)for(const [width,height]of sizes){
  stage='matrix-'+locale+'-'+width+'x'+height;const before=profileWrites().length;
  await visit(locale,width,height);const welcome=await b.evaluate(`(()=>{const p=document.querySelector('.ko-panel-welcome'),r=p.getBoundingClientRect();return{title:p.querySelector('h2').textContent.trim(),body:p.querySelector('.ko-description').textContent.trim(),width:r.width,top:r.top,bottom:r.bottom,clientHeight:p.clientHeight,scrollHeight:p.scrollHeight,controls:[...p.querySelectorAll('button')].map(node=>{const b=node.getBoundingClientRect();return{width:b.width,height:b.height}}),chat:Boolean(document.querySelector('.kr-chat-dialog[open]'))}})()`);
  check(!welcome.chat,stage+': welcome does not open chat');check(near(welcome.width,Math.min(320,width-24)),stage+': compact welcome',welcome);check(welcome.top>=-.5&&welcome.bottom<=height+.5&&welcome.scrollHeight<=welcome.clientHeight+1,stage+': welcome fits without overflow',welcome);check(welcome.controls.every(control=>control.width>=43.5&&control.height>=43.5),stage+': welcome controls have 44px targets');
  if(locale==='de')check(welcome.title+' '+welcome.body==='Willkommen bei Kraken. Sollen wir Ihnen Ihren Bereich in einer Minute zeigen?',stage+': exact German welcome');
  await screenshot(locale+'-'+width+'x'+height+'-welcome');await start(locale);await fullTour(locale,width,height);
  check(profileWrites().length===before+1,stage+': completion writes one profile preference');proof.matrix.push({locale,width,height,steps:6,completed:true});console.log(JSON.stringify({completedCase:stage,measuredSteps:proof.measurements.length,failures:proof.failures.length}));
 }
 stage='narrow-de-320x720';await visit('de',320,720);await start('de');await fullTour('de',320,720);proof.matrix.push({locale:'de',width:320,height:720,steps:6,completed:true});
 }else{stage='lifecycle-fresh-intro';await visit('de',320,720);await screenshot('lifecycle-fresh-intro-de-320x720');check(await b.evaluate('window.__phase5Review.locale==="de"'),'fresh lifecycle intro uses German');await start('de');await click('document.querySelectorAll(".ko-dot")[5]');await readyStep('account');await click('document.querySelector(".ko-navigation .ko-primary")');await closed();await saved('completed');}

 stage='completed-reload-and-replay';await newDocument('Page.reload',{ignoreCache:true});await wait('document.querySelector(".customer-account-number strong")');await pause(250);check(!await b.evaluate('Boolean(document.querySelector(".ko-dialog[open]"))'),'completed profile stays quiet after a full reload');check((await preference())?.status==='completed','completed status remains stored after reload');check(await b.evaluate('window.__phase5Review.locale==="de"'),'full reload retains German display language');
 await b.evaluate('window.__phase5Review.navigate("/dashboard?tab=account")');await wait('document.querySelector(".customer-account-number strong")');
 const replayText=accountSettingsText('de','tour');const replayExpression=byText(replayText,'.customer-account-settings .button-row button');
 check(await b.evaluate(`[...document.querySelectorAll('.customer-account-settings button')].filter(node=>node.textContent.trim()===${JSON.stringify(replayText)}).length===1&&!document.querySelector('.ko-replay')`),'account security has one replay control and no duplicate');
 await b.evaluate(`(${replayExpression}).focus();window.__phase6ReplaySource=(${replayExpression});true`);const replayWrites=profileWrites().length;await click(replayExpression);await readyStep('new-request');await key('Escape');await closed();await wait("document.activeElement===document.querySelector('[data-kraken-replay-tour]')&&document.activeElement?.isConnected",5000);
 check(await b.evaluate("document.activeElement===document.querySelector('[data-kraken-replay-tour]')&&document.activeElement?.isConnected"),'Escape from replay restores focus to account replay button');check((await preference())?.status==='completed'&&profileWrites().length===replayWrites,'replay Escape retains completed preference without another write');const replayBounds=await b.evaluate(`(()=>{const r=document.querySelector('[data-kraken-replay-tour]').getBoundingClientRect();return{left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height}})()`);check(inViewport(replayBounds,320,720),'replay focus returns to a visible account security control',replayBounds);await screenshot('completed-replay-return-focus');

 stage='later-persistence';await visit('en',390,844);const laterWrites=profileWrites().length;await click(byText(onboardingCopy.en.later,'.ko-dialog[open] button'));await closed();await saved('dismissed');check(profileWrites().length===laterWrites+1,'Later persists one dismissed profile preference');await newDocument('Page.reload',{ignoreCache:true});await wait('document.querySelector(".customer-area-shell")');await pause(250);check(!await b.evaluate('Boolean(document.querySelector(".ko-dialog[open]"))'),'dismissed profile stays quiet after full reload');await screenshot('later-dismissed-reload-quiet');

 stage='keyboard-reduced-motion';await b.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});await visit('fr',390,844);await start('fr');await key('ArrowRight');await readyStep('homes');await key('ArrowLeft');await readyStep('new-request');
 check(await b.evaluate('matchMedia("(prefers-reduced-motion: reduce)").matches'),'reduced-motion preference active');
 const motion=await b.evaluate(`(()=>{const p=document.querySelector('.ko-panel'),s=getComputedStyle(p);return{animation:s.animationName,duration:s.animationDuration,transition:s.transitionDuration,scroll:s.scrollBehavior}})()`);
 check(motion.animation==='none'&&motion.transition.split(',').every(value=>parseFloat(value)===0)&&motion.scroll==='auto','tour respects reduced motion',motion);
 await click('document.querySelectorAll(".ko-dialog[open] .ko-dot")[4]');await readyStep('chat');check(await b.evaluate('document.querySelector(".ko-progress").textContent.trim()==='+JSON.stringify(onboardingCopy.fr.stepOf.replace('{current}','5').replace('{total}','6'))),'progress dot jumps to fifth step');await screenshot('reduced-motion-progress-dot-chat');
 for(let n=0;n<10;n++){await key('Tab');check(await b.evaluate('document.querySelector(".ko-dialog[open]").contains(document.activeElement)'),'keyboard Tab stays in tour '+n);}
 await key('Escape');await closed();await saved('dismissed');await screenshot('reduced-motion-keyboard-escape');await b.send('Emulation.setEmulatedMedia',{features:[]});

 for(const flags of[{invoices:false,chat:true,extra:'&noinvoices=1',scenario:'no-invoices'},{invoices:true,chat:false,extra:'&nochat=1',scenario:'normal'},{invoices:false,chat:false,extra:'&noinvoices=1&nochat=1',scenario:'no-invoices'}]){
  stage='missing-features-'+Number(flags.invoices)+Number(flags.chat);await visit('es',390,844,{extra:flags.extra,scenario:flags.scenario});await start('es');const visibleIds=ids.filter(id=>(id!=='invoices'||flags.invoices)&&(id!=='chat'||flags.chat)),observed=[],started=Date.now();
  for(let index=0;index<visibleIds.length;index++){await readyStep(visibleIds[index]);observed.push(await b.evaluate('document.querySelector(".ko-panel").dataset.tourStep'));check(await b.evaluate('document.querySelectorAll(".ko-dot").length')===visibleIds.length,stage+': dots count excludes missing features '+index);await click('document.querySelector(".ko-navigation .ko-primary")');}
  await closed();await saved('completed');check(JSON.stringify(observed)===JSON.stringify(visibleIds),stage+': missing features skipped in order',observed);check(Date.now()-started<1800,stage+': absent features introduce no target wait',{elapsedMs:Date.now()-started});await screenshot(stage);
 }

 stage='chat-provider-unavailable';await visit('de',390,844,{extra:'&chatpending=1'});await start('de');
 check(await b.evaluate(`document.querySelectorAll('.ko-dot').length===6&&document.querySelector('.customer-bottom-nav [data-kraken-tour="nav-chat"]').disabled`),'pending chat starts unavailable rather than clickable');
 await b.evaluate(`window.__phase6UnavailableHighlights=[];window.__phase6UnavailableObserver=new MutationObserver(()=>{const panel=document.querySelector('.ko-panel');if(panel?.dataset.tourStep==='chat'&&panel.dataset.tourState==='ready')window.__phase6UnavailableHighlights.push(panel.dataset.tourStep);});window.__phase6UnavailableObserver.observe(document.body,{childList:true,subtree:true,attributes:true});true`);
 for(const id of ['new-request','homes','orders']){await readyStep(id);await click('document.querySelector(".ko-navigation .ko-primary")');}
 await readyStep('invoices');const unavailableStarted=Date.now();await click('document.querySelector(".ko-navigation .ko-primary")');await readyStep('account');const skipElapsed=Date.now()-unavailableStarted;
 check(skipElapsed>=1000&&skipElapsed<2600,'unavailable chat skips after bounded target wait',{elapsedMs:skipElapsed});
 check(await b.evaluate('document.querySelectorAll(".ko-dot").length===5&&window.__phase6UnavailableHighlights.length===0'),'disabled chat never receives a ready highlight and is removed from progress');await b.evaluate('window.__phase6UnavailableObserver.disconnect();true');await screenshot('chat-provider-unavailable-skipped');await click('document.querySelector(".ko-navigation .ko-primary")');await closed();await saved('completed');

 stage='preference-fail';await visit('de',390,844,{scenario:'preference-fail'});const failWrites=profileWrites().length;await click(byText(onboardingCopy.de.later,'.ko-dialog[open] button'));await closed();await wait('document.body.innerText.includes('+JSON.stringify(onboardingPreferenceNotice.de)+')');
 check((await preference())===null,'failed preference write does not mark server profile');check(profileWrites().length===failWrites+1,'failed preference write attempts once');check(await b.evaluate('document.body.innerText.includes('+JSON.stringify(onboardingPreferenceNotice.de)+')'),'failed preference displays honest synchronization notice');await screenshot('preference-failure-notice');
 await newDocument('Page.reload',{ignoreCache:true});await wait('document.querySelector(".ko-dialog[open] .ko-panel-welcome")');check((await preference())===null,'failed preference is still absent after full reload');check(await b.evaluate('Boolean(document.querySelector(".ko-panel-welcome"))'),'unsaved preference shows welcome again on full reload');await screenshot('preference-failure-reload-welcome');

 proof.finalState=await state();check(proof.finalState.externalProviders===0,'isolated fixture reports zero external providers');check(proof.finalState.counts.localMail===0&&proof.finalState.counts.paymentAttemptsBlocked===0&&proof.finalState.counts.localPasswordResets===0&&proof.finalState.counts.localReauthentications===0&&proof.finalState.counts.localAccountDeletes===0,'tour invokes no mail, payment or account-security action',proof.finalState.counts);
 check(proof.browserErrors.length===0,'zero browser JavaScript errors',proof.browserErrors);check(proof.externalRequests.length===0,'zero external browser requests',proof.externalRequests);
 check(proof.requests.every(row=>row.method==='GET'||row.path==='/__phase5/control'||row.method==='PATCH'&&row.path==='/api/kraken-dashboard/profile'),'tour performs only reads and profile preference writes');
 const unexpected=proof.responses.filter(row=>row.status>=400&&!(row.stage==='preference-fail'&&row.path==='/api/kraken-dashboard/profile'&&row.status===503));check(unexpected.length===0,'no unexpected API errors',unexpected);
 proof.passed=proof.failures.length===0;
}catch(error){proof.passed=false;proof.failure={stage,error:String(error)};if(b){await writeFile(path.join(artifacts,'failure.png'),await b.screenshot()).then(()=>proof.screenshots.push(path.join(artifacts,'failure.png'))).catch(()=>{});proof.failure.page=await b.evaluate('document.body.innerText').catch(()=>null);}}
finally{
 // Release this browser's temporary profile and Vite memory before saving proof.
 // Screenshot buffers are tiny and lifecycle-only runs avoid writes under memory pressure.
 proof.storage.beforeClose=await disk().catch(()=>null);if(b?.profileDirectory)proof.storage.profileBeforeClose=await new Promise(resolve=>execFile('du',['-sk',b.profileDirectory],(error,stdout)=>resolve(error?{error:String(error)}:{path:b.profileDirectory,sizeKiB:Number(stdout.trim().split(/\s+/)[0])})));
 if(b)await b.close();proof.storage.afterClose=await disk().catch(()=>null);if(server){server.closeAllConnections?.();await new Promise(resolve=>server.close(resolve));}if(preview)await preview.close();
 for(const {file,data}of pendingScreenshots)await writeFile(file,data);
 if(lifecycleOnly)await writeFile(path.join(artifacts,'proof-lifecycle.json'),JSON.stringify({...proof,matrix:[],measurements:[],checks:proof.checks.slice(baseline.checks),requests:proof.requests.slice(baseline.requests),responses:proof.responses.slice(baseline.responses),screenshots:proof.screenshots.slice(baseline.screenshots)},null,2)+'\n');
 await writeFile(path.join(artifacts,'proof.json'),JSON.stringify(proof,null,2)+'\n');
}
console.log(JSON.stringify({passed:proof.passed,matrixCases:proof.matrix.length,measuredSteps:proof.measurements.length,checks:proof.checks.length,failures:proof.failures.length,browserErrors:proof.browserErrors.length,externalRequests:proof.externalRequests.length,artifacts,...(proof.failure?{failure:proof.failure.error,stage:proof.failure.stage}:{})}));
// Vite's transform worker can retain an idle handle after its server closes.
process.exit(proof.passed?0:1);
