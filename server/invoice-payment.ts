import {createHash} from 'node:crypto';
import type {Request,RequestHandler} from 'express';
import {isStaffIdentity} from '../src/auth/access.ts';
import {accountUnavailable} from './dashboard-account.ts';
import {InvoicePaymentAccessError,type InvoicePaymentBinding,type InvoicePaymentIdentity} from './invoice-payment-access.ts';
import type {DashboardActor} from './dashboard-service.ts';
import {getPublicPayrexxPaymentPolicy} from './payrexx-commercial-policy.ts';
import {FULL_PREPAYMENT_TERMS_VERSION} from '../src/booking/fullPrepayment.ts';
import {CURRENT_APPOINTMENT_POLICY} from '../src/booking/appointmentPolicy.ts';
import {fitsHandover} from '../src/booking/handover.ts';
import {checkedPaymentSummary,type InvoicePaymentSummary} from '../src/invoicing/payment-page-summary.ts';
import {matchesInvoicePaymentInstructions} from './invoice-payment-instructions.ts';

const base='/api/booking/invoice-payment';
const locales=['de','en','es','pt','it','fr'];
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
const fail=(code='INVOICE_PAYMENT_ACCESS_UNAVAILABLE',status=404):never=>{throw new InvoicePaymentAccessError(code,status);};
const only=(value:any,allowed:string[])=>{if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!allowed.includes(key)))fail('INVALID_REQUEST',400);};
const language=(value:unknown)=>{if(typeof value!=='string'||!locales.includes(value))return fail('INVALID_LANGUAGE',400);return value;};
const opaque=/^(?:[a-f0-9]{2}){40,2048}$/;
const settled=(invoice:any)=>!invoice.paymentReviewCode&&['paid','partially_refunded','refunded'].includes(invoice.status)&&invoice.receiptReady===true
  &&Boolean(invoice.paymentProof?.amountCents===invoice.totalCents&&invoice.paymentProof.transactionId||invoice.payment?.amountCents===invoice.totalCents&&invoice.payment.id);
interface Context {source:any;record:any;binding:InvoicePaymentBinding;}
interface Viewer {identity:InvoicePaymentIdentity|null;actor:DashboardActor|null;cookieHeader:string;}
const iso=(value:unknown):value is string=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(value)&&Number.isFinite(Date.parse(value));
export function invoicePaymentSummary(record:any,invoice:any,now:number):InvoicePaymentSummary|undefined{
  const summary:InvoicePaymentSummary={version:1};
  if(record.includedScope){
    try{summary.includedScope=checkedPaymentSummary({version:1,includedScope:record.includedScope})?.includedScope;}catch{/* No invented or malformed inclusion list. */}
  }
  if(record.selection?.service==='regular'&&record.dashboard?.recurringFirstVisit===true&&!(record.billingPeriod?.visits>1)&&!(record.payment?.billingPeriod?.visits>1))summary.firstVisit=true;
  if(record.termsVersion===FULL_PREPAYMENT_TERMS_VERSION){
    summary.currentTerms=true;
    if(iso(invoice.serviceDate)){
      const limit=Date.parse(invoice.serviceDate)-CURRENT_APPOINTMENT_POLICY.freeCancellationHours*3_600_000;
      summary.cancellation={freeUntil:new Date(limit).toISOString(),freeWindowEnded:now>limit};
    }
    const handover=record.handover;
    if(record.selection?.service==='endOfTenancy'&&iso(handover?.at)&&iso(handover?.endsAt)&&iso(invoice.serviceDate)
      &&fitsHandover(invoice.serviceDate,handover.endsAt,handover.at))summary.handover={at:handover.at,cleaningEndsAt:handover.endsAt,withinGuaranteeWindow:true};
  }
  return Object.keys(summary).length>1?summary:undefined;
}
function instructionsMatch(context:Context){
  const {invoiceId,agreementHash,version,mode}=context.binding;
  return matchesInvoicePaymentInstructions(context.record.invoicePaymentInstructions,{
    invoiceId,agreementHash,documentVersion:version,mode,totalCents:context.source.invoice.totalCents,
  });
}
function paymentState(context:Context,now:number){
  const invoice=context.source.invoice,payment=context.record.payment||{};
  const record=context.record;
  const expired=record.termsVersion===FULL_PREPAYMENT_TERMS_VERSION&&record.status==='expired'&&record.expirationReason==='payment_deadline'
    &&iso(record.expiredAt)&&Date.parse(record.expiredAt)<=now&&iso(payment.paymentDueAt)&&Date.parse(payment.paymentDueAt)<=Date.parse(record.expiredAt)
    &&iso(invoice.dueAt)&&Date.parse(invoice.dueAt)===Date.parse(payment.paymentDueAt)&&payment.status==='expired'
    &&payment.amountPaidCents===0&&payment.refundedCents===0&&record.capacityRelease?.state==='released'&&record.scheduling?.status==='needs_reschedule'
    &&!invoice.payment&&!invoice.paymentProof&&!record.checkout&&!record.checkoutHistory?.length&&!payment.transactionId&&!record.invoicePaymentInstructions;
  return settled(invoice)?'paid':expired?'expired':record.status==='expired'?'checking':invoice.paymentReviewCode||['creating','unknown','review_required'].includes(context.record.checkout?.status)
    ||['reconciliation_required','disputed','chargeback'].includes(payment.status)||payment.status==='pending'&&payment.transactionId?'checking'
    :['awaiting_payment','not_started','failed','cancelled','expired'].includes(payment.status)&&instructionsMatch(context)?'instructions_issued'
    :['failed','cancelled','expired'].includes(payment.status)?'failed':['awaiting_payment','not_started'].includes(payment.status)?'awaiting_payment':'checking';
}

