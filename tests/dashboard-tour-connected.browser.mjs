/** Opt-in proof against the existing isolated TEST deployment. No product mocks. */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdir,writeFile} from 'node:fs/promises';
import dotenv from 'dotenv';
import {initializeApp,cert,deleteApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {getFirestore,FieldValue} from 'firebase-admin/firestore';
import {startChrome} from './helpers/chrome-cdp.mjs';
import {loadConnectedTestUiAccounts,readConnectedTestPrivateText,loginConnectedTestAccount} from './chat-media-connected-proof.browser.mjs';
import {validateConnectedTestDeployment} from '../scripts/chat-connected-test-preflight.mjs';
import {validateChatBootstrapAccount,validateChatBootstrapUser} from '../scripts/chat-test-bootstrap.ts';
import {onboardingCopy} from '../components/account/onboarding/onboarding.copy.ts';
import {loadAccountLocale} from '../components/account/account-locale.ts';
import {customerTourPlan} from '../src/dashboard/tour-plan.ts';

export const TOUR_SCOPE=Object.freeze({project:'kraken-chat-test',origin:'https://kpfm-chat-test-20261203.vercel.app',privateDirectory:'/Users/Projects/.codex/private/kraken-chat-test-20261203'});
const base='/api/kraken-dashboard',pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const fail=code=>{throw Object.assign(Error(code),{code});};
const check=(value,code)=>{if(!value)fail(code);};
const safeCode=e=>/^TOUR_[A-Z_]+$/.test(e?.code||'')?e.code:'TOUR_PROOF_FAILED';
export function parseTourProofArguments(argv,env=process.env){
 const options={},values=new Set(['--test-project','--origin','--env-file','--credentials-file','--evidence-directory','--ack-test-writes']);
 for(let i=0;i<argv.length;i++){const flag=argv[i],key=flag.slice(2);check(!Object.hasOwn(options,key),'TOUR_ARGUMENTS_REQUIRED');if(['--run','--check'].includes(flag))options[key]=true;else if(values.has(flag)&&argv[i+1]&&!argv[i+1].startsWith('--'))options[key]=argv[++i];else fail('TOUR_ARGUMENTS_REQUIRED');}
 check(Number(!!options.run)+Number(!!options.check)===1&&options['test-project']===TOUR_SCOPE.project&&options.origin===TOUR_SCOPE.origin,'TOUR_SCOPE_REQUIRED');
 check(options['env-file']===TOUR_SCOPE.privateDirectory+'/preview.env'&&options['credentials-file']===TOUR_SCOPE.privateDirectory+'/test-users.json'&&path.isAbsolute(options['evidence-directory']||''),'TOUR_PRIVATE_INPUTS_REQUIRED');
 if(options.run)check(env.KRAKEN_CONNECTED_TOUR_PROOF==='true'&&options['ack-test-writes']===TOUR_SCOPE.project,'TOUR_EXPLICIT_OPT_IN_REQUIRED');
 return options;
}
export function allowedTourMutation(method,pathname,body,role,uid){
 if(method==='GET'||method==='HEAD'||method==='OPTIONS')return true;
 if(role==='customer'&&method==='PATCH'&&pathname===base+'/profile')return !!body&&Object.keys(body).length===1&&Object.keys(body.input||{}).length===1&&Object.keys(body.input.onboarding||{}).sort().join(',')==='status,version'&&body.input.onboarding.version===1&&['completed','dismissed'].includes(body.input.onboarding.status);
 return method==='POST'&&pathname===base+'/chat/read'&&!!body&&Object.keys(body).sort().join(',')==='conversationId,sequence'&&body.conversationId===uid&&Number.isSafeInteger(body.sequence)&&body.sequence>=0;
}
async function until(work,timeout=15000){const end=Date.now()+timeout;do{if(await work())return;await pause(50);}while(Date.now()<end);fail('TOUR_OBSERVATION_TIMEOUT');}
async function click(b,selector){
 await b.send('Page.bringToFront');const p=await b.evaluate(`(async()=>{const find=()=>[...document.querySelectorAll(${JSON.stringify(selector)})].find(n=>{const r=n.getBoundingClientRect(),s=getComputedStyle(n);return !n.disabled&&r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'});let n=find();if(!n)return null;const before=n.getBoundingClientRect();if(before.left<0||before.top<0||before.right>innerWidth||before.bottom>innerHeight)n.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));n=find();if(!n)return null;const r=n.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,t=document.elementFromPoint(x,y);return{x,y,hit:t===n||n.contains(t),inViewport:x>=0&&y>=0&&x<innerWidth&&y<innerHeight};})()`);
 check(p?.hit&&p.inViewport,'TOUR_CONTROL_UNAVAILABLE');for(const type of ['mouseMoved','mousePressed','mouseReleased'])await b.send('Input.dispatchMouseEvent',{type,x:p.x,y:p.y,...(type==='mouseMoved'?{}:{button:'left',buttons:type==='mousePressed'?1:0,clickCount:1})});
}
async function key(b,key){const values=key==='Tab'?{key:'Tab',code:'Tab',windowsVirtualKeyCode:9}:key==='Escape'?{key:'Escape',code:'Escape',windowsVirtualKeyCode:27}:{key:'Tab',code:'Tab',windowsVirtualKeyCode:9,modifiers:8};await b.send('Input.dispatchKeyEvent',{type:'keyDown',...values});await b.send('Input.dispatchKeyEvent',{type:'keyUp',...values});}
function watch(b,role,customerUid,report){
 const audit={snapshots:[],writes:[],apiErrors:[],exceptionCount:0,blocked:[],pending:new Set(),requests:new Map(),active:true};
 const work=fn=>{const p=Promise.resolve().then(fn).catch(e=>{audit.failure||=safeCode(e);}).finally(()=>audit.pending.delete(p));audit.pending.add(p);};
 b.on('Runtime.exceptionThrown',()=>{if(audit.active)audit.exceptionCount++;});
 b.on('Fetch.requestPaused',event=>work(async()=>{
  let allowed=false;
  try{
   const u=new URL(event.request.url),method=event.request.method;
   if(u.origin===TOUR_SCOPE.origin){const body=event.request.postData?JSON.parse(event.request.postData):null;allowed=allowedTourMutation(method,u.pathname,body,role,customerUid);}
   else allowed=u.protocol==='data:'||u.protocol==='about:'||u.protocol==='https:'&&(['identitytoolkit.googleapis.com','securetoken.googleapis.com','firebaseinstallations.googleapis.com'].includes(u.hostname)||u.hostname==='firestore.googleapis.com'&&decodeURIComponent(u.href).includes('projects/'+TOUR_SCOPE.project)||['fonts.googleapis.com','fonts.gstatic.com'].includes(u.hostname)&&method==='GET');
   if(!allowed){audit.blocked.push({method,path:u.origin===TOUR_SCOPE.origin?u.pathname:u.hostname});fail('TOUR_UNEXPECTED_REQUEST');}
  }finally{await b.send(allowed?'Fetch.continueRequest':'Fetch.failRequest',allowed?{requestId:event.requestId}:{requestId:event.requestId,errorReason:'BlockedByClient'});}
 }));
 b.on('Network.requestWillBeSent',e=>{const u=new URL(e.request.url);if(u.origin!==TOUR_SCOPE.origin||!u.pathname.startsWith('/api/'))return;const r={path:u.pathname,method:e.request.method};if(r.path===base+'/profile'&&r.method==='PATCH'){try{r.preference=JSON.parse(e.request.postData).input.onboarding.status;}catch{audit.failure='TOUR_UNEXPECTED_PROFILE_WRITE';}audit.writes.push(r);}audit.requests.set(e.requestId,r);});
 b.on('Network.responseReceived',e=>{const r=audit.requests.get(e.requestId);if(r)r.status=e.response.status;});
 b.on('Network.loadingFinished',e=>{const r=audit.requests.get(e.requestId);if(!r)return;audit.requests.delete(e.requestId);work(async()=>{
  if(r.status>=400){audit.apiErrors.push({path:r.path,status:r.status});return;}
  if(r.path===base+'/dashboard'&&r.method==='GET'){const raw=await b.send('Network.getResponseBody',{requestId:e.requestId});const data=JSON.parse(raw.base64Encoded?Buffer.from(raw.body,'base64').toString():raw.body).data;audit.snapshots.push({uid:data?.session?.uid,role:data?.session?.role,onboarding:data?.onboarding,capabilities:data?.capabilities});}
 });});
  return{...audit,async enable(){await b.send('Network.enable');await b.send('Fetch.enable',{patterns:[{urlPattern:'*',requestStage:'Request'}]});},async drain(){await Promise.allSettled([...audit.pending]);check(!audit.failure,audit.failure||'TOUR_NETWORK_AUDIT_FAILED');},summary(){return{snapshots:audit.snapshots.length,preferenceWrites:audit.writes.map(({preference,status})=>({preference,status})),apiErrors:audit.apiErrors,exceptionCount:audit.exceptionCount,blocked:audit.blocked,guardFailure:audit.failure||null};},stop(){audit.active=false;},audit};
}
async function main(options){
 const {accounts}=await loadConnectedTestUiAccounts(options),env=dotenv.parse(await readConnectedTestPrivateText(options['env-file']));validateConnectedTestDeployment(env);const service=validateChatBootstrapAccount(JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON));
 if(!options.run){console.log(JSON.stringify({testOnly:true,readOnlyPreflight:true,project:TOUR_SCOPE.project,browserStarted:false}));return;}
 const report={format:'kraken-connected-tour-proof-v1',testOnly:true,physicalDevice:false,startedAt:new Date().toISOString(),checks:{},steps:[],browsers:[],cleanup:{},privateValuesPrinted:false,productionRequests:0,firestoreConfigurationChanged:false,completed:false};
 const out=options['evidence-directory'];await mkdir(out,{recursive:true});let app,db,ref,initial,expectedRevision,b1,b2,owner,stage='scope',seedWrites=0,changed=false;const opened=[],audits=[];
 const runId=crypto.randomUUID(),journal=TOUR_SCOPE.privateDirectory+'/tour-proof-'+runId+'.json';
 const fingerprint=p=>{const {onboarding,revision,...rest}=p;return crypto.createHash('sha256').update(JSON.stringify(Object.fromEntries(Object.entries(rest).sort(([a],[b])=>a.localeCompare(b))))).digest('hex');};
 const verifyProfile=p=>{check(p?.isTest===true&&p.id===accounts.customer.uid&&p.email?.toLowerCase()===accounts.customer.email,'TOUR_PROFILE_SCOPE_REQUIRED');check(fingerprint(p)===initial.fingerprint,'TOUR_UNRELATED_PROFILE_CHANGE');};
 async function state(){const s=await ref.get();check(s.exists,'TOUR_PROFILE_MISSING');const p=s.data();verifyProfile(p);return p;}
 async function observePreference(status){await until(async()=>{const p=await state();if(p.onboarding?.status!==status)return false;check(p.revision===expectedRevision+1,'TOUR_PROFILE_REVISION_CHANGED');expectedRevision=p.revision;return true;});}
 async function seedWelcome(){changed=true;seedWrites++;await db.runTransaction(async tx=>{const s=await tx.get(ref),p=s.data();verifyProfile(p);check(p.revision===expectedRevision,'TOUR_PROFILE_REVISION_CHANGED');tx.update(ref,{onboarding:{version:1,eligible:true,status:null},revision:p.revision+1});});expectedRevision++;}
 async function open(role,locale,width,height){const b=await startChrome({lowMemory:true});opened.push(b);await b.send('Emulation.setFocusEmulationEnabled',{enabled:true});await b.viewport(width,height);const a=watch(b,role,accounts.customer.uid,report);audits.push(a);await a.enable();const identity=await loginConnectedTestAccount(b,role,accounts[role],{landing:'home',locale});await until(()=>a.audit.snapshots.some(s=>s.uid===accounts[role].uid&&s.role===(role==='owner'?'admin':'customer')));await a.drain();return{b,a,identity};}
 async function fresh(b,a,path){const count=a.audit.snapshots.length;await b.send('Page.navigate',{url:TOUR_SCOPE.origin+path});await b.waitFor('Boolean(document.querySelector(".customer-area-shell"))',45000);await until(()=>a.audit.snapshots.length>count);await a.drain();return a.audit.snapshots.at(-1);}
 async function quiet(b,a,status){await until(()=>a.audit.snapshots.at(-1)?.onboarding?.status===status);await pause(350);check(!await b.evaluate('Boolean(document.querySelector(".ko-dialog[open]"))'),'TOUR_PREFERENCE_NOT_PERSISTED');}
 async function screenshot(b,name){const clip=await b.evaluate(`(()=>{const p=document.querySelector('.ko-dialog[open] .ko-panel'),r=p.getBoundingClientRect();return{x:Math.max(0,r.left),y:Math.max(0,r.top),width:r.width,height:r.height,scale:1}})()`);const s=await b.send('Page.captureScreenshot',{format:'png',fromSurface:true,clip});await writeFile(path.join(out,name),Buffer.from(s.data,'base64'));}
 async function complete(b,a,locale,features,capture){
  await loadAccountLocale(locale);
  const ids=customerTourPlan(onboardingCopy[locale].steps.map(s=>({...s,selector:'[data-kraken-tour="'+s.id+'"]'})),features).map(s=>s.id);
  for(const [index,id]of ids.entries()){
   await b.waitFor(`document.querySelector('.ko-dialog[open] .ko-panel[data-tour-step="${id}"]')?.dataset.tourState==='ready'`,20000);
   await b.evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
   const m=await b.evaluate(`(()=>{const p=document.querySelector('.ko-dialog[open] .ko-panel'),r=p.getBoundingClientRect();return{title:p.querySelector('h2').textContent.trim(),dots:p.querySelectorAll('.ko-dot').length,focus:document.querySelector('.ko-dialog').contains(document.activeElement),left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:innerWidth,height:innerHeight,overflow:document.documentElement.scrollWidth>innerWidth+1,chatOpen:!!document.querySelector('.kr-chat-dialog[open]')};})()`);
   check(m.title===onboardingCopy[locale].steps.find(s=>s.id===id).title&&m.dots===ids.length,'TOUR_WRONG_STEP_COPY');check(m.focus&&!m.overflow&&!m.chatOpen&&m.left>=-1&&m.top>=-1&&m.right<=m.width+1&&m.bottom<=m.height+1,'TOUR_LAYOUT_OR_FOCUS_FAILED');
   await key(b,'Tab');await key(b,'ShiftTab');check(await b.evaluate('document.querySelector(".ko-dialog[open]").contains(document.activeElement)'),'TOUR_FOCUS_ESCAPED');report.steps.push({locale,id,index:index+1,total:ids.length,viewport:[m.width,m.height],visible:true,focusContained:true});
   if(index===0&&capture)await screenshot(b,capture);await click(b,'.ko-navigation .ko-primary');
   await until(()=>b.evaluate(`!document.querySelector('.ko-dialog[open]')||document.querySelector('.ko-panel')?.dataset.tourStep!==${JSON.stringify(id)}`),5000);
  }
  await b.waitFor('!document.querySelector(".ko-dialog[open]")');await a.drain();return ids;
 }
 try{
  const cap=await fetch(TOUR_SCOPE.origin+base+'/chat/config',{redirect:'error',cache:'no-store'}),c=(await cap.json()).data;check(cap.ok&&c.environment==='connected-test'&&c.projectId===TOUR_SCOPE.project&&c.origin===TOUR_SCOPE.origin,'TOUR_DEPLOYMENT_SCOPE_REQUIRED');
  app=initializeApp({projectId:TOUR_SCOPE.project,credential:cert(service)},'connected-tour-'+runId);db=getFirestore(app,'(default)');const auth=getAuth(app);for(const role of ['owner','customer'])check(validateChatBootstrapUser(await auth.getUser(accounts[role].uid),role).emailVerified,'TOUR_VERIFIED_IDENTITY_REQUIRED');
  ref=db.collection('kraken_dashboard_profiles').doc(accounts.customer.uid);const before=await ref.get(),p=before.data();check(before.exists&&p.isTest===true&&p.id===accounts.customer.uid&&p.email?.toLowerCase()===accounts.customer.email&&Number.isSafeInteger(p.revision),'TOUR_PROFILE_SCOPE_REQUIRED');
  initial={hadOnboarding:Object.hasOwn(p,'onboarding'),onboarding:p.onboarding??null,revision:p.revision,fingerprint:fingerprint(p)};expectedRevision=p.revision;
  await writeFile(journal,JSON.stringify({project:TOUR_SCOPE.project,uid:accounts.customer.uid,initial,runId})+'\n',{mode:0o600,flag:'wx'});
  stage='welcome-seed';await seedWelcome();
  stage='customer-es-completion';b1=await open('customer','es',375,812);await b1.b.waitFor('document.querySelector(".ko-dialog[open] .ko-panel")?.dataset.tourState==="welcome"');await click(b1.b,'.ko-welcome-actions .ko-primary');
  const features={invoices:b1.a.audit.snapshots.at(-1).capabilities.invoices===true,chat:true};report.availableFeatures=features;
  await complete(b1.b,b1.a,'es',features,'tour-mobile-es.png');await observePreference('completed');await until(()=>b1.a.audit.writes.some(r=>r.status===200&&r.preference==='completed'));check(b1.a.audit.writes.filter(r=>r.status===200&&r.preference==='completed').length===1,'TOUR_COMPLETION_WRITE_COUNT');report.checks.realMobileCompletionSaved=true;console.log(JSON.stringify({checkpoint:'mobile-completion-saved'}));
  stage='independent-de-session';b2=await open('customer','de',1280,900);await quiet(b2.b,b2.a,'completed');report.checks.completedSurvivesIndependentSession=true;
  await fresh(b2.b,b2.a,'/dashboard?tab=home');await quiet(b2.b,b2.a,'completed');report.checks.completedSurvivesFullNavigation=true;console.log(JSON.stringify({checkpoint:'completed-in-independent-session'}));
  stage='desktop-replay';await click(b2.b,'.customer-desktop-nav [data-kraken-tour="nav-account"]');await b2.b.waitFor('Boolean(document.querySelector("[data-kraken-replay-tour]"))');await click(b2.b,'[data-kraken-replay-tour]');await complete(b2.b,b2.a,'de',features,'tour-desktop-de.png');
  await b2.b.waitFor('document.activeElement===document.querySelector("[data-kraken-replay-tour]")');check(b2.a.audit.writes.length===0,'TOUR_REPLAY_CHANGED_PREFERENCE');report.checks.realDesktopReplayKeepsCompletedAndRestoresFocus=true;
  await click(b2.b,'[data-kraken-replay-tour]');await b2.b.waitFor('Boolean(document.querySelector(".ko-dialog[open]"))');await key(b2.b,'Escape');await b2.b.waitFor('!document.querySelector(".ko-dialog[open]")');check(b2.a.audit.writes.length===0,'TOUR_ESCAPE_CHANGED_COMPLETION');report.checks.replayEscapePreservesCompleted=true;
  stage='customer-admin-denial';await b2.b.send('Page.navigate',{url:TOUR_SCOPE.origin+'/es/admin'});await b2.b.waitFor('Boolean(document.querySelector(".loading-screen .auth-error-actions"))',45000);check(!await b2.b.evaluate('Boolean(document.querySelector(".admin-shell"))'),'TOUR_CUSTOMER_REACHED_ADMIN');
  const denied=await b2.b.evaluate(`(async()=>{const r=await fetch(${JSON.stringify(TOUR_SCOPE.origin+base+'/invoices/cash-summary')},{headers:{Authorization:${JSON.stringify('Bearer ')}+${JSON.stringify(b2.identity.token)}},cache:'no-store',redirect:'error'});const b=await r.json();return{status:r.status,code:b.error?.code,hasData:Object.hasOwn(b,'data')};})()`);check(denied.status===403&&denied.code==='FORBIDDEN'&&!denied.hasData,'TOUR_ADMIN_BOUNDARY_FAILED');report.checks.customerCannotReachOwnerPageOrCashApi=true;
  await b2.b.close();b2=null;
  stage='dismissal-seed';await seedWelcome();await fresh(b1.b,b1.a,'/es/dashboard?tab=home');await b1.b.waitFor('document.querySelector(".ko-dialog[open] .ko-panel")?.dataset.tourState==="welcome"');await click(b1.b,'.ko-welcome-actions .ko-secondary');await observePreference('dismissed');await until(()=>b1.a.audit.writes.some(r=>r.status===200&&r.preference==='dismissed'));report.checks.laterSavedFromRealUi=true;console.log(JSON.stringify({checkpoint:'later-saved'}));
  stage='independent-dismissed-session';b2=await open('customer','de',1280,900);await quiet(b2.b,b2.a,'dismissed');await fresh(b2.b,b2.a,'/dashboard?tab=home');await quiet(b2.b,b2.a,'dismissed');report.checks.dismissedSurvivesIndependentSessionAndNavigation=true;await b2.b.close();b2=null;
  stage='owner-session';owner=await open('owner','es',1280,900);check(await owner.b.evaluate('Boolean(document.querySelector(".admin-shell")&&!document.querySelector(".ko-dialog[open]"))'),'TOUR_OWNER_GUIDE_OR_ROLE_FAILED');report.checks.realOwnerSessionHasAdminShellWithoutCustomerGuide=true;
  for(const a of audits){await a.drain();const s=a.summary();check(s.exceptionCount===0&&s.blocked.length===0&&s.apiErrors.every(r=>r.path===base+'/invoices/cash-summary'&&r.status===403),'TOUR_UNEXPECTED_API_OR_SCRIPT_FAILURE');report.browsers.push(s);}report.completed=true;
 }catch(e){
  report.failure={stage,code:safeCode(e),category:/Browser condition did not become true/.test(e?.message||'')?'BROWSER_CONDITION_TIMEOUT':/ACCOUNT_LOCALE_NOT_LOADED/.test(e?.message||'')?'LOCALE_PRELOAD_MISSING':'OTHER',localLine:/dashboard-tour-connected\.browser\.mjs:(\d+:\d+)/.exec(e?.stack||'')?.[1]||null};
  report.browsers=audits.map(a=>a.summary());
  for(const [name,current]of [['first',b1],['second',b2]])if(current)try{report.failure[name]=await current.b.evaluate(`(()=>{const p=document.querySelector('.ko-dialog[open] .ko-panel');return{path:location.pathname+location.search,step:p?.dataset.tourStep,state:p?.dataset.tourState,progress:p?.querySelector('.ko-progress')?.textContent,connectionError:!!document.querySelector('.kr-chat-connection-state'),chatButtons:[...document.querySelectorAll('[data-kraken-tour="nav-chat"]')].map(n=>({disabled:n.disabled,width:n.getBoundingClientRect().width,height:n.getBoundingClientRect().height,visibility:getComputedStyle(n).visibility})),launcher:!!document.querySelector('.kr-chat-launcher')};})()`);}catch{}
  process.exitCode=1;
 }
 finally{
  let unresolved=false;try{await until(()=>audits.every(a=>a.audit.writes.every(r=>Number.isInteger(r.status))),20000);}catch{unresolved=true;report.cleanup.restoreDeferred='TOUR_PROFILE_WRITE_OUTCOME_UNKNOWN';report.completed=false;process.exitCode=1;}
  for(const a of audits)a.stop();await Promise.allSettled(opened.map(b=>b.close()));report.cleanup.browsersClosed=true;
  if(changed&&ref&&initial&&!unresolved){try{
   const attempted=audits.reduce((n,a)=>n+a.audit.writes.length,0);
   await db.runTransaction(async tx=>{const s=await tx.get(ref),p=s.data();verifyProfile(p);check(Number.isSafeInteger(p.revision)&&p.revision>=initial.revision&&p.revision<=initial.revision+seedWrites+attempted,'TOUR_CLEANUP_REVISION_CONFLICT');check([null,'completed','dismissed'].includes(p.onboarding?.status??null),'TOUR_CLEANUP_PREFERENCE_CONFLICT');tx.update(ref,{onboarding:initial.hadOnboarding?initial.onboarding:FieldValue.delete(),revision:p.revision+1});});
   const restored=(await ref.get()).data();verifyProfile(restored);check(Object.hasOwn(restored,'onboarding')===initial.hadOnboarding&&(!initial.hadOnboarding||JSON.stringify(restored.onboarding)===JSON.stringify(initial.onboarding)),'TOUR_RESTORE_FAILED');report.cleanup.originalPreferenceRestored=true;report.cleanup.otherProfileFieldsUnchanged=true;report.cleanup.profileRevisionMonotonic=restored.revision>initial.revision;
  }catch(e){report.cleanup.restoreError=safeCode(e);report.completed=false;process.exitCode=1;}}
  report.cleanup.seedWrites=seedWrites;report.finishedAt=new Date().toISOString();if(app)await deleteApp(app).catch(()=>{});
  await writeFile(path.join(out,'connected-tour-proof.json'),JSON.stringify(report,null,2)+'\n',{mode:0o600});console.log(JSON.stringify(report));
 }
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){try{await main(parseTourProofArguments(process.argv.slice(2)));}catch(e){console.error(safeCode(e));process.exitCode=1;}}
