import crypto from 'node:crypto';
import {DashboardError} from './dashboard-domain.ts';
import {isStaffIdentity} from '../src/auth/access.ts';
import {assertPhotoAccountActive} from './property-media-cleanup.ts';
import type {ChatRecipientPage} from '../src/chat/types.ts';
import type {DashboardActor} from './dashboard-service.ts';
import type {ChatStore} from './chat-store.ts';
const id=(value:unknown):value is string=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
const email=(value:unknown)=>typeof value==='string'?value.trim().toLowerCase():'';
const fold=(value:string)=>value.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().trim();
const queryHash=(value:string)=>crypto.createHash('sha256').update(value).digest('hex').slice(0,24);
/** Membership comes from Kraken's existing profile, not an unrelated account in
 * the shared Auth project. Selection always revalidates the current Auth user. */
export function createKnownChatCustomerResolver(store:Pick<ChatStore,'get'>,auth:{getUser(uid:string):Promise<any>},isTest:boolean){
 return async(uid:string):Promise<DashboardActor>=>{
  if(!id(uid))throw new DashboardError('NOT_FOUND',404);
  await assertPhotoAccountActive(store,uid);
  const profile=await store.get('kraken_dashboard_profiles',uid);
  if(!profile||profile.id!==uid||profile.isTest!==isTest||!email(profile.email))throw new DashboardError('NOT_FOUND',404);
  let user:any;try{user=await auth.getUser(uid);}catch(error:any){if(['SESSION_REQUIRED','auth/user-not-found','auth/user-disabled','CHAT_TEST_ACCOUNT_FORBIDDEN'].includes(error?.code))throw new DashboardError('NOT_FOUND',404);throw error;}
  if(user.uid!==uid||user.emailVerified!==true||user.disabled===true||email(user.email)!==email(profile.email)||isStaffIdentity({email:user.email,emailVerified:true,admin:user.customClaims?.admin===true}))throw new DashboardError('NOT_FOUND',404);
  return{uid,email:email(user.email),verified:true,admin:false,name:typeof profile.name==='string'&&profile.name.trim()?profile.name.slice(0,120):typeof user.displayName==='string'&&user.displayName?user.displayName.slice(0,120):email(user.email).split('@')[0],locale:['de','en','es','pt','it','fr'].includes(profile.locale)?profile.locale:'de'};
 };
}
/** Optional future dedicated-Auth directories plug in here, as a trusted server
 * function. No role/body/query value enables enumeration of the shared project. */
export type ChatRecipientDirectory=(query?:string,cursor?:string)=>Promise<ChatRecipientPage>;
export function createKnownChatRecipientDirectory(store:Pick<ChatStore,'customerProfiles'>,resolveCustomer:(uid:string)=>Promise<DashboardActor>,isTest:boolean):ChatRecipientDirectory{
 return async(query='',cursor)=>{
  if(typeof query!=='string'||query.length>120||/[\u0000-\u001f]/.test(query))throw new DashboardError('INVALID_CHAT_QUERY');
  const term=fold(query),binding=queryHash(term);let after:string|undefined;
  if(cursor!==undefined){try{if(typeof cursor!=='string'||cursor.length>512)throw Error();const parsed=JSON.parse(Buffer.from(cursor,'base64url').toString());if(Object.keys(parsed).sort().join(',')!=='after,query,version'||parsed.version!==1||parsed.query!==binding||!id(parsed.after))throw Error();after=parsed.after;}catch{throw new DashboardError('INVALID_CHAT_CURSOR');}}
  const page:ChatRecipientPage={customers:[],nextCursor:null,complete:false,source:'known_accounts',limitation:'AUTH_DIRECTORY_NOT_CONFIGURED'};
  if(!store.customerProfiles)return page;
  let scanned=0,more=true;
  while(page.customers.length<20&&scanned<200&&more){
   const rows=await store.customerProfiles(after,20);if(!rows.length){more=false;break;}
   // Bound fresh Auth lookups to six at once and twenty per ordinary page.
   const resolved=new Map<string,DashboardActor|null>();let next=0;
   await Promise.all(Array.from({length:Math.min(6,rows.length)},async()=>{while(next<rows.length){const row=rows[next++];if(row.isTest!==isTest||term&&!fold(String(row.name||'')+' '+String(row.email||'')).includes(term))continue;try{resolved.set(row.id,await resolveCustomer(row.id));}catch(error:any){if(error?.code!=='NOT_FOUND'&&error?.code!=='ACCOUNT_DELETION_IN_PROGRESS')throw new DashboardError('CHAT_DIRECTORY_UNAVAILABLE',503);resolved.set(row.id,null);}}}));
   // UID order provides stable pagination without ever merging accounts by email.
   for(let offset=0;offset<rows.length;offset++){
    const row=rows[offset];if(!id(row.id)||after&&row.id<=after)throw new DashboardError('CHAT_DIRECTORY_UNAVAILABLE',503);after=row.id;scanned++;
    const customer=resolved.get(row.id);if(customer&&!customer.admin&&customer.verified)page.customers.push({id:customer.uid,name:customer.name,email:customer.email,locale:(customer.locale||'de') as any,isTest});
    if(page.customers.length===20||scanned>=200){more=offset<rows.length-1||rows.length===20;break;}
    more=rows.length===20;
   }
  }
  if(more&&after)page.nextCursor=Buffer.from(JSON.stringify({version:1,after,query:binding})).toString('base64url');
  return page;
 };
}
