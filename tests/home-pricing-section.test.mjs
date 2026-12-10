import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {getHomePricingCards} from '../components/home/home-pricing.data.ts';
import {HANDOVER_GUARANTEE_COPY} from '../components/handover-guarantee.copy.ts';
import {publicHref} from '../src/routing/site-paths.ts';
import {HOME_PRICING_COPY} from '../components/home/home-pricing.copy.ts';
import {getPublicPriceOffers} from '../src/booking/publicPricing.ts';

const root=process.cwd();
const bundle=await build({stdin:{contents:`import React from 'react';import{renderToStaticMarkup}from'react-dom/server';
 import Pricing from './components/home/KrakenHomePricing.tsx';
 import Home from './components/home/ApprovedHome.tsx';import{I18nProvider}from'./i18n.ts';
 export const render=language=>renderToStaticMarkup(<Pricing language={language}/>);
 export const home=language=>renderToStaticMarkup(<I18nProvider initialLanguage={language}><Home onNavigate={()=>{}}/></I18nProvider>);`,resolveDir:root,loader:'tsx'},bundle:true,platform:'node',format:'cjs',packages:'external',write:false,loader:{'.css':'empty'},logLevel:'warning'});
const module={exports:{}};
new Function('require','module','exports',bundle.outputFiles[0].text)(createRequire(import.meta.url),module,module.exports);
const {render,home}=module.exports;
const languages=['de','en','es','pt','it','fr'];
const decode=value=>value.replaceAll('&amp;','&').replaceAll('&#x27;',"'");
const fill=(value,vars)=>value.replace(/\{([a-zA-Z]+)\}/g,(_,key)=>vars[key]);

test('homepage presentation reads all five executable calculator offers and their actual minimums',()=>{
 const cards=getHomePricingCards(),offers=getPublicPriceOffers();
 assert.deepEqual(cards.map(c=>c.service),['end','regular','windows','deep','moving']);
 for(const card of cards){
  const offer=offers.find(o=>o.service===card.service);
  assert.equal(card.priceCents,offer.hourlyRateCents??offer.minimumCents);
  if('minimumCents'in card){assert.equal(card.minimumCents,offer.quote.totalCents);assert.equal(card.minHours,offer.minimumHours);}
  if(card.service==='moving')assert.equal(card.travelCents,offer.quote.lines.find(l=>l.id==='moving-travel').totalCents);
  if(card.service==='end'){assert.equal(card.maxRooms,offer.quote.appliedTier.rooms);assert.equal(card.maxAreaM2,offer.quote.appliedTier.maxAreaM2);assert.equal(card.bathrooms,offer.selection.bathrooms);}
 }
 assert.deepEqual(cards.map(c=>c.priceCents),[45000,4000,12000,4400,9500]);
 assert.deepEqual(cards.filter(c=>'minimumCents'in c).map(c=>c.minimumCents),[10000,13200,25000]);
});

test('six languages retain prices, units, complete conditions and native locale-preserving calculator links',()=>{
 for(const language of languages){
  const html=decode(render(language)),copy=HOME_PRICING_COPY[language];
  const cards=[...html.matchAll(/<article[^>]*data-public-price-service="([^"]+)"[^>]*>([\s\S]*?)<\/article>/g)];
  assert.equal(cards.length,5);assert.ok(html.includes(copy.title));assert.ok(html.includes(copy.vatNote));
  assert.equal(html.split(copy.vatNote).length-1,1);assert.ok(html.includes(copy.travelNote));assert.ok(html.includes(copy.extrasNote));
  assert.doesNotMatch(html,/\{(?:rooms|area|bathrooms|minimum|hours|travel|service)\}|<iframe|role="tab|<article[^>]*\shidden=|<article[^>]*aria-hidden="true"|kr-public-price-vat/);
  for(const [,service,body] of cards){
   const data=getHomePricingCards().find(c=>c.service===service),text=copy.cards[service];
   const format=new Intl.NumberFormat(language+'-CH',{maximumFractionDigits:2});
   const vars={minimum:'minimumCents'in data?`${format.format(data.minimumCents/100)} CHF`:'',hours:'minHours'in data?format.format(data.minHours):'',travel:data.service==='moving'?`${format.format(data.travelCents/100)} CHF`:'',rooms:data.service==='end'?format.format(data.maxRooms):'',area:data.service==='end'?format.format(data.maxAreaM2):'',bathrooms:data.service==='end'?format.format(data.bathrooms):''};
   for(const key of ['basis','highlightTitle','highlightDetail','description'])assert.ok(body.includes(fill(text[key],vars)),language+': '+service+' '+key);
   if(text.important)assert.ok(body.includes(text.important));
   assert.equal(body.includes(HANDOVER_GUARANTEE_COPY[language].short),service==='end');
   assert.ok(body.includes(`>${format.format(data.priceCents/100)}</span><small>CHF${data.unit==='hour'?'/h':''}</small>`));
   const url=new URL(body.match(/href="([^"]+)"/)[1],'https://krakenpfm.ch');
   assert.equal(url.pathname,(language==='de'?'':'/'+language)+'/offerte');assert.equal(url.searchParams.get('service'),service);
   assert.ok(body.includes(fill(copy.calculateAria,{service:text.title})));
  }
 }
 assert.ok(render('invalid').includes(HOME_PRICING_COPY.de.title));
});

test('Home replaces the old section once and keeps its existing order and surrounding selectors',()=>{
 for(const language of languages){
  const html=home(language);
  const guarantee=html.indexOf('data-handover-guarantee=""');
  assert.ok(guarantee>html.indexOf('hero-primary-action'));
  assert.ok(guarantee<html.indexOf('hero-service-details'));
  assert.ok(html.includes(`href="${publicHref('/terms#agb-9-2',language)}"`));
  const owner=html.indexOf('class="kr-owner-experience"');
  assert.ok(owner>guarantee&&owner<html.indexOf('hero-service-details'));
  assert.ok(html.slice(owner,html.indexOf('</p>',owner)).includes(`href="${publicHref('/ueber-uns#geschichte',language)}">Antonio Nadre Gomes Mendes`));
  assert.equal((html.match(/id="home-prices"/g)||[]).length,1);
  assert.equal((html.match(/id="home-prices-title"/g)||[]).length,1);
  assert.equal((html.match(/data-public-price-service=/g)||[]).length,5);
  assert.equal((html.match(/class="kraken-home-pricing"/g)||[]).length,1);
  assert.ok(html.indexOf('class="service-cards"')<html.indexOf('id="home-prices"'));
  assert.ok(html.indexOf('id="home-prices"')<html.indexOf('id="warum-kraken"'));
  assert.match(html,/id="servicePreviewControls"/);assert.match(html,/class="[^"]*service-option/);
 }
 const css=readFileSync(new URL('../components/home/kraken-home-pricing.css',import.meta.url),'utf8');
 assert.match(css,/grid-template-columns: repeat\(5/);assert.match(css,/@container kraken-home-pricing \(max-width: 479px\)/);
 assert.match(css,/focus-visible/);assert.doesNotMatch(css,/(?:^|\})\s*(?:h[1-6]|a|button|body|html)\s*\{/);
});
