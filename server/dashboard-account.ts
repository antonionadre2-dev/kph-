import type {AccountSettings} from '../src/dashboard/types.ts';
import {DashboardError} from './dashboard-domain.ts';
import {intakeIdentityId,INTAKE_CUSTOMER_COLLECTION,INTAKE_CUSTOMER_COUNTERS} from './booking-intake-snapshot.ts';
export const ACCOUNT_DELETIONS='kraken_account_deletions';
export const ACCOUNT_SETTINGS='kraken_account_settings';
export const CHAT_CONVERSATIONS='kraken_chat_conversations';
export const accountUnavailable=(row:any)=>Boolean(row&&['chat_pending','auth_pending','auth_unknown','auth_deleted','cleanup_pending','deleted'].includes(row.status));
export async function assertAccountAvailable(store:any,uid:string,allowPreparing=false){const intent=await store.get(ACCOUNT_DELETIONS,uid);if(accountUnavailable(intent)&&!(allowPreparing&&['chat_pending','auth_pending','auth_unknown'].includes(intent.status)))throw new DashboardError('ACCOUNT_UNAVAILABLE',401);return intent;}
export function createDashboardAccountService({store,mode,clock=Date.now,resolveDeletion,deletionAvailable=true}:{store:any;mode:string;clock?:()=>number;deletionAvailable?:boolean;resolveDeletion?:(uid:string)=>Promise<unknown>}){
 const requireActor=(actor:any)=>{if(!actor?.verified)throw new DashboardError('EMAIL_VERIFICATION_REQUIRED',403);if(!['live','test'].includes(mode))throw new DashboardError('ACCOUNT_UNAVAILABLE',503);};
 const project=(actor:any,settings:any,conversation:any,identity:any,intent?:any):AccountSettings=>({customerNumber:identity?.customerNumber||null,emailNotifications:(conversation?.emailNotifications??settings?.emailNotifications)!==false,revision:settings?.revision||1,deletion:{eligible:!actor.admin&&deletionAvailable,reason:actor.admin?'STAFF_ACCOUNT':!deletionAvailable?'ACCOUNT_UNAVAILABLE':intent?.status==='auth_failed'?'ACCOUNT_DELETE_AUTH_FAILED_AFTER_CHAT_PURGE':intent&&['chat_pending','auth_pending','auth_unknown'].includes(intent.status)?'ACCOUNT_DELETION_IN_PROGRESS':null,...(intent?.status==='chat_pending'?{stage:'preparing' as const}:intent&&['auth_pending','auth_unknown'].includes(intent.status)?{stage:'confirming' as const}:{})}});
 return{
  async read(actor:any){
   requireActor(actor);if(resolveDeletion)await resolveDeletion(actor.uid);await assertAccountAvailable(store,actor.uid,true);
   const identityId=intakeIdentityId(mode,actor.email);
   const intent=await store.get(ACCOUNT_DELETIONS,actor.uid);
   if(intent&&['chat_pending','auth_pending','auth_unknown'].includes(intent.status)){const [settings,conversation,identity]=await Promise.all([store.get(ACCOUNT_SETTINGS,actor.uid),store.get(CHAT_CONVERSATIONS,actor.uid),store.get(INTAKE_CUSTOMER_COLLECTION,identityId)]);return project(actor,settings,conversation,identity,intent);}
   const result=await store.transact(actor.uid,`account:initialize:${mode}`,identityId,{mode,emailDigest:identityId},async(tx:any)=>{
    const [previous,settings,conversation]=await Promise.all([tx.get(INTAKE_CUSTOMER_COLLECTION,identityId),tx.get(ACCOUNT_SETTINGS,actor.uid),tx.get(CHAT_CONVERSATIONS,actor.uid)]);
    let identity=previous;
    if(previous&&(previous.mode!==mode||previous.emailDigest!==identityId||!Number.isSafeInteger(previous.requestCount)||!new RegExp(`^${mode==='test'?'TEST-':''}KD-[1-9][0-9]{4,}$`).test(previous.customerNumber)))throw new DashboardError('CUSTOMER_IDENTITY_REVIEW_REQUIRED',503);
    if(!previous){const counter=await tx.get(INTAKE_CUSTOMER_COUNTERS,mode);if(counter&&(!Number.isSafeInteger(counter.value)||counter.value<10000||counter.value>=999999999))throw new DashboardError('CUSTOMER_IDENTITY_REVIEW_REQUIRED',503);const value=(counter?.value||10000)+1;identity={mode,emailDigest:identityId,customerNumber:`${mode==='test'?'TEST-':''}KD-${value}`,requestCount:0};tx.set(INTAKE_CUSTOMER_COUNTERS,mode,{mode,value});tx.set(INTAKE_CUSTOMER_COLLECTION,identityId,identity);}
    return{data:project(actor,settings,conversation,identity)};
   });
   // Initialization is idempotent, but preferences must be read fresh on every visit.
   const [settings,conversation,identity]=await Promise.all([store.get(ACCOUNT_SETTINGS,actor.uid),store.get(CHAT_CONVERSATIONS,actor.uid),store.get(INTAKE_CUSTOMER_COLLECTION,identityId)]);
   return project(actor,settings,conversation,identity||{customerNumber:result.data.customerNumber},intent);
  },
  async preferences(actor:any,expected:number,key:string,emailNotifications:any){
   requireActor(actor);if(typeof emailNotifications!=='boolean')throw new DashboardError('INVALID_BODY');
   return store.transact(actor.uid,'account:preferences',key,{expected,emailNotifications},async(tx:any)=>{
    const [settings,conversation]=await Promise.all([tx.get(ACCOUNT_SETTINGS,actor.uid),tx.get(CHAT_CONVERSATIONS,actor.uid)]);if((settings?.revision||1)!==expected)throw new DashboardError('REVISION_CONFLICT',409);
    tx.set(ACCOUNT_SETTINGS,actor.uid,{...settings,id:actor.uid,ownerUid:actor.uid,mode,revision:expected+1,emailNotifications,updatedAt:clock()});
    if(conversation){if(conversation.ownerUid!==actor.uid||conversation.isTest!==(mode==='test'))throw new DashboardError('ACCOUNT_UNAVAILABLE',503);tx.set(CHAT_CONVERSATIONS,actor.uid,{...conversation,emailNotifications});}
    return{data:null};
   });
  },
 };
}
