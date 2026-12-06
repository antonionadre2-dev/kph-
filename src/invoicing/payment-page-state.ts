import type {InvoicePaymentState} from './payment-page-client';
export type PaymentReturnHint='success'|'failed'|'cancelled'|null;
export function paymentReturnHint(search:string):PaymentReturnHint {
  const value=new URLSearchParams(search).get('payment');
  return value==='success'||value==='failed'||value==='cancelled'?value:null;
}
/** The return hint is presentation only. It cannot override a canonical settlement. */
export function paymentReturnDisplayState(state:InvoicePaymentState,hint:PaymentReturnHint,reconciled:boolean):InvoicePaymentState {
  if(state!=='ready'||reconciled)return state;
  return hint==='success'?'checking':hint==='failed'||hint==='cancelled'?'failed':state;
}
export interface PaymentReturnClock {key:string;at:number|null}
export function paymentReturnClock(previous:PaymentReturnClock|null,key:string,hint:PaymentReturnHint,now:number):PaymentReturnClock {
  return previous?.key===key?previous:{key,at:hint?now:null};
}
