/** One explicitly requested TEST email. Never retries or changes provider settings. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync,mkdirSync,lstatSync,realpathSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import dotenv from 'dotenv';
import {initializeApp,cert,deleteApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {validateConnectedTestDeployment} from './chat-connected-test-preflight.mjs';
import {assertChatCloudTestDatabase} from '../server/chat-test-config.ts';
import {createConnectedChatEmailPolicy} from '../server/chat-email-connected-policy.ts';
import {createDashboardFailureMonitor,createFirestoreDashboardFailureState} from '../server/dashboard-failure-alert.ts';
import {createConnectedTestDashboardAlertTransport} from '../server/dashboard-failure-alert-connected-test.ts';

export const expected=Object.freeze({project:'kraken-chat-test',database:'(default)',origin:'https://kpfm-chat-test-20261203.vercel.app',recipient:'antonionadre2@gmail.com'});
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export function options(args){
 const result={};
 for(let i=0;i<args.length;i++){
  const flag=args[i];assert.ok(!Object.hasOwn(result,flag),'DUPLICATE_OPTION');
  if(flag==='--send-test')result[flag]=true;
  else{assert.ok(['--env-file','--evidence-dir','--run-id'].includes(flag)&&args[i+1]&&!args[i+1].startsWith('--'),'EXPLICIT_OPTIONS_REQUIRED');result[flag]=args[++i];}
 }
 assert.equal(result['--send-test'],true,'EXPLICIT_SEND_TEST_REQUIRED');
 assert.ok(path.isAbsolute(result['--env-file']||'')&&path.isAbsolute(result['--evidence-dir']||'')&&uuid.test(result['--run-id']||''),'ABSOLUTE_PATHS_AND_RUN_ID_REQUIRED');
 return{envFile:result['--env-file'],directory:result['--evidence-dir'],runId:result['--run-id']};
}
export function validateEnvironment(raw){
 const config=validateConnectedTestDeployment(raw);
 assert.equal(config.server.projectId,expected.project);assert.equal(config.server.databaseId,expected.database);assert.equal(config.server.origin,expected.origin);
 assert.equal(raw.KRAKEN_CHAT_TEST_OWNER_EMAIL,expected.recipient,'FIXED_OWNER_REQUIRED');assert.equal(config.emailEnabled,true,'TEST_MAIL_REQUIRED');
 assert.ok(!raw.DASHBOARD_FAILURE_ALERTS_ENABLED,'GENERIC_ALERT_FLAG_FORBIDDEN');
 return{config,env:{...raw,KRAKEN_DASHBOARD_TEST_ALERTS_ENABLED:'true'}};
}
export function rehearsalEnvelope(message,runId){
 assert.ok(uuid.test(runId),'RUN_ID_REQUIRED');assert.equal(message.to,expected.recipient,'FIXED_OWNER_REQUIRED');assert.ok(message.subject.startsWith('[TEST] '),'TEST_SUBJECT_REQUIRED');
 const warning='Prueba controlada con fallos simulados. No es una incidencia real ni una solicitud de pago.';
 return{...message,subject:`[TEST] Kraken: prueba de avisos ${runId}`,text:`${warning}\n\n${message.text}\n\nReferencia de prueba: ${runId}`,html:`<p><strong>${warning}</strong></p>${message.html}<p>Referencia de prueba: ${runId}</p>`};
}
export async function smoke({envFile,directory,runId}){
 assert.ok(uuid.test(runId),'RUN_ID_REQUIRED');
 const metadata=lstatSync(envFile);assert.ok(metadata.isFile()&&!metadata.isSymbolicLink()&&(metadata.mode&0o077)===0,'PRIVATE_ENV_FILE_REQUIRED');
 const{config,env}=validateEnvironment(dotenv.parse(readFileSync(envFile)));
 mkdirSync(directory,{recursive:true,mode:0o700});assert.equal(realpathSync(directory),path.resolve(directory),'REAL_EVIDENCE_DIRECTORY_REQUIRED');
 const file=path.join(directory,'connected-test-mail-state.json');assert.ok(!existsSync(file),'EXISTING_RUN_MUST_NOT_BE_RESENT');
 const scope=`${expected.origin}:test:hourly-rehearsal:${runId}`,documentId=createHash('sha256').update(scope).digest('hex');
 const proof={runId,at:new Date().toISOString(),testOnly:true,project:expected.project,database:expected.database,origin:expected.origin,recipient:expected.recipient,scope,documentId,simulatedFailures:true,productionChanged:false,firestoreConfigurationChanged:false,remoteTechnicalTestDocumentOnly:true,phase:'prepared',postAttempts:0,providerAccepted:false};
 const persist=()=>writeFileSync(file,JSON.stringify(proof,null,2)+'\n',{mode:0o600});
 writeFileSync(file,JSON.stringify(proof,null,2)+'\n',{mode:0o600,flag:'wx'});
 let app;
 try{
  const account=JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON);assert.equal(account.project_id,expected.project);
  app=initializeApp({credential:cert(account),projectId:expected.project},'kraken-alert-rehearsal-'+runId);
  const db=getFirestore(app,expected.database);assertChatCloudTestDatabase(config.server,db);
  const ref=db.collection('kraken_dashboard_health').doc(documentId);assert.equal((await ref.get()).exists,false,'PREVIOUS_REMOTE_RUN_MUST_NOT_BE_RESENT');
  const sender=createConnectedTestDashboardAlertTransport({env,db,fetcher:async(url,init)=>{
   assert.equal(url,'https://api.resend.com/emails');assert.equal(init.method,'POST');assert.equal(proof.postAttempts,0,'ONLY_ONE_PROVIDER_REQUEST_ALLOWED');
   const data=JSON.parse(init.body);assert.deepEqual(data.to,[expected.recipient]);assert.ok(data.subject.includes(runId));assert.ok(data.text.includes('No es una incidencia real'));
   proof.postAttempts++;proof.phase='send-attempted';proof.idempotencyKey=init.headers['Idempotency-Key'];persist();
   return fetch(url,init);
  }});
  const policy=createConnectedChatEmailPolicy({mode:'test',projectId:config.server.projectId,origin:expected.origin,allowedRecipients:[...config.server.allowedEmails],ownerEmail:expected.recipient,from:env.KRAKEN_CHAT_TEST_EMAIL_FROM,replyDomain:env.KRAKEN_CHAT_TEST_REPLY_DOMAIN,deliverToPrimary:true});
  const ledger=createFirestoreDashboardFailureState(db,scope);
  const send=async(message)=>{const result=await sender(rehearsalEnvelope(message,runId));proof.providerAccepted=true;proof.providerId=result.id;proof.phase='provider-accepted';persist();return result;};
  const makeMonitor=()=>createDashboardFailureMonitor({state:ledger,send,from:policy.from,recipient:expected.recipient,allowedRecipients:[expected.recipient],origin:expected.origin,mode:'test'});
  const monitor=makeMonitor();const results=[];for(let i=0;i<3;i++)results.push(await monitor.observe());
  assert.deepEqual(results.map(result=>result.notice),['not_due','not_due','sent'],'ONE_REAL_TEST_NOTICE_REQUIRED');
  const snapshot=(await ref.get()).data();assert.ok(uuid.test(snapshot.lastNoticeId));assert.ok(Number.isSafeInteger(snapshot.lastNoticeAt));assert.ok(proof.idempotencyKey.endsWith(':hourly-v2:'+snapshot.lastNoticeId));
  const again=await makeMonitor().observe();assert.equal(again.notice,'not_due');assert.equal(proof.postAttempts,1);
  Object.assign(proof,{phase:'verified',durableClaimVerified:true,secondMonitorThrottled:true,verifiedAt:new Date().toISOString()});persist();
  return proof;
 }catch(error){proof.phase=proof.postAttempts&&!proof.providerAccepted?'outcome-unknown':'stopped';proof.failure='CONNECTED_TEST_REVIEW_REQUIRED';persist();throw Error('CONNECTED_TEST_REVIEW_REQUIRED');}
 finally{if(app)await deleteApp(app);}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{const proof=await smoke(options(process.argv.slice(2)));console.log(JSON.stringify({passed:true,testOnly:true,runId:proof.runId,providerAccepted:proof.providerAccepted,providerRequests:proof.postAttempts,durableClaimVerified:proof.durableClaimVerified,secondMonitorThrottled:proof.secondMonitorThrottled,deliveryNotYetVerified:true}));}
 catch{console.error(JSON.stringify({passed:false,testOnly:true,code:'CONNECTED_TEST_REVIEW_REQUIRED',automaticRetry:false,privateValuesPrinted:false}));process.exitCode=1;}
}
