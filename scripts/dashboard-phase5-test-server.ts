/** Explicit-start local visual review. Never imported by server.ts or deployed. */
import express from 'express';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
import {createServer as createViteServer} from 'vite';
import {createChatHandler} from '../server/chat-handler.ts';
import {PHASE5_REVIEW_CLOCK} from '../tests/helpers/dashboard-phase5-review-runtime.ts';
import {createChatMediaIngestRoutes} from '../server/chat-media-ingest.ts';
import {customerTestGeocode} from '../tests/helpers/dashboard-customer-runtime.ts';
import {createChatMediaRoutes} from '../server/chat-media-routes.ts';
import {createDashboardHandler} from '../server/dashboard.ts';
import {createPhase5ReviewRuntime} from '../tests/helpers/dashboard-phase5-review-runtime.ts';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export async function createPhase5ReviewServer(port=4362,options:{
 createRuntime?:(origin:string)=>ReturnType<typeof createPhase5ReviewRuntime>;
 htmlFixture?:string;authFixture?:string;boundaryFixture?:string;
}={}){
 if(!Number.isSafeInteger(port)||port<1024||port>65535)throw Error('INVALID_LOCAL_TEST_PORT');
 const origin='http://127.0.0.1:'+port;
 const createIsolated=options.createRuntime||createPhase5ReviewRuntime;
 let isolated=await createIsolated(origin),cashDelay=0,loginFailures=0;
 const app=express();
 app.use((_req,res,next)=>{res.set({'Cache-Control':'no-store','X-Robots-Tag':'noindex,nofollow','Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws://127.0.0.1:"+port+"; img-src 'self' data: blob:; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'"});next();});
 app.use(express.json({limit:'32kb'}));
 app.post('/__phase5/inject',async(req,res)=>{if(req.get('Origin')!==origin)return res.sendStatus(403);try{return res.json({data:await isolated.inject(req.body)});}catch{return res.status(503).json({error:{code:'TEST_INJECTION_FAILED'}});}});
 app.get('/__phase5/state',(_req,res)=>res.json(isolated.state()));
 app.post('/__phase5/control',async(req,res)=>{if(req.get('Origin')!==origin)return res.status(403).json({error:'LOCAL_ORIGIN_REQUIRED'});const role=req.body?.role==='customer'?'customer':'owner',scenario=String(req.body?.scenario||'normal');if(req.body?.reset===true)isolated=await createIsolated(origin);isolated.arm(role,scenario);cashDelay=scenario==='slow-cash'?1800:0;loginFailures=scenario==='login'?2:0;res.json({testOnly:true,scenario});});
 app.post('/__phase5/sign-in',(req,res)=>{if(req.get('Origin')!==origin)return res.sendStatus(403);if(loginFailures>0){loginFailures--;return res.status(503).json({error:{code:'auth/network-request-failed'}});}return res.json({testOnly:true});});
 app.get('/api/account/auth-email/config',(_req,res)=>res.json({enabled:false}));
 app.post('/__phase5/security',(req,res)=>{if(req.get('Origin')!==origin)return res.sendStatus(403);if(!['password-reset','reauthenticate'].includes(req.body?.action))return res.sendStatus(400);isolated.security(req.body.action);return res.json({testOnly:true});});
 app.post('/api/contact/geocode',(req,res)=>res.json({candidates:customerTestGeocode(String(req.body?.query||''))}));
 app.get('/api/booking/config',(_req,res)=>res.cookie('phase5_test_capture','local-only',{sameSite:'strict',httpOnly:true}).json({testOnly:true,paymentMethods:[],onlinePayments:false}));
 app.get('/api/kraken-dashboard/access/config',(_req,res)=>res.json({data:{enabled:false}}));
 app.use('/api',async(req,res,next)=>{if(req.method==='GET'&&cashDelay&&req.path.includes('/invoices'))await new Promise(resolve=>setTimeout(resolve,cashDelay));if(req.method==='POST'&&/\/(?:checkout|request_refund)$/.test(req.path))return res.status(409).json({error:{code:'TEST_ONLINE_PAYMENTS_DISABLED'}});next();});
 app.use(createChatMediaIngestRoutes({getRuntime:async()=>({mediaConfig:isolated.mediaConfig,mediaStorage:isolated.mediaStorage,mediaStore:isolated.mediaStore,origin,mode:'test',config:isolated.config}),getAuth:async()=>isolated.auth,validCapture:req=>req.get('cookie')?.includes('phase5_test_capture=local-only')===true,clock:()=>PHASE5_REVIEW_CLOCK}));
 app.use(createChatMediaRoutes({getRuntime:async()=>({media:isolated.media,origin,mode:'test',config:isolated.config}),getAuth:async()=>isolated.auth,validCapture:req=>req.get('cookie')?.includes('phase5_test_capture=local-only')===true}));
 const chatHandler=createChatHandler({getRuntime:async()=>({chat:isolated.chat,origin,mode:'test',config:isolated.config}),getAuth:async()=>isolated.auth,validCapture:req=>req.get('cookie')?.includes('phase5_test_capture=local-only')===true,clock:()=>PHASE5_REVIEW_CLOCK});
 app.use((req,res,next)=>req.path==='/api/kraken-dashboard/chat'||req.path.startsWith('/api/kraken-dashboard/chat/')?chatHandler(req,res,next):next());
 const dashboardHandler=createDashboardHandler({getRuntime:async()=>isolated.runtime,getAuth:async()=>isolated.auth,validCapture:req=>req.get('cookie')?.includes('phase5_test_capture=local-only')===true,clock:()=>PHASE5_REVIEW_CLOCK});
 app.use((req,res,next)=>req.path.startsWith('/api/kraken-dashboard/')?dashboardHandler(req,res,next):next());
 const gatewayFixture=path.join(root,'tests/fixtures/dashboard-phase5-connected-adapter.ts'),authFixture=path.join(root,options.authFixture||'tests/fixtures/dashboard-phase5-review-auth.ts'),authContext=path.join(root,'tests/fixtures/dashboard-auth-context.tsx');
 const vite=await createViteServer({root,configFile:false,envDir:false,resolve:{preserveSymlinks:true},esbuild:{jsx:'automatic'},envPrefix:'PHASE5_REVIEW_NO_ENV_',cacheDir:path.join(root,'../phase5-review-vite-cache-'+port),publicDir:path.join(root,'public'),server:{middlewareMode:true,hmr:false,ws:false,watch:{ignored:['**/.vercel/**','**/dist/**','**/node_modules/**']}},optimizeDeps:{noDiscovery:true,include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},plugins:[{name:'phase5-provider-free-auth',enforce:'pre',resolveId(source,importer){if(source==='/src/auth/firebase-client.ts'||source==='/src/auth/firebase-client')return authFixture;if(source==='firebase/auth')return '\0phase5-firebase-auth';if(!importer||!source.startsWith('.'))return;const candidate=path.resolve(path.dirname(importer.split('?')[0]),source).replace(/\.tsx?$/,'');if(candidate===path.join(root,'src/dashboard/connected')&&importer.split('?')[0]!==gatewayFixture)return gatewayFixture;if(candidate===path.join(root,'src/auth/google-sign-in'))return '\0phase5-google';if(candidate===path.join(root,'components/Auth'))return authContext;if(candidate===path.join(root,'components/account/chat/ConnectedChatTestBoundary'))return path.join(root,options.boundaryFixture||'tests/fixtures/dashboard-phase5-review-boundary.tsx');if(candidate===path.join(root,'src/auth/firebase-client'))return authFixture;},load(id){if(id==='\0phase5-google')return `export const dedicatedGoogleSignInConfigured=()=>false,prepareGoogleSignIn=async()=>{},requestGoogleAccessToken=async()=>{throw Error('LOCAL_EXTERNAL_GOOGLE_DISABLED')},shouldUseDedicatedGoogleSignIn=()=>false;`;if(id==='\0phase5-firebase-auth')return `import {auth} from ${JSON.stringify('/'+path.relative(root,authFixture))};
 export const indexedDBLocalPersistence={},browserSessionPersistence={};export async function setPersistence(){};export function isSignInWithEmailLink(){return false};export function onIdTokenChanged(){return()=>{}};export async function signOut(){globalThis.__phase5SignOutHook?.();auth.currentUser=null;};
 const record=async action=>{const response=await fetch('/__phase5/security',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action})});if(!response.ok)throw Error('LOCAL_SECURITY_FAILED');};
 export class GoogleAuthProvider{static credential(_id,token){return{providerId:'google.com',token};}};
 export class EmailAuthProvider{static credential(email,password){return{providerId:'password',email,password};}};
 export async function reauthenticateWithCredential(user,credential){if(credential.providerId==='password'&&credential.password!=='test-password-only')throw Object.assign(Error('LOCAL_INVALID_CREDENTIAL'),{code:'auth/wrong-password'});await record('reauthenticate');return{user};};
 export async function reauthenticateWithPopup(user){await record('reauthenticate');return{user};};
 export async function sendPasswordResetEmail(){await record('password-reset');};
 export async function sendEmailVerification(){throw Error('LOCAL_VERIFICATION_DISABLED');};
`;}}]});
 app.get(/^\/(?:|(?:(?:es|de|en|fr|it|pt)\/)?(?:admin|dashboard|login)\/?)$/,async(req,res,next)=>{try{const html=await readFile(path.join(root,options.htmlFixture||'tests/fixtures/dashboard-phase5-review.html'),'utf8');res.type('html').send(await vite.transformIndexHtml(req.originalUrl,html));}catch(error){next(error);}});
 app.use(vite.middlewares);
 return{app,origin,close:()=>vite.close(),listen:()=>new Promise<ReturnType<typeof app.listen>>((resolve,reject)=>{const server=app.listen(port,'127.0.0.1',()=>resolve(server));server.once('error',reject);})};
}
const ownFile=path.resolve(process.argv[1]||'')===fileURLToPath(import.meta.url);
if(ownFile&&process.argv.includes('--start')){
 const index=process.argv.indexOf('--port'),port=index>=0?Number(process.argv[index+1]):4362;
 const preview=await createPhase5ReviewServer(port),server=await preview.listen();
 console.log(JSON.stringify({testOnly:true,url:preview.origin+'/?role=customer&lang=es&tab=home',customer:preview.origin+'/?role=customer&lang=de&tab=home',state:preview.origin+'/__phase5/state',externalProviders:0}));
 const stop=()=>{server.close();void preview.close().then(()=>process.exit(0));};process.once('SIGINT',stop);process.once('SIGTERM',stop);
}else if(ownFile){console.log('Prepared only. Explicit start: node --import tsx scripts/dashboard-phase5-test-server.ts --start --port 4362');}
