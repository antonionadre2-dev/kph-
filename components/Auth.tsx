import React, { createContext, useState, useContext, type ReactNode, type FC, useEffect, useRef } from 'react';
import { LOCALE_LOCATION_EVENT } from '../src/locale';
import { createAuthSession } from '../src/auth/session';
import { isStaffIdentity, needsAuthSession } from '../src/auth/access';
import { accountAuthRequest,getAccountSecurityConfig,registerInAccountProject,AccountClientError } from '../src/auth/account-auth-client';

interface User { name: string; email: string; uid?: string; emailVerified: boolean; staff: boolean; passwordProvider?:boolean }
interface AuthContextType {
  user: User | null; loading: boolean;
  login: (email: string, pass: string, language?: string) => Promise<User>;
  loginWithGoogle: (language?: string) => Promise<User>;
  logout: () => Promise<void>;
  register: (name: string, email: string, pass: string) => Promise<User>;
  pendingTotp: boolean;
  completeTotp(code:string):Promise<void>;
  cancelTotp():void;
  beginTotpEnrollment():Promise<string>;
  finishTotpEnrollment(code:string):Promise<void>;
  reauthenticate(password?:string,language?:string):Promise<void>;
  finishEmailAccess(email:string,token:string,language:string):Promise<User>;
  logoutAll():Promise<void>;
  changePassword(currentPassword:string,newPassword:string):Promise<void>;
}
const AuthContext = createContext<AuthContextType | null>(null);
type Runtime = typeof import('firebase/auth') & { auth: import('firebase/auth').Auth };
let runtime: Promise<Runtime> | null = null;
function authRuntime(): Promise<Runtime> {
  if (!runtime) {
    const pending = Promise.all([import('firebase/auth'), import('./firebase')]).then(([sdk, instance]) => ({ ...sdk, auth: instance.auth }));
    runtime = pending;
    void pending.catch(() => { if (runtime === pending) runtime = null; });
  }
  return runtime;
}
async function authenticatedUser(person: import('firebase/auth').User): Promise<User> {
  const claims = await person.getIdTokenResult();
  return {
    name: person.displayName || person.email || 'Client', email: person.email || '', uid: person.uid,
    emailVerified: person.emailVerified && claims.claims.email_verified === true,
    staff: isStaffIdentity({ email: person.email, emailVerified: person.emailVerified && claims.claims.email_verified === true, admin: claims.claims.admin }),
    passwordProvider:person.providerData.some(provider=>provider.providerId==='password'),
  };
}

