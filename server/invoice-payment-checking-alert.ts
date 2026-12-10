import {createHash,createHmac,randomUUID} from 'node:crypto';

import {parseBookingReference} from '../src/booking/reference.ts';

const MINUTE=60_000,HOUR=60*MINUTE;
export interface CheckingAlertSource {
  record:any;invoice:any;agreementHash:string;documentVersion:number;state:string;
}
export interface OwnerCheckingAlert {
  event:'invoice_payment_checking_owner';version:1;mode:'live'|'test';id:string;
  invoiceId:string;bookingReference:string|null;appointmentAt:string;checkingSince:string;elapsedMinutes:number;
}
export type OwnerCheckingAlertSender=(event:OwnerCheckingAlert)=>Promise<'sent'|'skipped_test'>;
export class OwnerCheckingAlertError extends Error{
  constructor(public readonly code:'OWNER_CHECKING_ALERT_CONFIG_INVALID'|'OWNER_CHECKING_ALERT_UNAVAILABLE'){
    super(code);this.name='OwnerCheckingAlertError';
  }
}
const instant=(value:unknown)=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(value)&&Number.isFinite(Date.parse(value));
function eligible(source:CheckingAlertSource|null,now:number):source is CheckingAlertSource{
  if(!source||!Number.isFinite(now))return false;
  const {record,invoice}=source,proof=record?.invoicePaymentChecking;
  return record?.mode==='live'&&invoice?.test===false&&source.state==='checking'&&['open','overdue'].includes(invoice.status)
    &&invoice.bookingId===record.bookingId&&!record.tokenRevoked&&!invoice.payment&&!invoice.paymentProof
    &&!(record.payment?.amountPaidCents>0)&&!(record.payment?.refundedCents>0)
    &&proof?.mode==='live'&&proof.invoiceId===invoice.id&&proof.agreementHash===source.agreementHash&&proof.documentVersion===source.documentVersion
    &&instant(proof.firstReturnedAt)&&Date.parse(proof.firstReturnedAt)<now-15*MINUTE
    &&instant(invoice.serviceDate)&&Date.parse(invoice.serviceDate)>now&&Date.parse(invoice.serviceDate)<now+12*HOUR;
}
const eventKey=(source:CheckingAlertSource)=>createHash('sha256').update(JSON.stringify([source.invoice.id,source.agreementHash,source.documentVersion])).digest('hex');

/** Dedicated owner scenario, never the Payrexx webhook or an arbitrary callback URL. */
export function createOwnerCheckingAlertSender(env:Record<string,string|undefined>=process.env,{fetcher=fetch,deadlineMs=2500}:{fetcher?:typeof fetch;deadlineMs?:number}={}):OwnerCheckingAlertSender|null{
  const value=env.PAYMENT_CHECKING_OWNER_WEBHOOK_URL,secret=env.PAYMENT_CHECKING_OWNER_WEBHOOK_SECRET;
  if(!value&&!secret)return null;
  let url:URL;try{url=new URL(value||'');}catch{throw new OwnerCheckingAlertError('OWNER_CHECKING_ALERT_CONFIG_INVALID');}
  if(url.protocol!=='https:'||!/^hook\.(?:eu\d+|us\d+)\.make\.com$/.test(url.hostname)||url.username||url.password||url.port||url.search||url.hash||url.pathname==='/'
    ||typeof secret!=='string'||secret.length<32||!Number.isSafeInteger(deadlineMs)||deadlineMs<1||deadlineMs>5000)throw new OwnerCheckingAlertError('OWNER_CHECKING_ALERT_CONFIG_INVALID');
  return async event=>{
    if(event.mode!=='live')return 'skipped_test';
    const body=JSON.stringify(event),controller=new AbortController();let timer:ReturnType<typeof setTimeout>;
    const deadline=new Promise<never>((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(new OwnerCheckingAlertError('OWNER_CHECKING_ALERT_UNAVAILABLE'));},deadlineMs);});
    try{
      const send=(async()=>{
        const response=await fetcher(url.href,{method:'POST',redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',signal:controller.signal,
          headers:{'Content-Type':'application/json','Idempotency-Key':event.id,'X-Kraken-Owner-Signature':'sha256='+createHmac('sha256',secret).update(body).digest('hex')},body});
        if(!response.ok)throw new OwnerCheckingAlertError('OWNER_CHECKING_ALERT_UNAVAILABLE');
      })();
      await Promise.race([send,deadline]);return 'sent';
    }catch{throw new OwnerCheckingAlertError('OWNER_CHECKING_ALERT_UNAVAILABLE');}
    finally{clearTimeout(timer!);}
  };
}

/** The caller supplies canonical invoice reads and the existing transactional
 * booking mutate. It must never substitute a browser DTO for readCurrent. */
export async function deliverOwnerCheckingAlert({invoiceId,readCurrent,mutateBooking,sender,clock=Date.now}:{
  invoiceId:string;readCurrent:(invoiceId:string)=>Promise<CheckingAlertSource|null>;
  mutateBooking:(bookingId:string,transform:(record:any)=>any)=>Promise<any>;
  sender:OwnerCheckingAlertSender|null;clock?:()=>number;
}):Promise<'not_due'|'not_configured'|'already_claimed'|'cancelled'|'sent'|'unknown'>{
  const initial=await readCurrent(invoiceId);
  if(!eligible(initial,clock()))return 'not_due';
  if(!sender)return 'not_configured';
  const id=eventKey(initial),claimToken=randomUUID();
  const claimed=await mutateBooking(initial.record.bookingId,record=>{
    const current={...initial,record};
    if(!eligible(current,clock())||record.revision!==initial.record.revision||record.payment?.status!==initial.record.payment?.status)return record;
    const prior=record.invoicePaymentChecking.ownerAlert;
    if(prior?.id===id)return record;
    return {...record,invoicePaymentChecking:{...record.invoicePaymentChecking,ownerAlert:{id,claimToken,status:'claimed',claimedAt:new Date(clock()).toISOString()}}};
  });
  if(claimed?.invoicePaymentChecking?.ownerAlert?.claimToken!==claimToken)return 'already_claimed';
  const finish=async(status:'cancelled'|'sent'|'unknown')=>{
    try{await mutateBooking(initial.record.bookingId,record=>{
      const proof=record.invoicePaymentChecking;
      if(proof?.ownerAlert?.claimToken!==claimToken)return record;
      return {...record,invoicePaymentChecking:{...proof,ownerAlert:{...proof.ownerAlert,status,finishedAt:new Date(clock()).toISOString()}}};
    });}catch{/* A retained claim still prevents automatic duplicate delivery. */}
    return status;
  };
  // A settlement, cancellation or changed agreement while the claim was made
  // wins over the alert. No customer data is copied into its payload.
  let current:CheckingAlertSource|null;
  try{current=await readCurrent(invoiceId);}catch{return finish('unknown');}
  if(!eligible(current,clock())||eventKey(current)!==id)return finish('cancelled');
  const event:OwnerCheckingAlert={event:'invoice_payment_checking_owner',version:1,mode:'live',id,invoiceId:current.invoice.id,
    bookingReference:parseBookingReference(current.record.reference),
    appointmentAt:current.invoice.serviceDate,checkingSince:current.record.invoicePaymentChecking.firstReturnedAt,
    elapsedMinutes:Math.floor((clock()-Date.parse(current.record.invoicePaymentChecking.firstReturnedAt))/MINUTE)};
  try{return finish(await sender(event)==='sent'?'sent':'cancelled');}catch{return finish('unknown');}
}
