import { BookingError } from './booking-store.ts';
import { normalizeEmailLanguage } from '../integrations/email-collection/language.mjs';
import { usesFullPrepayment } from '../src/booking/fullPrepayment.ts';
import { getPayrexxGatewayFilters,PAYREXX_COMMERCIAL_POLICY } from './payrexx-commercial-policy.ts';

const paymentPurposes:Record<string,{full:string;extra:string}>={
  de:{full:'Gesamter Betrag',extra:'Zusätzlicher Aufwand'},
  en:{full:'Full amount',extra:'Additional work'},
  es:{full:'Importe total',extra:'Trabajo adicional'},
  fr:{full:'Montant total',extra:'Travail supplémentaire'},
  it:{full:'Importo totale',extra:'Lavoro aggiuntivo'},
  pt:{full:'Valor total',extra:'Trabalho adicional'},
};

export interface PayrexxConfig { instance:string; secret:string; mode:'live'|'test'; origin:string; }
/** Populated only from a persisted invoice, never from checkout request JSON. */
export interface PayrexxInvoiceContext {
  invoiceNumber:string;
  invoiceVersion:number;
  serviceLabel:string;
  serviceDate:string;
  returnPath:string;
  customer?: { forename?:string; surname?:string; email?:string };
}
export type VerifiedPayrexxPaymentMethod = 'twint'|'visa'|'mastercard'|'american-express'|'post-finance-pay'|'apple-pay'|'google-pay'|'samsung-pay'|'klarna';
const paymentMethods=new Set<VerifiedPayrexxPaymentMethod>(['twint','visa','mastercard','american-express','post-finance-pay','apple-pay','google-pay','samsung-pay','klarna']);
const walletMethods=new Set(['apple-pay','google-pay','samsung-pay']);
function verifiedMethod(transaction:any):VerifiedPayrexxPaymentMethod|undefined {
  // Payrexx's authenticated transaction response is authoritative. Never infer a
  // brand from the selected logo, the browser return URL or a webhook claim.
  const wallet=transaction.payment?.wallet,brand=transaction.payment?.brand;
  if(typeof wallet==='string'&&walletMethods.has(wallet))return wallet as VerifiedPayrexxPaymentMethod;
  if(wallet!==undefined&&wallet!==null)return undefined;
  return typeof brand==='string'&&paymentMethods.has(brand as VerifiedPayrexxPaymentMethod)?brand as VerifiedPayrexxPaymentMethod:undefined;
}
function invoicePresentation(config:PayrexxConfig,booking:any,language:string,invoice:PayrexxInvoiceContext) {
  if(!/^(?:TEST-)?R-\d{4}-\d{4,12}$/.test(invoice.invoiceNumber)||!Number.isSafeInteger(invoice.invoiceVersion)||invoice.invoiceVersion<1
    ||invoice.invoiceNumber.startsWith('TEST-')!==(config.mode==='test')||booking.mode!==undefined&&booking.mode!==config.mode
    ||booking.checkout?.reference!==invoice.invoiceNumber||typeof invoice.serviceLabel!=='string'||!invoice.serviceLabel.trim()||invoice.serviceLabel.length>160
    ||/[\r\n\u0000-\u001f]/.test(invoice.serviceLabel)||!/^\d{2}\.\d{2}\.\d{4}$/.test(invoice.serviceDate))throw new BookingError('INVALID_INVOICE_CONTEXT',409);
  let back:URL;
  try{back=new URL(invoice.returnPath,config.origin);}catch{throw new BookingError('INVALID_INVOICE_RETURN',409);}
  // No external redirects, URL credentials, arbitrary pages, query parameters or
  // fragments in the server-created invoice capability path.
  if(back.origin!==new URL(config.origin).origin||back.username||back.password||back.search||back.hash
    ||!new RegExp(`^/${language}/zahlung/[A-Za-z0-9._~-]{16,4096}$`).test(back.pathname))throw new BookingError('INVALID_INVOICE_RETURN',409);
  const returns=Object.fromEntries(['success','failed','cancelled'].map(state=>{const url=new URL(back);url.searchParams.set('payment',state);return[state,url.href];}));
  const customer=invoice.customer||{},fields:Record<string,{value:string}>={};
  for(const key of ['forename','surname'] as const){const value=customer[key];if(value===undefined)continue;if(typeof value!=='string'||!value.trim()||value.length>120||/[\r\n\u0000-\u001f]/.test(value))throw new BookingError('INVALID_INVOICE_CONTEXT',409);fields[key]={value:value.trim()};}
  if(customer.email!==undefined){if(typeof customer.email!=='string'||customer.email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email))throw new BookingError('INVALID_INVOICE_CONTEXT',409);fields.email={value:customer.email};}
  return {referenceId:invoice.invoiceNumber,sku:`${invoice.invoiceNumber}:v${invoice.invoiceVersion}`,
    purpose:`Rechnung ${invoice.invoiceNumber} · ${invoice.serviceLabel.trim()} · ${invoice.serviceDate}`,
    successRedirectUrl:returns.success,failedRedirectUrl:returns.failed,cancelRedirectUrl:returns.cancelled,...(Object.keys(fields).length?{fields}:{})};
}
/** The reference/amount/mode below come from the persisted booking, never the browser. */
export function createPayrexxAdapter(config:PayrexxConfig, fetcher:typeof fetch=fetch) {
  if(!/^[a-z0-9-]{1,80}$/i.test(config.instance))throw new BookingError('PAYMENT_NOT_CONFIGURED',503);
  // TEST/LIVE is a provider setting, not a Gateway request flag. Never create
  // a supposed test payment in Kraken's known LIVE merchant account.
  if(config.mode==='test'&&config.instance.toLowerCase()===PAYREXX_COMMERCIAL_POLICY.liveInstance)throw new BookingError('PAYMENT_MODE_CHANGED',503);
  async function request(method:string, path:string, body?:unknown) {
    let response:Response;
    try {response=await fetcher(`https://api.payrexx.com/v1.19/${path}?instance=${encodeURIComponent(config.instance)}`,{method,headers:{'X-API-KEY':config.secret,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(12000)});}
    catch { throw new BookingError('PAYMENT_OUTCOME_UNKNOWN',503); }
    const result=await response.json().catch(()=>null);
    if(!response.ok || result?.status!=='success' || !Array.isArray(result.data) || !result.data[0]) throw new BookingError('PAYMENT_PROVIDER_UNAVAILABLE',503);
    return result.data[0];
  }
  async function originalTransaction(booking:any) {
    const id=Number(booking.payment.transactionId);
    if(!Number.isSafeInteger(id)||id<=0)throw new BookingError('PAYMENT_MISMATCH',409);
    const row=await request('GET',`Transaction/${id}/`),invoice=row.invoice||{};
    const currency=typeof invoice.currency==='string'?invoice.currency:invoice.currency?.code??invoice.currencyAlpha3;
    if(invoice.currencyAlpha3!==undefined&&invoice.currencyAlpha3!=='CHF')throw new BookingError('PAYMENT_MISMATCH',409);
    const original=invoice.originalAmount;
    const reference=row.referenceId||invoice.referenceId;
    const instance=row.instance?.name||row.instance?.subdomain||row.instanceName;
    if(row.id!==id||reference!==booking.checkout?.reference||currency!=='CHF'||row.mode!==(config.mode==='live'?'LIVE':'TEST')
      ||!Number.isSafeInteger(original)||original!==(booking.payment.initialChargeCents??booking.payment.amountDueNowCents)||(instance&&instance!==config.instance))throw new BookingError('PAYMENT_MISMATCH',409);
    const refunded=invoice.refundedAmount??0;
    if(!Number.isSafeInteger(refunded)||refunded<0||refunded>original)throw new BookingError('PAYMENT_MISMATCH',409);
    return {row,original,refunded};
  }
  async function verifyGateway(booking:any,inspect=false) {
      if(!Number.isSafeInteger(booking.checkout?.gatewayId))throw new BookingError('PAYMENT_NOT_STARTED',409);
      const gateway=await request('GET',`Gateway/${booking.checkout.gatewayId}/`);
      if(gateway.id!==booking.checkout.gatewayId||gateway.referenceId!==undefined&&gateway.referenceId!==booking.checkout.reference)throw new BookingError('PAYMENT_MISMATCH',409);
      if(inspect&&!Array.isArray(gateway.invoices))throw new BookingError('PAYMENT_PROVIDER_UNAVAILABLE',503);
      const invoices=Array.isArray(gateway.invoices)?gateway.invoices:[];
      const transactions=invoices.flatMap((invoice:any)=>(Array.isArray(invoice.transactions)?invoice.transactions:[]).map((transaction:any)=>({transaction,invoice})));
      const matches=transactions.filter(({transaction,invoice}:any)=>(transaction.referenceId || invoice.referenceId || gateway.referenceId)===booking.checkout.reference);
      if(!matches.length)return {status:'pending',transactionId:null,...(inspect?{attemptState:transactions.length||gateway.status!=='waiting'||invoices.some((invoice:any)=>!Array.isArray(invoice.transactions))?'active':'none'}:{})};
      // More than one successful transaction is a reconciliation case, never a second receipt.
      const paid=matches.filter(({transaction}:any)=>transaction.status==='confirmed');
      if(paid.length>1)throw new BookingError('PAYMENT_RECONCILIATION_REQUIRED',409);
      const terminal=matches.findLast(({transaction}:any)=>['refunded','partially-refunded','refund_pending','chargeback','disputed'].includes(transaction.status));
      const row=terminal || paid[0] || matches[matches.length-1], transaction=row.transaction;
      // A settled result must identify a real provider transaction. Stringifying
      // a missing or malformed ID must never turn it into a paid booking.
      if(!Number.isSafeInteger(transaction.id) || transaction.id<=0)throw new BookingError('PAYMENT_MISMATCH',409);
      const currency=typeof row.invoice.currency==='string'?row.invoice.currency:row.invoice.currency?.code??(usesFullPrepayment(booking)?row.invoice.currencyAlpha3:undefined);
      if(usesFullPrepayment(booking)&&row.invoice.currencyAlpha3!==undefined&&row.invoice.currencyAlpha3!=='CHF')throw new BookingError('PAYMENT_MISMATCH',409);
      if(usesFullPrepayment(booking)&&terminal&&transaction.originalTransactionId!==undefined&&booking.payment.transactionId&&String(transaction.originalTransactionId)!==booking.payment.transactionId)throw new BookingError('PAYMENT_MISMATCH',409);
      const expectedMode=config.mode==='live'?'LIVE':'TEST';
      const instance=transaction.instance?.name || transaction.instance?.subdomain;
      // Refund amounts can differ from the original charge. Such a change is retained
      // for manual reconciliation instead of leaving an old paid receipt active.
      const originalAmount=usesFullPrepayment(booking)&&terminal?row.invoice.originalAmount:transaction.amount;
      if(!Number.isSafeInteger(originalAmount) || originalAmount!==booking.payment.amountDueNowCents || currency!=='CHF' || transaction.mode!==expectedMode || (instance && instance!==config.instance))throw new BookingError('PAYMENT_MISMATCH',409);
      if(usesFullPrepayment(booking)&&row.invoice.refundedAmount!==undefined&&(!Number.isSafeInteger(row.invoice.refundedAmount)||row.invoice.refundedAmount<0||row.invoice.refundedAmount>booking.payment.amountDueNowCents))throw new BookingError('PAYMENT_MISMATCH',409);
      const status=transaction.status==='confirmed'?(config.mode==='live'?'paid':'test_paid'):({waiting:'pending',cancelled:'cancelled',declined:'failed',error:'failed',expired:'expired',refunded:'refunded','partially-refunded':'partially_refunded',chargeback:'chargeback',disputed:'disputed',refund_pending:'reconciliation_required'} as Record<string,string>)[transaction.status] || 'pending';
      const paymentMethod=verifiedMethod(transaction);
      const attemptState=['paid','test_paid','refunded','partially_refunded','chargeback','disputed'].includes(status)?'settled'
        :matches.length===transactions.length&&!invoices.some((invoice:any)=>!Array.isArray(invoice.transactions))&&!['confirmed','authorized','reserved'].includes(gateway.status)
          &&matches.every(({transaction}:any)=>['cancelled','declined','error','expired'].includes(transaction.status))?'terminal':'active';
      return {status,...(inspect?{attemptState}:{}),transactionId:usesFullPrepayment(booking)&&terminal&&booking.payment.transactionId?booking.payment.transactionId:String(transaction.id),...(paymentMethod?{paymentMethod}:{}),...(usesFullPrepayment(booking)&&Number.isSafeInteger(row.invoice.refundedAmount)?{refundedCents:row.invoice.refundedAmount}:{})};
  }
  return {
    async create(booking:any, token:string, minutes:number, checkoutLanguage:unknown=booking.language, invoice?:PayrexxInvoiceContext) {
      let presentationLanguage:string;
      try{presentationLanguage=normalizeEmailLanguage(checkoutLanguage);}catch{throw new BookingError('INVALID_LANGUAGE');}
      const back=`${config.origin}/quote?booking=${booking.bookingId}&lang=${presentationLanguage}#access=${token}`;
      const purpose=usesFullPrepayment(booking)?paymentPurposes[presentationLanguage][booking.payment.paymentKind==='extra'?'extra':'full']:'15%';
      const invoiceFields=invoice?invoicePresentation(config,booking,presentationLanguage,invoice):{};
      const gateway=await request('POST','Gateway/',{amount:booking.payment.amountDueNowCents,currency:'CHF',vatRate:0,referenceId:booking.checkout.reference,purpose:`Kraken PFM · ${booking.reference} · ${purpose}`,language:presentationLanguage,validity:minutes,successRedirectUrl:back,failedRedirectUrl:back,cancelRedirectUrl:back,...invoiceFields,...getPayrexxGatewayFilters()});
      let url:URL;
      try{url=new URL(gateway.link);}catch{throw new BookingError('INVALID_CHECKOUT_URL',503);}
      // Never send a customer to a URL supplied by a browser or unexpected provider host.
      if(url.protocol!=='https:' || url.username || url.password || ![`https://${config.instance}.payrexx.com`,`https://${config.instance}.payrexx.ch`].includes(url.origin))throw new BookingError('INVALID_CHECKOUT_URL',503);
      if(!Number.isSafeInteger(gateway.id)||gateway.id<=0)throw new BookingError('PAYMENT_OUTCOME_UNKNOWN',503);
      return {id:gateway.id,link:url.href};
    },
    verify: (booking:any)=>verifyGateway(booking),
    inspectAttempt: (booking:any)=>verifyGateway(booking,true),
    /** Payrexx documents POST Transaction/{id}/refund with an explicit cent amount. Never retry an unknown POST. */
    async refund(booking:any,amountCents:number) {
      const {row,original,refunded}=await originalTransaction(booking);
      // A staff/provider refund outside this workflow must be reconciled before another POST.
      if(refunded!==(booking.payment.refundedCents||0))throw new BookingError('REFUND_RECONCILIATION_REQUIRED',409);
      if(!Number.isSafeInteger(amountCents)||amountCents<=0||amountCents>original-refunded||!['confirmed','partially-refunded'].includes(row.status)
        ||(amountCents<original?row.partiallyRefundable!==true:row.refundable!==true))throw new BookingError('REFUND_NOT_AVAILABLE',409);
      return request('POST',`Transaction/${row.id}/refund`,{amount:amountCents});
    },
    async verifyRefund(booking:any,targetRefundedCents:number) {
      const {row,refunded,original}=await originalTransaction(booking);
      if(!Number.isSafeInteger(targetRefundedCents)||targetRefundedCents<=0||targetRefundedCents>original)throw new BookingError('PAYMENT_MISMATCH',409);
      // API1.18+: the original keeps its confirmed status; the invoice's cumulative refund is authoritative.
      return {verified:['confirmed','refunded','partially-refunded'].includes(row.status)&&refunded>=targetRefundedCents,refundedCents:refunded,id:String(row.id)};
    },
  };
}
