import firebaseConfig from '../firebase-applet-config.json' with {type:'json'};
import {readChatCloudTestServerConfig} from './chat-test-config.ts';
import {readChatCloudTestBrowserConfig} from '../src/chat/test-config.ts';
import crypto from 'node:crypto';
import type {Firestore} from 'firebase-admin/firestore';
import type {AccountDeletionResult} from '../src/dashboard/types.ts';
import {DashboardError,canonicalHash} from './dashboard-domain.ts';
import {ACCOUNT_DELETIONS,ACCOUNT_SETTINGS} from './dashboard-account.ts';
/** A public key is selected only for the exact Auth project already in use. */
export function accountDeletionFirebaseKey(env:NodeJS.ProcessEnv,projectId:string,origin:string):string|null{
 if(projectId===firebaseConfig.projectId&&env.KRAKEN_CHAT_TEST_ENABLED!=='true'&&env.VITE_KRAKEN_CHAT_TEST_ENABLED!=='true')return firebaseConfig.apiKey;
 try{const server=readChatCloudTestServerConfig(env),browser=readChatCloudTestBrowserConfig(env,origin);if(server&&browser&&server.projectId===projectId&&browser.projectId===projectId&&server.databaseId===browser.databaseId&&server.origin===browser.origin)return browser.firebase.apiKey!;}catch{/* Missing/mismatched TEST config disables deletion, never falls back to LIVE. */}
 return null;
}
/** A user's own fresh token is used once. No Admin delete permission is required.
 * Token and provider payload are never persisted or included in diagnostic errors. */
