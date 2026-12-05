/** Vite-only alias. No Firebase app, SDK credential or provider is initialized. */
const identities={owner:{uid:'phase1-test-owner',email:'owner@example.test',displayName:'Antonio TEST'},customer:{uid:'phase1-test-customer',email:'customer@example.test',displayName:'TEST Anna Keller'}};
export function reviewIdentity(role:'owner'|'customer') {return{...identities[role],emailVerified:true,getIdToken:async()=>'phase1-'+role+'-local-test-token-only',reload:async()=>{}};}
export const auth:{currentUser:ReturnType<typeof reviewIdentity>|null}={currentUser:null};
export const app={options:{projectId:'isolated-phase1-memory-test',authDomain:'127.0.0.1'}};
export const chatTestBrowserConfig=null,chatProductionBrowserConfig=null;
export const activeFirebaseDatabaseId='isolated-memory-only';