/** Locators never authorize data. Only this service may turn a current private
 * invoice source into a public DTO after independent recipient verification. */
export function createInvoicePaymentService({access,invoices,documents,bookingService,store,origin,mode,paymentReady,allowedCheckoutOrigins=[],clock=Date.now}:{
  access:any;invoices:any;documents:any;bookingService:any;store:any;origin:string;mode:'test'|'live';paymentReady:boolean;allowedCheckoutOrigins?:string[];clock?:()=>number;
}){
  const policy=getPublicPayrexxPaymentPolicy();
  const capabilities={invoicePaymentPage:true,paymentReady,onlineCheckoutOffered:paymentReady&&policy.onlineCheckoutOffered,
    paymentBrands:paymentReady?policy.brands:[],allowedCheckoutOrigins};
  async function current(id:string):Promise<Context>{
    if(typeof invoices.getInternalPaymentAccessSource!=='function')return fail('INVOICE_PAYMENT_PAGE_UNAVAILABLE',503);
    const {source,record}=await invoices.getInternalPaymentAccessSource(id),invoice=source.invoice;
    if(!invoice||invoice.id!==id||invoice.test!==(mode==='test')||invoice.replacementInvoiceId||!record||record.bookingId!==invoice.bookingId||record.mode!==mode||record.tokenRevoked)return fail();
    return{source,record,binding:{invoiceId:id,agreementHash:source.agreementHash,version:source.documentVersion,mode,ownerUid:record.ownerUid??null,email:record.customer?.email,status:invoice.status}};
  }
  async function locate(locator:string){
    if(!opaque.test(locator))return fail();
    const claims=access.inspectLocator(locator);if(claims.mode!==mode)return fail();
    const context=await current(claims.invoiceId);
    if(claims.agreementHash!==context.binding.agreementHash||claims.version!==context.binding.version||claims.ownerUid!==(context.binding.ownerUid??null))return fail();
    return context;
  }
  function authorize(locator:string,context:Context,viewer:Viewer){
    const receipt=settled(context.source.invoice);
    if(['paid','partially_refunded','refunded'].includes(context.source.invoice.status)&&!receipt)return fail();
    return access.authorize({locator,binding:context.binding,identity:viewer.identity,cookieHeader:viewer.cookieHeader,purpose:receipt?'receipt':'payment'});
  }
  async function read(locator:string,viewer:Viewer){
    const context=await locate(locator);
    try{authorize(locator,context,viewer);}catch(cause){
      if(!(cause instanceof InvoicePaymentAccessError)||viewer.identity)return fail();
      // No invoice, number, amount, email, bank data or source metadata is returned.
      // The account hint is useful only to someone who already possesses the locator.
      if(!['open','overdue'].includes(context.binding.status))return fail();
      return{state:'verify_email',requiresAccount:context.binding.ownerUid!==null,capabilities};
    }
    const invoice=context.source.invoice,state=paymentState(context,clock());
    if(state==='expired')return{state,capabilities};
    let paymentDetails:any;
    if(['ready','awaiting_payment','instructions_issued','failed'].includes(state)&&['open','overdue'].includes(invoice.status)){
      try{
        const bank=await invoices.getInternalPaymentDetails(invoice.id);
        // Keep the same authorized canonical binding across secondary reads.
        const latest=await current(invoice.id);authorize(locator,latest,viewer);
        if(latest.source.agreementHash!==context.source.agreementHash||latest.source.invoice.bookingRevision!==invoice.bookingRevision||latest.source.invoice.status!==invoice.status)return fail('INVOICE_CHANGED',409);
        let qr={};
        try{qr=await documents.paymentDetails(latest.source,latest.source.communicationLocale);}catch{/* The actual bank instructions remain useful without a representable QR. */}
        paymentDetails={...bank,...qr};
      }catch(cause){if(cause instanceof InvoicePaymentAccessError)throw cause;/* Missing frozen bank data never fabricates it or hides online payment. */}
    }
    const summary=invoicePaymentSummary(context.record,invoice,clock());
    return{state,invoice,...(paymentDetails?{paymentDetails}:{}),...(summary?{summary}:{}),capabilities};
  }
  return{
    capabilities,
    /** Internal runner only; not mounted as an HTTP route. */
    async checkingAlertSource(invoiceId:string){
      const context=await current(invoiceId);
      return {record:context.record,invoice:context.source.invoice,agreementHash:context.binding.agreementHash,documentVersion:context.binding.version,state:paymentState(context,clock())};
    },
    /** Authenticated decryption is CPU-only; reject random locators before any
     * private Firestore/rate-counter operation. Never return these claims. */
    validateLocator(locator:string){if(!opaque.test(locator)||access.inspectLocator(locator).mode!==mode)return fail();},
    read,
    async link(input:any,viewer:Viewer,bookingAccess?:string){
      only(input,['invoiceId','bookingId','language']);const locale=language(input.language);
      if(Boolean(input.invoiceId)===Boolean(input.bookingId))return fail('INVALID_REQUEST',400);
      let source:any;
      if(viewer.actor){
        if(input.invoiceId){source=await invoices.getDocumentSource(viewer.actor,input.invoiceId);}
        else{
          if(typeof input.bookingId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(input.bookingId))return fail('INVALID_REQUEST',400);
          const candidate=await invoices.lookupInternalForBooking(input.bookingId);if(!candidate)return fail();
          const context=viewer.actor.verified&&bookingAccess?await current(candidate.invoice.id):null;
          if(context?.record.autoConfirmation&&!context.binding.ownerUid&&
            context.binding.email===viewer.actor.email.trim().toLowerCase()){
            await bookingService.authenticated(input.bookingId,bookingAccess);
            source=context.source;
          }else{
            source=await invoices.getDocumentSource(viewer.actor,candidate.invoice.id);
          }
        }
      }else{
        if(input.invoiceId||typeof input.bookingId!=='string'||typeof bookingAccess!=='string')return fail();
        await bookingService.authenticated(input.bookingId,bookingAccess);
        source=await invoices.lookupInternalForBooking(input.bookingId);if(!source)return fail();
      }
      const context=await current(source.invoice.id);
      // Minting a URL grants no financial access, including for an administrator.
      const locator=access.issueLocator(context.binding);
      return{path:`/${locale}/zahlung/${locator}`};
    },
    async requestCode(locator:string,viewer:Viewer,rateKey:string,input:any){
      only(input,['language']);language(input.language);
      if(viewer.identity)return fail('ACCOUNT_SESSION_REQUIRED',401);
      const context=await locate(locator);
      return access.beginGuestVerification({locator,binding:context.binding,rateKey});
    },
    async verifyCode(locator:string,viewer:Viewer,rateKey:string,input:any){
      only(input,['challengeId','code']);if(viewer.identity)return fail('ACCOUNT_SESSION_REQUIRED',401);
      const context=await locate(locator);
      return access.verifyGuestCode({locator,binding:context.binding,challengeId:input.challengeId,code:input.code,rateKey});
    },
    async checkout(locator:string,viewer:Viewer,input:any){
      only(input,['language','expectedRevision']);const locale=language(input.language),context=await locate(locator);
      const grant=authorize(locator,context,viewer);
      if(grant.purpose!=='payment'||!paymentReady||context.source.invoice.paymentReviewCode||paymentState(context,clock())==='expired'||context.record.status==='expired')return fail('CHECKOUT_NOT_AVAILABLE',409);
      if(!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision!==context.source.invoice.bookingRevision)return fail('REVISION_CONFLICT',409);
      const result=await bookingService.checkoutInvoice(context.record.bookingId,{invoiceId:context.binding.invoiceId,agreementHash:context.binding.agreementHash,
        documentVersion:context.binding.version,ownerUid:context.binding.ownerUid??null,recipientEmail:context.binding.email,returnPath:`/${locale}/zahlung/${locator}`,language:locale});
      const latest=await current(context.binding.invoiceId),latestGrant=authorize(locator,latest,viewer);
      if(latestGrant.purpose!=='payment')return fail('PAYMENT_ALREADY_SETTLED',409);
      let url:URL;try{url=new URL(result.link);}catch{return fail('INVALID_CHECKOUT_URL',503);}
      if(url.protocol!=='https:'||url.username||url.password||!allowedCheckoutOrigins.includes(url.origin))return fail('INVALID_CHECKOUT_URL',503);
      return{url:url.href,isTest:mode==='test'};
    },
    async reconcile(locator:string,viewer:Viewer,input:any){
      only(input,['providerReturn']);if(input.providerReturn!==undefined&&input.providerReturn!==true)return fail('INVALID_REQUEST',400);
      const context=await locate(locator),grant=authorize(locator,context,viewer);
      if(grant.purpose==='payment'&&context.record.checkout?.gatewayId)await bookingService.reconcileInvoice(context.binding.invoiceId);
      const result=await read(locator,viewer);
      if(input.providerReturn===true&&result.state==='checking'){
        if(typeof store.mutate!=='function')return fail('INVOICE_CHECKING_TRACKING_UNAVAILABLE',503);
        const latest=await locate(locator);authorize(locator,latest,viewer);
        if(paymentState(latest,clock())!=='checking')return read(locator,viewer);
        await store.mutate(latest.record.bookingId,(record:any)=>{
          if(record.mode!==mode||record.tokenRevoked||record.revision!==latest.record.revision||record.ownerUid!==latest.record.ownerUid
            ||record.customer?.email!==latest.record.customer?.email||record.payment?.status!==latest.record.payment?.status
            ||record.checkout?.status!==latest.record.checkout?.status||record.checkout?.gatewayId!==latest.record.checkout?.gatewayId)return fail('INVOICE_CHANGED',409);
          const prior=record.invoicePaymentChecking,same=prior?.invoiceId===latest.binding.invoiceId&&prior.agreementHash===latest.binding.agreementHash
            &&prior.documentVersion===latest.binding.version&&iso(prior.firstReturnedAt)&&Date.parse(prior.firstReturnedAt)<=clock();
          const now=new Date(clock()).toISOString();
          const firstReturnedAt=same?prior.firstReturnedAt:now,ownerAlert=same?prior.ownerAlert:undefined;
          const alertDueAt=!ownerAlert&&iso(latest.source.invoice.serviceDate)
            ?Math.max(Date.parse(firstReturnedAt)+900001,Date.parse(latest.source.invoice.serviceDate)-43200000+1):null;
          return {...record,invoicePaymentChecking:{invoiceId:latest.binding.invoiceId,agreementHash:latest.binding.agreementHash,
            documentVersion:latest.binding.version,mode,firstReturnedAt,lastCheckedAt:now,...(ownerAlert?{ownerAlert}:{})},
            ...(mode==='live'?{invoicePaymentCheckingAlertDueAt:alertDueAt}:{})};
        });
      }
      return result;
    },
    async instructions(locator:string,viewer:Viewer,input:any){
      only(input,['kind','expectedRevision']);
      if(!['qr','bank'].includes(input.kind))return fail('INVALID_REQUEST',400);
      const context=await locate(locator),grant=authorize(locator,context,viewer),invoice=context.source.invoice;
      if(grant.purpose!=='payment'||!['open','overdue'].includes(invoice.status)||!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision!==invoice.bookingRevision)return fail('REVISION_CONFLICT',409);
      const available=await read(locator,viewer);
      const details='paymentDetails' in available?available.paymentDetails:null;
      if(!['ready','awaiting_payment','instructions_issued','failed'].includes(available.state)||!details
        ||input.kind==='qr'&&(!details.qrSvg||details.qrAmountCents!==(invoice.test?0:invoice.totalCents)))return fail('INVOICE_INSTRUCTIONS_UNAVAILABLE',409);
      if(typeof store.mutate!=='function')return fail('INVOICE_INSTRUCTIONS_UNAVAILABLE',503);
      await store.mutate(context.record.bookingId,(record:any)=>{
        if(record.mode!==mode||record.tokenRevoked||record.revision!==context.record.revision||record.ownerUid!==context.record.ownerUid
          ||record.customer?.email!==context.record.customer?.email||record.payment?.status!==context.record.payment?.status
          ||record.checkout?.gatewayId!==context.record.checkout?.gatewayId||record.checkout?.status!==context.record.checkout?.status)return fail('INVOICE_CHANGED',409);
        const marker={invoiceId:context.binding.invoiceId,agreementHash:context.binding.agreementHash,documentVersion:context.binding.version,
          mode,totalCents:invoice.totalCents,kind:input.kind,issuedAt:new Date(clock()).toISOString()};
        return instructionsMatch({...context,record})?record:{...record,invoicePaymentInstructions:marker};
      });
      return read(locator,viewer);
    },
    async document(locator:string,viewer:Viewer,kind:'invoice'|'receipt'){
      const context=await locate(locator),grant=authorize(locator,context,viewer);
      if(kind==='receipt'&&(grant.purpose!=='receipt'||!settled(context.source.invoice)))return fail('PAYMENT_RECEIPT_NOT_AVAILABLE',409);
      const locale=context.source.communicationLocale;
      if(!locales.includes(locale))return fail('INVOICE_COMMUNICATION_LANGUAGE_REQUIRED',503);
      const result=await(documents.getForCommunication?documents.getForCommunication(context.source,kind,locale):documents.getOrCreate(context.source,kind,locale));
      // Reauthorization prevents returning a document after a concurrent transfer,
      // revocation, agreement replacement or payment-state change.
      const latest=await current(context.binding.invoiceId);authorize(locator,latest,viewer);
      if(latest.binding.agreementHash!==context.binding.agreementHash||latest.binding.version!==context.binding.version)return fail('INVOICE_CHANGED',409);
      if(kind==='receipt'&&!settled(latest.source.invoice))return fail('PAYMENT_RECEIPT_NOT_AVAILABLE',409);
      if(!/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}\.pdf$/.test(result.filename)||!Buffer.isBuffer(result.bytes)||result.bytes.length<5||result.bytes.subarray(0,5).toString()!=='%PDF-')return fail('INVALID_DOCUMENT',503);
      return result;
    },
  };
}

