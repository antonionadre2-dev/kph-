import {validChatRuntimeMode} from './chat-production-config.ts';
import type {Request,RequestHandler} from 'express';
import {isStaffIdentity} from '../src/auth/access.ts';
import {DashboardError} from './dashboard-domain.ts';
import type {DashboardActor} from './dashboard-service.ts';
import type {ChatService} from './chat-service.ts';

const base='/api/kraken-dashboard/chat';
const id=/^[A-Za-z0-9_-]{1,128}$/;
const credentialErrors=new Set(['auth/argument-error','auth/invalid-argument','auth/invalid-id-token','auth/id-token-expired','auth/id-token-revoked','auth/user-disabled','auth/user-not-found']);
/** A verified account and an explicitly scoped server runtime are required. */
export function createChatHandler({getRuntime,getAuth,validCapture,clock=Date.now}:{
  getRuntime:()=>Promise<{chat?:ChatService;origin:string;mode:string;config?:unknown}>;
  getAuth:()=>Promise<any>;
  validCapture:(request:Request,runtime:any)=>boolean;
  clock?:()=>number;
}):RequestHandler{
  return async(req,res,next)=>{
    if(req.path!==base&&!req.path.startsWith(base+'/'))return next();
    res.set({'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'});
    try{
      const runtime=await getRuntime();if(!validChatRuntimeMode(runtime)||!runtime.chat)throw new DashboardError('CHAT_TEST_ONLY',503);
      const token=/^Bearer ([A-Za-z0-9_.-]{20,8192})$/.exec(req.get('Authorization')||'')?.[1];if(!token)throw new DashboardError('SESSION_REQUIRED',401);
      const auth=await getAuth();let claims:any;
      try{claims=await auth.verifyIdToken(token,true);}catch(error:any){if(credentialErrors.has(error?.code))throw new DashboardError('SESSION_REQUIRED',401);throw error;}
      if(!claims||typeof claims.uid!=='string'||!id.test(claims.uid)||typeof claims.email!=='string')throw new DashboardError('SESSION_REQUIRED',401);
      if(claims.email_verified!==true)throw new DashboardError('EMAIL_VERIFICATION_REQUIRED',403);
      const actor:DashboardActor={uid:claims.uid,email:claims.email.trim().toLowerCase(),name:typeof claims.name==='string'?claims.name.slice(0,120):claims.email.split('@')[0],verified:true,
        admin:isStaffIdentity({email:claims.email,emailVerified:true,admin:claims.admin}),locale:typeof claims.locale==='string'?claims.locale.split('-')[0]:'de'};
      if(req.method==='GET'&&req.path===base+'/admin-queue'){
        if(Object.keys(req.query||{}).length)throw new DashboardError('INVALID_CHAT_QUERY');
        return res.json({data:await runtime.chat.adminQueue(actor)});
      }
      if(req.method==='GET'&&req.path===base+'/recipients'){
        if(Object.keys(req.query||{}).some(key=>!['query','cursor'].includes(key))||Object.values(req.query||{}).some(value=>typeof value!=='string'))throw new DashboardError('INVALID_CHAT_QUERY');
        return res.json({data:await runtime.chat.recipients(actor,{query:req.query.query as string|undefined,cursor:req.query.cursor as string|undefined})});
      }
      if(req.method==='GET'&&req.path===base+'/photos'){
        if(Object.keys(req.query||{}).some(key=>!['conversationId','cursor'].includes(key))||typeof req.query.conversationId!=='string'||req.query.cursor!==undefined&&typeof req.query.cursor!=='string')throw new DashboardError('INVALID_CHAT_QUERY');
        return res.json({data:await runtime.chat.conversationPhotos(actor,{conversationId:req.query.conversationId,cursor:req.query.cursor as string|undefined})});
      }
      if(req.method==='GET'&&req.path===base){
        if(Object.keys(req.query||{}).some(key=>!['conversationId','before'].includes(key)))throw new DashboardError('INVALID_CHAT_QUERY');
        if(req.query.conversationId!==undefined&&typeof req.query.conversationId!=='string'||req.query.before!==undefined&&(typeof req.query.before!=='string'||!/^\d{1,12}$/.test(req.query.before)))throw new DashboardError('INVALID_CHAT_QUERY');
        return res.json({data:await runtime.chat.load(actor,{conversationId:req.query.conversationId as string|undefined,before:req.query.before===undefined?undefined:Number(req.query.before)})});
      }
      if(!['POST','PATCH'].includes(req.method))throw new DashboardError('METHOD_NOT_ALLOWED',405);
      if(req.get('Origin')!==runtime.origin||!validCapture(req,runtime))throw new DashboardError('CSRF_REQUIRED',403);
      if(!req.is('application/json'))throw new DashboardError('JSON_REQUIRED',415);
      if(Buffer.byteLength(JSON.stringify(req.body||{}),'utf8')>16384)throw new DashboardError('BODY_TOO_LARGE',413);
      const key=req.get('Idempotency-Key');if(typeof key!=='string'||!/^[A-Za-z0-9._:-]{8,160}$/.test(key))throw new DashboardError('INVALID_IDEMPOTENCY_KEY');
      let data:any;
      if(req.method==='POST'&&req.path===base+'/messages')data=await runtime.chat.send(actor,key,req.body);
      else if(req.method==='POST'&&req.path===base+'/read')data=await runtime.chat.markRead(actor,key,req.body);
      else if(req.method==='PATCH'&&req.path===base+'/preferences')data=await runtime.chat.preferences(actor,key,req.body);
      else if(req.method==='PATCH'&&req.path===base+'/settings')data=await runtime.chat.settings(actor,key,req.body);
      else throw new DashboardError('NOT_FOUND',404);
      return res.json({data});
    }catch(error:any){
      const known=error instanceof DashboardError;
      if(!known)console.warn('[chat:request]',{code:'CHAT_UNAVAILABLE',at:clock()});
      return res.status(known?error.status:503).json({error:{code:known?error.code:'CHAT_UNAVAILABLE',message:'Chat request could not be completed.',fields:known?error.fields:{}}});
    }
  };
}
