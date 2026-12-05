/** Delivery is provider evidence, separate from acceptance of the sending API. */
export type MailDeliveryState='sent'|'delivered'|'bounced'|'failed'|'unknown';
const states:Record<string,MailDeliveryState>={
 'email.sent':'sent','email.delivered':'delivered','email.bounced':'bounced',
 'email.suppressed':'bounced','email.complained':'failed','email.failed':'failed','email.delivery_delayed':'unknown',
};
const priority:Record<MailDeliveryState,number>={unknown:0,sent:1,delivered:2,failed:3,bounced:4};
export const emailDeliveryEvent=(type:unknown)=>typeof type==='string'?states[type]||null:null;
export function nextMailDelivery(previous:any,next:{state:MailDeliveryState;at:number;receivedAt:number;eventType:string}){
 if(previous&&Number.isFinite(previous.at)){
  if(previous.at>next.at)return previous;
  // An old delayed/sent notification must never undo delivery or a hard failure.
  if(['bounced','failed'].includes(previous.state)&&['sent','unknown','delivered'].includes(next.state))return previous;
  if(previous.state==='delivered'&&['sent','unknown'].includes(next.state))return previous;
  if(previous.at===next.at&&(priority[previous.state as MailDeliveryState]??-1)>=priority[next.state])return previous;
 }
 return next;
}
export function mailDeliveryPresentation(job:any):'queued'|'sent'|'delivered'|'bounced'|'failed'|'unknown'{
 const state=job?.delivery?.state;
 if(['sent','delivered','bounced','failed','unknown'].includes(state))return state;
 if(job?.status==='sent')return 'sent';
 if(['delivery_unknown','schedule_unknown','cancel_unknown'].includes(job?.status))return 'unknown';
 if(['failed','cancelled'].includes(job?.status))return 'failed';
 return 'queued';
}
export function mailActorName(value:unknown,fallback='Kraken'){
 return typeof value==='string'&&value.trim().length>0?value.trim().slice(0,120):fallback;
}