export function firebaseSelfDelete(apiKey:string,fetcher:typeof fetch=fetch){
 return async(token:string):Promise<'deleted'|'verification_required'|'rejected'|'unknown'>=>{
  if(!apiKey||typeof token!=='string'||!token) return'rejected';
  try{const response=await fetcher(`https://identitytoolkit.googleapis.com/v1/accounts:delete?key=${encodeURIComponent(apiKey)}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken:token}),redirect:'error',signal:AbortSignal.timeout(10000)});
   if(response.ok)return'deleted';let code='';try{code=(await response.json())?.error?.message||'';}catch{return'unknown';}
   if(['CREDENTIAL_TOO_OLD_LOGIN_AGAIN','INVALID_ID_TOKEN','TOKEN_EXPIRED','USER_DISABLED'].includes(code))return'verification_required';
   return response.status>=500?'unknown':'rejected';
  }catch{return'unknown';}
 };
}
export function createFirestoreAccountDeletionState(db:Firestore){
 const doc=(uid:string)=>db.collection(ACCOUNT_DELETIONS).doc(uid);
 return{
  async get(uid:string){return(await doc(uid).get()).data()||null;},
  async mutate(uid:string,work:(old:any)=>any){return db.runTransaction(async tx=>{const old=(await tx.get(doc(uid))).data()||null,next=work(old);if(next)tx.set(doc(uid),next);return next||old;});},
  async due(limit:number){return(await db.collection(ACCOUNT_DELETIONS).where('status','in',['chat_pending','auth_pending','auth_unknown','auth_deleted','cleanup_pending']).limit(limit).get()).docs.map(row=>row.data());},
  async purgeChat(uid:string){const parent=db.collection('kraken_chat_conversations').doc(uid),rows=(await parent.collection('messages').limit(100).get()).docs;if(rows.length){const batch=db.batch();for(const row of rows)batch.delete(row.ref);await batch.commit();if(rows.length===100)return{remaining:true};}await parent.delete();return{remaining:false};},
  /** Bounded batches remove only account-owned presentation/chat records. Contracts,
   * payments, invoices, intake identities and independent booking images are retained. */
  async purge(uid:string){
   let removed=0;const max=100;
   const queries:Array<any>=[
    db.collection('kraken_chat_conversations').doc(uid).collection('messages'),
    ...[['kraken_dashboard_properties','ownerId'],['kraken_dashboard_quotes','ownerUid'],['kraken_dashboard_messages','ownerUid'],['kraken_dashboard_operations','ownerUid'],['kraken_chat_operations','actor'],['kraken_chat_audit','actor']].map(([collection,field])=>db.collection(collection).where(field,'==',uid)),
   ];
   for(const query of queries){const rows=(await query.limit(max).get()).docs;if(rows.length){const batch=db.batch();for(const row of rows)batch.delete(row.ref);await batch.commit();removed+=rows.length;if(rows.length===max)return{remaining:true,removed};}}
   const batch=db.batch();for(const name of ['kraken_dashboard_profiles',ACCOUNT_SETTINGS,'kraken_chat_private','kraken_chat_conversations'])batch.delete(db.collection(name).doc(uid));await batch.commit();
   return{remaining:false,removed};
  },
 };
}
export function createAccountDeletionService({store,state,mode,deleteIdentity,getUser,removePhotos,clock=Date.now,available=true}:{store:any;state:any;mode:string;available?:boolean;deleteIdentity:(token:string)=>Promise<'deleted'|'verification_required'|'rejected'|'unknown'>;getUser:(uid:string)=>Promise<any>;removePhotos?:(input:{ownerUid:string;afterId?:string;limit?:number})=>Promise<{remaining:number;nextAfter?:string}>;clock?:()=>number}){
 const emailDigest=(email:string)=>canonicalHash({mode,email:email.trim().toLowerCase()});
 const resolveStatus=async(uid:string)=>{
  const intent=await state.get(uid);if(!intent||intent.mode!==mode||!['auth_pending','auth_unknown'].includes(intent.status))return intent;
  let person:any;try{person=await getUser(uid);}catch(error:any){if(error?.code!=='auth/user-not-found')throw new DashboardError('ACCOUNT_UNAVAILABLE',503);return state.mutate(uid,(row:any)=>row?.mode===mode&&row.authAttempt===intent.authAttempt&&['auth_pending','auth_unknown'].includes(row.status)?{...row,status:'auth_deleted',authDeletedAt:clock()}:row);}
  const started=intent.authUnknownAt??intent.authPendingAt;
  // A completed timeout cannot permanently trap an active user. After a grace
  // period, a fresh matching Auth read permits a NEW explicit, recent-auth retry.
  // Neither this resolver nor maintenance ever initiates an Auth deletion.
  if(Number.isFinite(started)&&clock()-started>=300000&&person?.uid===uid&&person.disabled===false&&person.emailVerified===true&&typeof person.email==='string'&&intent.emailDigest===emailDigest(person.email))return state.mutate(uid,(row:any)=>row?.mode===mode&&row.authAttempt===intent.authAttempt&&['auth_pending','auth_unknown'].includes(row.status)?{...row,status:'auth_failed',failedAt:clock(),failureReason:'AUTH_OUTCOME_ACTIVE_AFTER_GRACE'}:row);
  return intent;
 };
 const result=(uid:string,status:AccountDeletionResult['status']):AccountDeletionResult=>({uid,status});
 const service={
  resolveStatus,
  async cleanup(uid:string){
   const intent=await resolveStatus(uid);if(!intent||intent.mode!==mode)throw new DashboardError('ACCOUNT_UNAVAILABLE',503);if(intent.status==='deleted')return result(uid,'deleted');
   if(intent.status==='chat_pending')return result(uid,'preparing');
   if(!['auth_deleted','cleanup_pending'].includes(intent.status)){
    // A timeout may hide a successful Auth deletion. Only a fresh read resolves it;
    // the maintenance runner is never allowed to issue another deletion request.
    if(!['auth_unknown','auth_pending'].includes(intent.status))throw new DashboardError('ACCOUNT_DELETE_AUTH_FAILED_AFTER_CHAT_PURGE',503);
    return result(uid,'verification_pending');
   }
   try{
    const photos=removePhotos?await removePhotos({ownerUid:uid,afterId:intent.photoCursor||undefined,limit:100}):null;
    if(!photos)throw Error('ACCOUNT_PHOTOS_UNAVAILABLE');
    if(photos.remaining>0){await state.mutate(uid,(row:any)=>({...row,status:'cleanup_pending',photoCursor:photos.nextAfter||null}));return result(uid,'cleanup_pending');}
    const purged=await state.purge(uid);if(purged.remaining){await state.mutate(uid,(row:any)=>({...row,status:'cleanup_pending'}));return result(uid,'cleanup_pending');}
    // The final tombstone retains only access-revocation and legal retention facts.
    await state.mutate(uid,()=>({id:uid,ownerUid:uid,mode,status:'deleted',deletedAt:clock(),retained:{contracts:true,invoices:true,bookingPhotos:'existing_three_month_policy'}}));return result(uid,'deleted');
   }catch{await state.mutate(uid,(row:any)=>({...row,status:'cleanup_pending'}));return result(uid,'cleanup_pending');}
  },
  async remove(actor:any,expected:number,key:string,confirmed:any,session:{token:string;authTime:unknown}){
   if(!available)throw new DashboardError('ACCOUNT_UNAVAILABLE',503);
   if(!actor?.verified||actor.admin)throw new DashboardError(actor?.admin?'STAFF_ACCOUNT':'FORBIDDEN',403);
   if(confirmed!==true)throw new DashboardError('CONFIRMATION_REQUIRED');
   const authTime=Number(session.authTime)*1000;
   if(!Number.isFinite(authTime)||authTime>clock()+30000||clock()-authTime>300000)return result(actor.uid,'verification_required');
   const person=await getUser(actor.uid);if(person.uid!==actor.uid||person.disabled||person.emailVerified!==true||person.email?.trim().toLowerCase()!==actor.email)throw new DashboardError('SESSION_REQUIRED',401);
   const fingerprint=canonicalHash({expected,confirmed:true,key:crypto.createHash('sha256').update(key).digest('hex')});
   const saved=await store.transact(actor.uid,'account:delete',key,{expected,confirmed:true},async(tx:any)=>{
    const [old,settings]=await Promise.all([tx.get(ACCOUNT_DELETIONS,actor.uid),tx.get(ACCOUNT_SETTINGS,actor.uid)]);
    if(old&&['chat_pending','auth_pending','auth_unknown','auth_deleted','cleanup_pending','deleted'].includes(old.status)){if(old.mode!==mode||old.expectedRevision!==expected)throw new DashboardError('ACCOUNT_DELETION_IN_PROGRESS',409);return{data:{initiated:false}};}
    if((settings?.revision||1)!==expected)throw new DashboardError('REVISION_CONFLICT',409);
    tx.set(ACCOUNT_DELETIONS,actor.uid,{id:actor.uid,ownerUid:actor.uid,mode,status:'chat_pending',fingerprint,emailDigest:emailDigest(actor.email),expectedRevision:expected,requestedAt:clock()});return{data:{initiated:true}};
   });
   let current=await state.get(actor.uid);
   // An explicit retry after a definite rejection is safe with fresh Auth. An
   // uncertain request is never reset and can only be resolved by read-only lookup.
   if(current?.status==='auth_failed'&&current.mode===mode&&current.expectedRevision===expected)current=await state.mutate(actor.uid,(row:any)=>row?.status==='auth_failed'?{...row,status:'chat_pending'}:row);
   if(current?.status!=='chat_pending')return service.cleanup(actor.uid);
   const chat=await state.purgeChat(actor.uid);if(chat.remaining)return result(actor.uid,'preparing');
   const attempt=crypto.randomUUID();
   const claimed=await state.mutate(actor.uid,(row:any)=>row?.status==='chat_pending'?{...row,status:'auth_pending',authAttempt:attempt,authPendingAt:clock(),authUnknownAt:null}:row);
   if(claimed?.authAttempt!==attempt)return service.cleanup(actor.uid);
   const response=await deleteIdentity(session.token);
   if(response==='verification_required'||response==='rejected'){
    await state.mutate(actor.uid,(row:any)=>({...row,status:'auth_failed',failedAt:clock()}));
    if(response==='verification_required')return result(actor.uid,'verification_required');throw new DashboardError('ACCOUNT_DELETE_AUTH_FAILED_AFTER_CHAT_PURGE',503);
   }
   await state.mutate(actor.uid,(row:any)=>({...row,status:response==='deleted'?'auth_deleted':'auth_unknown',...(response==='deleted'?{authDeletedAt:clock()}:{authUnknownAt:clock()})}));
   return service.cleanup(actor.uid);
  },
  async maintenance(limit=3){const rows=await state.due(Math.min(5,Math.max(0,limit)));for(const row of rows)if(row.mode===mode){if(row.status==='chat_pending')await state.purgeChat(row.ownerUid);else{const resolved=await resolveStatus(row.ownerUid);if(resolved?.status!=='auth_failed')await service.cleanup(row.ownerUid);}}return{processed:rows.length};},
 };
 return service;
}