export const AuthProvider: FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(() => typeof window !== 'undefined' && needsAuthSession(window.location.pathname));
  const session = useRef<ReturnType<typeof createAuthSession<Runtime, import('firebase/auth').User, User>> | null>(null);
  if (!session.current) session.current = createAuthSession({
    load: authRuntime,
    subscribe: (sdk, receive, failed) => sdk.onIdTokenChanged(sdk.auth, person => receive(person && !person.isAnonymous ? person : null), failed),
    current: sdk => sdk.auth.currentUser && !sdk.auth.currentUser.isAnonymous ? sdk.auth.currentUser : null,
    resolve: authenticatedUser,
    signOut: sdk => sdk.signOut(sdk.auth),
    changed: state => { if ('user' in state) setUser(state.user!); if ('loading' in state) setLoading(state.loading!); },
  });
  const controller = session.current;
  const [pendingTotp,setPendingTotp]=useState(false);
  const factor=useRef<{resolver:import('firebase/auth').MultiFactorResolver;resolve:(value:import('firebase/auth').UserCredential)=>void;reject:(error:unknown)=>void}|null>(null);
  const enrollment=useRef<import('firebase/auth').TotpSecret|null>(null);
  useEffect(() => {
    controller.mount();
    const sync = () => { if (needsAuthSession(window.location.pathname)) void controller.start(); };
    sync();
    window.addEventListener(LOCALE_LOCATION_EVENT, sync); window.addEventListener('popstate', sync);
    return () => { controller.unmount(); window.removeEventListener(LOCALE_LOCATION_EVENT, sync); window.removeEventListener('popstate', sync); };
  }, [controller]);
  async function credential(work:(sdk:Runtime)=>Promise<import('firebase/auth').UserCredential>,mode:'password'|'google'|'email',ticket:string|undefined,language='de'){
   return controller.authenticate(async sdk=>{
    let result:import('firebase/auth').UserCredential;
    try{result=await work(sdk);}catch(error:any){
     if(error?.code!=='auth/multi-factor-auth-required')throw error;
     const resolver=sdk.getMultiFactorResolver(sdk.auth,error);
     if(!resolver.hints.some(hint=>hint.factorId===sdk.TotpMultiFactorGenerator.FACTOR_ID))throw Object.assign(new Error('TOTP_REQUIRED'),{code:'TOTP_REQUIRED'});
     result=await new Promise((resolve,reject)=>{factor.current={resolver,resolve,reject};setPendingTotp(true);});
    }
    await accountAuthRequest('session',{mode,ticket,language},await result.user.getIdToken(true));
    return result.user;
   });
  }
  const login = async(email:string,pass:string,language='de')=>{const proof=await accountAuthRequest<{ticket:string}>('password-attempt',{email,password:pass});return credential(sdk=>sdk.signInWithEmailAndPassword(sdk.auth,email,pass),'password',proof.ticket,language);};
  const register = async(name: string, email: string, pass: string) => {
    const config=await getAccountSecurityConfig();if(!config.enabled)throw new AccountClientError('ACCOUNT_SECURITY_NOT_CONFIGURED',503);
    return controller.authenticate(async sdk => registerInAccountProject(config,sdk.auth.app.options.projectId,async()=>{
    const person = (await sdk.createUserWithEmailAndPassword(sdk.auth, email, pass)).user;
    // An optional display-name update failing does not undo an already created customer account.
    try { await sdk.updateProfile(person, { displayName: name }); } catch { /* The verified account identity remains authoritative. */ }
    const proof=await accountAuthRequest<{ticket:string}>('password-attempt',{email,password:pass});
    await accountAuthRequest('session',{mode:'password',ticket:proof.ticket,language:'de'},await person.getIdToken(true));
    return person;
  }));
  };
  const loginWithGoogle = (language='de') => credential(sdk=>sdk.signInWithPopup(sdk.auth,new sdk.GoogleAuthProvider()),'google',undefined,language);
  const logout = async()=>{try{await accountAuthRequest('logout');}catch{/* Firebase sign-out still closes local identity if the API is offline. */}finally{await controller.logout();}};
  async function completeTotp(code:string){const current=factor.current;if(!current||!/^\d{6}$/.test(code))throw Object.assign(new Error('INVALID_CODE'),{code:'INVALID_CODE'});const sdk=await authRuntime(),hint=current.resolver.hints.find(item=>item.factorId===sdk.TotpMultiFactorGenerator.FACTOR_ID);if(!hint)throw Error('TOTP_REQUIRED');const result=await current.resolver.resolveSignIn(sdk.TotpMultiFactorGenerator.assertionForSignIn(hint.uid,code));factor.current=null;setPendingTotp(false);current.resolve(result);}
  function cancelTotp(){factor.current?.reject(Object.assign(new Error('AUTH_CANCELLED'),{code:'AUTH_CANCELLED'}));factor.current=null;setPendingTotp(false);}
  async function beginTotpEnrollment(){const sdk=await authRuntime(),person=sdk.auth.currentUser;if(!person||(await person.getIdTokenResult()).claims.admin!==true)throw Error('FORBIDDEN');const secret=await sdk.TotpMultiFactorGenerator.generateSecret(await sdk.multiFactor(person).getSession());enrollment.current=secret;return secret.secretKey;}
  async function finishTotpEnrollment(code:string){const sdk=await authRuntime(),person=sdk.auth.currentUser,secret=enrollment.current;if(!person||!secret||!/^\d{6}$/.test(code))throw Error('INVALID_CODE');await sdk.multiFactor(person).enroll(sdk.TotpMultiFactorGenerator.assertionForEnrollment(secret,code),'Kraken PFM');enrollment.current=null;await logout();}
  async function reauthenticate(password?:string,language='de'){const sdk=await authRuntime(),person=sdk.auth.currentUser;if(!person)throw Error('SESSION_REQUIRED');if(person.providerData.some(item=>item.providerId==='password')){if(!password)throw Object.assign(new Error('CURRENT_PASSWORD_REQUIRED'),{code:'CURRENT_PASSWORD_REQUIRED'});const proof=await accountAuthRequest<{ticket:string}>('password-attempt',{email:person.email,password});await credential(runtime=>runtime.reauthenticateWithCredential(person,runtime.EmailAuthProvider.credential(person.email!,password)),'password',proof.ticket,language);}else await credential(runtime=>runtime.reauthenticateWithPopup(person,new runtime.GoogleAuthProvider()),'google',undefined,language);}
  async function finishEmailAccess(email:string,token:string,language:string){const result=await accountAuthRequest<{providerLink:string;ticket:string}>('email-link-redeem',{email,token});const sdk=await authRuntime();await sdk.setPersistence(sdk.auth,sdk.browserSessionPersistence);return credential(runtime=>runtime.signInWithEmailLink(runtime.auth,email,result.providerLink),'email',result.ticket,language);}
  async function logoutAll(){const sdk=await authRuntime();if(!sdk.auth.currentUser)throw Error('SESSION_REQUIRED');await accountAuthRequest('logout-all',{},await sdk.auth.currentUser.getIdToken());await controller.logout();}
  async function changePassword(currentPassword:string,newPassword:string){const sdk=await authRuntime();if(!sdk.auth.currentUser)throw Error('SESSION_REQUIRED');await accountAuthRequest('password-change',{currentPassword,newPassword},await sdk.auth.currentUser.getIdToken());await controller.logout();}
  return <AuthContext.Provider value={{ user, loading, login, loginWithGoogle, logout, register,pendingTotp,completeTotp,cancelTotp,beginTotpEnrollment,finishTotpEnrollment,reauthenticate,finishEmailAccess,logoutAll,changePassword }}>{children}</AuthContext.Provider>;
};
export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
}
