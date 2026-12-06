import {BookingError} from './booking-store.ts';
import {assertBookingInvoiceCheckoutBinding,type BookingInvoiceDocumentSource} from './booking-invoices.ts';
import type {PayrexxInvoiceContext} from './booking-payrexx.ts';
import {usesFullPrepayment} from '../src/booking/fullPrepayment.ts';

export interface InvoiceCheckoutInput {invoiceId:string;agreementHash:string;documentVersion:number;returnPath:string;language:string;ownerUid?:string|null;recipientEmail?:string;}
const settled=['paid','test_paid','refunded','partially_refunded','chargeback','disputed'];
const validGateway=(value:any)=>Number.isSafeInteger(value)&&value>0;
/** Due dates are labels, not a reason to refuse a still-open canonical invoice. */
export function canCheckoutInvoice(record:any):boolean {
  return Boolean(record&&usesFullPrepayment(record)&&record.payment?.model==='full_prepayment'
    &&['confirmed','in_progress','completed'].includes(record.status)&&['confirmed','completed'].includes(record.scheduling?.status)
    &&(!record.dashboard||!record.dashboard.requiresCustomerAcceptance&&record.dashboard.confirmedPrice&&!record.dashboard.proposal)
    &&Number.isSafeInteger(record.payment.totalDueCents)&&record.payment.totalDueCents>0&&record.payment.amountDueNowCents===record.payment.totalDueCents
    &&record.payment.amountPaidCents===0&&record.payment.refundedCents===0&&!record.payment.manualBankPayment
    &&!settled.includes(record.payment.status)&&record.payment.status!=='reconciliation_required'
    &&!record.settlementNeedsReview&&!record.tokenRevoked&&!record.quote?.manualReviewReasons?.length);
}
export function invoiceCheckoutAttempts(record:any):any[] {
  const history=record.checkoutHistory||[];
  if(!Array.isArray(history)||history.length>20)throw new BookingError('PAYMENT_RECONCILIATION_REQUIRED',409);
  const result=[...history,...(record.checkout?[record.checkout]:[])],seen=new Set<number>();
  return result.filter(attempt=>{
    if(!validGateway(attempt?.gatewayId))return false;
    if(typeof attempt.reference!=='string'||seen.has(attempt.gatewayId))throw new BookingError('PAYMENT_RECONCILIATION_REQUIRED',409);
    seen.add(attempt.gatewayId);return true;
  });
}
/** Every old attempt remains verifiable after renewal. A second distinct settled
 * transaction is a review case, never a second credit or duplicate receipt. */
