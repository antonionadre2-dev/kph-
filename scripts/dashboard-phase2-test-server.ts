/** Explicit-start local visual review. Never imported by server.ts or deployed. */
import express from 'express';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
import {createServer as createViteServer} from 'vite';
import {createChatMediaRoutes} from '../server/chat-media-routes.ts';
import {createDashboardHandler} from '../server/dashboard.ts';
import {createPhase2ReviewRuntime} from '../tests/helpers/dashboard-phase2-review-runtime.ts';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export async function createPhase2ReviewServer(port=4356){
 if(!Number.isSafeInteger(port)||port<1024||port>65535)throw Error('INVALID_LOCAL_TEST_PORT');
 const origin='http://127.0.0.1:'+port;
 let isolated=await createPhase2ReviewRuntime(origin),cashDelay=0,loginFailures=0;
 const app=express();
 app.use((_req,res,next)=>{res.set({'Cache-Control':'no-store','X-Robots-Tag':'noindex,nofollow','Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws://127.0.0.1:"+port+"; img-src 'self' data: blob:; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'"});next();});
 app.use(express.json({limit:'32kb'}));
 app.get('/__phase2/state',(_req,res)=>res.json({...isolated.state(),photos:isolated.reviewPhotos()}));
 app.post('/__phase2/control',async(req,res)=>{if(req.get('Origin')!==origin)return res.status(403).json({error:'LOCAL_ORIGIN_REQUIRED'});const role=req.body?.role==='customer'?'customer':'owner',scenario=String(req.body?.scenario||'normal');if(req.body?.reset===true)isolated=await createPhase2ReviewRuntime(origin);isolated.arm(role,scenario);cashDelay=scenario==='slow-cash'?1800:0;loginFailures=scenario==='login'?2:0;res.json({testOnly:true,scenario});});
 app.post('/__phase2/sign-in',(req,res)=>{if(req.get('Origin')!==origin)return res.sendStatus(403);if(loginFailures>0){loginFailures--;return res.status(503).json({error:{code:'auth/network-request-failed'}});}return res.json({testOnly:true});});
 app.get('/api/booking/config',(_req,res)=>res.cookie('phase2_test_capture','local-only',{sameSite:'strict',httpOnly:true}).json({testOnly:true,paymentMethods:[],onlinePayments:false}));
 app.get('/api/kraken-dashboard/access/config',(_req,res)=>res.json({data:{enabled:false}}));
 app.use('/api',async(req,res,next)=>{if(req.method==='GET'&&cashDelay&&req.path.includes('/invoices'))await new Promise(resolve=>setTimeout(resolve,cashDelay));if(req.method==='POST'&&/\/(?:checkout|request_refund)$/.test(req.path))return res.status(409).json({error:{code:'TEST_ONLINE_PAYMENTS_DISABLED'}});next();});
 app.use(createChatMediaRoutes({getRuntime:async()=>({media:isolated.media,origin,mode:'test'}),getAuth:async()=>isolated.auth,validCapture:req=>req.get('cookie')?.includes('phase2_test_capture=local-only')===true}));
 const dashboardHandler=createDashboardHandler({getRuntime:async()=>isolated.runtime,getAuth:async()=>isolated.auth,validCapture:req=>req.get('cookie')?.includes('phase2_test_capture=local-only')===true});
 app.use((req,res,next)=>req.path.startsWith('/api/kraken-dashboard/')?dashboardHandler(req,res,next):next());
 const authFixture=path.join(root,'tests/fixtures/dashboard-phase2-review-auth.ts'),authContext=path.join(root,'tests/fixtures/dashboard-auth-context.tsx');
 const vite=await createViteServer({root,configFile:false,envDir:false,resolve:{preserveSymlinks:true},esbuild:{jsx:'automatic'},envPrefix:'PHASE2_REVIEW_NO_ENV_',cacheDir:path.join(root,'../phase2-review-vite-cache'),publicDir:path.join(root,'public'),server:{middlewareMode:true,hmr:false,watch:{ignored:['**/outputs/**','**/.vercel/**','**/dist/**']}},optimizeDeps:{noDiscovery:true,include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},plugins:[{name:'phase2-provider-free-auth',enforce:'pre',resolveId(source,importer){if(source==='/src/auth/firebase-client.ts'||source==='/src/auth/firebase-client')return authFixture;if(source==='firebase/auth')return '\0phase2-firebase-auth';if(!importer||!source.startsWith('.'))return;const candidate=path.resolve(path.dirname(importer.split('?')[0]),source).replace(/\.tsx?$/,'');if(candidate===path.join(root,'components/Auth'))return authContext;if(candidate===path.join(root,'src/auth/firebase-client'))return authFixture;},load(id){if(id==='\0phase2-firebase-auth')return `export const indexedDBLocalPersistence={};export const browserSessionPersistence={};export async function setPersistence(){};export function isSignInWithEmailLink(){return false};export function onIdTokenChanged(){return()=>{}};export async function signOut(){};`;}}]});
 app.get(/^\/(?:|(?:(?:es|de)\/)?(?:admin|dashboard|login)\/?)$/,async(req,res,next)=>{try{const html=await readFile(path.join(root,'tests/fixtures/dashboard-phase2-review.html'),'utf8');res.type('html').send(await vite.transformIndexHtml(req.originalUrl,html));}catch(error){next(error);}});
 app.use(vite.middlewares);
 return{app,origin,close:()=>vite.close(),listen:()=>new Promise<ReturnType<typeof app.listen>>((resolve,reject)=>{const server=app.listen(port,'127.0.0.1',()=>resolve(server));server.once('error',reject);})};
}
const ownFile=path.resolve(process.argv[1]||'')===fileURLToPath(import.meta.url);
if(ownFile&&process.argv.includes('--start')){
 const index=process.argv.indexOf('--port'),port=index>=0?Number(process.argv[index+1]):4356;
 const preview=await createPhase2ReviewServer(port),server=await preview.listen();
 console.log(JSON.stringify({testOnly:true,url:preview.origin+'/?role=owner&lang=es&tab=today',customer:preview.origin+'/?role=customer&lang=de&tab=home',state:preview.origin+'/__phase2/state',externalProviders:0}));
 const stop=()=>{server.close();void preview.close().then(()=>process.exit(0));};process.once('SIGINT',stop);process.once('SIGTERM',stop);
}else if(ownFile){console.log('Prepared only. Explicit start: node --import tsx scripts/dashboard-phase2-test-server.ts --start --port 4356');}
