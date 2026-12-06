/** Local visual fixture only. No Firebase, email, Gateway or payment operation. */
import {registerHooks} from 'node:module';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
registerHooks({load(url,context,next){return url.endsWith('.css')?{format:'module',source:'export {};',shortCircuit:true}:next(url,context);}});
const {default:InvoicePaymentPage}=await import('../components/InvoicePaymentPage.tsx');
const {getPublicPayrexxPaymentPolicy}=await import('../server/payrexx-commercial-policy.ts');
const root=new URL('../',import.meta.url);
const address={name:'Cliente ficticio',street:'Teststrasse',houseNumber:'1',postalCode:'8004',city:'Zürich',country:'CH'};
const names={de:'Umzugsreinigung',en:'End-of-tenancy cleaning',es:'Limpieza de fin de alquiler',pt:'Limpeza de fim de arrendamento',it:'Pulizia di fine locazione',fr:'Nettoyage de fin de bail'};
const invoice={id:'TEST-R-2026-0003',number:'TEST-R-2026-0003',bookingId:'TEST-booking',customerId:'TEST-customer',locale:'es',customer:address,serviceAddress:address,serviceName:names,
  serviceDate:'2026-12-17T09:00:00Z',issuedAt:'2026-12-06T12:00:00Z',dueAt:'2026-12-15T09:00:00Z',currency:'CHF',lines:[{description:names,quantity:1,unitCents:99000,totalCents:99000}],
  totalCents:99000,status:'open',refundedCents:0,test:true,bookingRevision:1,canCheckout:true,documentReady:true};
const policy=getPublicPayrexxPaymentPolicy();
const noop=async()=>{};
const css=await Promise.all(['components/invoice-payment-page.css','components/payment-brands.css'].map(path=>readFile(new URL(path,root),'utf8')));
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://127.0.0.1');
  if(url.pathname==='/'){
   const locale=['de','en','es','pt','it','fr'].includes(url.searchParams.get('lang'))?url.searchParams.get('lang'):'es';
   const state=['loading','verify_email','ready','checking','failed','paid','expired','void','error'].includes(url.searchParams.get('state'))?url.searchParams.get('state'):'ready';
   const paid=state==='paid'?{...invoice,status:'paid',canCheckout:false,receiptReady:true,paymentProof:{transactionId:'TEST-verified-fixture',amountCents:99000,verifiedAt:'2026-12-06T12:00:00Z',method:'twint'}}:invoice;
   const body=renderToStaticMarkup(React.createElement(InvoicePaymentPage,{locale,invoice:paid,state,maskedEmail:'t***@example.test',codeSent:url.searchParams.get('code')==='1',policy:{paymentReady:true,onlineCheckoutOffered:true,paymentBrands:policy.brands},onCheckout:noop,onDownload:noop,onRetry:noop,onRequestCode:noop,onVerifyCode:noop}));
   res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'});
   return res.end('<!doctype html><html lang="'+locale+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Kraken · revisión local de pago</title><style>@font-face{font-family:Manrope;src:url(/fonts/manrope-latin.8bd97e6bbbc1.woff2) format("woff2");font-weight:200 800;font-display:swap}body{margin:0}.fixture-notice{padding:6px 12px;background:#fff0bd;color:#533900;text-align:center;font:600 12px/1.4 system-ui}'+css.join('\n')+'</style></head><body><div class="fixture-notice">VISTA LOCAL · DATOS FICTICIOS · BOTONES SIN COBRO</div>'+body+'</body></html>');
  }
  if(!/^\/(?:logo-kraken-azul\.webp|account-experience\/logo-kraken-azul-compact\.webp|payment-brands\/[a-z-]+\.svg|fonts\/[a-z0-9.-]+\.woff2)$/.test(url.pathname)){res.writeHead(404);return res.end();}
  const bytes=await readFile(new URL('public'+url.pathname,root));
  res.writeHead(200,{'Content-Type':url.pathname.endsWith('.svg')?'image/svg+xml':url.pathname.endsWith('.woff2')?'font/woff2':'image/webp'});res.end(bytes);
 }catch{res.writeHead(404);res.end();}
});
const port=Number(process.env.KRAKEN_PAYMENT_PREVIEW_PORT||4327);
server.listen(port,'127.0.0.1',()=>process.stdout.write('Local payment fixture http://127.0.0.1:'+port+'\n'));
