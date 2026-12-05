import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';

const base={PATH:process.env.PATH,NODE_ENV:'production',VERCEL:'1',VERCEL_ENV:'production',KRAKEN_CHAT_PRODUCTION_ENABLED:'true'};
const valid={...base,BOOKING_ENABLED:'true',PAYREXX_MODE:'live',APP_URL:'https://krakenpfm.ch',BOOKING_FIREBASE_PROJECT_ID:'vivid-kite-477020-h6',BOOKING_FIREBASE_DATABASE_ID:'ai-studio-c3c196d8-4523-4697-b51a-e29a8cc2483a',BOOKING_TOKEN_SECRET:'s'.repeat(48)};
const script=`
const nativeFetch=globalThis.fetch;
let external=0;
globalThis.fetch=(input,options)=>{const url=String(input?.url||input);if(!url.startsWith('http://127.0.0.1:')){external++;throw Error('EXTERNAL_NETWORK_FORBIDDEN');}return nativeFetch(input,options);};
const{default:app}=await import('./server.ts');
const server=await new Promise(resolve=>{const value=app.listen(0,'127.0.0.1',()=>resolve(value));});
try{
 const base='http://127.0.0.1:'+server.address().port;
 const health=await fetch(base+'/api/health');
 const chat=await fetch(base+process.env.CHECK_CHAT_PATH);
 const data=await chat.json();
 console.log('STARTUP_RESULT:'+JSON.stringify({health:health.status,healthBody:await health.json(),chat:chat.status,code:data.error?.code||null,external}));
}finally{await new Promise(resolve=>server.close(resolve));}
`;
function check(env,path){
 const output=execFileSync(process.execPath,['--import','tsx','--input-type=module','-e',script],{cwd:process.cwd(),env:{...env,CHECK_CHAT_PATH:path},encoding:'utf8',timeout:30000,stdio:['ignore','pipe','pipe']});
 const line=output.split('\n').find(value=>value.startsWith('STARTUP_RESULT:'));assert.ok(line);return JSON.parse(line.slice('STARTUP_RESULT:'.length));
}
test('actual Express production server keeps health available with malformed optional chat config',()=>{
 assert.deepEqual(check(base,'/api/kraken-dashboard/chat/config'),{health:200,healthBody:{status:'ok'},chat:503,code:'CHAT_UNAVAILABLE',external:0});
});
test('actual Express production server contains an incomplete scheduler before mounting optional routes',()=>{
 assert.deepEqual(check({...valid,KRAKEN_CHAT_PRODUCTION_SCHEDULER_ENABLED:'true'},'/api/kraken-dashboard/chat/config'),{health:200,healthBody:{status:'ok'},chat:503,code:'CHAT_UNAVAILABLE',external:0});
});
test('actual Express production server leaves missing mail secrets unavailable without stopping health',()=>{
 assert.deepEqual(check({...valid,KRAKEN_CHAT_PRODUCTION_EMAIL_ENABLED:'true'},'/api/kraken-dashboard/chat/email/maintenance'),{health:200,healthBody:{status:'ok'},chat:503,code:'CHAT_EMAIL_NOT_CONFIGURED',external:0});
});

test('actual Express LIVE webhook stays explicitly unconfigured before auth, mail enablement or optional configuration fallback',()=>{
 for(const env of[base,valid,{...valid,KRAKEN_CHAT_PRODUCTION_EMAIL_ENABLED:'true'},{...valid,KRAKEN_CHAT_PRODUCTION_SCHEDULER_ENABLED:'true'}])assert.deepEqual(check(env,'/api/kraken-dashboard/chat/email/webhook'),{health:200,healthBody:{status:'ok'},chat:503,code:'CHAT_RECEIVING_NOT_CONFIGURED',external:0});
});
