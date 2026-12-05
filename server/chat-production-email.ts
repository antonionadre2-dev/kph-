import {chatBookingReference} from './chat-booking-reference.ts';
import crypto from 'node:crypto';
import type {Firestore} from 'firebase-admin/firestore';
import type {RequestHandler} from 'express';
import {isChatProductionServerConfig,assertChatServerDatabase,type ChatProductionServerConfig} from './chat-production-config.ts';
import {createChatEmailStore} from './chat-email-store.ts';
import {CHAT_MAIL_JOBS,CHAT_EMAIL_DELAY_MS,ChatEmailError,type ChatEmailStore,type ChatEmailJob} from './chat-email.ts';
import {renderChatEmail} from './chat-email-content.ts';
import {senderMailbox} from './booking-email-suppression.ts';

const C='kraken_chat_conversations',PRIVATE='kraken_chat_private',CONTROL='kraken_chat_email_control';
const hash=(value:string)=>crypto.createHash('sha256').update(value).digest('hex');
const emailFailure=(code:string)=>{throw new ChatEmailError(code,503);};
/** Production alerts reuse the existing sending-only adapter and suppression ledger.
 * Replies go to the real Kraken inbox until a separate inbound bridge is connected. */
export function createChatProductionEmailRuntime({config,db,auth,sendEmail,env,clock=Date.now,store:providedStore}:{
 config:ChatProductionServerConfig;db:Firestore;auth:{getUser(uid:string):Promise<any>};sendEmail?:(message:any)=>Promise<any>;
 env:NodeJS.ProcessEnv;clock?:()=>number;store?:ChatEmailStore;
}){
 if(!isChatProductionServerConfig(config)||env.KRAKEN_CHAT_PRODUCTION_EMAIL_ENABLED!=='true')emailFailure('CHAT_PRODUCTION_EMAIL_NOT_CONFIGURED');
 assertChatServerDatabase(config,db as any);
 const from=env.BOOKING_EMAIL_FROM||'',owner=senderMailbox(env.KRAKEN_CHAT_PRODUCTION_OWNER_EMAIL),replyTo='kai@krakenpfm.ch',secret=env.KRAKEN_CHAT_PRODUCTION_EMAIL_CRON_SECRET||'';
 if(!owner||!['antonionadre2@gmail.com','kai@krakenpfm.ch'].includes(owner)||senderMailbox(from)?.split('@')[1]!=='krakenpfm.ch'||typeof sendEmail!=='function'||secret.length<32)emailFailure('CHAT_PRODUCTION_EMAIL_NOT_CONFIGURED');
 const store=providedStore||createChatEmailStore(db,config);
 async function dispatch(candidates:ChatEmailJob[],audience:'customer'|'owner'){
  const identity=new Map<string,any>();
  // A stored profile is not proof that an email still belongs to the customer.
  if(audience==='customer')for(const uid of new Set(candidates.map(row=>row.conversationId))){try{identity.set(uid,await auth.getUser(uid));}catch(error:any){if(['SESSION_REQUIRED','auth/user-not-found','auth/user-disabled'].includes(error?.code))identity.set(uid,null);else throw new ChatEmailError('CHAT_IDENTITY_TEMPORARILY_UNAVAILABLE',503);}}
  const claimed=await store.transact(async tx=>{
   const stamp=clock(),control=audience==='owner'?await tx.get(CONTROL,'owner'):null;
   if(control?.lastAttemptAt>stamp-CHAT_EMAIL_DELAY_MS)return null;
   const selected:{job:ChatEmailJob;message:any;contact:any}[]=[],changes:{id:string;value:any}[]=[];
   for(const candidate of candidates.slice(0,100)){
    const job=await tx.get(CHAT_MAIL_JOBS,candidate.id) as ChatEmailJob|null;
    if(!job||job.isTest!==false||job.status!=='queued'||job.audience!==audience||job.createdAt>stamp||job.dueAt>stamp)continue;
    const conversation=await tx.get(C,job.conversationId),contact=await tx.get(PRIVATE,job.conversationId),message=await tx.get(`${C}/${job.conversationId}/messages`,job.messageId);
    const read=audience==='owner'?conversation?.adminReadSequence:conversation?.customerReadSequence;
    const person=identity.get(job.conversationId),recipient=senderMailbox(contact?.email);
    const valid=conversation?.isTest===false&&contact?.isTest===false&&message?.isTest===false&&conversation.ownerUid===job.conversationId&&contact.ownerUid===job.conversationId&&message.ownerUid===job.conversationId&&message.conversationId===job.conversationId&&message.id===job.messageId&&message.sequence===job.sequence&&message.author===(audience==='owner'?'customer':'admin')&&typeof message.text==='string'&&message.text.length<=2000&&recipient&&(audience==='owner'||person?.uid===job.conversationId&&person.disabled!==true&&person.emailVerified===true&&senderMailbox(person.email)===recipient);
    if(!valid||Number(read)>=job.sequence||audience==='customer'&&conversation.emailNotifications===false){changes.push({id:job.id,value:{...job,status:'cancelled',finishedAt:stamp,reason:!valid?'identity_or_scope_changed':Number(read)>=job.sequence?'already_read':'notifications_disabled'}});continue;}
    if(message.bookingId&&!message.bookingReference){const booking=await tx.get('kraken_bookings',message.bookingId);if(booking?.ownerUid===job.conversationId&&booking.mode==='live'&&booking.isTest!==true&&booking.dashboard?.isTest!==true&&chatBookingReference(booking.reference))message.bookingReference=booking.reference;}
    selected.push({job,message,contact});
   }
   for(const row of changes)tx.set(CHAT_MAIL_JOBS,row.id,row.value);
   if(!selected.length)return null;
   const claimId=hash(selected.map(row=>row.job.id).sort().join(':'));
   for(const row of selected)tx.set(CHAT_MAIL_JOBS,row.job.id,{...row.job,status:'processing',claimId,claimedAt:stamp,attempt:(row.job.attempt||0)+1});
   if(audience==='owner')tx.set(CONTROL,'owner',{lastAttemptAt:stamp,claimId,isTest:false});
   return{selected,claimId,stamp};
  });
  if(!claimed)return{sent:0,unknown:0};
  const{selected,claimId,stamp}=claimed,first=selected[0];
  const rendered=renderChatEmail({audience,locale:audience==='owner'?env.KRAKEN_CHAT_PRODUCTION_OWNER_LOCALE||'es':first.message.locale,origin:config.origin,isTest:false,messages:selected.map(row=>({text:row.message.text,name:row.contact.name,bookingId:row.message.bookingId,bookingReference:chatBookingReference(row.message.bookingReference),photoCount:row.message.photos?.length||0}))});
  let status:ChatEmailJob['status']='sent',providerId:string|undefined,reason:string|undefined;
  try{
   const result=await sendEmail!({...rendered,from,to:audience==='owner'?owner:first.contact.email,replyTo,idempotencyKey:`chat-production:${claimId}`,headers:{'Auto-Submitted':'auto-generated','X-Kraken-Chat-Notification':'1'}});
   providerId=typeof result?.id==='string'?result.id:undefined;
   if(!providerId)throw new ChatEmailError('CHAT_EMAIL_OUTCOME_UNKNOWN',503);
  }catch(error:any){
   const permanent=error?.code==='EMAIL_SUPPRESSED'||error?.definitelyNotSent===true&&Number.isFinite(error.providerStatus)&&error.providerStatus>=400&&error.providerStatus<500&&error.providerStatus!==429;
   status=permanent?'cancelled':error?.definitelyNotSent===true?selected.every(row=>(row.job.attempt||0)<2)?'queued':'failed':'unknown';
   reason=permanent?'recipient_or_provider_rejected':status==='unknown'?'outcome_unknown_do_not_resend':status==='queued'?'definitely_not_sent_retry':'retry_limit';
  }
  await store.transact(async tx=>{
   const current=await Promise.all(selected.map(row=>tx.get(CHAT_MAIL_JOBS,row.job.id)));
   selected.forEach((row,index)=>{if(current[index]?.status!=='processing'||current[index]?.claimId!==claimId||current[index]?.isTest!==false)return;tx.set(CHAT_MAIL_JOBS,row.job.id,{...current[index],status,...(status==='queued'?{dueAt:clock()+CHAT_EMAIL_DELAY_MS}:{finishedAt:clock()}),...(providerId?{providerId}:{}),...(reason?{reason}:{})});});
   if(audience==='owner')tx.set(CONTROL,'owner',{lastAttemptAt:stamp,...(status==='sent'?{lastSentAt:clock()}:{}),claimId,isTest:false});return null;
  });
  return{sent:status==='sent'?1:0,unknown:status==='unknown'?1:0};
 }
 const service={async runDue(limit=50,budgetMs=30000){
  if(!Number.isSafeInteger(budgetMs)||budgetMs<0||budgetMs>60000)throw new ChatEmailError('CHAT_MAINTENANCE_BUDGET_INVALID',503);
  const deadline=performance.now()+budgetMs;
  const jobs=await store.due(clock(),Math.max(1,Math.min(100,Math.floor(limit)))),groups=new Map<string,ChatEmailJob[]>(),result={sent:0,unknown:0,mode:'production-resend'};
  for(const job of jobs)if(job.isTest===false&&job.audience==='customer')groups.set(job.conversationId,[...(groups.get(job.conversationId)||[]),job]);
  // An owner digest cannot be starved by a long list of customer notifications.
  if(performance.now()<deadline&&jobs.some(job=>job.isTest===false&&job.audience==='owner')){const value=await dispatch(await store.pendingOwner(100),'owner');result.sent+=value.sent;result.unknown+=value.unknown;}
  for(const group of groups.values()){if(performance.now()>=deadline)break;const value=await dispatch(group,'customer');result.sent+=value.sent;result.unknown+=value.unknown;}
  return result;
 }};
 const maintenance:RequestHandler=async(req,res)=>{
  res.set({'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow'});
  if(!['GET','POST'].includes(req.method))return res.status(405).end();
  if(!crypto.timingSafeEqual(Buffer.from(hash(req.get('Authorization')||'')),Buffer.from(hash('Bearer '+secret))))return res.status(401).json({error:{code:'UNAUTHORIZED'}});
  try{return res.json(await service.runDue());}catch{return res.status(503).json({error:{code:'CHAT_EMAIL_UNAVAILABLE'}});}
 };
 const webhook:RequestHandler=(_req,res)=>res.status(503).json({error:{code:'CHAT_RECEIVING_NOT_CONFIGURED'}});
 return{service,maintenance,webhook};
}