/** Exact-Origin + capture cookie on writes; optional authentication never silently
 * falls back to an anonymous mailbox proof when a supplied token is invalid. */
export function createInvoicePaymentHandler({getRuntime,getAuth,validCapture,clock=Date.now}:{getRuntime:()=>Promise<any>;getAuth:()=>Promise<any>;validCapture:(req:Request,runtime:any)=>boolean;clock?:()=>number}):RequestHandler{
  return async(req,res,next)=>{
    if(!req.path.startsWith(base+'/'))return next();
    res.set({'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Vary':'Authorization, Cookie'});
    try{
      const runtime=await getRuntime();if(!runtime.invoicePayment||!runtime.store)return fail('INVOICE_PAYMENT_PAGE_UNAVAILABLE',503);
      const route=new RegExp('^'+base+'/([a-f0-9]{80,4096})(?:/(request-code|verify-code|checkout|reconcile|instructions|pdf|receipt))?$').exec(req.path);
      if(req.path!==base+'/link'){
        if(!route)return fail();
        // Includes requests carrying a valid Firebase session: malformed URL
        // capabilities must not trigger Auth/deletion-directory reads either.
        runtime.invoicePayment.validateLocator(route[1]);
      }
      let identity:InvoicePaymentIdentity|null=null,actor:DashboardActor|null=null;
      const authorization=req.get('Authorization');
      if(authorization!==undefined){
        const token=/^Bearer ([A-Za-z0-9_.-]{20,8192})$/.exec(authorization)?.[1];if(!token)return fail('SESSION_REQUIRED',401);
        const auth=await getAuth();let claims:any,person:any;
        try{claims=await auth.verifyIdToken(token,true);if(!claims?.uid||typeof claims.email!=='string'||claims.email_verified!==true)return fail('SESSION_REQUIRED',401);person=await auth.getUser(claims.uid);}catch{return fail('SESSION_REQUIRED',401);}
        if(!person||person.uid!==claims.uid||person.disabled||person.emailVerified!==true||typeof person.email!=='string'||person.email.trim().toLowerCase()!==claims.email.trim().toLowerCase())return fail('SESSION_REQUIRED',401);
        if(runtime.accountDeletionState&&accountUnavailable(await runtime.accountDeletionState.get(claims.uid)))return fail('ACCOUNT_UNAVAILABLE',401);
        identity={uid:claims.uid,email:person.email.trim().toLowerCase(),verified:true};
        actor={...identity,name:typeof claims.name==='string'?claims.name.slice(0,120):'',admin:isStaffIdentity({email:identity.email,emailVerified:true,admin:claims.admin}),locale:'de'};
      }
      const viewer:Viewer={identity,actor,cookieHeader:req.get('Cookie')||''},remote=hash(req.socket.remoteAddress||'unknown');
      if(req.method!=='GET'){
        if(req.method!=='POST')return fail('METHOD_NOT_ALLOWED',405);
        if(req.get('Origin')!==runtime.origin||!validCapture(req,runtime))return fail('CSRF_REQUIRED',403);
        if(!req.is('application/json'))return fail('JSON_REQUIRED',415);
        if(Buffer.byteLength(JSON.stringify(req.body||{}))>8192)return fail('BODY_TOO_LARGE',413);
      }
      if(req.path===base+'/link'&&req.method==='POST'){
        if(!await runtime.store.consumeRate(`invoice-payment-link:${identity?.uid||remote}`,clock(),3600000,60))return fail('TOO_MANY_REQUESTS',429);
        return res.json({data:await runtime.invoicePayment.link(req.body,viewer,req.get('X-Kraken-Booking-Access'))});
      }
      if(!route)return fail();const locator=route[1],action=route[2];
      if(!await runtime.store.consumeRate(`invoice-payment-source:${identity?.uid||remote}`,clock(),3600000,240))return fail('TOO_MANY_REQUESTS',429);
      if(!await runtime.store.consumeRate(`invoice-payment-read:${hash(locator)}:${identity?.uid||remote}`,clock(),3600000,120))return fail('TOO_MANY_REQUESTS',429);
      if(req.method==='GET'&&!action)return res.json({data:await runtime.invoicePayment.read(locator,viewer)});
      if(req.method==='GET'&&['pdf','receipt'].includes(action)){
        only(req.query||{},['lang']);
        const document=await runtime.invoicePayment.document(locator,viewer,action==='receipt'?'receipt':'invoice');
        return res.type('application/pdf').set('Content-Disposition',`attachment; filename="${document.filename}"`).send(document.bytes);
      }
      if(req.method==='POST'&&action==='request-code')return res.status(202).json({data:await runtime.invoicePayment.requestCode(locator,viewer,remote,req.body)});
      if(req.method==='POST'&&action==='verify-code'){
        const proof=await runtime.invoicePayment.verifyCode(locator,viewer,remote,req.body);res.append('Set-Cookie',proof.cookie);
        return res.json({data:{verified:true,expiresAt:proof.expiresAt}});
      }
      if(req.method==='POST'&&action==='checkout'){
        const key=req.get('Idempotency-Key');if(!key||!/^[A-Za-z0-9._:-]{8,160}$/.test(key))return fail('INVALID_IDEMPOTENCY_KEY',400);
        return res.json({data:await runtime.invoicePayment.checkout(locator,viewer,req.body)});
      }
      if(req.method==='POST'&&action==='reconcile')return res.json({data:await runtime.invoicePayment.reconcile(locator,viewer,req.body)});
      if(req.method==='POST'&&action==='instructions'){
        const key=req.get('Idempotency-Key');if(!key||!/^[A-Za-z0-9._:-]{8,160}$/.test(key))return fail('INVALID_IDEMPOTENCY_KEY',400);
        return res.json({data:await runtime.invoicePayment.instructions(locator,viewer,req.body)});
      }
      return fail('METHOD_NOT_ALLOWED',405);
    }catch(cause:any){
      const allowed=cause instanceof InvoicePaymentAccessError||cause?.code==='LEGACY_CHECKOUT_REVIEW_REQUIRED'||/^(?:INVOICE_|CHECKOUT_|PAYMENT_|REVISION_|BOOKING_|EMAIL_|SESSION_|TERMS_)/.test(cause?.code||'');
      const status=allowed&&Number.isInteger(cause.status)&&cause.status>=400&&cause.status<=599?cause.status:503;
      if(status===429)res.set('Retry-After','60');
      return res.status(status).json({code:allowed?cause.code:'INVOICE_PAYMENT_PAGE_UNAVAILABLE'});
    }
  };
}
