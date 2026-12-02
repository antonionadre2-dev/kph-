import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {getPageSeo,SEO_LANGUAGES} from '../src/seo/metadata.ts';
import {PUBLIC_BASE_PATHS,getRouteDisposition} from '../src/routing/route-policy.ts';
import {publicHref} from '../src/routing/site-paths.ts';
import {getSitemapUrls,renderSitemap} from '../scripts/generate-sitemap.mjs';
import {contentLastModified} from '../src/seo/content-modified.ts';
import {getTenancyGuideMetadata,TENANCY_HUB_PATH,ZURICH_CHECKLIST_PATH} from '../src/seo/tenancy-guide-copy.ts';
import {getEndOfTenancyOfferRows} from '../src/seo/end-of-tenancy-metadata.ts';
import {publicPolicyContent} from '../src/kai/policyContent.ts';
import {duplicateSentenceMetric} from './helpers/seo-duplicate-sentences.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const bundled=await build({stdin:{contents:`import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';import {TenancyGuideContent} from './components/TenancyGuidePage.tsx';import EndOfTenancyLanding from './components/EndOfTenancyLanding.tsx';export const guide=(kind,language)=>renderToStaticMarkup(<TenancyGuideContent guide={kind} language={language}/>);export const city=(cityId,language)=>renderToStaticMarkup(<EndOfTenancyLanding cityId={cityId} language={language}/>);`,resolveDir:root,loader:'tsx'},bundle:true,platform:'node',format:'cjs',packages:'external',write:false,loader:{'.css':'empty'},logLevel:'error'});
const mod={exports:{}};new Function('require','module','exports',bundled.outputFiles[0].text)(createRequire(import.meta.url),mod,mod.exports);
const render=mod.exports;
const escaped=text=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#x27;');

test('both new public pages have real six-language HTML, reciprocal SEO and city/calculator links',()=>{
  for(const pathname of [TENANCY_HUB_PATH,ZURICH_CHECKLIST_PATH]){
    const titles=new Set();
    for(const language of SEO_LANGUAGES){
      const href=publicHref(pathname,language),meta=getPageSeo(href),copy=getTenancyGuideMetadata(pathname,language),html=render.guide(pathname===ZURICH_CHECKLIST_PATH,language);
      assert.equal(getRouteDisposition(href).status,200);assert.equal(meta.canonical,'https://krakenpfm.ch'+href);assert.equal(meta.hreflangs.length,7);assert.equal(meta.indexable,true);titles.add(copy.h1);
      assert.equal((html.match(/<h1\b/g)||[]).length,1);assert.ok(html.includes(escaped(copy.h1)));assert.ok(html.includes(`lang="${language==='de'?'de-CH':language}"`));
      assert.equal((html.match(/<ol class="kr-tenancy-checklist">/g)||[]).length,1);
      for(const city of ['zuerich','winterthur','schaffhausen'])assert.ok(html.includes(`href="${publicHref('/umzugsreinigung/'+city,language)}"`));
      assert.ok(html.includes(`href="${publicHref('/offerte?service=end',language)}"`));
      assert.doesNotMatch(html,/<iframe|aggregateRating|ratingValue|reviewCount|localStorage|sessionStorage/);
      if(pathname===TENANCY_HUB_PATH){
        assert.ok(html.includes(escaped(publicPolicyContent(language).guarantee)));
        assert.equal((html.match(/<tbody>[\s\S]*?<\/tbody>/g)||[]).length,1);
        for(const row of getEndOfTenancyOfferRows(language)){
          assert.ok(html.includes(`<td>${row.maxAreaM2} m²</td>`));
          const amount=new Intl.NumberFormat(language==='de'?'de-CH':language,{style:'currency',currency:'CHF',maximumFractionDigits:row.priceCents%100?2:0}).format(row.priceCents/100);
          assert.ok(html.includes(escaped(amount)),`${language}: calculator amount not visible`);
        }
      }else{
        assert.ok(html.includes('https://www.stadt-zuerich.ch/'));
        assert.ok(html.includes('https://www.gerichte-zh.ch/'));
      }
    }
    assert.equal(titles.size,6);
  }
});

test('every public title/description meets the editorial budgets without changing page H1s',()=>{
  assert.equal(PUBLIC_BASE_PATHS.length,27);
  for(const pathname of PUBLIC_BASE_PATHS)for(const language of SEO_LANGUAGES){const meta=getPageSeo(pathname,language);assert.ok(meta.title.length<=60,`${pathname}/${language}: title ${meta.title.length}`);assert.ok(meta.description.length<=160,`${pathname}/${language}: description ${meta.description.length}`);assert.ok(meta.title.trim()&&meta.description.trim());}
  const home=getPageSeo('/','de');assert.equal(home.title,'Umzugsreinigung Zürich mit Abnahmegarantie | Kraken PFM');assert.ok(home.description.length<=155);assert.equal(home.h1,'Umzugsreinigung Zürich');
});

test('the historical Zurich alias redirects once, preserving locale and opaque selection context',()=>{
  for(const language of SEO_LANGUAGES){const prefix=language==='de'?'':'/'+language;const target=publicHref('/umzugsreinigung/zuerich?service=end#prices',language);assert.deepEqual(getRouteDisposition(prefix+'/umzugsreinigung-zuerich?service=end#prices'),{status:301,location:target});assert.equal(getRouteDisposition(target).status,200);}
});

test('all 162 sitemap dates have checked-in content provenance, including retained historical dates',()=>{
  const data=JSON.parse(readFileSync(path.join(root,'src/seo/content-modified.json'),'utf8')),urls=getSitemapUrls(),xml=renderSitemap();
  assert.equal(urls.length,162);assert.equal(data.entries.length,162);assert.equal(new Set(data.entries.map(e=>e.path+'|'+e.locale)).size,162);
  assert.ok(data.entries.some(entry=>entry.basis==='git-content-history'&&entry.date<'2026-12-02'));
  for(const entry of data.entries){assert.ok(entry.sourceFiles.length);if(entry.basis==='git-content-history')assert.equal(entry.date,entry.sourceFiles.map(file=>data.sourceHistory[file].date).sort().at(-1));else assert.equal(entry.date,'2026-12-02');}
  const entries=[...xml.matchAll(/<url><loc>([^<]+)<\/loc>[\s\S]*?<lastmod>([^<]+)<\/lastmod>/g)];assert.equal(entries.length,162);
  for(const [,url,date]of entries)assert.equal(date,contentLastModified(url));
  assert.throws(()=>contentLastModified('/unpublished-page'),/Missing or invalid/);
  assert.equal(contentLastModified('/es/umzugsreinigung'),'2026-12-02');
});

test('Zurich uses less than 40 percent repeated article sentences in every language and only visible FAQs in schema',()=>{
  for(const language of SEO_LANGUAGES){
    const html=render.city('zuerich',language),others=['winterthur','schaffhausen'].map(city=>render.city(city,language)),metric=duplicateSentenceMetric(html,others,language);
    assert.ok(metric.sentences>=30);assert.ok(metric.ratio<=.4,`${language}: ${metric.duplicates}/${metric.sentences}`);
    const meta=getPageSeo('/umzugsreinigung/zuerich',language),faq=meta.structuredData.find(item=>item['@type']==='FAQPage');assert.equal(faq.mainEntity.length,4);
    assert.ok(html.includes(escaped(publicPolicyContent(language).guarantee)));
    assert.ok(faq.mainEntity.some(item=>item.acceptedAnswer.text===publicPolicyContent(language).guarantee));
    for(const item of faq.mainEntity){assert.ok(html.includes(escaped(item.name)));assert.ok(html.includes(escaped(item.acceptedAnswer.text)));}
    assert.ok(html.includes(`href="${publicHref(TENANCY_HUB_PATH,language)}"`));assert.ok(html.includes(`href="${publicHref('/terms#agb-9',language)}"`));
  }
});
