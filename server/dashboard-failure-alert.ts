import crypto from 'node:crypto';
import type {Firestore} from 'firebase-admin/firestore';
import {senderMailbox} from './booking-email-suppression.ts';
const WINDOW=5*60000,HOUR=60*60000,MAX_CLAIM_AGE=60000;
const claimIdPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
type State={failures:number[];lastNoticeAt?:number;lastNoticeId?:string};
type Claim={notify:boolean;hour:number;storage:'durable'|'process';claimId?:string;claimedAt?:number};
export interface DashboardFailureState {observe(now:number):Promise<Claim>}
const validTime=(value:unknown):value is number=>Number.isSafeInteger(value)&&Number(value)>=0;
function storedState(value:any):State|undefined{
 if(value===undefined)return undefined;
 if(!value||typeof value!=='object'||Array.isArray(value)
  ||value.failures!==undefined&&(!Array.isArray(value.failures)||value.failures.length>3||!value.failures.every(validTime))
  ||value.lastNoticeAt!==undefined&&!validTime(value.lastNoticeAt)
  ||value.lastNoticeId!==undefined&&(typeof value.lastNoticeId!=='string'||!claimIdPattern.test(value.lastNoticeId)||value.lastNoticeAt===undefined))throw Error('DASHBOARD_ALERT_STATE_INVALID');
 return{failures:value.failures||[],...(value.lastNoticeAt===undefined?{}:{lastNoticeAt:value.lastNoticeAt}),...(value.lastNoticeId===undefined?{}:{lastNoticeId:value.lastNoticeId})};
}
function advance(previous:State|undefined,now:number):{state:State;notify:boolean}{
 const failures=[...(previous?.failures||[]).filter(at=>Number.isFinite(at)&&at<=now&&at>now-WINDOW),now].slice(-3);
 const notify=failures.length>=3&&(!Number.isFinite(previous?.lastNoticeAt)||now-previous!.lastNoticeAt!>=HOUR);
 return{state:{failures,...(notify?{lastNoticeAt:now}:Number.isFinite(previous?.lastNoticeAt)?{lastNoticeAt:previous!.lastNoticeAt}:{}),...(previous?.lastNoticeId?{lastNoticeId:previous.lastNoticeId}:{})},notify};
}
function validClaim(value:any,now:number):value is Claim{
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!['notify','hour','storage','claimId','claimedAt'].includes(key))
  ||typeof value.notify!=='boolean'||value.storage!=='durable'||value.hour!==Math.floor(now/HOUR))return false;
 return value.notify?validTime(value.claimedAt)&&value.claimedAt===now&&typeof value.claimId==='string'&&claimIdPattern.test(value.claimId):value.claimedAt===undefined&&value.claimId===undefined;
}
/** Server-only ledger; no UID, request body, provider details or customer data. */
export function createFirestoreDashboardFailureState(db:Firestore,scope:string):DashboardFailureState{
 const ref=db.collection('kraken_dashboard_health').doc(crypto.createHash('sha256').update(scope).digest('hex'));
 return{async observe(now){
  if(!validTime(now))throw Error('DASHBOARD_ALERT_CLOCK_INVALID');
  return db.runTransaction(async tx=>{
  const previous=storedState((await tx.get(ref)).data()),next=advance(previous,now);
  // The rolling cooldown is reserved in the same transaction as its opaque ID.
  // A legacy lastNoticeAt is retained even when it has no previous claim ID.
  const id=next.notify?crypto.randomUUID():undefined;
  if(id)next.state.lastNoticeId=id;
  tx.set(ref,{...next.state,updatedAt:now});
  return{notify:next.notify,hour:Math.floor(now/HOUR),storage:'durable' as const,...(id?{claimId:id,claimedAt:now}:{})};
 });}};
}
export function createDashboardFailureMonitor({state,send,from,recipient,allowedRecipients,origin,mode,clock=Date.now}:{
 state?:DashboardFailureState;send:(message:any)=>Promise<any>;from:string;recipient:string;allowedRecipients:readonly string[];
 origin:string;mode:'live'|'test';clock?:()=>number;
}){
 const target=senderMailbox(recipient),sender=senderMailbox(from),url=new URL(origin);
 const allowed=new Set(allowedRecipients.map(value=>senderMailbox(value)).filter(Boolean));
 if(!target||!sender||!allowed.has(target)||url.origin!==origin||url.protocol!=='https:'&&!(mode==='test'&&['localhost','127.0.0.1'].includes(url.hostname)))throw new Error('DASHBOARD_ALERT_NOT_CONFIGURED');
 let localFailures:number[]=[];
 const defer=(now:number)=>{
  if(validTime(now))localFailures=[...localFailures.filter(at=>at<=now&&at>now-WINDOW),now].slice(-3);
  // This is diagnostic only: no durable reservation, queue or delivery promise.
  return{observed:true,notice:'deferred',storage:'process',thresholdReached:localFailures.length>=3};
 };
 return{async observe(){
  let now:number;try{now=clock();}catch{return defer(NaN);}
  if(!validTime(now))return defer(now);
  let claim:Claim;
  try{if(!state)throw Error('NO_DURABLE_STATE');claim=await state.observe(now);if(!validClaim(claim,now))throw Error('DASHBOARD_ALERT_CLAIM_INVALID');}
  catch{return defer(now);}
  if(!claim.notify)return{observed:true,notice:'not_due',storage:claim.storage};
  // Never send a stale claim retained by a suspended process. Its reservation
  // is still kept; an uncertain send never frees it.
  let sendAt:number;try{sendAt=clock();}catch{return{observed:true,notice:'deferred',storage:claim.storage};}
  if(!validTime(sendAt)||sendAt<now||sendAt-now>MAX_CLAIM_AGE)return{observed:true,notice:'deferred',storage:claim.storage};
  const test=mode==='test',link=new URL('/es/admin',origin).href;
  // Each committed rolling-hour reservation has its own provider key. A retry
  // of that envelope remains deduplicated, without suppressing the next hour.
  const subject=(test?'[TEST] ':'')+'Kraken: incidencia al abrir el área de cliente';
  const body='Se han observado al menos tres fallos de carga en cinco minutos. Revise el área de cliente y el panel.';
  const limits='Los avisos repetidos se agrupan durante una hora mediante el registro compartido. Este correo no cambia encargos ni pagos.';
  const text=`${body}\n\nAbrir panel: ${link}\n\n${limits}`;
  try{
   const result=await send({from,to:target,subject,text,html:`<h1>${subject}</h1><p>${body}</p><p><a href="${link}">Abrir panel Kraken</a></p><p>${limits}</p>`,idempotencyKey:`dashboard-health:${crypto.createHash('sha256').update(origin+':'+mode).digest('hex').slice(0,20)}:hourly-v2:${claim.claimId}`});
   return{observed:true,notice:typeof result?.id==='string'&&result.id.length>0?'sent':'unknown',storage:claim.storage};
  }catch{return{observed:true,notice:'unknown',storage:claim.storage};}
 }};
}
