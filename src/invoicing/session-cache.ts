import type {BookingInvoice} from './types.ts';
import {BookingInvoiceClientError} from './client.ts';

export const INVOICE_CACHE_MS=60000;
let epoch=0;
let cached:{uid:string;at:number;rows:BookingInvoice[]}|null=null;
let pending:{uid:string;epoch:number;promise:Promise<BookingInvoice[]>}|null=null;
let context:{uid:string;key:string}|null=null;
const copy=(rows:BookingInvoice[])=>structuredClone(rows);
function check(uid:string,currentUid:()=>string|null|undefined){if(!uid||currentUid()!==uid)throw new BookingInvoiceClientError('SESSION_CHANGED',401);}
/** Memory only; no invoice, payment fact or capability enters sessionStorage. */
export function clearInvoiceCache():void {epoch++;cached=null;pending=null;context=null;}
export function setInvoiceCacheContext(uid:string,key:string):void {
 if(context?.uid===uid&&context.key===key)return;
 clearInvoiceCache();context={uid,key};
}
export function updateInvoiceCache(uid:string,invoice:BookingInvoice,currentUid:()=>string|null|undefined):void {
 check(uid,currentUid);
 if(cached?.uid===uid&&invoice.customerId===uid)cached={...cached,rows:copy([invoice,...cached.rows.filter(row=>row.id!==invoice.id)])};
}
export function peekInvoiceCache(uid:string,currentUid:()=>string|null|undefined,now=Date.now()):BookingInvoice[]|null {
 check(uid,currentUid);
 return cached?.uid===uid&&now-cached.at>=0&&now-cached.at<INVOICE_CACHE_MS?copy(cached.rows):null;
}
export async function loadInvoiceCache({uid,currentUid,load,force=false,now=Date.now}:{uid:string;currentUid:()=>string|null|undefined;load:()=>Promise<BookingInvoice[]>;force?:boolean;now?:()=>number}):Promise<BookingInvoice[]> {
 check(uid,currentUid);
 if(force){epoch++;cached=null;pending=null;}
 const hit=peekInvoiceCache(uid,currentUid,now());if(hit)return hit;
 if(pending?.uid===uid&&pending.epoch===epoch){const joinedEpoch=pending.epoch;const rows=await pending.promise;check(uid,currentUid);if(joinedEpoch!==epoch)throw new BookingInvoiceClientError('INVOICE_CHANGED',409);return copy(rows);}
 const ticket=epoch;
 const promise=(async()=>{const rows=await load();check(uid,currentUid);if(ticket!==epoch)throw new BookingInvoiceClientError('INVOICE_CHANGED',409);cached={uid,at:now(),rows:copy(rows)};return rows;})();
 pending={uid,epoch:ticket,promise};
 try{const rows=await promise;check(uid,currentUid);if(ticket!==epoch)throw new BookingInvoiceClientError('INVOICE_CHANGED',409);return copy(rows);}finally{if(pending?.promise===promise)pending=null;}
}
