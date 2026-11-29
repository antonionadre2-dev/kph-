import crypto from 'node:crypto';
import type { AccountAuthStore, SecurityRecord } from './account-auth-store.ts';

export class AccountAuthError extends Error { constructor(public code: string, public status = 400) { super(code); } }
export type AccountIdentity = { uid: string; email?: string; email_verified?: boolean; admin?: unknown; auth_time: number; firebase?: { sign_in_provider?: string; sign_in_second_factor?: string } };
export type AccountMail = { kind: 'password_reset' | 'email_link' | 'new_device'; email: string; language: string; url?: string; expiresAt?: number; idempotencyKey: string };
export interface AccountProvider {
 verifyIdToken(token: string, revoked: boolean): Promise<AccountIdentity>;
 verifyPassword(email: string, password: string): Promise<{ uid?: string; email: string }>;
 getUserByEmail(email: string): Promise<{ uid: string; email?: string; disabled?: boolean } | null>;
 generatePasswordResetLink(email: string, options: any): Promise<string>;
 generateSignInWithEmailLink(email: string, options: any): Promise<string>;
 confirmPasswordReset(code: string, password: string): Promise<void>;
 updatePassword(uid: string, password: string): Promise<void>;
 revokeRefreshTokens(uid: string): Promise<void>;
}
export const ACCOUNT_CUSTOMER_SESSION_MS = 30 * 86400000;
export const ACCOUNT_ADMIN_SESSION_MS = 12 * 3600000;
export const ACCOUNT_RECENT_MS = 5 * 60000;
const ATTEMPT_MS = 15 * 60000, ATTEMPT_LIMIT = 5;
const emailValue = (value: unknown) => typeof value === 'string' && value.length <= 254 && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value.trim()) ? value.trim().toLowerCase() : '';
const languageValue = (value: unknown) => typeof value === 'string' && ['de', 'en', 'es', 'fr', 'it', 'pt'].includes(value) ? value : 'de';
const passwordValue = (value: unknown, fresh = false) => typeof value === 'string' && value.length >= (fresh ? 8 : 1) && value.length <= 4096;
const random = () => crypto.randomBytes(32).toString('base64url');
const capability = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);

