import {build} from 'esbuild';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
/** Actual calculator, all API responses simulated in memory; no booking/payment/email connection. */
export async function createHandoverFixture(port=0){
 const bundle=await build({stdin:{resolveDir:root,loader:'tsx',contents:`
  import React from 'react';import {createRoot} from 'react-dom/client';import {I18nProvider} from './i18n.ts';import Calculator from './components/ServiceCalculatorPage.tsx';
  import {writeCalculatorDraft} from './src/booking/calculatorDraft.ts';import {calculatePrice,defaultSelection} from './src/booking/pricing.ts';import {BOOKING_TERMS_VERSION as TERMS_VERSION} from './src/booking/terms.ts';import {handoverInstant,zurichDateAndTime} from './src/booking/handover.ts';
  const p=new URLSearchParams(location.search),language=p.get('lang')||'de',mode=p.get('mode')||'selected';
  const date=zurichDateAndTime(Date.now()+14*86400000).date,cleanDate=zurichDateAndTime(Date.now()+13*86400000).date;
  const autoConfirmAvailable=mode.startsWith('auto');
  const unknown=mode==='unknown'||mode==='auto-unknown';
  const handover={date,time:'10:00',unknown,flexible:mode==='flexible'||unknown};
  const slot={date:cleanDate,time:'10:00',startsAt:handoverInstant(cleanDate,'10:00'),endsAt:handoverInstant(cleanDate,'16:00')};
  localStorage.clear();sessionStorage.clear();if(mode!=='offer')writeCalculatorDraft({choice:'endOfTenancy',selection:defaultSelection('endOfTenancy'),wizardStep:p.get('step')==='review'?2:1,customer:{name:'TEST Anna Muster',email:'anna@example.invalid',phone:'+41790000000',address:'TEST Weg 1',postalCode:'8203',city:'Schaffhausen'},requestedDate:'',requestedTime:'',notes:'TEST local fixture',handover,residentParkingOnly:false});
  window.__fixture={requests:[],slot,handover,externalMutations:0};
  let confirmedBooking=null;
  window.fetch=async(input,options={})=>{
   const url=new URL(typeof input==='string'?input:input.url,location.href),method=options.method||'GET';
   const data=options.body?JSON.parse(options.body):null;window.__fixture.requests.push({path:url.pathname,search:url.search,method,data});
   let body={available:false},status=200;
   if(url.pathname==='/api/booking/config')body={available:true,paymentReady:autoConfirmAvailable,emailReady:autoConfirmAvailable,invoicePaymentPage:autoConfirmAvailable,invoicesReady:autoConfirmAvailable,mode:'test',termsVersion:TERMS_VERSION,handoverAvailability:true,autoConfirmAvailable,paymentModel:'full_prepayment'};
   else if(url.pathname==='/api/booking/availability'){
    const conflicting=mode==='auto-conflict'&&window.__fixture.requests.some(r=>r.path==='/api/booking/requests'&&r.method==='POST');
    body=mode==='no-fit'?{slots:[],reason:'service_does_not_fit'}:mode==='no-window'||conflicting?{slots:[],reason:'no_work_window'}:{slots:[slot],reason:null};
   }
   else if(url.pathname==='/api/booking/requests'&&method==='POST'){
    if(mode==='auto'&&data.confirmAvailableSlot===true&&data.expectedSlotEndsAt===slot.endsAt){
      const quote=calculatePrice(data.selection);
      body=confirmedBooking={bookingId:'auto-local-test',publicToken:'local-fixture-token-not-a-secret',reference:'TEST-AUTO-001',status:'confirmed',quote,quoteRevision:1,selection:data.selection,customer:data.customer,language,termsVersion:TERMS_VERSION,confirmedAt:Date.now(),canCheckout:true,
       handover:{mode:'selected',at:handoverInstant(handover.date,handover.time),endsAt:slot.endsAt},scheduling:{status:'confirmed',date:slot.date,time:slot.time,endTime:'16:00',timeZone:'Europe/Zurich'},
       payment:{status:'awaiting_payment',model:'full_prepayment',amountPaidCents:0,totalDueCents:quote.totalCents,amountDueNowCents:quote.totalCents,paymentDueAt:new Date(Date.now()+3*86400000).toISOString()}};
    }else {body={code:mode==='auto-conflict'?'AVAILABILITY_BOOKING_CONFLICT':'AVAILABILITY_CHANGED'};status=409;}
   }
   else if(url.pathname==='/api/booking/requests/auto-local-test'&&method==='GET'&&confirmedBooking)body=confirmedBooking;
   else if(method!=='GET')throw Error('Unexpected mutation blocked by local fixture');
   return new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
  };
  createRoot(document.getElementById('root')).render(<I18nProvider initialLanguage={language}><Calculator onNavigate={()=>{}}/></I18nProvider>);
 `},write:false,bundle:true,platform:'browser',format:'iife',outfile:'fixture.js',define:{'process.env.NODE_ENV':'"development"'},logLevel:'silent',plugins:[{name:'local-assets',setup(b){b.onResolve({filter:/^\//},a=>a.kind==='url-token'?{path:a.path,external:true}:null);}}]});
 const js=bundle.outputFiles.find(f=>f.path.endsWith('.js')).contents,css=bundle.outputFiles.find(f=>f.path.endsWith('.css'))?.contents;
 let rejectedHttpMutations=0;
 const server=createServer(async(req,res)=>{
  if(req.method!=='GET'){rejectedHttpMutations++;res.writeHead(405);res.end('TEST: network mutations prohibited');return;}
  const pathname=new URL(req.url,'http://localhost').pathname;res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; font-src 'self'; object-src 'none'");
  if(pathname==='/fixture.js'){res.setHeader('Content-Type','text/javascript');res.end(js);return;}
  if(pathname==='/fixture.css'){res.setHeader('Content-Type','text/css');res.end(css);return;}
  if(pathname==='/offerte'){res.setHeader('Content-Type','text/html');res.end('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"></head><body style="margin:0;font-family:Arial,sans-serif"><aside style="padding:6px;background:#ffe7ae;color:#172f41;font-size:12px">LOCAL TEST · All APIs simulated · No payment or email is sent</aside><div id="root"></div><script src="/fixture.js"></script></body></html>');return;}
  const file=path.resolve(root,'public','.'+decodeURIComponent(pathname));if(!file.startsWith(path.join(root,'public')+path.sep)){res.writeHead(404);res.end();return;}
  try{res.setHeader('Content-Type',({'.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png','.woff2':'font/woff2'})[path.extname(file)]||'application/octet-stream');res.end(await readFile(file));}catch{res.writeHead(404);res.end();}
 });
 await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve));
 return{origin:'http://127.0.0.1:'+server.address().port,get rejectedHttpMutations(){return rejectedHttpMutations;},close:()=>new Promise(resolve=>server.close(resolve))};
}
if(process.argv[1]===fileURLToPath(import.meta.url)){const fixture=await createHandoverFixture(Number(process.env.PORT||4468));console.log(fixture.origin+'/offerte?mode=flexible&step=review&lang=de');process.on('SIGTERM',async()=>{await fixture.close();process.exit();});}
