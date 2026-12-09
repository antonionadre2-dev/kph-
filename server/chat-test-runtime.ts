import {createKnownChatCustomerResolver,createKnownChatRecipientDirectory} from './chat-recipients.ts';
import crypto from 'node:crypto';
import type {Request,RequestHandler} from 'express';
import {DashboardError} from './dashboard-domain.ts';
import {createChatStore} from './chat-store.ts';
import {createChatService} from './chat-service.ts';
import {createChatHandler} from './chat-handler.ts';
import {readChatMediaConfig} from './chat-media-config.ts';
import {createChatMediaService} from './chat-media-service.ts';
import {createChatSupabaseStorage} from './chat-media-supabase.ts';
import {readChatWhatsAppTestPolicy} from './chat-whatsapp-connected-policy.ts';
import {assertChatCloudTestDatabase,chatTestPublicCapability,readChatCloudTestServerConfig} from './chat-test-config.ts';

const base='/api/kraken-dashboard/chat',paths=new Set([base,base+'/messages',base+'/read',base+'/preferences',base+'/settings',base+'/recipients',base+'/photos',base+'/admin-queue']);
const normalizeEmail=(value:unknown)=>typeof value==='string'?value.trim().toLowerCase():'';
const privateHeaders={'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer'};
const credentialErrors=new Set(['auth/argument-error','auth/invalid-argument','auth/invalid-id-token','auth/id-token-expired','auth/id-token-revoked','auth/user-disabled','auth/user-not-found']);
type ChatTestFailurePhase='booking'|'database'|'auth_import'|'auth_app'|'auth_create'|'auth_project'|'service'|'token_verify'|'user_lookup'|'identity_check';
const diagnosticCodes=new Set([...credentialErrors,'SESSION_REQUIRED','CHAT_TEST_ACCOUNT_FORBIDDEN','CHAT_TEST_NOT_READY','CHAT_TEST_PROJECT_MISMATCH','CHAT_TEST_DATABASE_MISMATCH','auth/insufficient-permission','auth/invalid-credential','auth/internal-error','auth/network-request-failed','app/invalid-credential','app/network-error','app/network-timeout','ERR_MODULE_NOT_FOUND','MODULE_NOT_FOUND','ERR_PACKAGE_PATH_NOT_EXPORTED','ERR_REQUIRE_ESM','ERR_REQUIRE_ASYNC_MODULE','ERR_DLOPEN_FAILED','ENOTFOUND','ECONNRESET','ETIMEDOUT','UNABLE_TO_VERIFY_LEAF_SIGNATURE']);
const diagnosticNames=new Set(['Error','TypeError','RangeError','AggregateError','DashboardError','FirebaseAppError','FirebaseAuthError','ChatTestConfigurationError','GoogleAuthError']);
/** Closed fields only: provider messages can contain credentials or account data. */
export function chatTestFailureDiagnostic(phase:ChatTestFailurePhase,error:any){
  const message=typeof error?.message==='string'?error.message:'';
  return{phase,error:{name:diagnosticNames.has(error?.name)?error.name:null,code:diagnosticCodes.has(error?.code)?error.code:typeof error?.code==='number'&&[3,4,5,7,8,9,13,14,16].includes(error.code)?error.code:null},category:{missingModule:/Cannot find (?:module|package)|does not provide an export/.test(message),keyFormat:/private key|PEM|DECODER|unsupported.*key/i.test(message),network:/fetch failed|ECONN|ENOTFOUND|timed?\s*out|network request/i.test(message),permission:/permission|insufficient|unauthori[sz]ed/i.test(message),token:/signature|audience|issuer|JWT/i.test(message)}};
}
type ChatTestDiagnostic=ReturnType<typeof chatTestFailureDiagnostic>;
/** Existing signed same-site capture cookie; no second session or role system. */
export function validChatTestCapture(request:Pick<Request,'get'>,secret:string,now:number):boolean {
  try{
    const match=/(?:^|;\s*)kraken_capture=([^;]+)/.exec(request.get('cookie')||'');if(!match||secret.length<32)return false;
    const parts=decodeURIComponent(match[1]).split('.');if(parts.length!==3||!/^[-_A-Za-z0-9]{24,100}$/.test(parts[0])||!/^\d{13}$/.test(parts[1])||Number(parts[1])<=now||Number(parts[1])>now+3600000)return false;
    const actual=Buffer.from(parts[2]),expected=Buffer.from(crypto.createHmac('sha256',secret).update(parts[0]+'.'+parts[1]).digest('base64url'));
    return actual.length===expected.length&&crypto.timingSafeEqual(actual,expected);
  }catch{return false;}
}
/** A cloud TEST session must still belong to a current, verified allowlisted user. */
export function createChatTestAuth(provider:{verifyIdToken(token:string,checkRevoked:boolean):Promise<any>;getUser(uid:string):Promise<any>;getUserByEmail?(email:string):Promise<any>},allowedEmails:readonly string[],diagnostic?:(entry:ChatTestDiagnostic)=>void){
  async function currentUser(uid:string){
    if(!/^[-_A-Za-z0-9]{1,128}$/.test(uid||''))throw new DashboardError('SESSION_REQUIRED',401);
    const fresh=await provider.getUser(uid);
    if(!fresh||fresh.uid!==uid||fresh.disabled===true||fresh.emailVerified!==true)throw new DashboardError('SESSION_REQUIRED',401);
    if(!allowedEmails.includes(normalizeEmail(fresh.email)))throw new DashboardError('CHAT_TEST_ACCOUNT_FORBIDDEN',403);
    return fresh;
  }
  return{
    async getUserByEmail(email:string){
      const normalized=normalizeEmail(email);
      if(!allowedEmails.includes(normalized)||!provider.getUserByEmail)throw new DashboardError('CHAT_TEST_ACCOUNT_FORBIDDEN',403);
      const user=await provider.getUserByEmail(normalized),fresh=await currentUser(user?.uid);
      if(normalizeEmail(fresh.email)!==normalized)throw new DashboardError('CHAT_TEST_ACCOUNT_FORBIDDEN',403);
      return fresh;
    },
    async getUser(uid:string){try{return await currentUser(uid);}catch(error){diagnostic?.(chatTestFailureDiagnostic('user_lookup',error));throw error;}},
    async verifyIdToken(token:string,checkRevoked:boolean){
      let phase:ChatTestFailurePhase='token_verify';
      try{
        if(checkRevoked!==true)throw new DashboardError('SESSION_REQUIRED',401);
        const claims=await provider.verifyIdToken(token,true);phase='user_lookup';const fresh=await currentUser(claims?.uid);phase='identity_check';
        if(claims.email_verified!==true||normalizeEmail(claims.email)!==normalizeEmail(fresh.email))throw new DashboardError('SESSION_REQUIRED',401);
        if(claims.admin===true&&normalizeEmail(fresh.email)!=='antonionadre2@gmail.com')throw new DashboardError('CHAT_TEST_ACCOUNT_FORBIDDEN',403);
        // The connected pilot has one approved owner. An unexpected custom claim
        // on its customer alias must not expand this TEST role policy.
        return{...claims,admin:normalizeEmail(fresh.email)==='antonionadre2@gmail.com',uid:fresh.uid,email:normalizeEmail(fresh.email),email_verified:true,name:typeof fresh.displayName==='string'?fresh.displayName.slice(0,120):claims.name};
      }catch(error){diagnostic?.(chatTestFailureDiagnostic(phase,error));throw error;}
    },
  };
}
/** Connection is opt-in, restricted to a separate project and never production. */
export function createConnectedChatTestHandlers({env=process.env,getBookingRuntime,getFirebaseAuth,clock=Date.now,onDiagnostic}:{env?:NodeJS.ProcessEnv;getBookingRuntime:()=>Promise<any>;getFirebaseAuth?:()=>Promise<any>;clock?:()=>number;onDiagnostic?:(entry:ChatTestDiagnostic)=>void}){
  const config=readChatCloudTestServerConfig(env);
  const diagnostic=(entry:ChatTestDiagnostic)=>{if(config){if(onDiagnostic)onDiagnostic(entry);else console.warn('[chat:test]',entry);}};
  let initialized:Promise<any>|null=null;
  const getRuntime=()=>initialized||=(async()=>{
    if(!config)throw new DashboardError('CHAT_TEST_ONLY',503);
    let phase:ChatTestFailurePhase='booking';
    try{
    const booking=await getBookingRuntime();
    if(!booking?.service||booking.mode!=='test'||booking.origin!==config.origin||booking.secret?.length<32||!booking.db)throw new DashboardError('CHAT_TEST_NOT_READY',503);
    phase='database';
    assertChatCloudTestDatabase(config,booking.db);
    let provider:any;
    if(getFirebaseAuth)provider=await getFirebaseAuth();
    else{
      phase='auth_import';
      const[{getApps},{getAuth}]=await Promise.all([import('firebase-admin/app'),import('firebase-admin/auth')]);
      phase='auth_app';
      const app=getApps().find(value=>value.name==='kraken-booking');
      if(!app||app.options.projectId!==config.projectId)throw new DashboardError('CHAT_TEST_PROJECT_MISMATCH',503);
      phase='auth_create';
      provider=getAuth(app);
    }
    phase='auth_project';
    if(provider?.app?.options?.projectId&&provider.app.options.projectId!==config.projectId)throw new DashboardError('CHAT_TEST_PROJECT_MISMATCH',503);
    phase='service';
    const auth=createChatTestAuth(provider,config.allowedEmails,diagnostic),store=createChatStore(booking.db,config);
    const whatsappPolicy=readChatWhatsAppTestPolicy(config,env,clock());
    const resolveCustomer=createKnownChatCustomerResolver(store,auth,true);
    const chat=createChatService({store,mode:'test',clock,whatsappPolicy,resolveCustomer,recipientDirectory:createKnownChatRecipientDirectory(store,resolveCustomer,true)});
    const mediaConfig=readChatMediaConfig(env,config);
    let media:ReturnType<typeof createChatMediaService>|null=null;
    let mediaStorage:ReturnType<typeof createChatSupabaseStorage>|null=null;
    if(mediaConfig){
      mediaStorage=createChatSupabaseStorage(mediaConfig);
      media=createChatMediaService({store,storage:mediaStorage,config:mediaConfig,clock});
    }
    return{chat,media,mediaConfig,mediaStorage,mediaStore:store,auth,db:booking.db,origin:config.origin,mode:'test' as const,config,secret:booking.secret};
    }catch(error){diagnostic(chatTestFailureDiagnostic(phase,error));throw error;}
  })();
  const getAuth=async()=>(await getRuntime()).auth;
  const handler=createChatHandler({getRuntime,getAuth,validCapture:(request,runtime)=>validChatTestCapture(request,runtime.secret,clock()),clock});
  const middleware:RequestHandler=async(request,response,next)=>{
    if(!config)return next();
    // The entire isolated preview stays outside search results, including HTML.
    response.set({'X-Robots-Tag':'noindex, nofollow'});
    if(request.path===base+'/config'&&request.method==='GET'){response.set(privateHeaders);return response.json({data:chatTestPublicCapability(config)});}
    if(request.path==='/api/kraken-dashboard/access/config'&&request.method==='GET')return next();
    // Enabled provider/runner endpoints authenticate before this middleware.
    // An unregistered maintenance path must still require an account session.
    if([base+'/email/webhook',base+'/email/maintenance'].includes(request.path))return next();
    if(env.KRAKEN_CHAT_TEST_WHATSAPP_ENABLED==='true'&&[base+'/whatsapp/webhook',base+'/whatsapp/maintenance'].includes(request.path))return next();
    if(env.KRAKEN_CHAT_TEST_SCHEDULER_ENABLED==='true'&&request.path===base+'/maintenance')return next();
    if(paths.has(request.path))return handler(request,response,next);
    const bookingRequest=request.method==='POST'&&request.path==='/api/booking/requests';
    const bookingRead=request.method==='GET'&&/^\/api\/booking\/requests\/[-_A-Za-z0-9]{1,128}$/.test(request.path);
    if(env.KRAKEN_BOOKING_TEST_EMAIL_ENABLED==='true'&&(bookingRequest||bookingRead)){
      const booking=await getBookingRuntime();
      if(booking.mode==='test'&&booking.bookingTestEmail)return next();
    }
    if(/^\/api\/(?:booking(?:\/|$)|customer(?:\/|$)|recovery(?:\/|$)|bookings\/activity(?:\/|$))/.test(request.path)&&!(request.path==='/api/booking/config'&&request.method==='GET')){
      response.set(privateHeaders);return response.status(403).json({error:{code:'CHAT_TEST_CHAT_ONLY',message:'This TEST environment is restricted to the account chat.',fields:{}}});
    }
    if(!request.path.startsWith('/api/kraken-dashboard/'))return next();
    response.set(privateHeaders);
    try{
      const token=/^Bearer ([A-Za-z0-9_.-]{20,8192})$/.exec(request.get('Authorization')||'')?.[1];
      if(!token)throw new DashboardError('SESSION_REQUIRED',401);
      await(await getAuth()).verifyIdToken(token,true);
      if(request.method==='POST'&&/^\/api\/kraken-dashboard\/bookings\/[-_A-Za-z0-9]{1,128}\/messages$/.test(request.path))return response.status(409).json({error:{code:'CHAT_USE_CONVERSATION',message:'Use the account chat.',fields:{}}});
      return next();
    }catch(error:any){
      const known=error instanceof DashboardError,credential=credentialErrors.has(error?.code);
      return response.status(known?error.status:credential?401:503).json({error:{code:known?error.code:credential?'SESSION_REQUIRED':'CHAT_TEST_NOT_READY',message:'TEST account access could not be completed.',fields:{}}});
    }
  };
  return{config,middleware,getRuntime,getAuth};
}
