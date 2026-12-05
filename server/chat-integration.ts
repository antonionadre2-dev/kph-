import type {Express} from 'express';
import {createConnectedChatHandlers,createUnavailableChatHandlers} from './chat-production-runtime.ts';
import {validChatTestCapture} from './chat-test-runtime.ts';
import {createConnectedChatMailRoutes,CHAT_TEST_MAIL_WEBHOOK} from './chat-connected-routes.ts';
import {isChatProductionServerConfig} from './chat-production-config.ts';
import {createConnectedChatWhatsAppRoutes} from './chat-whatsapp-routes.ts';
import {createChatMaintenanceRoutes,claimChatTestRunnerInvocation,finishChatTestRunnerInvocation} from './chat-maintenance.ts';
import {runAccountMaintenance} from './account-maintenance.ts';
import {createChatMediaIngestRoutes} from './chat-media-ingest.ts';
import {createChatMediaRoutes} from './chat-media-routes.ts';

/** LIVE receiving remains disconnected. This exact public path is rejected
 * before body parsers/authentication without initializing any runtime/provider. */
function mountUnconfiguredLiveReceiving(app:Express){
 app.use((request,response,next)=>{
  if(request.path!==CHAT_TEST_MAIL_WEBHOOK)return next();
  response.set({'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'});
  return response.status(503).json({error:{code:'CHAT_RECEIVING_NOT_CONFIGURED'}});
 });
}
/** Construct every optional integration before mounting any of them. A partial
 * production configuration cannot leave half-registered routes or stop Kraken. */
export function createChatApplicationIntegration({env=process.env,getBookingRuntime}:{env?:NodeJS.ProcessEnv;getBookingRuntime:()=>Promise<any>}){
 try{
  const chat=createConnectedChatHandlers({env,getBookingRuntime});
  const mail=createConnectedChatMailRoutes({chatTest:chat,env});
  const whatsapp=createConnectedChatWhatsAppRoutes({chatTest:chat,env});
  const maintenance=createChatMaintenanceRoutes({config:chat.config,env,
   claimInvocation:async(nonce,now)=>{const runtime=await chat.getRuntime();return claimChatTestRunnerInvocation(runtime.db,runtime.config,nonce,now);},
   finishInvocation:async(nonce,summary,now)=>{const runtime=await chat.getRuntime();return finishChatTestRunnerInvocation(runtime.db,runtime.config,nonce,summary,now);},
   runEmail:mail.enabled||env.BOOKING_PHASE1_MAINTENANCE_ENABLED==='true'?async()=>{
    try{if(mail.enabled)await mail.runDue();}
    finally{
     // Chat delivery failures must not starve payment reminders. Either failure
     // still propagates to the existing signed invocation ledger as failed.
     if(env.BOOKING_PHASE1_MAINTENANCE_ENABLED==='true'){
      const runtime=await getBookingRuntime();
      if(!runtime.service)throw Error('BOOKING_MAINTENANCE_NOT_CONFIGURED');
      // Prepare distant reminders before the provider's 72-hour scheduling window.
      // The same signed, replay-protected ten-minute runner owns this handoff.
      await runtime.service.runDue({limit:6,deadlineAt:performance.now()+22000});
      await runAccountMaintenance(runtime);
     }
    }
   }:undefined,
   runWhatsApp:whatsapp.enabled?()=>whatsapp.runDue():undefined,
   runMedia:env.KRAKEN_CHAT_MEDIA_ENABLED==='true'?async()=>{const runtime=await chat.getRuntime();if(!runtime.media)throw Error('CHAT_MEDIA_NOT_CONFIGURED');const result=await runtime.media.maintenance({limit:100,...(runtime.mode==='live'?{budgetMs:30000}:{} )});if(result.failed)throw Error('CHAT_MEDIA_CLEANUP_INCOMPLETE');return result;}:undefined,
  });
  const options={getRuntime:chat.getRuntime,getAuth:chat.getAuth,validCapture:(request:any,runtime:any)=>validChatTestCapture(request,runtime.secret,Date.now())};
  const ingest=createChatMediaIngestRoutes(options),media=createChatMediaRoutes(options);
  return{
   config:chat.config,
   getRuntime:chat.getRuntime,
   mountEarly(app:Express){if(isChatProductionServerConfig(chat.config)||env.KRAKEN_CHAT_PRODUCTION_ENABLED==='true'||!chat.config&&env.VERCEL_ENV==='production')mountUnconfiguredLiveReceiving(app);mail.mountEarly(app);whatsapp.mountEarly(app);if(chat.config)app.use(ingest);maintenance.mountEarly(app);},
   mountAuthenticated(app:Express){app.use(media);app.use(chat.middleware);},
  };
 }catch(error){
  if(env.VERCEL_ENV!=='production'&&env.KRAKEN_CHAT_PRODUCTION_ENABLED!=='true')throw error;
  console.warn('[chat:production-config]',{code:'CHAT_OPTIONAL_CONFIGURATION_UNAVAILABLE'});
  const chat=createUnavailableChatHandlers();
  return{config:null,getRuntime:chat.getRuntime,mountEarly(app:Express){mountUnconfiguredLiveReceiving(app);},mountAuthenticated(app:Express){app.use(chat.middleware);}};
 }
}
