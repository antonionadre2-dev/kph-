import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {startChrome} from './helpers/chrome-cdp.mjs';

// Exercise the actual notice with a floating helper already mounted before its
// delayed chunk. Only the helper waits; visible page content is never hidden.
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const built=await build({stdin:{resolveDir:root,loader:'tsx',contents:`
  import React from 'react';import{createRoot}from'react-dom/client';
  import CookieConsent from './components/CookieConsent.tsx';import{I18nProvider}from'./i18n.ts';
  setTimeout(()=>createRoot(document.getElementById('notice')).render(<I18nProvider initialLanguage="de"><CookieConsent onNavigate={()=>{}}/></I18nProvider>),500);
`},bundle:true,platform:'browser',format:'esm',write:false,loader:{'.css':'empty'},define:{'process.env.NODE_ENV':'"production"'},logLevel:'silent'});
const css=(await Promise.all(['components/KaiAssistant.css','components/necessary-cookies.css','components/service-calculator.css'].map(file=>readFile(path.join(root,file),'utf8')))).join('\n');
const placeholder=await readFile(path.join(root,'public/kraken-contact/assets/coverage-placeholder.svg'));
const server=http.createServer((request,response)=>{
  const url=new URL(request.url,'http://localhost');
  if(url.pathname==='/fixture.js'){response.setHeader('content-type','application/javascript');response.end(built.outputFiles[0].contents);return;}
  if(url.pathname==='/placeholder.svg'){response.setHeader('content-type','image/svg+xml');response.end(placeholder);return;}
  if(url.pathname!=='/'){response.statusCode=404;response.end();return;}
  response.setHeader('content-type','text/html');response.end(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}body{margin:0;font:16px Arial}main{padding:20px;height:1600px}</style><script>
    window.__ack=${url.searchParams.get('ack')==='1'};localStorage.clear();if(window.__ack)localStorage.setItem('kraken_necessary_cookies_ack_v1','1');
    window.__readiness={cls:0,violations:[]};new PerformanceObserver(list=>{for(const entry of list.getEntries())if(!entry.hadRecentInput)window.__readiness.cls+=entry.value}).observe({type:'layout-shift',buffered:true});
    new MutationObserver(()=>{if(document.documentElement.getAttribute('data-kraken-cookie-notice-ready')!=='true')return;const notice=document.querySelector('#cookie-consent-banner');if(!window.__ack&&!notice)window.__readiness.violations.push('ready-before-visible-notice');if(notice&&parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--kraken-cookie-notice-height'))<notice.getBoundingClientRect().height)window.__readiness.violations.push('ready-before-measurement');}).observe(document.documentElement,{attributes:true,attributeFilter:['style','data-kraken-cookie-notice-ready']});
    </script></head><body><main><h1>TEST visible page</h1><p>The page remains readable while the floating helper is placed.</p><strong id="main-price">TEST CHF 450</strong><button id="main-action">TEST continue</button></main><button class="kai-assistant-launcher"><img src="/placeholder.svg" width="48" height="48" alt=""><span>Mit Kai planen</span></button><div class="kr-calc-mobile-bar"><strong>TEST CHF 450</strong><button>TEST continue</button></div><div id="notice"></div><script type="module" src="/fixture.js"></script></body></html>`);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await startChrome();
try{
  await browser.send('Network.enable');await browser.send('Network.setCacheDisabled',{cacheDisabled:true});
  await browser.send('Network.emulateNetworkConditions',{offline:false,latency:150,downloadThroughput:200000,uploadThroughput:93750,connectionType:'cellular4g'});
  await browser.send('Emulation.setCPUThrottlingRate',{rate:4});
  for(const width of [390,1440])for(const acknowledged of [false,true]){
    await browser.viewport(width,width===390?844:900);
    await browser.send('Page.navigate',{url:origin+'/?width='+width+'&ack='+(acknowledged?'1':'0')});
    await browser.waitFor('!!document.querySelector(".kai-assistant-launcher")');
    assert.equal(await browser.evaluate('getComputedStyle(document.querySelector(".kai-assistant-launcher")).visibility'),'hidden');
    assert.equal(await browser.evaluate('getComputedStyle(document.querySelector(".kr-calc-mobile-bar")).visibility'),'hidden');
    await browser.waitFor('document.documentElement.getAttribute("data-kraken-cookie-notice-ready")==="true"',30000);
    await browser.evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
    const state=await browser.evaluate('({...window.__readiness,notice:!!document.querySelector("#cookie-consent-banner"),visible:getComputedStyle(document.querySelector(".kai-assistant-launcher")).visibility,barVisible:getComputedStyle(document.querySelector(".kr-calc-mobile-bar")).visibility,mainVisible:getComputedStyle(document.querySelector("main")).visibility,priceVisible:getComputedStyle(document.querySelector("#main-price")).visibility,actionVisible:getComputedStyle(document.querySelector("#main-action")).visibility})');
    assert.deepEqual(state.violations,[]);assert.equal(state.notice,!acknowledged);
    assert.equal(state.visible,'visible');assert.equal(state.mainVisible,'visible');assert.equal(state.cls,0);
    assert.equal(state.barVisible,'visible');assert.equal(state.priceVisible,'visible');assert.equal(state.actionVisible,'visible');
    console.log(JSON.stringify({width,acknowledged,cls:state.cls,readyAfterMeasurement:true,pageVisible:true,mainPriceVisible:true,mainActionVisible:true}));
  }
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
