import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync,realpathSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {options,validateEnvironment,rehearsalEnvelope,smoke,expected} from '../scripts/dashboard-alert-connected-test-smoke.mjs';

const runId='53d5146f-dfce-498c-a852-818315109c9b';
// Synthetic values; no provider or Firebase request is made by these tests.
function fixture(){return{
 KRAKEN_CHAT_TEST_ENABLED:'true',KRAKEN_CHAT_TEST_PROJECT_ID:expected.project,KRAKEN_CHAT_TEST_DATABASE_ID:'(default)',KRAKEN_CHAT_TEST_ORIGIN:expected.origin,
 KRAKEN_CHAT_TEST_ALLOWED_EMAILS:JSON.stringify(['antonionadre2@gmail.com','antonionadre2+kraken-chat-test@gmail.com']),
 APP_URL:expected.origin,NODE_OPTIONS:'--experimental-require-module',BOOKING_ENABLED:'true',BOOKING_FIREBASE_PROJECT_ID:expected.project,BOOKING_FIREBASE_DATABASE_ID:'(default)',PAYREXX_MODE:'test',BOOKING_TOKEN_SECRET:'synthetic-no-provider-secret-for-this-fixture',
 FIREBASE_SERVICE_ACCOUNT_JSON:JSON.stringify({type:'service_account',project_id:expected.project,client_email:'fixture@'+expected.project+'.iam.gserviceaccount.com',private_key:'-----BEGIN PRIVATE KEY-----\nSYNTHETIC NOT A KEY\n-----END PRIVATE KEY-----'}),
 VITE_KRAKEN_CHAT_TEST_ENABLED:'true',VITE_KRAKEN_CHAT_TEST_ORIGIN:expected.origin,VITE_KRAKEN_CHAT_TEST_DATABASE_ID:'(default)',
 VITE_KRAKEN_CHAT_TEST_FIREBASE_CONFIG:JSON.stringify({projectId:expected.project,authDomain:expected.project+'.firebaseapp.com',apiKey:'AIza'+'F'.repeat(35),appId:'1:123456789:web:fixture-test-only'}),
 KRAKEN_CHAT_TEST_EMAIL_ENABLED:'true',KRAKEN_CHAT_TEST_OWNER_EMAIL:expected.recipient,KRAKEN_CHAT_TEST_EMAIL_FROM:'Kraken TEST <kai@krakenpfm.ch>',KRAKEN_CHAT_TEST_REPLY_DOMAIN:'chat-test.krakenpfm.ch',
 KRAKEN_CHAT_TEST_RESEND_SEND_API_KEY:'re_'+'s'.repeat(25),KRAKEN_CHAT_TEST_RESEND_RECEIVE_API_KEY:'re_'+'r'.repeat(25),KRAKEN_CHAT_TEST_RESEND_WEBHOOK_SECRET:'whsec_'+'w'.repeat(32),KRAKEN_CHAT_TEST_REPLY_SECRET:'q'.repeat(40),KRAKEN_CHAT_TEST_CRON_SECRET:'c'.repeat(40),
};}
test('real send requires an explicit flag, UUID and absolute evidence and private input paths',()=>{
 const args=['--send-test','--env-file','/synthetic/private.env','--evidence-dir','/synthetic/evidence','--run-id',runId];
 assert.deepEqual(options(args),{envFile:'/synthetic/private.env',directory:'/synthetic/evidence',runId});
 for(const change of [args.slice(1),[...args,'--send-test'],[...args,'--recipient','other@example.test'],['--send-test','--env-file','relative.env','--evidence-dir','/synthetic','--run-id',runId],['--send-test','--env-file','/synthetic','--evidence-dir','/synthetic','--run-id','bad']])assert.throws(()=>options(change));
});
test('connected rehearsal pins the owner and TEST configuration without enabling generic mail',()=>{
 const raw=fixture(),validated=validateEnvironment(raw);assert.equal(validated.env.KRAKEN_DASHBOARD_TEST_ALERTS_ENABLED,'true');assert.equal(raw.KRAKEN_DASHBOARD_TEST_ALERTS_ENABLED,undefined);assert.equal(validated.env.RESEND_API_KEY,undefined);
 for(const patch of [{VERCEL_ENV:'production'},{PAYREXX_MODE:'live'},{APP_URL:'https://krakenpfm.ch'},{KRAKEN_CHAT_TEST_OWNER_EMAIL:'other@example.test'},{KRAKEN_CHAT_TEST_EMAIL_ENABLED:'false'},{RESEND_API_KEY:'re_forbidden'},{DASHBOARD_FAILURE_ALERTS_ENABLED:'true'}])assert.throws(()=>validateEnvironment({...raw,...patch}));
});
test('a rehearsal is visibly labelled, deterministic and preserves the committed provider key',()=>{
 const message={to:expected.recipient,from:'Kraken TEST <kai@krakenpfm.ch>',subject:'[TEST] Kraken',text:'Synthetic technical alert',html:'<p>Synthetic technical alert</p>',idempotencyKey:'dashboard-health:synthetic:hourly-v2:'+runId};
 const result=rehearsalEnvelope(message,runId);assert.equal(result.idempotencyKey,message.idempotencyKey);assert.match(result.subject,new RegExp(runId));assert.match(result.text,/No es una incidencia real/);assert.match(result.html,/No es una incidencia real/);assert.deepEqual(result,rehearsalEnvelope(message,runId));assert.equal(message.subject,'[TEST] Kraken');
 assert.throws(()=>rehearsalEnvelope({...message,to:'other@example.test'},runId));assert.throws(()=>rehearsalEnvelope({...message,subject:'LIVE alert'},runId));
});
test('an existing run cannot be resent and is rejected before Firebase initialization',async()=>{
 const directory=realpathSync(mkdtempSync(path.join(os.tmpdir(),'kraken-alert-no-resend-'))),envFile=path.join(directory,'private.env'),file=path.join(directory,'connected-test-mail-state.json');
 try{const raw=fixture();writeFileSync(envFile,Object.entries(raw).map(([key,value])=>{assert.ok(!value.includes("'"));return key+"='"+value+"'";}).join('\n'),{mode:0o600});writeFileSync(file,'{"phase":"send-attempted"}\n',{mode:0o600});await assert.rejects(smoke({envFile,directory,runId}),/EXISTING_RUN_MUST_NOT_BE_RESENT/);}
 finally{rmSync(directory,{recursive:true,force:true});}
});
