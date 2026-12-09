// node --test tests/invoice-payment-return.browser.mjs
// Isolated React fixture: synthetic facts, mocked client, no provider/network writes.
import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {startChrome} from './helpers/chrome-cdp.mjs';
const bundle=await build({stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
 import React from 'react';import {createRoot} from 'react-dom/client';
 import InvoicePaymentRouteView from './components/InvoicePaymentRouteView';
 const params=new URLSearchParams(location.search),locale=params.get('locale')||'de';
 const names=Object.fromEntries(['de','en','es','pt','it','fr'].map(l=>[l,'Synthetic service']));
 const address={name:'Synthetic customer',street:'Synthetic Street',houseNumber:'1',postalCode:'8000',city:'Zürich',country:'CH'};
 const invoice={id:'invoice-synthetic',number:'R-SYNTHETIC-1',bookingId:'booking-synthetic',customerId:'customer-synthetic',locale,customer:address,serviceAddress:address,serviceName:names,serviceDate:'2026-12-20T09:00:00Z',issuedAt:'2026-12-10T09:00:00Z',dueAt:'2026-12-18T09:00:00Z',currency:'CHF',lines:[],totalCents:99000,status:'open',refundedCents:0,test:true,bookingRevision:3,canCheckout:true,documentReady:true,receiptReady:false};
 const capabilities={paymentReady:true,onlineCheckoutOffered:true,paymentBrands:[],allowedCheckoutOrigins:['https://synthetic.payrexx.com']};
 const paymentDetails={invoiceId:invoice.id,number:invoice.number,test:true,currency:'CHF',totalCents:99000,dueAt:invoice.dueAt,bank:{holderName:'Synthetic bank holder',iban:'SYNTHETIC_IBAN'},paymentReference:'SYNTHETIC_REFERENCE',paymentReferenceType:'SCOR',source:'test_fixture',ibanChecksumValid:true,ownershipVerified:false};
 window.__calls=[];window.__released=false;window.__earlyPay=false;window.__clock=Date.now();Date.now=()=>window.__clock;
 new MutationObserver(()=>{if(!window.__released&&document.querySelector('.ip-pay'))window.__earlyPay=true;}).observe(document.documentElement,{childList:true,subtree:true});
 const base={state:'awaiting_payment',invoice,paymentDetails,capabilities};
 const client={
  read:async()=>{window.__calls.push({kind:'read',at:performance.now()});return base;},
  reconcile:async(_id,_signal,providerReturn)=>{window.__calls.push({kind:'reconcile',at:performance.now(),providerReturn});return new Promise(resolve=>{window.__release=state=>{window.__released=true;resolve(state==='paid'?{...base,state,invoice:{...invoice,status:'paid',canCheckout:false,receiptReady:true,paymentProof:{transactionId:'synthetic-verified',amountCents:99000,verifiedAt:'2026-12-10T09:00:00Z'}}}:{...base,state});};});},
  instructions:async(_id,_invoice,kind)=>{window.__calls.push({kind:'instructions',method:kind});return{...base,state:'instructions_issued'};},
  checkout:async(_id,_invoice,_locale,key)=>{window.__calls.push({kind:'checkout',key});return'https://synthetic.payrexx.com/pay';},
  download:async()=>new Blob(['%PDF-synthetic'],{type:'application/pdf'})
 };
 const query=params.get('payment')?'?payment='+params.get('payment'):'';
 if(!query)window.__released=true;
 createRoot(document.getElementById('root')).render(<InvoicePaymentRouteView client={client} session={{uid:'customer-synthetic',loading:false,resolved:true}} pathname={'/'+locale+'/zahlung/'+'a1'.repeat(100)} search={query} navigate={url=>window.__calls.push({kind:'navigate',url})}/>);
 `},bundle:true,platform:'browser',format:'iife',outfile:'fixture.js',write:false,logLevel:'silent',define:{'process.env.NODE_ENV':'"development"'},plugins:[{name:'assets',setup(b){b.onResolve({filter:/^\//},args=>args.kind==='url-token'?{path:args.path,external:true}:null);}}]});
const js=bundle.outputFiles.find(file=>file.path.endsWith('.js')).contents,css=bundle.outputFiles.find(file=>file.path.endsWith('.css'))?.contents||'';
let writes=0;
const server=createServer((req,res)=>{
 if(req.method!=='GET'){writes++;res.writeHead(405);res.end();return;}
 const pathname=new URL(req.url,'http://localhost').pathname;
 res.setHeader('Cache-Control','no-store');res.setHeader('Content-Security-Policy',"default-src 'self';script-src 'self';style-src 'self' 'unsafe-inline';connect-src 'self';img-src 'self' data:;object-src 'none'");
 if(pathname==='/fixture.js'){res.setHeader('Content-Type','text/javascript');res.end(js);return;}
 if(pathname==='/fixture.css'){res.setHeader('Content-Type','text/css');res.end(css);return;}
 if(pathname.endsWith('.webp')){res.writeHead(404);res.end();return;}
 res.setHeader('Content-Type','text/html');res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script src="/fixture.js"></script>');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
let browser;
async function boot(width,payment='',locale='de'){
 await browser.viewport(width,844);await browser.send('Page.navigate',{url:origin+'/?payment='+payment+'&locale='+locale});
 await browser.waitFor('window.__calls?.some(c=>c.kind==="read")');
}
test('provider returns reconcile immediately before any payment CTA; rejection retains invoice and idempotency',async()=>{
 browser=await startChrome({lowMemory:true});
 try{
  for(const [width,hint] of [[390,'success'],[1280,'failed'],[390,'cancelled']]){
   await boot(width,hint);await browser.waitFor('window.__calls.filter(c=>c.kind==="reconcile").length===1');
   const first=await browser.evaluate(`({calls:window.__calls,earlyPay:window.__earlyPay,pay:!!document.querySelector('.ip-pay'),checking:!!document.querySelector('.ip-checking'),overflow:document.documentElement.scrollWidth>innerWidth,body:document.body.innerText})`);
   assert.equal(first.pay,false);assert.equal(first.earlyPay,false);assert.equal(first.checking,true);assert.equal(first.overflow,false);assert.doesNotMatch(first.body,/pending|pendiente|en attente/i);
   assert.ok(first.calls[1].at-first.calls[0].at<1000,'Reconciliation must not wait ten minutes');assert.equal(first.calls[1].providerReturn,true);
   await browser.evaluate(`window.__release(${JSON.stringify(hint==='success'?'paid':'failed')})`);
   if(hint==='success'){await browser.waitFor('!!document.querySelector(".ip-paid")');assert.equal(await browser.evaluate('!!document.querySelector(".ip-pay")'),false);}
   else{
    await browser.waitFor('!!document.querySelector(".ip-pay")');await browser.evaluate('document.querySelector(".ip-pay").click();document.querySelector(".ip-pay").click()');
    await browser.waitFor('window.__calls.some(c=>c.kind==="navigate")');assert.equal(await browser.evaluate('window.__calls.filter(c=>c.kind==="checkout").length'),1);
    await browser.waitFor('!document.querySelector(".ip-pay").disabled');await browser.evaluate('document.querySelector(".ip-pay").click()');
    await browser.waitFor('window.__calls.filter(c=>c.kind==="checkout").length===2');assert.equal(await browser.evaluate('new Set(window.__calls.filter(c=>c.kind==="checkout").map(c=>c.key)).size'),1);
   }
  }
 }finally{await browser.close();}
});
test('an unconfirmed result stays checking, and ten-minute reconciliation remains only a safety net',async()=>{
 browser=await startChrome({lowMemory:true});
 try{
  await boot(390,'success','es');await browser.waitFor('typeof window.__release==="function"');await browser.evaluate('window.__release("awaiting_payment")');
  await browser.waitFor('document.querySelector(".kr-invoice-payment")?.getAttribute("aria-busy")==="false"');
  assert.equal(await browser.evaluate('!!document.querySelector(".ip-checking")&&!document.querySelector(".ip-pay")'),true);
  await browser.evaluate('window.__clock+=600001;document.dispatchEvent(new Event("visibilitychange"))');
  await browser.waitFor('window.__calls.filter(c=>c.kind==="reconcile").length===2');await browser.evaluate('window.__release("paid")');
  await browser.waitFor('!!document.querySelector(".ip-paid")');assert.equal(await browser.evaluate('!!document.querySelector(".ip-pay")'),false);
 }finally{await browser.close();}
});
test('instructions appear only after the explicit action and keep the due date and contact context',async()=>{
 browser=await startChrome({lowMemory:true});
 try{
  await boot(390);await browser.waitFor('!!document.querySelector(".ip-open-instructions")');
  assert.equal(await browser.evaluate('document.body.innerText.includes("SYNTHETIC_IBAN")'),false);
  await browser.evaluate('document.querySelector(".ip-open-instructions").click()');await browser.waitFor('!!document.querySelector(".ip-instructions")');
  const result=await browser.evaluate(`(()=>{const a=document.querySelector('.ip-contact a[target="_blank"]');return{text:document.body.innerText,pay:!!document.querySelector('.ip-pay'),due:document.querySelector('.ip-due time').dateTime,wa:a.href,target:a.target};})()`);
  assert.ok(result.text.includes('SYNTHETIC_IBAN'));assert.equal(result.pay,false);assert.equal(result.due,'2026-12-18T09:00:00Z');assert.ok(result.wa.includes('R-SYNTHETIC-1'));assert.equal(result.target,'_blank');
  assert.equal(writes,0);
 }finally{await browser.close();}
});
test.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