export function createAccountAuthService({store, provider, secret, origin, sendMail, clock = Date.now}:{store:AccountAuthStore;provider:AccountProvider;secret:string;origin:string;sendMail?:(mail:AccountMail)=>Promise<unknown>;clock?:()=>number}) {
 if (secret.length < 32) throw new AccountAuthError('ACCOUNT_SECURITY_NOT_CONFIGURED', 503);
 const publicOrigin = new URL(origin); if(publicOrigin.pathname !== '/' || !['https:', 'http:'].includes(publicOrigin.protocol) || publicOrigin.username || publicOrigin.password) throw Error('INVALID_ACCOUNT_ORIGIN');
 const key = (value: string) => crypto.createHmac('sha256', secret).update(value).digest('base64url');
 const userKey = (uid: string) => `user:${key(uid)}`;
 const capKey = (token: string) => `cap:${key(token)}`;
 const sessionKey = (token: string) => `session:${key(token)}`;
 function seal(value: string) { const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',crypto.createHash('sha256').update(secret).digest(),iv);const bytes=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);return Buffer.concat([iv,cipher.getAuthTag(),bytes]).toString('base64url'); }
 function unseal(value: string) { const bytes=Buffer.from(value,'base64url'),decipher=crypto.createDecipheriv('aes-256-gcm',crypto.createHash('sha256').update(secret).digest(),bytes.subarray(0,12));decipher.setAuthTag(bytes.subarray(12,28));return Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]).toString('utf8'); }
 async function reserve(email:string, ip:string, purpose='password') {
  const now=clock(), nonce=random(), keys=[`rate:${key(`${purpose}:email:${email}`)}`,`rate:${key(`${purpose}:ip:${ip}`)}`];
  await store.transact(keys, rows=>{
   const writes:Record<string,SecurityRecord>={};
   for(const id of keys){const old=rows[id],row=old&&old.expiresAt>now?old:{failures:0,pending:{},expiresAt:now+ATTEMPT_MS};const pending=Object.fromEntries(Object.entries(row.pending||{}).filter(([,until])=>typeof until==='number'&&until>now));if(row.failures+Object.keys(pending).length>=ATTEMPT_LIMIT)throw new AccountAuthError('TOO_MANY_ATTEMPTS',429);writes[id]={...row,pending:{...pending,[nonce]:now+60000}};}
   return{result:null,writes};
  });
  return async(failed:boolean)=>store.transact(keys,rows=>{const writes:Record<string,SecurityRecord>={};for(const id of keys){const row=rows[id];if(!row||!row.pending?.[nonce])continue;const pending={...row.pending};delete pending[nonce];writes[id]={...row,pending,failures:row.failures+(failed?1:0)};}return{result:null,writes};});
 }
 async function putCap(kind:string, fields:SecurityRecord, ttl:number) {const token=random(),id=capKey(token);await store.transact([id],()=>({result:null,writes:{[id]:{kind,...fields,createdAt:clock(),expiresAt:clock()+ttl,used:false}}}));return token;}
 async function takeCap(token:unknown,kind:string, check:(value:SecurityRecord)=>boolean=()=>true) {
  if(!capability(token))throw new AccountAuthError('LINK_UNAVAILABLE',404);const id=capKey(token);
  return store.transact([id],rows=>{const row=rows[id];if(!row||row.kind!==kind||row.used||row.expiresAt<=clock()||!check(row))throw new AccountAuthError('LINK_UNAVAILABLE',404);return{result:row,writes:{[id]:{...row,used:true,usedAt:clock()}}};});
 }
 async function enqueue(mail:SecurityRecord&{idempotencyKey:string}) {const id=`mail:${key(mail.idempotencyKey)}`;await store.transact([id],rows=>({result:null,writes:rows[id]?{}:{[id]:{...mail,status:'queued',createdAt:clock(),attempts:0}}}));}
 async function runDue(options:{onlyKey?:string}={}) {
  if(!sendMail)return;
  const selected=options.onlyKey?[{key:options.onlyKey,value:await store.get(options.onlyKey)}]:await store.queuedMail(10);
  for(const item of selected){
   let row=await store.transact([item.key],rows=>{const r=rows[item.key];if(!r||r.status!=='queued')return{result:null};if(r.expiresAt&&r.expiresAt<=clock())return{result:null,writes:{[item.key]:{...r,status:'cancelled'}}};return{result:r,writes:{[item.key]:{...r,status:'sending',startedAt:clock()}}};});
   if(!row)continue;
   let providerStarted=false;
   try{
    if(row.kind==='prepare_reset'||row.kind==='prepare_email'){
     const user=await provider.getUserByEmail(row.email);
     if(!user||user.disabled){await store.transact([item.key],rows=>({result:null,writes:{[item.key]:{...rows[item.key],status:'ignored'}}}));continue;}
     const kind=row.kind==='prepare_reset'?'reset':'email',ttl=kind==='reset'?3600000:15*60000;
     const raw=kind==='reset'?await provider.generatePasswordResetLink(row.email,{url:new URL('/login',origin).href}):await provider.generateSignInWithEmailLink(row.email,{url:new URL('/customer-access',origin).href,handleCodeInApp:true});
     const parsed=new URL(raw);if(parsed.protocol!=='https:'&&parsed.hostname!=='127.0.0.1'&&parsed.hostname!=='localhost')throw Error('UNSAFE_PROVIDER_LINK');const code=parsed.searchParams.get('oobCode');if(!code)throw Error('INVALID_PROVIDER_LINK');
     const token=await putCap(kind,{uid:user.uid,emailHash:key(row.email),providerLink:seal(raw),providerCode:seal(code)},ttl);
     const url=new URL(kind==='reset'?'/login':'/customer-access',origin);url.searchParams.set('lang',row.language);url.hash=`${kind}=${token}`;
     row={...row,kind:kind==='reset'?'password_reset':'email_link',url:seal(url.href),expiresAt:clock()+ttl};
     await store.transact([item.key],rows=>({result:null,writes:{[item.key]:{...rows[item.key],...row,status:'sending'}}}));
    }
    providerStarted=true;
    await sendMail({kind:row.kind,email:row.email,language:row.language,url:row.url?unseal(row.url):undefined,expiresAt:row.expiresAt,idempotencyKey:row.idempotencyKey});
    await store.transact([item.key],rows=>({result:null,writes:{[item.key]:{...rows[item.key],status:'sent',sentAt:clock()}}}));
   }catch{await store.transact([item.key],rows=>({result:null,writes:{[item.key]:{...rows[item.key],status:providerStarted?'delivery_unknown':'preparation_failed'}}}));}
  }
 }
 async function requestLink(kind:'reset'|'email',input:any,ip:string) {
  const email=emailValue(input?.email);if(!email)throw new AccountAuthError('INVALID_EMAIL');if(!sendMail)throw new AccountAuthError('EMAIL_NOT_CONFIGURED',503);
  const requestId=typeof input.idempotencyKey==='string'&&/^[A-Za-z0-9_-]{16,128}$/.test(input.idempotencyKey)?input.idempotencyKey:random();
  const idempotencyKey=`${kind}:${key(email+':'+requestId)}`;
  if(await store.get(`mail:${key(idempotencyKey)}`))return;
  const finish=await reserve(email,ip,kind);await finish(true);
  // Always enqueue before user lookup. Both existent and absent accounts receive
  // their HTTP acknowledgement before provider lookup/generation/delivery.
  await enqueue({kind:kind==='reset'?'prepare_reset':'prepare_email',email,language:languageValue(input.language),expiresAt:clock()+(kind==='reset'?3600000:15*60000),idempotencyKey});
 }
 async function invalidate(uid:string,options:{deleting?:boolean}={}) {const id=userKey(uid);await store.transact([id],rows=>({result:null,writes:{[id]:{...rows[id],revokedAt:clock(),version:(rows[id]?.version||0)+1,...(options.deleting?{deleting:true}:{})}}}));}
 function identity(claims:AccountIdentity) {
  if(!claims||typeof claims.uid!=='string'||!emailValue(claims.email)||!Number.isFinite(claims.auth_time))throw new AccountAuthError('SESSION_REQUIRED',401);
  const admin=claims.admin===true;
  if(admin&&(claims.email_verified!==true||claims.firebase?.sign_in_second_factor!=='totp'))throw new AccountAuthError('TOTP_REQUIRED',403);
  return{uid:claims.uid,email:emailValue(claims.email),admin,role:admin?'admin':'customer' as 'admin'|'customer'};
 }
 async function guard(token:unknown,claims:AccountIdentity,options:{admin?:boolean;recent?:boolean;allowUnverified?:boolean}={}) {
  const who=identity(claims);if(!capability(token))throw new AccountAuthError('SESSION_REQUIRED',401);
  const row=await store.get(sessionKey(token)),account=await store.get(userKey(who.uid));
  if(account?.deleting)throw new AccountAuthError('ACCOUNT_DELETING',403);
  if(!row||row.uid!==who.uid||row.role!==who.role||row.revoked||row.expiresAt<=clock()||row.version!==(account?.version||0))throw new AccountAuthError('SESSION_EXPIRED',401);
  if(!options.allowUnverified&&claims.email_verified!==true)throw new AccountAuthError('EMAIL_VERIFICATION_REQUIRED',403);
  if(options.admin&&!who.admin)throw new AccountAuthError('FORBIDDEN',403);
  if(options.recent&&(clock()-claims.auth_time*1000>ACCOUNT_RECENT_MS||clock()-row.reauthenticatedAt>ACCOUNT_RECENT_MS))throw new AccountAuthError('REAUTH_REQUIRED',403);
  return{uid:who.uid,role:who.role,sessionId:key(token),expiresAt:row.expiresAt,reauthenticatedAt:row.reauthenticatedAt};
 }
 return {
  runDue, invalidate, guard, key,
  async passwordAttempt(input:any,ip:string){const email=emailValue(input?.email);if(!email||!passwordValue(input?.password))throw new AccountAuthError('INVALID_CREDENTIALS',401);const finish=await reserve(email,ip);let result:{uid?:string;email:string};try{result=await provider.verifyPassword(email,input.password);if(emailValue(result.email)!==email)throw Error();}catch(error){const infrastructure=error instanceof AccountAuthError&&error.status>=500;await finish(!infrastructure);if(infrastructure)throw error;throw new AccountAuthError('INVALID_CREDENTIALS',401);}await finish(false);return{ticket:await putCap('password',{emailHash:key(email),uid:result.uid||null,ipHash:key(ip)},ACCOUNT_RECENT_MS)};},
  requestReset:(input:any,ip:string)=>requestLink('reset',input,ip),
  requestEmailLink:(input:any,ip:string)=>requestLink('email',input,ip),
  async completeReset(input:any){if(!passwordValue(input?.password,true))throw new AccountAuthError('PASSWORD_TOO_SHORT');const cap=await takeCap(input?.token,'reset');await invalidate(cap.uid);await provider.confirmPasswordReset(unseal(cap.providerCode),input.password);await provider.revokeRefreshTokens(cap.uid);},
  async redeemEmail(input:any){const email=emailValue(input?.email);const cap=await takeCap(input?.token,'email',row=>row.emailHash===key(email));return{providerLink:unseal(cap.providerLink),ticket:await putCap('email_proof',{uid:cap.uid,emailHash:key(email)},Math.min(ACCOUNT_RECENT_MS,cap.expiresAt-clock()))};},
  async establish(input:any,claims:AccountIdentity,ip:string,device:unknown){
   const who=identity(claims),age=clock()-claims.auth_time*1000;if(age< -30000||age>ACCOUNT_RECENT_MS)throw new AccountAuthError('REAUTH_REQUIRED',403);
   if(input?.mode==='password'||input?.mode==='email')await takeCap(input.ticket,input.mode==='password'?'password':'email_proof',row=>row.emailHash===key(who.email)&&(!row.uid||row.uid===who.uid)&&(!row.ipHash||row.ipHash===key(ip))&&claims.auth_time*1000>=row.createdAt-5000);
   else if(input?.mode!=='google'||claims.firebase?.sign_in_provider!=='google.com')throw new AccountAuthError('INVALID_AUTH_FLOW',401);
   const now=clock(),token=random(),id=sessionKey(token),u=userKey(who.uid),deviceToken=capability(device)?device:random(),d=`device:${key(who.uid+':'+deviceToken)}`,mailKey=`mail:${key('device:'+who.uid+':'+deviceToken)}`;
   const expiresAt=now+(who.admin?ACCOUNT_ADMIN_SESSION_MS:ACCOUNT_CUSTOMER_SESSION_MS);
   await store.transact([id,u,d,mailKey],rows=>{if(rows[u]?.deleting)throw new AccountAuthError('ACCOUNT_DELETING',403);const writes:Record<string,SecurityRecord>={[id]:{uid:who.uid,role:who.role,createdAt:now,reauthenticatedAt:now,expiresAt,version:rows[u]?.version||0},[d]:{uid:who.uid,seenAt:now}};if(who.admin&&!rows[d]&&sendMail)writes[mailKey]={kind:'new_device',email:who.email,language:languageValue(input.language),idempotencyKey:mailKey,status:'queued',createdAt:now};return{result:null,writes};});
   if(who.admin)await runDue({onlyKey:mailKey});return{token,device:deviceToken,expiresAt,role:who.role};
  },
  async logout(token:unknown){if(!capability(token))return;const id=sessionKey(token);await store.transact([id],rows=>({result:null,writes:rows[id]?{[id]:{...rows[id],revoked:true}}:{}}));},
  async logoutAll(token:unknown,claims:AccountIdentity){await guard(token,claims,{recent:true});await invalidate(claims.uid);await provider.revokeRefreshTokens(claims.uid);},
  async changePassword(token:unknown,claims:AccountIdentity,input:any,ip:string){await guard(token,claims,{recent:true});if(!passwordValue(input?.newPassword,true))throw new AccountAuthError('PASSWORD_TOO_SHORT');const email=emailValue(claims.email),finish=await reserve(email,ip);try{if(!passwordValue(input?.currentPassword))throw Error();const person=await provider.verifyPassword(email,input.currentPassword);if(person.uid&&person.uid!==claims.uid)throw Error();await finish(false);}catch{await finish(true);throw new AccountAuthError('INVALID_CREDENTIALS',401);}await invalidate(claims.uid);await provider.updatePassword(claims.uid,input.newPassword);await provider.revokeRefreshTokens(claims.uid);},
 };
}
