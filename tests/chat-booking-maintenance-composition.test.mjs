import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createHmac, randomUUID } from 'node:crypto';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),route='/api/kraken-dashboard/chat/maintenance';
const secret='s'.repeat(43),origin='https://kpfm-chat-test-20261203.vercel.app';
function environment(flag){return{
 KRAKEN_CHAT_TEST_ENABLED:'true',KRAKEN_CHAT_TEST_PROJECT_ID:'kraken-chat-test',BOOKING_FIREBASE_PROJECT_ID:'kraken-chat-test',
 KRAKEN_CHAT_TEST_DATABASE_ID:'(default)',BOOKING_FIREBASE_DATABASE_ID:'(default)',KRAKEN_CHAT_TEST_ORIGIN:origin,APP_URL:origin,
 PAYREXX_MODE:'test',BOOKING_ENABLED:'true',BOOKING_TOKEN_SECRET:'x'.repeat(43),
 FIREBASE_SERVICE_ACCOUNT_JSON:JSON.stringify({type:'service_account',project_id:'kraken-chat-test',client_email:'server@kraken-chat-test.iam.gserviceaccount.com',private_key:'-----BEGIN PRIVATE KEY-----unit'}),
 KRAKEN_CHAT_TEST_ALLOWED_EMAILS:'["antonionadre2@gmail.com"]',KRAKEN_CHAT_TEST_SCHEDULER_ENABLED:'true',
 KRAKEN_CHAT_TEST_SCHEDULER_PROVIDER:'cloudflare',KRAKEN_CHAT_TEST_RUNNER_SECRET:secret,
 ...(flag===undefined?{}:{BOOKING_PHASE1_MAINTENANCE_ENABLED:flag}),
};}
function signedHeaders(){const timestamp=String(Math.floor(Date.now()/1000)),nonce=randomUUID();return{
 'X-Kraken-Runner-Timestamp':timestamp,'X-Kraken-Runner-Nonce':nonce,
 'X-Kraken-Runner-Signature':createHmac('sha256',secret).update('POST\n'+route+'\n'+timestamp+'\n'+nonce).digest('hex'),
};}
function ledger(){
 const rows=new Map();let creates=0,updates=0;
 const db={projectId:'kraken-chat-test',databaseId:'(default)',collection(name){
  assert.equal(name,'kraken_chat_runner_invocations');return{
   doc(id){return{async create(value){creates++;if(rows.has(id))throw Object.assign(new Error('duplicate'),{code:6});rows.set(id,structuredClone(value));},async update(value){updates++;assert.ok(rows.has(id));Object.assign(rows.get(id),structuredClone(value));}};},
   where(){return{limit(){return{async get(){return{empty:true,docs:[]};}};}};},
  };
 }};return{db,rows,get creates(){return creates;},get updates(){return updates;}};
}

/** Bundle the actual application composition and actual signed maintenance route.
 * Only provider-facing constructors are replaced; authorization and replay ledger stay real. */
async function bundle(){
 const cache=path.join(root,'node_modules/.cache');await mkdir(cache,{recursive:true});const folder=await mkdtemp(path.join(cache,'phase1-maintenance-composition-')),outfile=path.join(folder,'composition.cjs');
 try{
  const stubs={
   'state':`let state;export const setHarness=value=>{state=value};export const harness=()=>state;`,
   'chat-production-runtime.ts':`import{readChatCloudTestServerConfig}from${JSON.stringify(path.join(root,'server/chat-test-config.ts'))};import{harness}from'phase1-maintenance-state';
    export function createConnectedChatHandlers({env}){const config=readChatCloudTestServerConfig(env);return{config,getRuntime:async()=>{const s=harness();s.runtimeReads++;return{config,db:s.ledger.db};},getAuth:async()=>{throw Error('No auth provider may run');},middleware:(_q,_s,next)=>next()};}
    export function createUnavailableChatHandlers(){throw Error('Unexpected fail-open fallback');}`,
   'chat-connected-routes.ts':`import{harness}from'phase1-maintenance-state';export const CHAT_TEST_MAIL_WEBHOOK='/api/kraken-dashboard/chat/email/webhook';export function createConnectedChatMailRoutes(){return{enabled:harness().mailEnabled,mountEarly(){},async runDue(){const s=harness();s.order.push('chat');if(s.mailFailure)throw Error('Synthetic chat transport failure');}};}`,
   'chat-whatsapp-routes.ts':`export const createConnectedChatWhatsAppRoutes=()=>({enabled:false,mountEarly(){},runDue:async()=>{throw Error('No WhatsApp provider may run');}});`,
   'chat-test-runtime.ts':`export const validChatTestCapture=()=>false;`,
   'chat-media-ingest.ts':`export const createChatMediaIngestRoutes=()=>(_q,_s,next)=>next();`,
   'chat-media-routes.ts':`export const createChatMediaRoutes=()=>(_q,_s,next)=>next();`,
  };
  await build({stdin:{contents:"export {createChatApplicationIntegration} from './server/chat-integration.ts';export {setHarness} from 'phase1-maintenance-state';",resolveDir:root,loader:'ts'},outfile,bundle:true,platform:'node',format:'cjs',packages:'external',logLevel:'silent',plugins:[{name:'only-provider-stubs',setup(b){
   b.onResolve({filter:/^phase1-maintenance-state$/},()=>({path:'state',namespace:'phase1-mock'}));
   b.onResolve({filter:/\/(?:chat-production-runtime|chat-connected-routes|chat-whatsapp-routes|chat-test-runtime|chat-media-ingest|chat-media-routes)\.ts$/},args=>({path:path.basename(args.path),namespace:'phase1-mock'}));
   b.onLoad({filter:/.*/,namespace:'phase1-mock'},args=>({contents:stubs[args.path],loader:'ts',resolveDir:root}));
  }}]});
  const require=createRequire(import.meta.url),module=require(outfile);delete require.cache[outfile];return module;
 }finally{await rm(folder,{recursive:true,force:true});}
}
let compiled;
async function harness(options={}){
 compiled??=await bundle();const state={ledger:ledger(),runtimeReads:0,order:[],mailEnabled:options.mailEnabled!==false,mailFailure:options.mailFailure===true,bookingCalls:[]};compiled.setHarness(state);
 const integration=compiled.createChatApplicationIntegration({env:environment(options.flag),getBookingRuntime:async()=>{state.order.push('booking');return{service:{runDue:async value=>{state.bookingCalls.push(value);if(options.bookingFailure)throw Error('Synthetic booking failure');}}};}});
 const app=express();integration.mountEarly(app);const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
 const url='http://127.0.0.1:'+server.address().port+route;
 return{state,url,close:()=>new Promise(resolve=>server.close(resolve))};
}

