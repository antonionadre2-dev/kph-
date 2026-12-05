import crypto from 'node:crypto';
import type {Firestore} from 'firebase-admin/firestore';
import {senderMailbox} from './booking-email-suppression.ts';
const WINDOW=5*60000,HOUR=60*60000;
type State={failures:number[];lastNoticeAt?:number};
type Claim={notify:boolean;hour:number;storage:'durable'|'process'};
export interface DashboardFailureState {observe(now:number):Promise<Claim>}
function advance(previous:State|undefined,now:number):{state:State;notify:boolean}{
 const failures=[...(previous?.failures||[]).filter(at=>Number.isFinite(at)&&at<=now&&at>now-WINDOW),now].slice(-3);
 const notify=failures.length>=3&&(!Number.isFinite(previous?.lastNoticeAt)||now-previous!.lastNoticeAt!>=HOUR);
 return{state:{failures,...(notify?{lastNoticeAt:now}:Number.isFinite(previous?.lastNoticeAt)?{lastNoticeAt:previous!.lastNoticeAt}:{})},notify};
}
/** Server-only ledger; no UID, request body, provider details or customer data. */
export function createFirestoreDashboardFailureState(db:Firestore,scope:string):DashboardFailureState{
 const ref=db.collection('kraken_dashboard_health').doc(crypto.createHash('sha256').update(scope).digest('hex'));
 return{async observe(now){return db.runTransaction(async tx=>{
  const previous=(await tx.get(ref)).data(),next=advance(previous as State,now);
  tx.set(ref,{...next.state,updatedAt:now});
  return{notify:next.notify,hour:Math.floor(now/HOUR),storage:'durable' as const};
 });}};
}
export function createDashboardFailureMonitor({state,send,from,recipient,allowedRecipients,origin,mode,clock=Date.now}:{
 state?:DashboardFailureState;send:(message:any)=>Promise<any>;from:string;recipient:string;allowedRecipients:readonly string[];
 origin:string;mode:'live'|'test';clock?:()=>number;
}){
 const target=senderMailbox(recipient),sender=senderMailbox(from),url=new URL(origin);
 const allowed=new Set(allowedRecipients.map(value=>senderMailbox(value)).filter(Boolean));
 if(!target||!sender||!allowed.has(target)||url.origin!==origin||url.protocol!=='https:'&&!(mode==='test'&&['localhost','127.0.0.1'].includes(url.hostname)))throw new Error('DASHBOARD_ALERT_NOT_CONFIGURED');
 let local:State|undefined;
 return{async observe(){
  const now=clock();let claim:Claim;
  try{if(!state)throw Error('NO_DURABLE_STATE');claim=await state.observe(now);}
  catch{
   // A read-quota outage cannot be recorded in that same datastore. Keep a
   // bounded warm-process fallback. The same stable provider key is used in
   // both paths, including across datastore recovery and cold processes.
   // Threshold aggregation during a total datastore outage
   // is explicitly best-effort, never represented as a healthy durable ledger.
   const next=advance(local,now);local=next.state;claim={notify:next.notify,hour:Math.floor(now/HOUR),storage:'process'};
  }
  if(!claim.notify)return{observed:true,notice:'not_due',storage:claim.storage};
  const test=mode==='test',link=new URL('/es/admin',origin).href;
  // One stable key AND payload across rolling-hour claims, cold starts and
  // durable/process transitions. Resend's 24-hour idempotency window makes the
  // notification deliberately less frequent (at most one accepted new message
  // per 24 hours) instead of risking duplicates near an hour boundary/outage.
  const subject=(test?'[TEST] ':'')+'Kraken: incidencia al abrir el área de cliente';
  const body='Se han observado al menos tres fallos de carga en cinco minutos. Revise el área de cliente y el panel. Si falla la comprobación compartida, el aviso se basa en los fallos vistos por el mismo servidor.';
  const limits='Los avisos repetidos se agrupan durante 24 horas. Este correo no cambia encargos ni pagos.';
  const text=`${body}\n\nAbrir panel: ${link}\n\n${limits}`;
  try{
   const result=await send({from,to:target,subject,text,html:`<h1>${subject}</h1><p>${body}</p><p><a href="${link}">Abrir panel Kraken</a></p><p>${limits}</p>`,idempotencyKey:`dashboard-health:${crypto.createHash('sha256').update(origin+':'+mode).digest('hex').slice(0,20)}:stable-v1`});
   return{observed:true,notice:typeof result?.id==='string'?'sent':'unknown',storage:claim.storage};
  }catch{return{observed:true,notice:'unknown',storage:claim.storage};}
 }};
}
