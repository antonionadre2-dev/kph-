import {validChatRuntimeMode} from './chat-production-config.ts';
import type {Request,RequestHandler} from 'express';
import {DashboardError} from './dashboard-domain.ts';
import {isStaffIdentity} from '../src/auth/access.ts';
import type {DashboardActor} from './dashboard-service.ts';
import type {ChatMediaService} from './chat-media-service.ts';
import {CHAT_MEDIA_MAX_BYTES} from './chat-media-config.ts';
const base='/api/kraken-dashboard/chat/media';
const id=/^[A-Za-z0-9_-]{1,128}$/;
const revoked=new Set(['auth/argument-error','auth/invalid-argument','auth/invalid-id-token','auth/id-token-expired','auth/id-token-revoked','auth/user-disabled','auth/user-not-found']);
/** Vercel handles small authenticated intents; originals go straight to the private sanitizer. */
export function createChatMediaRoutes({getRuntime,getAuth,validCapture}:{
 getRuntime:()=>Promise<{media?:ChatMediaService|null;origin:string;mode:string;config?:unknown}>;
 getAuth:()=>Promise<any>;validCapture:(request:Request,runtime:any)=>boolean;
}):RequestHandler {
 return async(req,res,next)=>{
  if(req.path!==base&&!req.path.startsWith(base+'/'))return next();
  res.set({'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"});
  try{
   const runtime=await getRuntime();if(!validChatRuntimeMode(runtime))throw new DashboardError('CHAT_MEDIA_TEST_ONLY',503);
   const content=/^\/([a-f0-9]{32})\/content$/.exec(req.path.slice(base.length));
   // Browser <img> cannot send the Firebase bearer header. A short, signed,
   // single-manifest capability is minted only after fresh account authorization.
   if(req.method==='GET'&&content){
    if(!runtime.media)throw new DashboardError('CHAT_MEDIA_NOT_CONFIGURED',503);
    if(Object.keys(req.query).some(key=>key!=='token')||typeof req.query.token!=='string')throw new DashboardError('NOT_FOUND',404);
    const value=await runtime.media.content(content[1],req.query.token);res.type(value.mime);res.set('Content-Disposition',`inline; filename="${value.filename}"`);
    // Stream sanitized output to avoid the buffered Vercel response-body cap.
    for(let start=0;start<value.data.length;start+=65536)res.write(value.data.subarray(start,start+65536));return res.end();
   }
   const token=/^Bearer ([A-Za-z0-9_.-]{20,8192})$/.exec(req.get('Authorization')||'')?.[1];if(!token)throw new DashboardError('SESSION_REQUIRED',401);
   let claims:any;try{claims=await(await getAuth()).verifyIdToken(token,true);}catch(error:any){if(revoked.has(error?.code))throw new DashboardError('SESSION_REQUIRED',401);throw error;}
   if(!claims||!id.test(claims.uid)||typeof claims.email!=='string')throw new DashboardError('SESSION_REQUIRED',401);
   if(claims.email_verified!==true)throw new DashboardError('EMAIL_VERIFICATION_REQUIRED',403);
   const actor:DashboardActor={uid:claims.uid,email:claims.email.trim().toLowerCase(),name:typeof claims.name==='string'?claims.name.slice(0,120):claims.email.split('@')[0],verified:true,admin:isStaffIdentity({email:claims.email,emailVerified:true,admin:claims.admin}),locale:typeof claims.locale==='string'?claims.locale.split('-')[0]:'de'};
   if(req.method==='GET'&&req.path===base+'/config'){if(Object.keys(req.query).length)throw new DashboardError('INVALID_CHAT_QUERY',400);return res.json({data:{enabled:!!runtime.media,maxBytes:CHAT_MEDIA_MAX_BYTES,maxFiles:8,maxPropertyFiles:12,monthlyLimit:50}});}
   if(!runtime.media)throw new DashboardError('CHAT_MEDIA_NOT_CONFIGURED',503);
   const property=/^\/property\/([A-Za-z0-9_-]{1,128})$/.exec(req.path.slice(base.length));
   if(req.method==='GET'&&property){if(Object.keys(req.query).length)throw new DashboardError('INVALID_CHAT_QUERY',400);return res.json({data:await runtime.media.propertyPhotos(actor,property[1])});}
   const target=/^\/([a-f0-9]{32})(?:\/(access|finalize|save-property|property-label))?$/.exec(req.path.slice(base.length));
   if(req.method==='GET'&&target?.[2]==='access'){if(Object.keys(req.query).length)throw new DashboardError('INVALID_CHAT_QUERY',400);return res.json({data:await runtime.media.access(actor,target[1])});}
   if(!['POST','PATCH','DELETE'].includes(req.method))throw new DashboardError('METHOD_NOT_ALLOWED',405);
   if(req.get('Origin')!==runtime.origin||!validCapture(req,runtime))throw new DashboardError('CSRF_REQUIRED',403);
   if(!req.is('application/json'))throw new DashboardError('JSON_REQUIRED',415);
   if(Buffer.byteLength(JSON.stringify(req.body||{}))>16384)throw new DashboardError('BODY_TOO_LARGE',413);
   const key=req.get('Idempotency-Key');if(!key||!/^[A-Za-z0-9._:-]{8,160}$/.test(key))throw new DashboardError('INVALID_IDEMPOTENCY_KEY',400);
   let data:any;
   const propertyReservation=/^\/property\/([A-Za-z0-9_-]{1,128})\/reservations$/.exec(req.path.slice(base.length));
   if(req.method==='POST'&&req.path===base+'/reservations')data=await runtime.media.reserve(actor,key,req.body);
   else if(req.method==='POST'&&propertyReservation)data=await runtime.media.reserveProperty(actor,key,propertyReservation[1],req.body);
   else if(req.method==='PATCH'&&target?.[2]==='property-label')data=await runtime.media.updatePropertyLabel(actor,key,target[1],req.body);
   else if(req.method==='POST'&&target?.[2]==='finalize')data=await runtime.media.finalize(actor,key,target[1],req.body);
   else if(req.method==='POST'&&target?.[2]==='save-property')data=await runtime.media.saveProperty(actor,key,target[1],req.body);
   else if(req.method==='DELETE'&&target&&!target[2]){if(Object.keys(req.body||{}).length)throw new DashboardError('INVALID_BODY',400);data=await runtime.media.cancel(actor,key,target[1]);}
   else throw new DashboardError('NOT_FOUND',404);
   return res.json({data});
  }catch(error:any){const known=error instanceof DashboardError;return res.status(known?error.status:503).json({error:{code:known?error.code:'CHAT_MEDIA_UNAVAILABLE',message:'Private photo request could not be completed.',fields:known?error.fields:{}}});}
 };
}
