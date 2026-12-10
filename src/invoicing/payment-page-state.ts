import type {InvoicePaymentState} from './payment-page-client';
export type PaymentReturnHint='success'|'failed'|'cancelled'|null;
export function paymentReturnHint(search:string):PaymentReturnHint {
  const value=new URLSearchParams(search).get('payment');
  return value==='success'||value==='failed'||value==='cancelled'?value:null;
}
/** The return hint is presentation only. It cannot override a canonical settlement. */
export function paymentReturnDisplayState(state:InvoicePaymentState,hint:PaymentReturnHint,reconciled:boolean):InvoicePaymentState {
  if(!hint||!['ready','awaiting_payment','instructions_issued','checking','failed'].includes(state))return state;
  // A query string is never proof of rejection or receipt. Even a fresh
  // "awaiting" response cannot prove an in-flight provider attempt failed.
  return reconciled&&state==='failed'?'failed':'checking';
}
export interface PaymentReturnClock {key:string;at:number|null}
export function paymentReturnClock(previous:PaymentReturnClock|null,key:string,hint:PaymentReturnHint,now:number):PaymentReturnClock {
  return previous?.key===key?previous:{key,at:hint?now:null};
}
