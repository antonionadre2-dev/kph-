/** Explicit-start tour review. No cloud services, credentials or business sends. */
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createPhase5ReviewServer} from './dashboard-phase5-test-server.ts';
import {createPhase5ReviewRuntime,PHASE5_REVIEW_IDENTITIES} from '../tests/helpers/dashboard-phase5-review-runtime.ts';
import {DashboardError} from '../server/dashboard-domain.ts';
async function createPhase6Runtime(origin:string){
 const base=await createPhase5ReviewRuntime(origin),profiles='kraken_dashboard_profiles',customer=PHASE5_REVIEW_IDENTITIES.customer.uid;
 const profile={...base.memory.values.get(profiles+'/'+customer)};delete profile.onboarding;base.memory.values.set(profiles+'/'+customer,profile);
 let scenario='normal';const originalLoad=base.runtime.dashboard.load,originalProfile=base.runtime.dashboard.profile;
 // The invoice feature is visible for the tour; its authorized list is explicitly empty.
 // No invoice creation, payment or document provider is part of this fixture.
 const runtime:any={...base.runtime,dashboard:{...base.runtime.dashboard,
  async load(...args:Parameters<typeof originalLoad>){const data=await originalLoad(...args);return{...data,capabilities:{...data.capabilities,invoices:scenario!=='no-invoices'}};},
  async profile(...args:Parameters<typeof originalProfile>){if(scenario==='preference-fail')throw new DashboardError('LOCAL_PREFERENCE_UNAVAILABLE',503);return originalProfile(...args);},
 },invoices:{list:async()=>[]},invoiceDocuments:{}};
 return{...base,runtime,arm(role:'owner'|'customer',next:string){scenario=next;base.arm(role,next);},state:()=>({...base.state(),phase:6,invoiceList:'synthetic-empty',profilePreferences:[...base.memory.values].filter(([key])=>key.startsWith(profiles+'/')).map(([,value])=>({id:value.id,onboarding:value.onboarding||null})),scenario})};
}
export function createPhase6ReviewServer(port=4364){return createPhase5ReviewServer(port,{createRuntime:createPhase6Runtime,htmlFixture:'tests/fixtures/dashboard-phase6-review.html',authFixture:'tests/fixtures/dashboard-phase6-review-auth.ts',boundaryFixture:'tests/fixtures/dashboard-phase6-review-boundary.tsx'});}
if(path.resolve(process.argv[1]||'')===fileURLToPath(import.meta.url)&&process.argv.includes('--start')){
 const index=process.argv.indexOf('--port'),port=index>=0?Number(process.argv[index+1]):4364;
 const preview=await createPhase6ReviewServer(port),server=await preview.listen();console.log(JSON.stringify({testOnly:true,phase:6,url:preview.origin+'/?role=customer&lang=es&tab=home',externalProviders:0}));
 const stop=()=>{server.closeAllConnections?.();server.close();void preview.close().then(()=>process.exit(0));};process.once('SIGINT',stop);process.once('SIGTERM',stop);
}
