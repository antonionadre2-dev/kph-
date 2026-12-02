import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { injectPageSeo } from '../src/seo/html.ts';
import { clientSeoState, headHasCurrentSeo, createClientSeoScheduler } from '../src/seo/client-state.ts';
import { syncClientSeo } from '../src/seo/client.ts';
import { getPageSeo } from '../src/seo/metadata.ts';
import {syncAccountHead} from '../src/account/private-head.ts';
import {ACCOUNT_LOCALES,accountPrivateMetadata,loadAccountLocale} from '../components/account/account-locale.ts';
import {publicHref} from '../src/routing/site-paths.ts';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const decode=value=>value.replaceAll('&quot;','"').replaceAll('&#39;',"'").replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&amp;','&');
class Element {
  constructor(tag,owner){this.tag=tag;this.owner=owner;this.attrs={};this.textContent='';}
  getAttribute(key){return this.attrs[key]??null;}setAttribute(key,value){this.attrs[key]=String(value);}
  remove(){this.owner.nodes=this.owner.nodes.filter(node=>node!==this);}
}
for(const key of ['name','content','id','type','href','rel'])Object.defineProperty(Element.prototype,key,{get(){return this.getAttribute(key)||'';},set(value){this.setAttribute(key,value);}});
function documentFrom(html){
  const doc={nodes:[],title:decode(html.match(/<title>([\s\S]*?)<\/title>/)?.[1]||''),documentElement:{lang:html.match(/<html[^>]*lang="([^"]+)"/)?.[1]||'de-CH'}};
  doc.createElement=tag=>new Element(tag,doc);
  doc.querySelectorAll=selector=>doc.nodes.filter(node=>{
    const tag=selector.match(/^[a-z]+/)?.[0];if(tag&&node.tag!==tag)return false;
    if(selector.startsWith('#')&&node.id!==selector.slice(1))return false;
    return [...selector.matchAll(/\[([\w:-]+)(?:="([^"]*)")?\]/g)].every(([,key,value])=>value===undefined?node.getAttribute(key)!==null:node.getAttribute(key)===value);
  });
  doc.querySelector=selector=>doc.querySelectorAll(selector)[0]||null;
  doc.head={querySelector:doc.querySelector,querySelectorAll:doc.querySelectorAll,appendChild:node=>doc.nodes.push(node)};
  for(const match of html.matchAll(/<(meta|link|script)\b([^>]*)>/g)){
    const node=doc.createElement(match[1]);
    for(const [,key,value]of match[2].matchAll(/([\w:-]+)="([^"]*)"/g))node.setAttribute(key,decode(value));
    if(match[1]==='script')node.textContent=html.slice(match.index+match[0].length,html.indexOf('</script>',match.index));
    doc.nodes.push(node);
  }
  return doc;
}
const template='<html lang="de-CH"><head><title>Fixture</title></head><body></body></html>';
const flush=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return{promise,resolve};};

test('the initial App graph has lightweight routing and no full metadata, FAQ or regional body dependency',async()=>{
  const result=await build({entryPoints:[path.join(root,'components/App.tsx')],bundle:true,write:false,metafile:true,platform:'browser',format:'esm',splitting:true,outdir:path.join(root,'node_modules/.cache/seo-graph'),packages:'external',loader:{'.css':'empty'},logLevel:'silent'});
  const seen=new Set();
  function visit(key){if(seen.has(key))return;seen.add(key);for(const item of result.metafile.inputs[key]?.imports||[])if(!item.external&&item.kind!=='dynamic-import')visit(item.path);}
  visit('components/App.tsx');
  assert.ok(seen.has('src/routing/router.ts'));
  for(const file of seen)assert.doesNotMatch(file,/(?:^seoConfig\.ts$|src\/seo\/(?:metadata\.ts$|client\.ts$|local-metadata|regional-metadata|page-faqs|end-of-tenancy)|src\/seo\/regions\/)/,file);
});

test('complete matching SSR heads skip deferred metadata on production, preview and private entry',()=>{
  for(const [url,language,allow]of [['/','de',true],['/fr/umzugsreinigung/zuerich','fr',true],['/es/offerte?booking=opaque-capability','es',true],['/','de',false]]){
    const doc=documentFrom(injectPageSeo(template,url,language,{allowIndexing:allow}));let loads=0;
    const scheduler=createClientSeoScheduler(async()=>{loads++;return{syncClientSeo};},()=>url);
    scheduler.synchronize(url,language,doc,allow);
    assert.equal(headHasCurrentSeo(doc,clientSeoState(url,language,allow)),true,url);assert.equal(loads,0,url);
    assert.doesNotMatch(doc.querySelector('meta[name="kraken-route-seo"]').content,/opaque-capability|booking=/);
  }
});

test('the selected account catalogue produces the same private head as SSR in all six languages and three private routes',async()=>{
  const fields=[['name','description'],['property','og:title'],['property','og:description'],['property','og:url'],['property','og:locale'],['name','twitter:title'],['name','twitter:description'],['name','robots'],['name','kraken-route-seo']];
  for(const language of ACCOUNT_LOCALES){
    await loadAccountLocale(language);
    for(const route of ['/login','/register','/dashboard'])for(const allowIndexing of [true,false]){
      const url=publicHref(route,language)+'?tab=bookings&booking=opaque-private&email=private%40example.test#account';
      const copy=accountPrivateMetadata(language,route),meta=getPageSeo(url,language);
      assert.deepEqual(copy,{title:meta.title,description:meta.description},language+route);
      const doc=documentFrom(injectPageSeo(template,'/','de'));
      assert.ok(doc.querySelectorAll('link[rel="alternate"][hreflang]').length>0);
      syncAccountHead(doc,url,language,copy,allowIndexing);
      const ssr=documentFrom(injectPageSeo(template,url,language,{allowIndexing}));
      assert.equal(doc.title,ssr.title);assert.equal(doc.documentElement.lang,ssr.documentElement.lang);
      for(const [attribute,key]of fields){
        const selector=`meta[${attribute}="${key}"]`;
        assert.equal(doc.querySelector(selector)?.content,ssr.querySelector(selector)?.content,language+route+': '+key);
        assert.equal(doc.querySelectorAll(selector).length,1,selector);
      }
      assert.equal(doc.querySelector('meta[name="robots"]').content,allowIndexing?'noindex, follow':'noindex, nofollow');
      assert.equal(doc.querySelector('link[rel="canonical"]').href,'https://krakenpfm.ch'+publicHref(route,language));
      assert.equal(doc.querySelectorAll('link[rel="alternate"][hreflang]').length,0);
      assert.equal(doc.querySelectorAll('script[type="application/ld+json"]').length,1);
      assert.deepEqual(JSON.parse(doc.querySelector('#kraken-page-schema').textContent),{'@context':'https://schema.org','@graph':[]});
      for(const node of doc.nodes)assert.doesNotMatch(JSON.stringify(node.attrs)+node.textContent,/opaque-private|private%40example|private@example|tab=bookings/);
      assert.equal(headHasCurrentSeo(doc,clientSeoState(url,language,allowIndexing)),true);
      // Remounting or changing a private tab replaces its head without accumulating tags.
      syncAccountHead(doc,publicHref(route,language)+'?tab=account',language,copy,allowIndexing);
      assert.equal(doc.querySelectorAll('#kraken-page-schema').length,1);
      assert.equal(doc.querySelectorAll('link[rel="canonical"]').length,1);
    }
  }
});

test('the account synchronizer can populate an empty head and refuses public pages without mutation',()=>{
  const doc=documentFrom(template),copy=accountPrivateMetadata('de','/dashboard');
  syncAccountHead(doc,'/dashboard?booking=opaque-private','de',copy,true);
  assert.equal(doc.querySelector('meta[name="robots"]').content,'noindex, follow');
  assert.equal(doc.querySelector('link[rel="canonical"]').href,'https://krakenpfm.ch/dashboard');
  assert.equal(doc.title,copy.title);
  assert.equal(headHasCurrentSeo(doc,clientSeoState('/dashboard','de',true)),true);
  const snapshot=()=>JSON.stringify({title:doc.title,language:doc.documentElement.lang,nodes:doc.nodes.map(node=>({tag:node.tag,attrs:node.attrs,text:node.textContent}))});
  const before=snapshot();
  assert.throws(()=>syncAccountHead(doc,'/','de',copy,true),/ACCOUNT_HEAD_REQUIRES_PRIVATE_ROUTE/);
  assert.equal(snapshot(),before);
});

test('actual SPA head synchronization updates locale/schema, makes private routes safe immediately and cancels obsolete work',async()=>{
  const previousDocument=globalThis.document,previousWindow=globalThis.window;
  try{
    const doc=documentFrom(injectPageSeo(template,'/','de'));globalThis.document=doc;globalThis.window={location:{hostname:'krakenpfm.ch'}};
    let current='/';const requests=[];
    const scheduler=createClientSeoScheduler(()=>{const request=deferred();requests.push(request);return request.promise;},()=>current);
    current='/fr/umzugsreinigung/zuerich';scheduler.synchronize(current,'fr',doc,true);
    assert.equal(requests.length,1);requests[0].resolve({syncClientSeo});await flush();
    assert.equal(doc.title,getPageSeo(current).title);assert.equal(headHasCurrentSeo(doc,clientSeoState(current,'fr')),true);
    assert.equal(doc.querySelector('meta[property="og:locale"]').content,'fr_CH');
    assert.ok(JSON.parse(doc.querySelector('#kraken-page-schema').textContent)['@graph'].some(item=>item['@type']==='FAQPage'));
    current='/es/offerte?booking=opaque-private';scheduler.synchronize(current,'es',doc,true);
    assert.equal(doc.querySelector('meta[name="robots"]').content,'noindex, follow');
    assert.equal(doc.querySelectorAll('link[rel="alternate"][hreflang]').length,0);assert.equal(doc.querySelector('#kraken-page-schema'),null);
    requests[1].resolve({syncClientSeo});await flush();
    assert.equal(headHasCurrentSeo(doc,clientSeoState(current,'es')),true);
    assert.deepEqual(JSON.parse(doc.querySelector('#kraken-page-schema').textContent)['@graph'],[]);
    assert.doesNotMatch(doc.querySelector('link[rel="canonical"]').href,/opaque-private/);
    current='/en/ueber-uns';scheduler.synchronize(current,'en',doc,true);
    current='/';scheduler.synchronize(current,'de',doc,true);
    requests[3].resolve({syncClientSeo});await flush();const title=doc.title;
    requests[2].resolve({syncClientSeo});await flush();
    assert.equal(doc.title,title);assert.equal(headHasCurrentSeo(doc,clientSeoState('/','de')),true);
  }finally{globalThis.document=previousDocument;globalThis.window=previousWindow;}
});
