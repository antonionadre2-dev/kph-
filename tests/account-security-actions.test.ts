import test from 'node:test';
import assert from 'node:assert/strict';
import {createAccountSecurityActions} from '../src/auth/account-security.ts';
import {rememberSignOut,takeSignOutNotice,rememberAccountNotice,takeAccountNotice} from '../src/account/sign-out-notice.ts';
import {setDashboardUnsaved,hasDashboardUnsaved,clearDashboardUnsaved} from '../src/dashboard/unsaved.ts';
function fixture(){
 const calls:any[]=[],person:any={uid:'account-a',email:'a@example.test',getIdToken:async(force:boolean)=>{calls.push(['token',force]);return'LOCAL-TEST-TOKEN';}},auth:any={currentUser:person};
 const sdk:any={EmailAuthProvider:{credential:(email:string,password:string)=>({provider:'password',email,password})},GoogleAuthProvider:Object.assign(class{}, {credential:(_id:unknown,access:string)=>({provider:'google',access})}),reauthenticateWithCredential:async(who:any,credential:any)=>{calls.push(['reauth',who.uid,credential]);return{user:who};},reauthenticateWithPopup:async()=>{throw Error('Unexpected popup');},sendPasswordResetEmail:async()=>{throw Error('Unexpected provider');}};
 const actions=createAccountSecurityActions({uid:person.uid,auth,origin:'https://krakenpfm.ch',dedicated:()=>true,loadSdk:async()=>{calls.push(['sdk']);return sdk;},prepare:async()=>{},requestGoogle:async()=>{calls.push(['grant']);return'LOCAL-GOOGLE-GRANT';},reset:async(options:any)=>{calls.push(['reset',options.email,options.language,options.continueUrl]);return{accepted:true};}});
 return{auth,person,sdk,actions,calls};
}
test('account password reset uses the verified current email and branded return, never updates credentials directly',async()=>{
 const f=fixture();await f.actions.resetPassword('es');assert.deepEqual(f.calls.at(-1),['reset','a@example.test','es','https://krakenpfm.ch/login']);
 f.auth.currentUser={uid:'account-b',email:'b@example.test'};await assert.rejects(f.actions.resetPassword('de'),{code:'auth/user-mismatch'});assert.equal(f.calls.filter(c=>c[0]==='reset').length,1);
});
test('reauthentication keeps the same account and requests the dedicated Google window before asynchronous SDK work',async()=>{
 const f=fixture();await f.actions.reauthenticate('google','');assert.deepEqual(f.calls.map(c=>c[0]),['grant','sdk','reauth','token']);assert.equal(f.calls[2][1],'account-a');assert.deepEqual(f.calls.at(-1),['token',true]);
 const g=fixture();await g.actions.reauthenticate('password','LOCAL-TEST-PASSWORD');assert.equal(g.calls.find(c=>c[0]==='reauth')[2].email,'a@example.test');assert.equal(g.calls.filter(c=>c[0]==='grant').length,0);
});
test('a substituted identity or cancelled operation cannot refresh another account or report verification success',async()=>{
 const f=fixture();f.sdk.reauthenticateWithCredential=async()=>({user:{uid:'account-b'}});await assert.rejects(f.actions.reauthenticate('password','LOCAL-TEST'),{code:'auth/user-mismatch'});assert.equal(f.calls.some(c=>c[0]==='token'),false);
 const g=fixture(),controller=new AbortController();controller.abort();await assert.rejects(g.actions.reauthenticate('google','',controller.signal));assert.equal(g.calls.length,0);
 const h=fixture();h.sdk.reauthenticateWithCredential=async()=>{h.auth.currentUser={uid:'account-b'};return{user:h.person};};await assert.rejects(h.actions.reauthenticate('password','LOCAL-TEST'));assert.equal(h.calls.some(c=>c[0]==='token'),false);
});
test('public account notice is short-lived, consumed once and stores no identity or credentials',()=>{
 const values=new Map<string,string>(),store={getItem:(k:string)=>values.get(k)||null,setItem:(k:string,v:string)=>{values.set(k,v);},removeItem:(k:string)=>{values.delete(k);}};
 rememberSignOut(store,1000);assert.deepEqual(JSON.parse([...values.values()][0]),{kind:'signed-out',expiresAt:121000});assert.equal(takeSignOutNotice(store,1100),true);assert.equal(takeSignOutNotice(store,1100),false);
 rememberAccountNotice('cleanup_pending',store,2000);assert.equal(takeAccountNotice(store,2100),'cleanup_pending');rememberSignOut(store,0);assert.equal(takeSignOutNotice(store,200000),false);
 const blocked={getItem(){throw Error('Blocked');},setItem(){throw Error('Blocked');},removeItem(){throw Error('Blocked');}};assert.doesNotThrow(()=>rememberSignOut(blocked));assert.equal(takeAccountNotice(blocked),null);
});
test('unsent forms and messages stay scoped to their account and clear after successful sign-out',()=>{
 clearDashboardUnsaved();setDashboardUnsaved('a','request',true);setDashboardUnsaved('a','chat',true);assert.equal(hasDashboardUnsaved('a'),true);assert.equal(hasDashboardUnsaved('b'),false);setDashboardUnsaved('a','request',false);assert.equal(hasDashboardUnsaved('a'),true);clearDashboardUnsaved('a');assert.equal(hasDashboardUnsaved('a'),false);
});