export async function verifyInvoiceCheckoutAttempts(record:any,payment:any) {
  const attempts=invoiceCheckoutAttempts(record);
  if(!attempts.length)throw new BookingError('PAYMENT_NOT_STARTED',409);
  const results=await Promise.all(attempts.map(async checkout=>({checkout,verified:await payment.verify({...record,checkout})})));
  const payments=results.filter(row=>settled.includes(row.verified.status));
  const ids=new Set(payments.map(row=>row.verified.transactionId));
  if(ids.size>1)throw new BookingError('PAYMENT_RECONCILIATION_REQUIRED',409);
  const existing=record.payment?.transactionId&&payments.find(row=>row.verified.transactionId===record.payment.transactionId);
  const selected=existing||payments[0]||results.find(row=>row.verified.status==='pending'&&row.verified.transactionId)||results.at(-1)!;
  return {...selected.verified,settledCheckout:payments.length?selected.checkout:undefined};
}
export function createBookingInvoiceCheckout({store,payment,mode,clock,getSource,reconcile}:{
  store:any;payment:any;mode:string;clock:()=>number;getSource:(bookingId:string,invoiceId:string)=>Promise<BookingInvoiceDocumentSource|null>;reconcile:(bookingId:string)=>Promise<any>;
}) {
  async function sourceFor(id:string,input:InvoiceCheckoutInput) {
    const source=await getSource(id,input.invoiceId);
    if(!source||source.invoice.id!==input.invoiceId||source.agreementHash!==input.agreementHash||source.documentVersion!==input.documentVersion
      ||source.invoice.bookingId!==id||source.invoice.test!==(mode==='test')||source.invoice.paymentReviewCode
      ||!['open','overdue'].includes(source.invoice.status)||source.invoice.payment||source.invoice.paymentProof)throw new BookingError('INVOICE_CHANGED',409);
    return source;
  }
  function bound(source:BookingInvoiceDocumentSource,record:any,input:InvoiceCheckoutInput) {
    assertBookingInvoiceCheckoutBinding(source,record);
    if(Object.hasOwn(input,'ownerUid')&&(record.ownerUid??null)!==input.ownerUid
      ||input.recipientEmail!==undefined&&record.customer?.email?.trim().toLowerCase()!==input.recipientEmail.trim().toLowerCase())throw new BookingError('INVOICE_CHANGED',409);
    if(record.mode!==mode||!canCheckoutInvoice(record))throw new BookingError('CHECKOUT_NOT_AVAILABLE',409);
  }
  return async function checkoutInvoice(id:string,input:InvoiceCheckoutInput) {
    if(!payment)throw new BookingError('PAYMENT_NOT_CONFIGURED',503);
    if(!/^[A-Za-z0-9_-]{1,128}$/.test(id))throw new BookingError('BOOKING_NOT_FOUND',404);
    if(!input||!['de','en','es','pt','it','fr'].includes(input.language)||typeof input.returnPath!=='string'
      ||!new RegExp(`^/${input.language}/zahlung/[a-f0-9]{80,4096}$`).test(input.returnPath))throw new BookingError('INVALID_INVOICE_RETURN',409);
    let source=await sourceFor(id,input),record=await store.get(id);bound(source,record,input);
    if(record.checkout&&['creating','unknown','review_required'].includes(record.checkout.status))throw new BookingError('PAYMENT_RECONCILIATION_REQUIRED',409);
    if(record.checkout?.link&&record.checkout.expiresAt>clock()){
      if(record.checkout.invoiceId!==source.invoice.id||record.checkout.agreementHash!==source.agreementHash||record.checkout.documentVersion!==source.documentVersion)
        throw new BookingError('LEGACY_CHECKOUT_REVIEW_REQUIRED',409);
      const reused=await store.mutate(id,(current:any)=>{bound(source,current,input);if(current.checkout?.gatewayId!==record.checkout.gatewayId||current.checkout.expiresAt<=clock())throw new BookingError('PAYMENT_RECONCILIATION_REQUIRED',409);return current;});
      return {link:reused.checkout.link,gatewayId:reused.checkout.gatewayId,expiresAt:reused.checkout.expiresAt};
    }
    if(record.checkout){
      if(!validGateway(record.checkout.gatewayId)||!Number.isSafeInteger(record.checkout.expiresAt)||record.checkout.expiresAt>clock())throw new BookingError('PAYMENT_RECONCILIATION_REQUIRED',409);
      // Older checkout timestamps preceded their provider POST. Keep a minute's
      // grace so a slow request cannot make the local expiry earlier than Payrexx.
      if(!record.checkout.invoiceId&&record.checkout.expiresAt+60000>clock())throw new BookingError('PAYMENT_RECONCILIATION_REQUIRED',409);
      // Expiry is not a Payrexx state. First reconcile every retained attempt;
      // never replace a waiting/unknown in-flight transaction or failed API read.
      record=await reconcile(id);source=await sourceFor(id,input);bound(source,record,input);
      for(const attempt of invoiceCheckoutAttempts(record)){
        if(typeof payment.inspectAttempt!=='function')throw new BookingError('PAYMENT_RECONCILIATION_REQUIRED',409);
        const result=await payment.inspectAttempt({...record,checkout:attempt});
        if(!['none','terminal'].includes(result.attemptState))throw new BookingError('PAYMENT_RECONCILIATION_REQUIRED',409);
      }
    }
    const previousGatewayId=record.checkout?.gatewayId??null;
    const claimed=await store.mutate(id,(current:any)=>{
      bound(source,current,input);
      if((current.checkout?.gatewayId??null)!==previousGatewayId||current.checkout&&['creating','unknown','review_required'].includes(current.checkout.status))throw new BookingError('PAYMENT_RECONCILIATION_REQUIRED',409);
      if(current.checkout?.link&&current.checkout.expiresAt>clock())return current;
      const history=current.checkout?[...(current.checkoutHistory||[]),current.checkout]:current.checkoutHistory||[];
      if(history.length>=20)throw new BookingError('PAYMENT_RECONCILIATION_REQUIRED',409);
      return {...current,checkoutHistory:history,checkout:{status:'creating',reference:source.invoice.number,invoiceId:source.invoice.id,
        agreementHash:source.agreementHash,documentVersion:source.documentVersion,expiresAt:clock()+30*60000,createdAt:clock()},revision:current.revision+1};
    });
    if(claimed.checkout.link)return {link:claimed.checkout.link,gatewayId:claimed.checkout.gatewayId,expiresAt:claimed.checkout.expiresAt};
    const invoice=source.invoice,date=new Intl.DateTimeFormat('de-CH',{timeZone:'Europe/Zurich',day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date(invoice.serviceDate));
    const context:PayrexxInvoiceContext={invoiceNumber:invoice.number,invoiceVersion:source.documentVersion,serviceLabel:invoice.serviceName[input.language as keyof typeof invoice.serviceName]||invoice.serviceName.de,
      serviceDate:date,returnPath:input.returnPath,customer:{surname:claimed.customer.name,email:claimed.customer.email}};
    try {
      const gateway=await payment.create(claimed,'',30,input.language,context);
      const saved=await store.mutate(id,(current:any)=>{
        if(current.checkout?.reference!==claimed.checkout.reference||current.checkout.createdAt!==claimed.checkout.createdAt||current.checkout.status!=='creating')throw new BookingError('PAYMENT_MISMATCH',409);
        let allowed=true;try{bound(source,current,input);}catch{allowed=false;}
        return {...current,checkout:{...current.checkout,gatewayId:gateway.id,link:gateway.link,expiresAt:clock()+30*60000,status:allowed?'created':'review_required'},payment:{...current.payment,transactionId:null,status:allowed?'pending':'reconciliation_required'}};
      });
      if(saved.checkout.status!=='created')throw new BookingError('PAYMENT_RECONCILIATION_REQUIRED',409);
      return {link:gateway.link,gatewayId:gateway.id,expiresAt:saved.checkout.expiresAt};
    }catch{
      await store.mutate(id,(current:any)=>current.checkout?.reference===claimed.checkout.reference&&current.checkout.createdAt===claimed.checkout.createdAt&&current.checkout.status==='creating'?{...current,checkout:{...current.checkout,status:'unknown'}}:current);
      throw new BookingError('PAYMENT_RECONCILIATION_REQUIRED',503);
    }
  };
}