test('signed ten-minute runner composes chat then booking only with the explicit flag; invalid or replayed calls never execute queues',async()=>{
 const h=await harness({flag:'true'});
 try{
  const headers=signedHeaders();const bad=await fetch(h.url,{method:'POST',headers:{...headers,'X-Kraken-Runner-Signature':'0'.repeat(64)}});
  assert.equal(bad.status,401);assert.equal(h.state.runtimeReads,0);assert.equal(h.state.ledger.rows.size,0);assert.deepEqual(h.state.order,[]);
  const wrongMethod=await fetch(h.url,{headers});assert.equal(wrongMethod.status,405);assert.equal(h.state.runtimeReads,0);
  const before=performance.now(),response=await fetch(h.url,{method:'POST',headers});assert.equal(response.status,200);assert.deepEqual(await response.json(),{data:{environment:'connected-test',email:'ok',whatsapp:'disabled',media:'disabled'}});
  assert.deepEqual(h.state.order,['chat','booking']);assert.equal(h.state.bookingCalls.length,1);assert.equal(h.state.bookingCalls[0].limit,6);
  assert.ok(h.state.bookingCalls[0].deadlineAt>=before+21000&&h.state.bookingCalls[0].deadlineAt<=performance.now()+22000);
  const row=[...h.state.ledger.rows.values()][0];assert.equal(row.isTest,true);assert.equal(row.state,'ok');assert.deepEqual(row.result,{email:'ok',whatsapp:'disabled',media:'disabled'});assert.equal(h.state.ledger.updates,1);
  const replay=await fetch(h.url,{method:'POST',headers});assert.equal(replay.status,409);assert.deepEqual(h.state.order,['chat','booking']);assert.equal(h.state.ledger.updates,1);
 }finally{await h.close();}
});

test('absent or disabled flag preserves the existing chat-only runner and does not initialize bookings',async()=>{
 for(const flag of[undefined,'false']){const h=await harness({flag});try{
  assert.equal((await fetch(h.url,{method:'POST',headers:signedHeaders()})).status,200);assert.deepEqual(h.state.order,['chat']);assert.equal(h.state.bookingCalls.length,0);assert.equal([...h.state.ledger.rows.values()][0].state,'ok');
 }finally{await h.close();}}
});

test('booking maintenance can run with chat mail disabled while keeping the same signed authorization and ledger',async()=>{
 const h=await harness({flag:'true',mailEnabled:false});try{
  assert.equal((await fetch(h.url,{method:'POST',headers:signedHeaders()})).status,200);assert.deepEqual(h.state.order,['booking']);assert.equal(h.state.bookingCalls.length,1);assert.equal([...h.state.ledger.rows.values()][0].state,'ok');
 }finally{await h.close();}
});

test('a chat-email failure cannot starve payment reminders; either queue failure remains visible in the signed invocation ledger',async()=>{
 for(const failures of[{mailFailure:true},{bookingFailure:true},{mailFailure:true,bookingFailure:true}]){
 const h=await harness({flag:'true',...failures});try{
  const response=await fetch(h.url,{method:'POST',headers:signedHeaders()});assert.equal(response.status,503);assert.deepEqual(h.state.order,['chat','booking']);assert.equal(h.state.bookingCalls.length,1);
  assert.deepEqual(await response.json(),{data:{environment:'connected-test',email:'failed',whatsapp:'disabled',media:'disabled'}});assert.equal([...h.state.ledger.rows.values()][0].state,'failed');
 }finally{await h.close();}
 }
});
