import type { Request, RequestHandler } from 'express';
import crypto from 'node:crypto';
import { createFirestoreAccountAuthStore, type AccountAuthStore } from './account-auth-store.ts';
import { AccountAuthError, createAccountAuthService, type AccountIdentity, type AccountMail, type AccountProvider } from './account-auth-domain.ts';
import { securityError } from '../src/auth/account-security-copy.ts';
import type { PaymentEmailScheduler } from './booking-lifecycle.ts';

export { AccountAuthError } from './account-auth-domain.ts';
export type { AccountIdentity, AccountMail } from './account-auth-domain.ts';
const base='/api/kraken-dashboard/auth';
const privateHeaders={'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
type Options={getRuntime:()=>Promise<any>;getAuth:()=>Promise<any>;env?:NodeJS.ProcessEnv;clock?:()=>number;validCapture?:(req:Request,runtime:any)=>boolean;sendMail?:(mail:AccountMail)=>Promise<unknown>;verifyPassword?:AccountProvider['verifyPassword'];fetchImpl?:typeof fetch;getStore?:()=>Promise<AccountAuthStore>;ipAddress?:(req:Request)=>string;schedule?:PaymentEmailScheduler};
const cookie=(header:string,name:string)=>header.split(';').map(part=>part.trim()).find(part=>part.startsWith(name+'='))?.slice(name.length+1)||'';
const token=(req:Request)=>/^Bearer ([A-Za-z0-9_.-]{20,8192})$/.exec(req.get('Authorization')||'')?.[1]||'';

/** Explicit opt-in, testable independently of live Firebase/Resend credentials. */
export function createAccountAuthHandlers(options:Options){
 const env=options.env||process.env,clock=options.clock||Date.now,fetcher=options.fetchImpl||fetch;
 let cached:Promise<any>|null=null;
 const enabled=()=>env.ACCOUNT_SECURITY_ENABLED==='true';
 async function runtime(){
  if(!enabled())throw new AccountAuthError('ACCOUNT_SECURITY_NOT_CONFIGURED',503);
  if(!cached)cached=(async()=>{
   const r=await options.getRuntime(),auth=await options.getAuth(),secret=env.ACCOUNT_AUTH_SECRET||'';
   if(secret.length<32||!r.origin||(!r.db&&!options.getStore))throw new AccountAuthError('ACCOUNT_SECURITY_NOT_CONFIGURED',503);
   const parsed=new URL(r.origin);if(parsed.protocol!=='https:'&&!['127.0.0.1','localhost','[::1]'].includes(parsed.hostname))throw new AccountAuthError('ACCOUNT_SECURITY_NOT_CONFIGURED',503);
   const secure=parsed.protocol==='https:',prefix=secure?'__Host-kraken_':'kraken_local_',sessionName=prefix+'account_session',deviceName=prefix+'account_device',csrfName=prefix+'account_csrf';
   const store=options.getStore?await options.getStore():createFirestoreAccountAuthStore(r.db);
   const webKey=env.ACCOUNT_AUTH_WEB_API_KEY||'';
   if(!webKey&&!options.verifyPassword)throw new AccountAuthError('ACCOUNT_SECURITY_NOT_CONFIGURED',503);
   async function toolkit(method:string,body:any){
    const emulator=env.FIREBASE_AUTH_EMULATOR_HOST||'';
    if(env.ACCOUNT_SECURITY_TEST_MODE==='true'&&!/^(?:127\.0\.0\.1|localhost):\d+$/.test(emulator))throw new AccountAuthError('TEST_AUTH_EMULATOR_REQUIRED',503);
    const host=env.ACCOUNT_SECURITY_TEST_MODE==='true'?`http://${emulator}/identitytoolkit.googleapis.com`:'https://identitytoolkit.googleapis.com';
    if(!webKey)throw new AccountAuthError('ACCOUNT_SECURITY_NOT_CONFIGURED',503);
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
    try{const response=await fetcher(`${host}/v1/accounts:${method}?key=${encodeURIComponent(webKey)}`,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:controller.signal});const result=await response.json();if(!response.ok)throw new AccountAuthError('INVALID_CREDENTIALS',401);return result;}catch(error){if(error instanceof AccountAuthError)throw error;throw new AccountAuthError('AUTH_PROVIDER_UNAVAILABLE',503);}finally{clearTimeout(timer);}
   }
   const provider:AccountProvider={
    verifyIdToken:(value,revoked)=>auth.verifyIdToken(value,revoked),
    verifyPassword:options.verifyPassword|| (async(email,password)=>{const reply=await toolkit('signInWithPassword',{email,password,returnSecureToken:true});if(!reply.localId&&!reply.mfaPendingCredential)throw new AccountAuthError('INVALID_CREDENTIALS',401);return{email,uid:reply.localId};}),
    async getUserByEmail(email){try{return await auth.getUserByEmail(email);}catch(error:any){if(error?.code==='auth/user-not-found')return null;throw error;}},
    generatePasswordResetLink:(email,value)=>auth.generatePasswordResetLink(email,value),
    generateSignInWithEmailLink:(email,value)=>auth.generateSignInWithEmailLink(email,value),
    confirmPasswordReset:async(code,password)=>{await toolkit('resetPassword',{oobCode:code,newPassword:password});},
    updatePassword:async(uid,password)=>{await auth.updateUser(uid,{password});},
    revokeRefreshTokens:uid=>auth.revokeRefreshTokens(uid),
   };
   const service=createAccountAuthService({store,provider,secret,origin:r.origin,sendMail:options.sendMail,clock});
   const mailReady=Boolean(options.sendMail)&&(Boolean(options.schedule)||env.ACCOUNT_SECURITY_TEST_MODE==='true');
   return{...r,projectId:auth.app?.options?.projectId,service,provider,secure,sessionName,deviceName,csrfName,secret,emailLink:env.ACCOUNT_EMAIL_LINK_ENABLED==='true'&&mailReady,passwordReset:env.ACCOUNT_PASSWORD_RESET_ENABLED==='true'&&mailReady};
  })().catch(error=>{cached=null;throw error;});
  return cached;
 }
 const ip=(req:Request)=>options.ipAddress?options.ipAddress(req):(req.ip||req.socket?.remoteAddress||'unknown');
 const setCookie=(r:any,name:string,value:string,ttl:number)=>`${name}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.max(0,Math.floor(ttl/1000))}${r.secure?'; Secure':''}`;
 const digest=(secret:string,value:string)=>crypto.createHmac('sha256',secret).update(value).digest('base64url');
 const equal=(a:string,b:string)=>a.length===b.length&&crypto.timingSafeEqual(Buffer.from(a),Buffer.from(b));
 function csrf(req:Request,r:any){const value=cookie(req.get('cookie')||'',r.csrfName),parts=value.split('.'),header=req.get('X-CSRF-Token')||'';return parts.length===3&&Number(parts[1])>clock()&&parts[0]===header&&equal(parts[2],digest(r.secret,parts[0]+'.'+parts[1]));}
 async function guard(req:Request,claims:AccountIdentity,value:{admin?:boolean;recent?:boolean;allowUnverified?:boolean}={}){const r=await runtime();return r.service.guard(cookie(req.get('cookie')||'',r.sessionName),claims,value);}
 async function acknowledgeMail(req:Request,res:any,r:any,kind:'reset'|'email'){
  const id=req.get('Idempotency-Key')||'';if(!/^[A-Za-z0-9_-]{16,128}$/.test(id))throw new AccountAuthError('INVALID_IDEMPOTENCY_KEY');
  const input={...req.body,idempotencyKey:id};
  if(kind==='reset')await r.service.requestReset(input,ip(req));else await r.service.requestEmailLink(input,ip(req));
  let release!:(run:boolean)=>void;const gate=new Promise<boolean>(resolve=>{release=resolve;}),work=gate.then(run=>run?r.service.runDue():undefined);
  let pinned=false;try{pinned=options.schedule?.(work)===true;}catch{/* No provider call has started. */}
  if(!pinned&&env.ACCOUNT_SECURITY_TEST_MODE!=='true'){release(false);await work;throw new AccountAuthError('EMAIL_NOT_CONFIGURED',503);}
  res.status(202).json({data:{accepted:true}});release(true);
  if(!pinned)await work; // Explicit emulator/local-test runtime stays alive.
  return res;
 }
 const middleware:RequestHandler=async(req,res,next)=>{
  if(!req.path.startsWith(base+'/'))return next();res.set(privateHeaders);
  try{
   if(req.path===base+'/config'&&req.method==='GET'){
    if(!enabled())return res.json({data:{enabled:false,emailLink:false,passwordReset:false}});
    const r=await runtime(),nonce=crypto.randomBytes(24).toString('base64url'),proof=nonce+'.'+(clock()+3600000),signed=proof+'.'+digest(r.secret,proof);
    res.append('Set-Cookie',setCookie(r,r.csrfName,signed,3600000));
    return res.json({data:{enabled:true,projectId:r.projectId,emailLink:r.emailLink,passwordReset:r.passwordReset,csrf:nonce,customerSessionHours:720,adminSessionHours:12,adminTotpRequired:true}});
   }
   const r=await runtime();
   if(req.method!=='POST')throw new AccountAuthError('METHOD_NOT_ALLOWED',405);
   if(req.get('Origin')!==r.origin||!(csrf(req,r)||options.validCapture?.(req,r)))throw new AccountAuthError('CSRF_REQUIRED',403);
   if(!req.is('application/json'))throw new AccountAuthError('JSON_REQUIRED',415);
   if(!req.body||typeof req.body!=='object'||Array.isArray(req.body)||Buffer.byteLength(JSON.stringify(req.body),'utf8')>16384)throw new AccountAuthError('INVALID_BODY');
   const path=req.path.slice(base.length),input=req.body;
   if(path==='/password-attempt')return res.json({data:await r.service.passwordAttempt(input,ip(req))});
   if(path==='/reset-request'||path==='/reset-complete'){if(!r.passwordReset)throw new AccountAuthError('EMAIL_NOT_CONFIGURED',503);if(path==='/reset-request')return await acknowledgeMail(req,res,r,'reset');await r.service.completeReset(input);return res.json({data:{completed:true}});}
   if(path==='/email-link-request'||path==='/email-link-redeem'){if(!r.emailLink)throw new AccountAuthError('EMAIL_NOT_CONFIGURED',503);if(path==='/email-link-request')return await acknowledgeMail(req,res,r,'email');return res.json({data:await r.service.redeemEmail(input)});}
   const current=cookie(req.get('cookie')||'',r.sessionName);
   if(path==='/logout'){await r.service.logout(current);res.append('Set-Cookie',setCookie(r,r.sessionName,'',0));return res.json({data:{completed:true}});}
   let claims:AccountIdentity;try{claims=await r.provider.verifyIdToken(token(req),true);}catch{throw new AccountAuthError('SESSION_REQUIRED',401);}
   if(path==='/session'){
    const session=await r.service.establish(input,claims,ip(req),cookie(req.get('cookie')||'',r.deviceName));
    res.append('Set-Cookie',setCookie(r,r.sessionName,session.token,session.expiresAt-clock()));res.append('Set-Cookie',setCookie(r,r.deviceName,session.device,30*86400000));
    return res.json({data:{expiresAt:session.expiresAt,role:session.role}});
   }
   if(path==='/logout-all')await r.service.logoutAll(current,claims);
   else if(path==='/password-change')await r.service.changePassword(current,claims,input,ip(req));
   else throw new AccountAuthError('NOT_FOUND',404);
   res.append('Set-Cookie',setCookie(r,r.sessionName,'',0));return res.json({data:{completed:true}});
  }catch(error){const known=error instanceof AccountAuthError;const language=typeof req.body?.language==='string'?req.body.language:req.get('X-Kraken-Language')||'de';return res.status(known?error.status:503).json({error:{code:known?error.code:'ACCOUNT_AUTH_UNAVAILABLE',message:securityError(language,known?error:{code:'ACCOUNT_AUTH_UNAVAILABLE'})}});}
 };
 return{middleware,guard,enabled,invalidate:async(uid:string,value:{deleting?:boolean}={})=>(await runtime()).service.invalidate(uid,value),runDue:async()=>{if(enabled())await(await runtime()).service.runDue();}};
}
