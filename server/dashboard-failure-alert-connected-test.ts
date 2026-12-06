import crypto from 'node:crypto';
import type {Firestore} from 'firebase-admin/firestore';
import {readChatCloudTestServerConfig,assertChatCloudTestDatabase} from './chat-test-config.ts';
import {createConnectedChatEmailPolicy} from './chat-email-connected-policy.ts';
import {createChatTestSuppressionStore} from './chat-email-connected.ts';
import {createFirestoreBookingStore} from './booking-store.ts';
import {createDashboardFailureMonitor,createFirestoreDashboardFailureState} from './dashboard-failure-alert.ts';

export const DASHBOARD_CONNECTED_TEST_ALERT_SCOPE=Object.freeze({
 projectId:'kraken-chat-test',databaseId:'(default)',origin:'https://kpfm-chat-test-20261203.vercel.app',recipient:'antonionadre2@gmail.com',
});
const scope=DASHBOARD_CONNECTED_TEST_ALERT_SCOPE;
const claimUuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
// Provider identifiers can use newer standard UUID versions, including v7.
// Reservation IDs remain v4 because they are issued by crypto.randomUUID().
const providerUuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const keyPrefix=`dashboard-health:${crypto.createHash('sha256').update(scope.origin+':test').digest('hex').slice(0,20)}:hourly-v2:`;
const failure=(code:string,definitelyNotSent=false)=>Object.assign(new Error(code),{code,definitelyNotSent});
type Options={env:NodeJS.ProcessEnv;db:Firestore;fetcher?:typeof fetch};

function configuration({env,db}:Options){
 if(env.KRAKEN_DASHBOARD_TEST_ALERTS_ENABLED!=='true')throw failure('DASHBOARD_TEST_ALERT_NOT_ENABLED',true);
 const config=readChatCloudTestServerConfig(env);
 if(!config||config.projectId!==scope.projectId||config.databaseId!==scope.databaseId||config.origin!==scope.origin
  ||env.KRAKEN_CHAT_TEST_EMAIL_ENABLED!=='true'||env.KRAKEN_CHAT_TEST_OWNER_EMAIL!==scope.recipient)throw failure('DASHBOARD_TEST_ALERT_CONFIGURATION_REQUIRED',true);
 assertChatCloudTestDatabase(config,db);
 const policy=createConnectedChatEmailPolicy({mode:'test',projectId:config.projectId,origin:config.origin,allowedRecipients:[...config.allowedEmails],ownerEmail:scope.recipient,
  from:env.KRAKEN_CHAT_TEST_EMAIL_FROM||'',replyDomain:env.KRAKEN_CHAT_TEST_REPLY_DOMAIN||'',deliverToPrimary:true});
 const apiKey=env.KRAKEN_CHAT_TEST_RESEND_SEND_API_KEY||'';
 if(!/^re_[A-Za-z0-9_-]{16,200}$/.test(apiKey))throw failure('DASHBOARD_TEST_ALERT_SEND_KEY_REQUIRED',true);
 return{config,policy,apiKey};
}
async function providerData(response:Response){
 if(Number(response.headers.get('content-length')||0)>16384||!response.body)throw failure('DASHBOARD_TEST_ALERT_OUTCOME_UNKNOWN');
 const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;
 try{while(true){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>16384){await reader.cancel();throw failure('DASHBOARD_TEST_ALERT_OUTCOME_UNKNOWN');}chunks.push(part.value);}}
 finally{reader.releaseLock();}
 try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw failure('DASHBOARD_TEST_ALERT_OUTCOME_UNKNOWN');}
}

/** Dedicated server-only TEST sender. It cannot enable booking mail or select a recipient. */
export function createConnectedTestDashboardAlertTransport({env,db,fetcher=fetch}:Options){
 const {policy,apiKey}=configuration({env,db});
 const chatSuppression=createChatTestSuppressionStore(db,policy),bookingStore=createFirestoreBookingStore(db);
 return async(message:any)=>{
  if(!message||typeof message!=='object'||Array.isArray(message)||Object.keys(message).some(key=>!['from','to','subject','text','html','idempotencyKey'].includes(key))
   ||message.from!==policy.from||message.to!==scope.recipient||typeof message.subject!=='string'||!message.subject.startsWith('[TEST] ')||message.subject.length>200||/[\r\n]/.test(message.subject)
   ||typeof message.text!=='string'||message.text.length<1||message.text.length>16000||typeof message.html!=='string'||message.html.length<1||message.html.length>32000
   ||typeof message.idempotencyKey!=='string'||!message.idempotencyKey.startsWith(keyPrefix)||!claimUuid.test(message.idempotencyKey.slice(keyPrefix.length)))throw failure('DASHBOARD_TEST_ALERT_MESSAGE_INVALID',true);
  let blocked:boolean;
  try{blocked=await chatSuppression.isSuppressed(scope.recipient)||await bookingStore.isEmailSuppressed(scope.recipient);}
  catch{throw failure('DASHBOARD_TEST_ALERT_SUPPRESSION_UNAVAILABLE',true);}
  if(blocked)throw failure('DASHBOARD_TEST_ALERT_RECIPIENT_SUPPRESSED',true);
  try{
   const response=await fetcher('https://api.resend.com/emails',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
    headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json','Idempotency-Key':message.idempotencyKey},
    body:JSON.stringify({from:policy.from,to:[scope.recipient],subject:message.subject,text:message.text,html:message.html,
     headers:{'Auto-Submitted':'auto-generated','X-Kraken-Dashboard-Notification':'1'},tags:[{name:'environment',value:'kraken_chat_test'},{name:'kind',value:'dashboard_failure_test'}]})});
   if(!response.ok){if([400,401,403,404,413,422,429].includes(response.status))throw failure('DASHBOARD_TEST_ALERT_PROVIDER_REJECTED',true);throw failure('DASHBOARD_TEST_ALERT_OUTCOME_UNKNOWN');}
   const data=await providerData(response);if(typeof data?.id!=='string'||!providerUuid.test(data.id))throw failure('DASHBOARD_TEST_ALERT_OUTCOME_UNKNOWN');return{id:data.id};
  }catch(error){if(typeof (error as any)?.code==='string'&&(error as any).code.startsWith('DASHBOARD_TEST_ALERT_'))throw error;throw failure('DASHBOARD_TEST_ALERT_OUTCOME_UNKNOWN');}
 };
}

/** The disabled path reads only its explicit switch and creates no provider or datastore handles. */
export function createConnectedTestDashboardFailureMonitor({env,db,clock=Date.now,fetcher=fetch}:Options&{clock?:()=>number}){
 if(env.KRAKEN_DASHBOARD_TEST_ALERTS_ENABLED!=='true')return undefined;
 const {config,policy}=configuration({env,db}),send=createConnectedTestDashboardAlertTransport({env,db,fetcher});
 return createDashboardFailureMonitor({state:createFirestoreDashboardFailureState(db,config.origin+':test'),send,from:policy.from,recipient:scope.recipient,allowedRecipients:[scope.recipient],origin:config.origin,mode:'test',clock});
}
