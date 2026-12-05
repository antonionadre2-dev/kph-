import type {Auth,User} from 'firebase/auth';
import {dedicatedGoogleSignInConfigured,prepareGoogleSignIn,requestGoogleAccessToken} from './google-sign-in';
import {requestAccountPasswordReset} from './sign-in-help';
type Sdk=Pick<typeof import('firebase/auth'),'GoogleAuthProvider'|'EmailAuthProvider'|'reauthenticateWithCredential'|'reauthenticateWithPopup'|'sendPasswordResetEmail'>;
export interface AccountSecurityActions {
 resetPassword(language:string):Promise<void>;
 reauthenticate(method:'password'|'google',password:string,signal?:AbortSignal):Promise<void>;
 prepareGoogle():Promise<void>;
}
const changed=()=>Object.assign(new Error('Account identity changed.'),{code:'auth/user-mismatch'});
/** Reauthenticate the current identity; never sign in a substitute account. */
export function createAccountSecurityActions({uid,auth,origin,loadSdk=()=>import('firebase/auth'),dedicated=dedicatedGoogleSignInConfigured,requestGoogle=requestGoogleAccessToken,prepare=prepareGoogleSignIn,reset=requestAccountPasswordReset}:{uid:string;auth:Auth;origin:string;loadSdk?:()=>Promise<Sdk>;dedicated?:()=>boolean;requestGoogle?:(options?:{signal?:AbortSignal})=>Promise<string>;prepare?:()=>Promise<void>;reset?:typeof requestAccountPasswordReset}):AccountSecurityActions{
 const current=()=>{const person=auth.currentUser;if(!person||person.uid!==uid||!person.email)throw changed();return person;};
 return{
  prepareGoogle:prepare,
  async resetPassword(language){const person=current(),sdk=await loadSdk();current();await reset({auth,sdk,email:person.email!,language,continueUrl:new URL('/login',origin).href});current();},
  async reauthenticate(method,password,signal){
   const person=current();if(signal?.aborted)throw changed();
   // Start the dedicated Google window in the originating click, before awaiting the SDK.
   const grant=method==='google'&&dedicated()?requestGoogle({signal}):null;void grant?.catch(()=>{});
   const sdk=await loadSdk();if(current()!==person||signal?.aborted)throw changed();
   let verified:{user:User};
   if(method==='password'){
    if(!password)throw Object.assign(new Error('Password required.'),{code:'auth/missing-password'});
    verified=await sdk.reauthenticateWithCredential(person,sdk.EmailAuthProvider.credential(person.email!,password));
   }else if(grant){const access=await grant;if(current()!==person||signal?.aborted)throw changed();verified=await sdk.reauthenticateWithCredential(person,sdk.GoogleAuthProvider.credential(null,access));}
   else verified=await sdk.reauthenticateWithPopup(person,new sdk.GoogleAuthProvider());
   if(current()!==person||verified.user.uid!==uid||signal?.aborted)throw changed();
   await person.getIdToken(true);if(current()!==person||signal?.aborted)throw changed();
  },
 };
}
