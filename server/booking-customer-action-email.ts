import {canonicalHash} from './dashboard-domain.ts';
import type {OwnerRequestPolicy} from './booking-owner-request-email.ts';
const esc=(v:any)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export function customerActionOwnerJob(record:any,kind:'date_request'|'cancellation',now:number){
 const action=kind==='date_request'?record.dashboard?.customerDateRequest:record.dashboard?.customerCancellation;
 if(!action)return null;return{id:`${record.bookingId}:customer-action:${kind}:${record.revision}`,bookingId:record.bookingId,kind:'customer_action_owner',audience:'owner',mode:record.mode,status:'queued',createdAt:now,dueAt:now,actionKind:kind,action:JSON.parse(JSON.stringify(action)),actionHash:canonicalHash(action)};
}
export function eligibleCustomerActionOwner(record:any,job:any){return Boolean(record&&job?.kind==='customer_action_owner'&&job.audience==='owner'&&job.bookingId===record.bookingId&&job.mode===record.mode&&['date_request','cancellation'].includes(job.actionKind)&&job.actionHash===canonicalHash(job.action)&&job.id===`${record.bookingId}:customer-action:${job.actionKind}:${job.action.revision}`);}
export function customerActionOwnerEnvelope(record:any,job:any,policy:OwnerRequestPolicy|undefined,origin:string,sender:string){
 const to=policy?.recipient?.trim().toLowerCase();if(!to||!policy?.allowedRecipients.some(x=>x.trim().toLowerCase()===to)||!eligibleCustomerActionOwner(record,job))throw Object.assign(Error('OWNER_ACTION_NOTICE_NOT_CONFIGURED'),{definitelyNotSent:true});
 const de=policy.locale==='de',title=job.actionKind==='date_request'?(de?'Terminänderung angefragt':'Cambio de fecha solicitado'):(de?'Auftrag storniert':'Encargo cancelado');
 const date=(v:string)=>new Intl.DateTimeFormat(de?'de-CH':'es-CH',{timeZone:'Europe/Zurich',dateStyle:'medium',timeStyle:'short'}).format(new Date(v));
 const detail=job.actionKind==='date_request'?`${de?'Wunschtermin (bisheriger Termin bleibt bestehen)':'Fecha solicitada (la actual sigue vigente)'}: ${date(job.action.requestedStart)}\n${job.action.note||''}`:`${de?'Rückerstattung zur Prüfung':'Devolución pendiente de revisión'}: CHF ${(job.action.quote.refundCents/100).toFixed(2)}\n${job.action.reason||''}`;
 const link=new URL(`/${de?'de':'es'}/admin?tab=orders&bookingId=${encodeURIComponent(record.bookingId)}`,origin).href;
 const subject=`${record.mode==='test'?'TEST · ':''}${title} · ${record.reference}`,body=`${record.customer.name}\n${record.customer.email}\n${detail}`;
 return{from:sender,to,replyTo:'kai@krakenpfm.ch',subject,text:`${subject}\n\n${body}\n\n${link}`,html:`<html><body style="font:16px Arial;color:#092d4f"><img src="${esc(new URL('/logo-kraken-azul.webp',origin).href)}" width="150" alt="Kraken"><h1>${esc(title)}</h1><p>${esc(record.reference)}</p><p style="white-space:pre-line">${esc(body)}</p><a href="${esc(link)}">${de?'Auftrag öffnen':'Abrir encargo'}</a></body></html>`,idempotencyKey:`kraken-booking:${job.id}`};
}
