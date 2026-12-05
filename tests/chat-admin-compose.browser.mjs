import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdir,writeFile} from 'node:fs/promises';
import {createServer as createViteServer} from 'vite';
import react from '@vitejs/plugin-react';
import {startChrome} from './helpers/chrome-cdp.mjs';
const vite=await createViteServer({configFile:false,root:process.cwd(),server:{middlewareMode:true,hmr:false},plugins:[react()],appType:'custom'});
const server=http.createServer(async(req,res)=>{if(req.url?.startsWith('/__admin_compose')){res.setHeader('Content-Type','text/html');res.end(await vite.transformIndexHtml(req.url,'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body,#root{margin:0;height:100%;width:100%;font-family:system-ui,sans-serif}*{box-sizing:border-box}</style></head><body><div id="root"></div><script type="module" src="/tests/fixtures/chat-admin-compose.tsx"></script></body></html>'));}else vite.middlewares(req,res,()=>{res.statusCode=404;res.end();});});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port,browser=await startChrome(),results=[],external=[],runtimeErrors=[];
browser.on('Runtime.exceptionThrown',event=>runtimeErrors.push(event.exceptionDetails?.exception?.description||event.exceptionDetails?.text));
const key=async(key,code,number)=>{const native=process.platform==='darwin'?({Enter:36,Escape:53,Tab:48,ArrowDown:125}[code]??number):number;await browser.send('Input.dispatchKeyEvent',{type:'keyDown',key,code,windowsVirtualKeyCode:number,nativeVirtualKeyCode:native,...(key==='Enter'?{text:'\r',unmodifiedText:'\r'}:{})});await browser.send('Input.dispatchKeyEvent',{type:'keyUp',key,code,windowsVirtualKeyCode:number,nativeVirtualKeyCode:native});};
try{
 browser.on('Fetch.requestPaused',event=>{const url=new URL(event.request.url);if(url.origin===origin)void browser.send('Fetch.continueRequest',{requestId:event.requestId});else{external.push(url.origin);void browser.send('Fetch.failRequest',{requestId:event.requestId,errorReason:'BlockedByClient'});}});
 await browser.send('Fetch.enable',{patterns:[{urlPattern:'*'}]});
 for(const language of['es','de'])for(const [width,height]of[[375,812],[1280,900]]){
  await browser.viewport(width,height);await browser.send('Page.navigate',{url:origin+'/__admin_compose?lang='+language});await browser.waitFor("Boolean(window.__adminCompose&&document.querySelector('.kr-chat-new-conversation'))&&window.__adminCompose.loads.length===1");
  const label=language==='de'?'Neue Nachricht':'Nuevo mensaje';
  assert.equal(await browser.evaluate("document.querySelector('.kr-chat-new-conversation').getAttribute('aria-label')"),label);
  const size=await browser.evaluate("(()=>{const r=document.querySelector('.kr-chat-new-conversation').getBoundingClientRect();return{width:r.width,height:r.height};})()");assert.ok(size.width>=44&&size.height>=44);
  await browser.send('Page.bringToFront');await browser.evaluate("document.querySelector('.kr-chat-new-conversation').focus();true");await key('Enter','Enter',13);await browser.waitFor("Boolean(document.querySelector('dialog.kr-chat-compose-dialog[open]'))");
  assert.equal(await browser.evaluate("document.activeElement.id"),'kr-chat-compose-search');
  assert.deepEqual(await browser.evaluate("[...document.querySelectorAll('#kr-chat-new-conversation input[type=radio]')].map(input=>input.value)"),['new-customer']);
  await browser.evaluate("[...document.querySelectorAll('.kr-chat-compose-actions button')].find(button=>button.type==='button').click();true");await browser.waitFor("!document.querySelector('dialog.kr-chat-compose-dialog[open]')&&document.activeElement===document.querySelector('.kr-chat-new-conversation')");
  assert.deepEqual(await browser.evaluate('window.__adminCompose.loads'),[null]);
  await key('Enter','Enter',13);await browser.waitFor("Boolean(document.querySelector('dialog.kr-chat-compose-dialog[open]'))");await key('Escape','Escape',27);await browser.waitFor("!document.querySelector('dialog.kr-chat-compose-dialog[open]')&&document.activeElement===document.querySelector('.kr-chat-new-conversation')");
  assert.deepEqual(await browser.evaluate('window.__adminCompose.loads'),[null]);
  await key('Enter','Enter',13);await browser.waitFor("Boolean(document.querySelector('dialog.kr-chat-compose-dialog[open]'))");
  const geometry=await browser.evaluate("(()=>{const r=document.querySelector('dialog.kr-chat-compose-dialog').getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,bodyWidth:document.documentElement.scrollWidth};})()");assert.equal(geometry.bodyWidth,width);assert.ok(geometry.x>=0&&geometry.y>=0&&geometry.x+geometry.width<=width+1&&geometry.y+geometry.height<=height+1);
  if(process.env.KRAKEN_CHAT_COMPOSE_EVIDENCE){await mkdir(process.env.KRAKEN_CHAT_COMPOSE_EVIDENCE,{recursive:true});await writeFile(process.env.KRAKEN_CHAT_COMPOSE_EVIDENCE+`/compose-${language}-${width}.png`,await browser.screenshot());}
  await browser.evaluate("document.querySelector('#kr-chat-new-conversation input[value=\"new-customer\"]').click();document.querySelector('#kr-chat-new-conversation input[value=\"new-customer\"]').focus();true");await browser.waitFor("document.querySelector('#kr-chat-new-conversation input[value=\"new-customer\"]').checked");await key('Tab','Tab',9);await key('Tab','Tab',9);assert.equal(await browser.evaluate("document.activeElement.type"),'submit');await key('Enter','Enter',13);
  await browser.waitFor("!document.querySelector('dialog.kr-chat-compose-dialog[open]')&&window.__adminCompose.loads.includes('new-customer')&&Boolean(document.querySelector('.kr-chat-thread'))");
  assert.equal(await browser.evaluate('window.__adminCompose.sends'),0);assert.equal(await browser.evaluate('document.documentElement.scrollWidth'),width);
  results.push({language,width,height,composeControl44px:true,onlyExistingMatchingCustomer:true,cancelAndEscapeRestoreFocus:true,noLoadOnCancel:true,selectedUidReachedActualProviderLoad:true,keyboardOpeningCancelAndSubmit:true,selectionViaNativeRadioClick:true,noMessagesSent:true,noHorizontalOverflow:true});
 }
 assert.deepEqual(external,[]);const report={passed:true,results,externalRequests:0};if(process.env.KRAKEN_CHAT_COMPOSE_EVIDENCE)await writeFile(process.env.KRAKEN_CHAT_COMPOSE_EVIDENCE+'/results.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
}catch(error){console.error(JSON.stringify({runtimeErrors,body:await browser.evaluate("document.body.innerText.slice(0,2000)"),active:await browser.evaluate("document.activeElement?.outerHTML.slice(0,1000)")},null,2));throw error;}finally{await browser.close();await vite.close();await new Promise(resolve=>server.close(resolve));}
