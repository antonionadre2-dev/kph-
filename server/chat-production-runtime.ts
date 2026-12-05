import {createKnownChatCustomerResolver,createKnownChatRecipientDirectory} from './chat-recipients.ts';
import type {RequestHandler} from 'express';
import {DashboardError} from './dashboard-domain.ts';
import {isStaffIdentity} from '../src/auth/access.ts';
import {readChatProductionServerConfig,assertChatServerDatabase} from './chat-production-config.ts';
import {createConnectedChatTestHandlers,validChatTestCapture} from './chat-test-runtime.ts';
import {createChatStore,type ChatStore} from './chat-store.ts';
import type {DashboardActor} from './dashboard-service.ts';
import {createChatService} from './chat-service.ts';
import {createChatHandler} from './chat-handler.ts';
import {readChatMediaConfig} from './chat-media-config.ts';
import {createChatSupabaseStorage} from './chat-media-supabase.ts';
import {createChatMediaService} from './chat-media-service.ts';

const normalize=(value:unknown)=>typeof value==='string'?value.trim().toLowerCase():'';
/** Refresh identity on every API operation; never trust a browser role or stale email. */
export function createChatProductionAuth(provider:any){
 async function getUser(uid:string){
  if(!/^[-_A-Za-z0-9]{1,128}$/.test(uid||''))throw new DashboardError('SESSION_REQUIRED',401);
  const user=await provider.getUser(uid);
  if(!user||user.uid!==uid||user.disabled||user.emailVerified!==true||!normalize(user.email))throw new DashboardError('SESSION_REQUIRED',401);
  return user;
 }
 return{
  getUser,
  async getUserByEmail(email:string){const user=await provider.getUserByEmail(normalize(email));const fresh=await getUser(user?.uid);if(normalize(fresh.email)!==normalize(email))throw new DashboardError('SESSION_REQUIRED',401);return fresh;},
  async verifyIdToken(token:string,checkRevoked:boolean){
   if(checkRevoked!==true)throw new DashboardError('SESSION_REQUIRED',401);
   const claims=await provider.verifyIdToken(token,true),user=await getUser(claims?.uid);
   if(claims.email_verified!==true||normalize(claims.email)!==normalize(user.email))throw new DashboardError('SESSION_REQUIRED',401);
   return{...claims,uid:user.uid,email:normalize(user.email),email_verified:true,name:typeof user.displayName==='string'?user.displayName.slice(0,120):claims.name,admin:isStaffIdentity({email:user.email,emailVerified:true,admin:user.customClaims?.admin===true})};
  },
 };
}

/** Staff may start a conversation only for a verified customer already belonging
 * to Kraken. An arbitrary Firebase account from the shared project is insufficient. */
export function createProductionChatCustomerResolver(store:Pick<ChatStore,'get'>,auth:{getUser(uid:string):Promise<any>}){
 return createKnownChatCustomerResolver(store,auth,false);
}

/** TEST stays isolated. Production uses the existing booking Firebase app and identities. */
export function createConnectedChatHandlers(options:{env?:NodeJS.ProcessEnv;getBookingRuntime:()=>Promise<any>;getFirebaseAuth?:()=>Promise<any>;clock?:()=>number}){
 const env=options.env||process.env,clock=options.clock||Date.now;
 let production;
 try{production=readChatProductionServerConfig(env);}catch{
  console.warn('[chat:production-config]',{code:'CHAT_PRODUCTION_CONFIGURATION_REQUIRED'});
  return createUnavailableChatHandlers();
 }
 if(!production)return createConnectedChatTestHandlers(options);
 let initialized:Promise<any>|null=null;
 const getRuntime=()=>initialized||=(async()=>{
  const booking=await options.getBookingRuntime();
  if(!booking?.service||booking.mode!=='live'||booking.origin!==production.origin||booking.secret?.length<32||!booking.db)throw new DashboardError('CHAT_PRODUCTION_NOT_READY',503);
  assertChatServerDatabase(production,booking.db);
  let provider:any;
  if(options.getFirebaseAuth)provider=await options.getFirebaseAuth();
  else{
   const[{getApps},{getAuth}]=await Promise.all([import('firebase-admin/app'),import('firebase-admin/auth')]);
   const app=getApps().find(value=>value.name==='kraken-booking');
   if(!app||app.options.projectId!==production.projectId)throw new DashboardError('CHAT_PRODUCTION_PROJECT_MISMATCH',503);
   provider=getAuth(app);
  }
  if(provider?.app?.options?.projectId&&provider.app.options.projectId!==production.projectId)throw new DashboardError('CHAT_PRODUCTION_PROJECT_MISMATCH',503);
  const auth=createChatProductionAuth(provider),store=createChatStore(booking.db,production);
  const resolveCustomer=createProductionChatCustomerResolver(store,auth);
  const chat=createChatService({store,mode:'live',productionConfig:production,clock,resolveCustomer,recipientDirectory:createKnownChatRecipientDirectory(store,resolveCustomer,false)});
  const mediaConfig=readChatMediaConfig(env,production);
  const mediaStorage=mediaConfig?createChatSupabaseStorage(mediaConfig):null;
  const media=mediaConfig&&mediaStorage?createChatMediaService({store,storage:mediaStorage,config:mediaConfig,clock}):null;
  return{chat,media,mediaConfig,mediaStorage,mediaStore:store,auth,db:booking.db,origin:production.origin,mode:'live' as const,config:production,secret:booking.secret,sendEmail:booking.sendEmail,emailReady:booking.emailReady};
 })();
 const getAuth=async()=>(await getRuntime()).auth;
 const handler=createChatHandler({getRuntime,getAuth,validCapture:(request,runtime)=>validChatTestCapture(request,runtime.secret,clock()),clock});
 const middleware:RequestHandler=(request,response,next)=>{
  if(request.path==='/api/kraken-dashboard/chat/config'&&request.method==='GET'){
   response.set({'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer'});
   return response.json({data:production});
  }
  // The production chat does not intercept bookings, payments or other dashboard routes.
  if(['/api/kraken-dashboard/chat','/api/kraken-dashboard/chat/messages','/api/kraken-dashboard/chat/read','/api/kraken-dashboard/chat/preferences','/api/kraken-dashboard/chat/settings','/api/kraken-dashboard/chat/recipients','/api/kraken-dashboard/chat/photos','/api/kraken-dashboard/chat/admin-queue'].includes(request.path))return handler(request,response,next);
  return next();
 };
 return{config:production,middleware,getRuntime,getAuth};
}

/** Optional chat failures never prevent the public site or booking API from starting. */
export function createUnavailableChatHandlers(){
 const unavailable=()=>Promise.reject(new DashboardError('CHAT_UNAVAILABLE',503));
 const middleware:RequestHandler=(request,response,next)=>{
  if(request.path!=='/api/kraken-dashboard/chat'&&!request.path.startsWith('/api/kraken-dashboard/chat/'))return next();
  response.set({'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer'});
  return response.status(503).json({error:{code:'CHAT_UNAVAILABLE',message:'Chat is temporarily unavailable.',fields:{}}});
 };
 return{config:null,middleware,getRuntime:unavailable,getAuth:unavailable};
}
