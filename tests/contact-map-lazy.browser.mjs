import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {startChrome} from './helpers/chrome-cdp.mjs';

// Local, real component + native IntersectionObserver. No provider credentials,
// application APIs, customer records, bookings or external requests are used.
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const built=await build({stdin:{resolveDir:root,loader:'tsx',contents:`
  import React from 'react';import{createRoot}from'react-dom/client';
  import ContactCoverageMap from './components/contact/ContactCoverageMap.tsx';
  import{getContactCopy}from'./src/contact/contact-copy.ts';
  createRoot(document.getElementById('fixture')).render(<ContactCoverageMap language="de" labels={getContactCopy('de').map}/>);
`},bundle:true,platform:'browser',format:'esm',write:false,loader:{'.css':'empty'},define:{'process.env.NODE_ENV':'"production"'},logLevel:'silent'});
const css=await readFile(path.join(root,'components/contact/contact-coverage-map.css'),'utf8');
const names=['coverage-placeholder.svg','coverage-region.svg','coverage-region-mobile.svg'];
const assets=new Map(await Promise.all(names.map(async name=>['/kraken-contact/assets/'+name,await readFile(path.join(root,'public/kraken-contact/assets',name))])));
const server=http.createServer((request,response)=>{
  const pathname=new URL(request.url,'http://localhost').pathname;
  if(pathname==='/fixture.js'){response.setHeader('content-type','application/javascript');response.end(built.outputFiles[0].contents);}
  else if(assets.has(pathname)){response.setHeader('content-type','image/svg+xml');response.end(assets.get(pathname));}
  else if(pathname==='/'){response.setHeader('content-type','text/html');response.end(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0}#fixture{max-width:1100px;margin:auto}.spacer{height:1600px}${css}</style></head><body><div class="spacer"></div><main id="kraken-contact-real"><div id="fixture" class="kraken-home"></div></main><script type="module" src="/fixture.js"></script></body></html>`);}
  else{response.statusCode=404;response.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await startChrome(),requests=[];
try{
  await browser.send('Network.enable');await browser.send('Network.setCacheDisabled',{cacheDisabled:true});
  browser.on('Network.requestWillBeSent',event=>{if(event.request.url.includes('/coverage-region'))requests.push({url:event.request.url,loaderId:event.loaderId});});
  for(const width of [390,1280]){
    requests.length=0;await browser.viewport(width,844);
    const navigation=await browser.send('Page.navigate',{url:origin+'/?viewport='+width});
    // A viewport change can legitimately select another image for the previous
    // document's already-visible map. Attribute requests to the new document.
    const documentRequests=()=>requests.filter(request=>request.loaderId===navigation.loaderId).map(request=>request.url);
    await browser.waitFor('!!document.querySelector(".kr-contact-coverage-map picture img")');
    await browser.evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
    const initial=await browser.evaluate('document.querySelector(".kr-contact-coverage-map picture img").getAttribute("src")');
    assert.equal(initial,'/kraken-contact/assets/coverage-placeholder.svg');
    assert.deepEqual(documentRequests(),[],width+': no cartographic SVG is requested before the map is visible');
    await browser.evaluate('document.querySelector(".kr-contact-coverage-map").scrollIntoView({behavior:"instant"})');
    const expected=origin+'/kraken-contact/assets/'+(width<601?'coverage-region-mobile.svg':'coverage-region.svg');
    await browser.waitFor('document.querySelector(".kr-contact-coverage-map picture img").currentSrc==='+JSON.stringify(expected));
    assert.ok(documentRequests().includes(expected),width+': the correct real map is requested after intersection');
    console.log(JSON.stringify({width,initialMapRequests:0,visibleMap:expected.slice(origin.length)}));
  }
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
