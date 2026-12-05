/** Vite-only alias. No Firebase app, SDK credential or provider is initialized. */
const identities={owner:{uid:'phase3-local-owner',email:'owner@example.test',displayName:'Antonio'},customer:{uid:'phase3-anna-main',email:'anna@example.test',displayName:'Anna Keller'}};
export function reviewIdentity(role:'owner'|'customer') {return{...identities[role],emailVerified:true,getIdToken:async()=>'phase3-'+role+'-local-memory-token-only',reload:async()=>{}};}
export const auth:{currentUser:ReturnType<typeof reviewIdentity>|null}={currentUser:null};
export const app={options:{projectId:'isolated-phase3-memory-test',authDomain:'127.0.0.1'}};
export const chatTestBrowserConfig=null,chatProductionBrowserConfig=null;
export const activeFirebaseDatabaseId='isolated-memory-only';
