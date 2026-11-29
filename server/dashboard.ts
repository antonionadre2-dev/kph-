import type {RequestHandler,Request} from 'express';
import {isStaffIdentity} from '../src/auth/access.ts';
import {DashboardError,only} from './dashboard-domain.ts';
import type {DashboardActor} from './dashboard-service.ts';
import {AccountAuthError} from './account-auth-domain.ts';
import {dashboardErrorBody} from './dashboard-errors.ts';
const base='/api/kraken-dashboard';
const id=/^[A-Za-z0-9_-]{1,128}$/;
const privateHeaders={'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
const credentialErrorCodes=new Set(['auth/argument-error','auth/invalid-argument','auth/invalid-id-token','auth/id-token-expired','auth/id-token-revoked','auth/user-disabled','auth/user-not-found']);
const diagnosticErrorCodes=new Set(['auth/argument-error','auth/invalid-argument','auth/invalid-credential','auth/invalid-project-id','auth/internal-error','auth/network-request-failed','auth/insufficient-permission','app/invalid-credential','app/invalid-app-options','app/invalid-argument','app/duplicate-app','app/no-app','app/app-deleted','app/network-error','app/network-timeout','firestore/invalid-argument','firestore/failed-precondition','firestore/permission-denied','firestore/unauthenticated','firestore/unavailable','BOOKING_NOT_CONFIGURED','ERR_MODULE_NOT_FOUND','MODULE_NOT_FOUND','ERR_PACKAGE_PATH_NOT_EXPORTED','ERR_REQUIRE_ESM','ERR_REQUIRE_ASYNC_MODULE','ERR_AMBIGUOUS_MODULE_SYNTAX','ERR_INTERNAL_ASSERTION','ERR_DLOPEN_FAILED','ERR_UNSUPPORTED_DIR_IMPORT','ERR_IMPORT_ATTRIBUTE_MISSING','ERR_REQUIRE_CYCLE_MODULE','ENOENT','EACCES','ECONNRESET','ECONNREFUSED','ENOTFOUND','ETIMEDOUT','EAI_AGAIN']);
/** UID comes exclusively from a revoked-token check. No browser role, UID or amount is trusted. */
export function createDashboardHandler({getRuntime,getAuth,validCapture,accountGuard,schedule,clock=Date.now}:{getRuntime:()=>Promise<any>;getAuth:()=>Promise<any>;validCapture:(req:Request,runtime:any)=>boolean;accountGuard:(req:Request,claims:any,options:{admin?:boolean;allowUnverified?:boolean})=>Promise<any>;schedule?:any;clock?:()=>number}):RequestHandler{
 return async(req,res)=>{
  res.set(privateHeaders);
  let phase:'runtime'|'auth'|'verify'|'load'|'write'='runtime';
  try{
   const runtime=await getRuntime();if(!runtime.dashboard||!runtime.store)throw new DashboardError('DASHBOARD_UNAVAILABLE',503);
   const token=/^Bearer ([A-Za-z0-9_.-]{20,8192})$/.exec(req.get('Authorization')||'')?.[1];if(!token)throw new DashboardError('SESSION_REQUIRED',401);
   phase='auth';const auth=await getAuth();
   phase='verify';let claims;
   // The SDK may throw synchronously or reject. Only token errors mean a new session is needed.
   try{claims=await auth.verifyIdToken(token,true);}catch(error:any){if(credentialErrorCodes.has(error?.code))throw new DashboardError('SESSION_REQUIRED',401);throw error;}
   if(!claims||typeof claims.uid!=='string'||!id.test(claims.uid)||typeof claims.email!=='string')throw new DashboardError('SESSION_REQUIRED',401);
   if(typeof accountGuard!=='function')throw new DashboardError('ACCOUNT_SECURITY_NOT_CONFIGURED',503);
   await accountGuard(req,claims,{admin:req.path.startsWith(base+'/admin/')||claims.admin===true,allowUnverified:req.path===base+'/profile'&&req.method==='PATCH'});
   const actor:DashboardActor={uid:claims.uid,email:claims.email.trim().toLowerCase(),name:typeof claims.name==='string'?claims.name.slice(0,120):claims.email.split('@')[0],verified:claims.email_verified===true,admin:isStaffIdentity({email:claims.email,emailVerified:claims.email_verified===true,admin:claims.admin}),locale:typeof claims.locale==='string'&&['de','en','es','fr','it','pt'].includes(claims.locale.split('-')[0])?claims.locale.split('-')[0]:'de'};
   if(!actor.verified&&!(req.path===base+'/profile'&&req.method==='PATCH'))throw new DashboardError('EMAIL_VERIFICATION_REQUIRED',403);
   if(req.method==='GET'&&req.path===base+'/dashboard'){phase='load';return res.json({data:await runtime.dashboard.load(actor)});}
   const documentRoute=new RegExp('^'+base+'/bookings/([A-Za-z0-9_-]{1,128})/(cancellation-preview|receipt)$').exec(req.path);
   if(req.method==='GET'&&documentRoute){phase='load';if(documentRoute[2]==='cancellation-preview')return res.json({data:await runtime.dashboard.cancellationPreview(actor,documentRoute[1])});const pdf=await runtime.dashboard.receipt(actor,documentRoute[1]);res.set({'Content-Type':'application/pdf','Content-Disposition':`attachment; filename="Kraken-receipt-${documentRoute[1]}.pdf"`});return res.send(pdf);}
   if(req.method==='GET'&&[base+'/admin/cash',base+'/admin/cash.csv'].includes(req.path)){phase='load';if(!actor.admin)throw new DashboardError('FORBIDDEN',403);const csv=req.path.endsWith('.csv'),result=await runtime.dashboard.cash(actor,req.query.month,csv);if(csv){res.set({'Content-Type':'text/csv; charset=utf-8','Content-Disposition':`attachment; filename="Kraken-cash-${req.query.month}.csv"`});return res.send(result);}return res.json({data:result});}

   phase='write';
   if(!['POST','PATCH'].includes(req.method))throw new DashboardError('METHOD_NOT_ALLOWED',405);
   if(req.get('Origin')!==runtime.origin||!validCapture(req,runtime))throw new DashboardError('CSRF_REQUIRED',403);
   if(!req.is('application/json'))throw new DashboardError('JSON_REQUIRED',415);
   if(Buffer.byteLength(JSON.stringify(req.body||{}),'utf8')>32768)throw new DashboardError('BODY_TOO_LARGE',413);
   if(!await runtime.store.consumeRate(`dashboard:${actor.uid}`,clock(),3600000,100))throw new DashboardError('TOO_MANY_REQUESTS',429);
   const key=req.get('Idempotency-Key');if(typeof key!=='string'||!/^[A-Za-z0-9._:-]{8,160}$/.test(key))throw new DashboardError('INVALID_IDEMPOTENCY_KEY');
   const revision=()=>{const expected=req.body?.expectedRevision;if(!Number.isSafeInteger(expected)||expected<1||req.get('If-Match')!==`"${expected}"`)throw new DashboardError('REVISION_CONFLICT',412);return expected;};
   let result:any;
   if(req.path===base+'/properties'&&req.method==='POST'){only(req.body,['input']);result=await runtime.dashboard.property(actor,key,req.body.input);}
   else if(req.path===base+'/quotes'&&req.method==='POST')result=await runtime.dashboard.quote(actor,key,req.body);
   else if(req.path===base+'/bookings'&&req.method==='POST')result=await runtime.dashboard.request(actor,key,req.body);
   else if(req.path===base+'/profile'&&req.method==='PATCH'){only(req.body,['input']);result=await runtime.dashboard.profile(actor,key,req.body.input);}
   else{
    const property=new RegExp('^'+base+'/properties/([A-Za-z0-9_-]{1,128})(/archive)?$').exec(req.path);
    const booking=new RegExp('^'+base+'/bookings/([A-Za-z0-9_-]{1,128})/(checkout|accept-proposal|messages|cancel|date-change)$').exec(req.path);
    const customerNote=new RegExp('^'+base+'/admin/customers/([^/]{1,180})/note$').exec(req.path);
    const admin=new RegExp('^'+base+'/admin/bookings/([A-Za-z0-9_-]{1,128})/actions$').exec(req.path);
    if(property&&((!property[2]&&req.method==='PATCH')||(property[2]&&req.method==='POST'))){only(req.body,property[2]?['expectedRevision']:['input','expectedRevision']);result=await runtime.dashboard.property(actor,key,req.body.input,property[1],revision(),Boolean(property[2]));}
    else if(booking&&req.method==='POST'){
     if(booking[2]==='messages'){only(req.body,['text']);result=await runtime.dashboard.message(actor,booking[1],key,req.body.text);}
     else if(['cancel','date-change'].includes(booking[2])){only(req.body,['input','expectedRevision']);result=booking[2]==='cancel'?await runtime.dashboard.cancelCustomer(actor,booking[1],revision(),key,req.body.input):await runtime.dashboard.requestDateChange(actor,booking[1],revision(),key,req.body.input);}
     else{only(req.body,['expectedRevision']);const expected=revision();if(booking[2]==='checkout')return res.json({data:await runtime.dashboard.checkout(actor,booking[1],expected,key)});result=await runtime.dashboard.accept(actor,booking[1],expected,key);}
    }else if(customerNote&&req.method==='POST'){if(!actor.admin)throw new DashboardError('FORBIDDEN',403);only(req.body,['text','expectedRevision']);let customerId='';try{customerId=decodeURIComponent(customerNote[1]);}catch{}if(!/^[A-Za-z0-9_:-]{1,128}$/.test(customerId))throw new DashboardError('INVALID_ID');result=await runtime.dashboard.customerNote(actor,customerId,revision(),key,req.body.text);}
    else if(admin&&req.method==='POST'){only(req.body,['action','expectedRevision']);if(!actor.admin)throw new DashboardError('FORBIDDEN',403);result=await runtime.dashboard.admin(actor,admin[1],revision(),key,req.body.action);}
    else throw new DashboardError('NOT_FOUND',404);
   }
   if(result.effect?.kind==='refund'){
    // Pin before initiating provider work; without a lifecycle the durable queue remains for maintenance.
    if(schedule){let release!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;});const work=gate.then(()=>runtime.dashboard.dispatchEffect(result.effect.id));try{if(schedule(work))release();}catch{/* No provider operation has started. */}}
    return res.status(202).json({data:result.data});
   }
   try{await runtime.dashboard.after(result.effect);}catch{/* State/outbox is durable; never fabricate delivery. */}
   return res.json({data:result.data});
  }catch(cause:any){const known=cause instanceof DashboardError||cause instanceof AccountAuthError;const status=known?cause.status:503;if(!known)console.error('[dashboard:unavailable]',{phase,errorCode:diagnosticErrorCodes.has(cause?.code)?cause.code:'unknown'});return res.status(status).json({error:dashboardErrorBody(known?cause.code:'DASHBOARD_UNAVAILABLE',status,cause instanceof DashboardError?cause.fields:{},req.get('X-Kraken-Language'))});}
 };
}
