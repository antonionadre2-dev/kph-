/** Vite-only alias. No Firebase app, SDK credential or provider is initialized. */
const identities={owner:{uid:'phase4-local-owner',email:'owner@example.test',displayName:'Antonio'},customer:{uid:'phase4-anna-main',email:'anna@example.test',displayName:'Anna Keller'}};
export function reviewIdentity(role:'owner'|'customer') {return{...identities[role],emailVerified:true,getIdToken:async()=>'phase4-'+role+'-local-memory-token-only',reload:async()=>{},providerData:[{providerId:typeof location!=='undefined'&&new URLSearchParams(location.search).get('provider')==='google'?'google.com':'password'}]};}
export const auth:{currentUser:ReturnType<typeof reviewIdentity>|null}={currentUser:null};
export const app={options:{projectId:'demo-kraken-chat-phase4',authDomain:'127.0.0.1'}};
export const chatTestBrowserConfig=null,chatProductionBrowserConfig=null;
export const activeFirebaseDatabaseId='isolated-memory-only';
