import {assertAccountAvailable} from './dashboard-account.ts';
import type {RequestHandler,Request} from 'express';
import {isStaffIdentity} from '../src/auth/access.ts';
import {DashboardError,only} from './dashboard-domain.ts';
import type {DashboardActor} from './dashboard-service.ts';
import {recentRegistration} from './dashboard-onboarding.ts';
import {BookingInvoiceError} from './booking-invoices.ts';
const base='/api/kraken-dashboard';
const id=/^[A-Za-z0-9_-]{1,128}$/;
const privateHeaders={'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
const credentialErrorCodes=new Set(['auth/argument-error','auth/invalid-argument','auth/invalid-id-token','auth/id-token-expired','auth/id-token-revoked','auth/user-disabled','auth/user-not-found']);
const diagnosticErrorCodes=new Set(['auth/argument-error','auth/invalid-argument','auth/invalid-credential','auth/invalid-project-id','auth/internal-error','auth/network-request-failed','auth/insufficient-permission','app/invalid-credential','app/invalid-app-options','app/invalid-argument','app/duplicate-app','app/no-app','app/app-deleted','app/network-error','app/network-timeout','firestore/invalid-argument','firestore/failed-precondition','firestore/permission-denied','firestore/unauthenticated','firestore/unavailable','BOOKING_NOT_CONFIGURED','ERR_MODULE_NOT_FOUND','MODULE_NOT_FOUND','ERR_PACKAGE_PATH_NOT_EXPORTED','ERR_REQUIRE_ESM','ERR_REQUIRE_ASYNC_MODULE','ERR_AMBIGUOUS_MODULE_SYNTAX','ERR_INTERNAL_ASSERTION','ERR_DLOPEN_FAILED','ERR_UNSUPPORTED_DIR_IMPORT','ERR_IMPORT_ATTRIBUTE_MISSING','ERR_REQUIRE_CYCLE_MODULE','ENOENT','EACCES','ECONNRESET','ECONNREFUSED','ENOTFOUND','ETIMEDOUT','EAI_AGAIN']);
const firestoreQuotaCodes=new Set<unknown>([8,'8','firestore/resource-exhausted']);
/** UID comes exclusively from a revoked-token check. No browser role, UID or amount is trusted. */
export function createDashboardHandler({getRuntime,getAuth,validCapture,schedule,clock=Date.now}:{getRuntime:()=>Promise<any>;getAuth:()=>Promise<any>;validCapture:(req:Request,runtime:any)=>boolean;schedule?:any;clock?:()=>number}):RequestHandler{
 return async(req,res)=>{
  res.set(privateHeaders);
  const requestStarted=performance.now();
  let phase:'runtime'|'auth'|'verify'|'load'|'write'='runtime';
  let activeRuntime:any=null,verifiedRead=false;
  try{
   const runtime=await getRuntime();if(!runtime.dashboard||!runtime.store)throw new DashboardError('DASHBOARD_UNAVAILABLE',503);
   activeRuntime=runtime;
   const runtimeMs=performance.now()-requestStarted,authenticationStarted=performance.now();
   const token=/^Bearer ([A-Za-z0-9_.-]{20,8192})$/.exec(req.get('Authorization')||'')?.[1];if(!token)throw new DashboardError('SESSION_REQUIRED',401);
   phase='auth';const auth=await getAuth();
   phase='verify';let claims;
   // The SDK may throw synchronously or reject. Only token errors mean a new session is needed.
   try{claims=await auth.verifyIdToken(token,true);}catch(error:any){if(credentialErrorCodes.has(error?.code))throw new DashboardError('SESSION_REQUIRED',401);throw error;}
   if(!claims||typeof claims.uid!=='string'||!id.test(claims.uid)||typeof claims.email!=='string')throw new DashboardError('SESSION_REQUIRED',401);
   const actor:DashboardActor={uid:claims.uid,email:claims.email.trim().toLowerCase(),name:typeof claims.name==='string'?claims.name.slice(0,120):claims.email.split('@')[0],verified:claims.email_verified===true,admin:isStaffIdentity({email:claims.email,emailVerified:claims.email_verified===true,admin:claims.admin}),locale:typeof claims.locale==='string'&&['de','en','es','fr','it','pt'].includes(claims.locale.split('-')[0])?claims.locale.split('-')[0]:'de'};
   if(!actor.verified&&!(req.path===base+'/profile'&&req.method==='PATCH'))throw new DashboardError('EMAIL_VERIFICATION_REQUIRED',403);
   if(runtime.accountDeletion&&req.path!==base+'/account/delete')await assertAccountAvailable({get:(_name:string,uid:string)=>runtime.accountDeletionState.get(uid)},actor.uid,req.method==='GET'&&[base+'/dashboard',base+'/account'].includes(req.path));
   if(req.method==='GET'&&req.path===base+'/account'){phase='load';if(!runtime.account)throw new DashboardError('ACCOUNT_UNAVAILABLE',503);return res.json({data:await runtime.account.read(actor)});}
   if(req.path===base+'/availability'){
    if(!actor.admin)throw new DashboardError('FORBIDDEN',403);
    if(!runtime.availability)throw new DashboardError('AVAILABILITY_NOT_CONFIGURED',503);
    if(req.method==='GET'){
     phase='load';
     if(!await runtime.store.consumeRate(`availability-read:${actor.uid}`,clock(),60000,30))throw new DashboardError('TOO_MANY_REQUESTS',429);
     return res.json({data:await runtime.availability.read(req.query)});
    }
   }
   const cancellationRead=new RegExp('^'+base+'/bookings/([A-Za-z0-9_-]{1,128})/cancellation-quote$').exec(req.path);
   if(req.method==='GET'&&cancellationRead){phase='load';return res.json({data:await runtime.dashboard.cancellationQuote(actor,cancellationRead[1])});}
   if(req.method==='GET'&&req.path===base+'/dashboard'){
    phase='load';verifiedRead=true;
    if(actor.admin){
     const data=await runtime.dashboard.load(actor);
     if(runtime.availability)data.capabilities={...data.capabilities,availability:true};
     return res.json({data});
    }
    const timings:[string,number][]=[['runtime',runtimeMs],['auth',performance.now()-authenticationStarted]];
    const data=await runtime.dashboard.load(actor,{
     // A verified token alone can contain an old email. Only the current Auth
     // record may authorize adoption of an originally unowned guest booking.
     confirmGuestIdentity:()=>auth.getUser(actor.uid),
     onTiming:(name:'records'|'guest_link'|'history',milliseconds:number)=>{timings.push([name,milliseconds]);},
    });
    timings.push(['app',performance.now()-requestStarted]);
    res.set('Server-Timing',timings.filter(([name,ms])=>/^(?:runtime|auth|records|guest_link|history|app)$/.test(name)&&Number.isFinite(ms)&&ms>=0).map(([name,ms])=>`${name};dur=${ms.toFixed(1)}`).join(', '));
    return res.json({data});
   }
   if(req.method==='GET'&&[base+'/invoices/cash-summary',base+'/invoices/cash-export'].includes(req.path)){
    phase='load';if(!actor.admin)throw new DashboardError('FORBIDDEN',403);
    if(!runtime.invoiceCash)throw new DashboardError('INVOICES_UNAVAILABLE',503);
    only(req.query||{},['month']);
    const input={month:req.query?.month};
    if(req.path.endsWith('/cash-summary'))return res.json({data:await runtime.invoiceCash.summary(actor,input)});
    const result=await runtime.invoiceCash.export(actor,input);
    if(typeof result.content!=='string'||!/^kraken-cash-(?:test|live)-\d{4}-\d{2}\.csv$/.test(result.filename))throw new DashboardError('INVALID_DOCUMENT',503);
    return res.type('text/csv').set('Content-Disposition',`attachment; filename="${result.filename}"`).send(result.content);
   }
   const invoiceRoute=new RegExp('^'+base+'/invoices(?:/([A-Za-z0-9_-]{1,160})(?:/(pdf|receipt|payment-details|manual-payment-options))?)?$').exec(req.path);
   if(req.method==='GET'&&invoiceRoute){
    phase='load';
    if(!runtime.invoices||!runtime.invoiceDocuments)throw new DashboardError('INVOICES_UNAVAILABLE',503);
    if(!await runtime.store.consumeRate(`invoice-read:${actor.uid}`,clock(),3600000,150))throw new DashboardError('TOO_MANY_REQUESTS',429);
    if(!invoiceRoute[1])return res.json({data:await runtime.invoices.list(actor)});
    if(!invoiceRoute[2])return res.json({data:await runtime.invoices.get(actor,invoiceRoute[1])});
    if(invoiceRoute[2]==='manual-payment-options'){
      if(!actor.admin)throw new DashboardError('FORBIDDEN',403);
      if(!runtime.bankPayments?.options)throw new DashboardError('INVOICES_UNAVAILABLE',503);
      return res.json({data:await runtime.bankPayments.options(actor,invoiceRoute[1])});
    }
    if(invoiceRoute[2]==='payment-details'){
      const details=await runtime.invoices.getPaymentDetails(actor,invoiceRoute[1]);
      const source=await runtime.invoices.getDocumentSource(actor,invoiceRoute[1]);
      if(!source.communicationLocale)throw new DashboardError('INVOICE_COMMUNICATION_LANGUAGE_REQUIRED',503);
      let qr={};
      try{qr=await runtime.invoiceDocuments.paymentDetails(source,source.communicationLocale);}
      catch(error:any){if(!['INVOICE_QR_INVALID_ADDRESS','INVOICE_DOCUMENT_UNSUPPORTED_TEXT'].includes(error?.code))throw error;}
      const canRecordBankPayment=actor.admin===true&&runtime.bankPayments?await runtime.bankPayments.canRecord(actor,invoiceRoute[1]):false;
      return res.json({data:{...details,...qr,canRecordBankPayment}});
    }
    const source=await runtime.invoices.getDocumentSource(actor,invoiceRoute[1]);
    if(!source.communicationLocale)throw new DashboardError('INVOICE_COMMUNICATION_LANGUAGE_REQUIRED',503);
    const kind=invoiceRoute[2]==='receipt'?'receipt':'invoice';
    if(kind==='receipt'&&!source.invoice.receiptReady)throw new DashboardError('PAYMENT_RECEIPT_NOT_AVAILABLE',409);
    const document=await (runtime.invoiceDocuments.getForCommunication?runtime.invoiceDocuments.getForCommunication(source,kind,source.communicationLocale):runtime.invoiceDocuments.getOrCreate(source,kind,source.communicationLocale));
    if(kind==='invoice'&&!source.invoice.documentReady){
      const original=source.communicationLocale===source.invoice.locale?document:await runtime.invoiceDocuments.getOrCreate(source,'invoice',source.invoice.locale);
      if(!await runtime.invoices.markDocumentReady(source.invoice.id,source.invoice.test,original.documentId,original.sourceHash))throw new DashboardError('DOCUMENT_NOT_READY',503);
    }
    if(!/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}\.pdf$/.test(document.filename))throw new DashboardError('INVALID_DOCUMENT',503);
    res.type('application/pdf').set('Content-Disposition',`attachment; filename="${document.filename}"`);
    return res.send(document.bytes);
   }
   phase='write';
   if(!['POST','PATCH'].includes(req.method))throw new DashboardError('METHOD_NOT_ALLOWED',405);
   if(req.get('Origin')!==runtime.origin||!validCapture(req,runtime))throw new DashboardError('CSRF_REQUIRED',403);
   if(!req.is('application/json'))throw new DashboardError('JSON_REQUIRED',415);
   if(Buffer.byteLength(JSON.stringify(req.body||{}),'utf8')>32768)throw new DashboardError('BODY_TOO_LARGE',413);
   if(!await runtime.store.consumeRate(`dashboard:${actor.uid}`,clock(),3600000,100))throw new DashboardError('TOO_MANY_REQUESTS',429);
   const key=req.get('Idempotency-Key');if(typeof key!=='string'||!/^[A-Za-z0-9._:-]{8,160}$/.test(key))throw new DashboardError('INVALID_IDEMPOTENCY_KEY');
   if(req.path===base+'/availability'){
    if(req.method!=='POST')throw new DashboardError('METHOD_NOT_ALLOWED',405);
    return res.json({data:await runtime.availability.write(actor.uid,req.body)});
   }
   const revision=()=>{const expected=req.body?.expectedRevision;if(!Number.isSafeInteger(expected)||expected<1||req.get('If-Match')!==`"${expected}"`)throw new DashboardError('REVISION_CONFLICT',412);return expected;};
   let result:any;
   if(req.path===base+'/account/preferences'&&req.method==='PATCH'){only(req.body,['expectedRevision','emailNotifications']);if(!runtime.account)throw new DashboardError('ACCOUNT_UNAVAILABLE',503);result=await runtime.account.preferences(actor,revision(),key,req.body.emailNotifications);}
   else if(req.path===base+'/account/delete'&&req.method==='POST'){only(req.body,['expectedRevision','confirmed']);if(!runtime.accountDeletion)throw new DashboardError('ACCOUNT_UNAVAILABLE',503);const data=await runtime.accountDeletion.remove(actor,revision(),key,req.body.confirmed,{token,authTime:claims.auth_time});return res.json({data});}
   else if(req.path===base+'/invoices/issue'&&req.method==='POST'){
    if(!actor.admin)throw new DashboardError('FORBIDDEN',403);
    if(!runtime.invoices||!runtime.invoiceDocuments)throw new DashboardError('INVOICES_UNAVAILABLE',503);
    only(req.body,['bookingId','expectedRevision']);
    if(typeof req.body.bookingId!=='string'||!id.test(req.body.bookingId))throw new DashboardError('INVALID_BOOKING_ID');
    const invoice=await runtime.invoices.issue(actor,req.body.bookingId,revision());
    const document=await runtime.invoiceDocuments.getOrCreate(await runtime.invoices.getDocumentSource(actor,invoice.id),'invoice');
    if(!await runtime.invoices.markDocumentReady(invoice.id,invoice.test,document.documentId,document.sourceHash))throw new DashboardError('DOCUMENT_NOT_READY',503);
    return res.status(201).json({data:await runtime.invoices.get(actor,invoice.id)});
   }
   else if(new RegExp('^'+base+'/invoices/([A-Za-z0-9_-]{1,160})/(bank-payment|manual-payment)$').test(req.path)&&req.method==='POST'){
    if(!actor.admin)throw new DashboardError('FORBIDDEN',403);
    if(!runtime.invoices||!runtime.bankPayments)throw new DashboardError('INVOICES_UNAVAILABLE',503);
    const invoiceId=req.path.split('/').at(-2)!;revision();
    const saved=await runtime.bankPayments.record(actor,invoiceId,key,req.body);
    try{await runtime.bankPayments.after(saved.effect);}catch{console.warn('[booking:email-dispatch]',{phase:'bank-receipt'});}
    return res.json({data:await runtime.invoices.get(actor,invoiceId)});
   }
   else if(req.path===base+'/properties'&&req.method==='POST'){only(req.body,['input']);result=await runtime.dashboard.property(actor,key,req.body.input);}
   else if(req.path===base+'/quotes'&&req.method==='POST')result=await runtime.dashboard.quote(actor,key,req.body);
   else if(req.path===base+'/bookings'&&req.method==='POST')result=await runtime.dashboard.request(actor,key,req.body);
   else if(req.path===base+'/profile'&&req.method==='PATCH'){
    only(req.body,['input']);
    if(req.body.input?.onboardingRegistration===true){
     only(req.body.input,['onboardingRegistration']);
     // Client flags and query strings are not proof of a newly created Firebase identity.
     const person=await auth.getUser(actor.uid);
     actor.onboardingRegistrationEligible=recentRegistration(person,actor.uid,clock());
    }
    result=await runtime.dashboard.profile(actor,key,req.body.input);
   }
   else if(new RegExp('^'+base+'/admin/customers/(customer_[a-f0-9]{40})/notes$').test(req.path)&&req.method==='PATCH'){
    if(!actor.admin)throw new DashboardError('FORBIDDEN',403);
    only(req.body,['expectedRevision','text']);const groupId=req.path.split('/').at(-2)!;
    result=await runtime.dashboard.customerNote(actor,groupId,revision(),key,{text:req.body.text});
   }
   else{
    const property=new RegExp('^'+base+'/properties/([A-Za-z0-9_-]{1,128})(/archive)?$').exec(req.path);
    const booking=new RegExp('^'+base+'/bookings/([A-Za-z0-9_-]{1,128})/(checkout|accept-proposal|messages|cancel|date-requests)$').exec(req.path);
    const admin=new RegExp('^'+base+'/admin/bookings/([A-Za-z0-9_-]{1,128})/actions$').exec(req.path);
    if(property&&((!property[2]&&req.method==='PATCH')||(property[2]&&req.method==='POST'))){only(req.body,property[2]?['expectedRevision']:['input','expectedRevision']);result=await runtime.dashboard.property(actor,key,req.body.input,property[1],revision(),Boolean(property[2]));}
    else if(booking&&req.method==='POST'){
     if(booking[2]==='cancel'){only(req.body,['expectedRevision','quoteId','confirmed','reason']);result=await runtime.dashboard.cancelBooking(actor,booking[1],revision(),key,{quoteId:req.body.quoteId,confirmed:req.body.confirmed,...(req.body.reason!==undefined?{reason:req.body.reason}:{})});}
     else if(booking[2]==='date-requests'){only(req.body,['expectedRevision','requestedStart','note']);result=await runtime.dashboard.requestDateChange(actor,booking[1],revision(),key,{requestedStart:req.body.requestedStart,...(req.body.note!==undefined?{note:req.body.note}:{})});}
     else if(booking[2]==='messages'){only(req.body,['text']);result=await runtime.dashboard.message(actor,booking[1],key,req.body.text);}
     else{only(req.body,['expectedRevision']);const expected=revision();if(booking[2]==='checkout')return res.json({data:await runtime.dashboard.checkout(actor,booking[1],expected,key)});result=await runtime.dashboard.accept(actor,booking[1],expected,key);}
    }else if(admin&&req.method==='POST'){only(req.body,['action','expectedRevision']);if(!actor.admin)throw new DashboardError('FORBIDDEN',403);result=await runtime.dashboard.admin(actor,admin[1],revision(),key,req.body.action);}
    else throw new DashboardError('NOT_FOUND',404);
   }
   if(result.effect?.kind==='refund'){
    // Pin before initiating provider work; without a lifecycle the durable queue remains for maintenance.
    if(schedule){let release!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;});const work=gate.then(()=>runtime.dashboard.dispatchEffect(result.effect.id));try{if(schedule(work))release();}catch{/* No provider operation has started. */}}
    return res.status(202).json({data:result.data});
   }
   try{await runtime.dashboard.after(result.effect);}catch{/* State/outbox is durable; never fabricate delivery. */}
   return res.json({data:result.data});
  }catch(cause:any){
   const known=cause instanceof DashboardError||cause instanceof BookingInvoiceError;
   // Only a data-read failure may produce this state. The same numeric code
   // during authentication or a write must retain its original failure path.
   const quotaExceeded=!known&&phase==='load'&&firestoreQuotaCodes.has(cause?.code);
   const status=known?cause.status:503;
   if(status===429)res.set({'Retry-After':'60'});
   if(verifiedRead&&phase==='load'&&status>=500&&typeof activeRuntime?.dashboardFailure?.observe==='function'){
    const run=()=>activeRuntime.dashboardFailure.observe().catch(()=>undefined);
    if(schedule){let start!:()=>void;const gate=new Promise<void>(resolve=>{start=resolve;});try{if(schedule(gate.then(run)))start();}catch{/* No provider operation has started. */}}
    else await run();
   }
   if(!known)console.error('[dashboard:unavailable]',{phase,errorCode:quotaExceeded?'firestore/resource-exhausted':diagnosticErrorCodes.has(cause?.code)?cause.code:'unknown'});
   return res.status(status).json({error:{
    code:quotaExceeded?'DATA_SERVICE_QUOTA_EXCEEDED':known?cause.code:'DASHBOARD_UNAVAILABLE',
    message:status===429?'Bitte versuchen Sie es in einer Minute erneut.':quotaExceeded?'No se pueden cargar los datos en este momento. Inténtelo más tarde.':known&&cause.status===401?'Inicia sesión para continuar.':known&&cause.status===403?'Verifica tu sesión y permisos antes de continuar.':known&&cause.status===409?'El registro ha cambiado o necesita revisión. Actualiza la vista.':'No se pudo completar la operación. Revisa el estado antes de reintentar.',
    fields:known&&cause instanceof DashboardError?cause.fields:{},
   }});
  }
 };
}
