import type { Request, RequestHandler } from 'express';
import { BookingError, digest } from './booking-store.ts';
import { customerAccountAccessJob } from './customer-account-access.ts';
import { pinnedAccessRequest } from './booking-access-dispatch.ts';
import type { PaymentEmailScheduler } from './booking-lifecycle.ts';

/** Existing Firebase email links, gated by the existing operational configuration. */
export function createDashboardAccessHandler({getRuntime,getAuth,validCapture,schedule,clock=Date.now,securityEnabled=()=>process.env.ACCOUNT_SECURITY_ENABLED==='true'}:{
  getRuntime:()=>Promise<any>;getAuth:()=>Promise<any>;validCapture:(request:Request,runtime:any)=>boolean;
  schedule?:PaymentEmailScheduler;clock?:()=>number;securityEnabled?:()=>boolean;
}):RequestHandler {
  return async(req,res,next)=>{
    const base='/api/kraken-dashboard';
    if(![base+'/access/config',base+'/access-requests'].includes(req.path))return next();
    res.set({'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'});
    try {
      if(securityEnabled()){
        if(req.path===base+'/access/config'&&req.method==='GET')return res.json({data:{enabled:false}});
        throw new BookingError('CUSTOMER_ACCESS_NOT_CONFIGURED',503);
      }
      const runtime=await getRuntime();
      if(req.path===base+'/access/config'&&req.method==='GET')return res.json({data:{enabled:Boolean(runtime.customerAccess&&runtime.store&&runtime.service&&schedule)}});
      if(req.path!==base+'/access-requests'||req.method!=='POST')throw new BookingError('METHOD_NOT_ALLOWED',405);
      if(req.get('Origin')!==runtime.origin||!validCapture(req,runtime))throw new BookingError('SESSION_REQUIRED',403);
      if(!req.is('application/json'))throw new BookingError('JSON_REQUIRED',415);
      if(!runtime.customerAccess||!runtime.store||!runtime.service)throw new BookingError('CUSTOMER_ACCESS_NOT_CONFIGURED',503);
      const body=req.body;
      if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(key=>!['email','locale'].includes(key))||Buffer.byteLength(JSON.stringify(body),'utf8')>1024)throw new BookingError('INVALID_BODY');
      if(typeof body.email!=='string'||body.email.length>254||!/^\S+@[^\s@]+\.[^\s@]+$/.test(body.email.trim()))throw new BookingError('INVALID_EMAIL');
      if(!['de','en','es','fr','it','pt'].includes(body.locale))throw new BookingError('INVALID_LANGUAGE');
      const key=req.get('Idempotency-Key')||'';
      if(!/^[A-Za-z0-9_-]{16,128}$/.test(key))throw new BookingError('INVALID_IDEMPOTENCY_KEY');
      const email=body.email.trim().toLowerCase();
      const store=runtime.store,remote=digest(req.socket.remoteAddress||'unknown');
      if(!await store.consumeRate(`dashboard-access-ip:${remote}`,clock(),3600000,10)||!await store.consumeRate(`dashboard-access-email:${digest(email)}`,clock(),86400000,3))throw new BookingError('TOO_MANY_REQUESTS',429);
      await pinnedAccessRequest({schedule,dispatch:id=>runtime.service.runDue({jobId:id,limit:1}),request:async enqueue=>{
        const auth=await getAuth();
        let user:any;
        try {user=await auth.getUserByEmail(email);}catch(error:any){if(error?.code!=='auth/user-not-found')throw new BookingError('ACCESS_UNAVAILABLE',503);}
        if(user&&!user.disabled&&!await store.isEmailSuppressed(email)){
          const job=customerAccountAccessJob({draftId:user.uid,email,language:body.locale,idempotencyKey:key,now:clock()});
          if(await store.addMail(job))await enqueue(job.id);
        }
        return null;
      }});
      // Registered, absent, disabled and suppressed accounts have the same response.
      return res.status(202).json({data:{accepted:true}});
    } catch(error:any) {
      const known=error instanceof BookingError;
      return res.status(known?error.status:503).json({error:{code:known?error.code:'ACCESS_UNAVAILABLE',message:'Access request could not be completed.',fields:{}}});
    }
  };
}
