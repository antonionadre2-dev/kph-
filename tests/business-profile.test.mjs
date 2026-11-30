import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { getBusinessProfileCopy, getBusinessProfileFaqs } from '../src/content/business-profile.ts';
import { getPublicPriceOffers } from '../src/booking/publicPricing.ts';
import { getTermsPolicy } from '../src/legal/terms-policy.ts';
import { businessHoursLongLabel } from '../src/config/business-hours.mjs';
import { getHomeFaqs } from '../src/kai/facts.ts';
import { getPageSeo } from '../src/seo/metadata.ts';
import { getApprovedPageMetadata } from '../src/seo/local-metadata.ts';

const languages=['de','en','es','pt','it','fr'];
const bundle=await build({stdin:{contents:`import React from 'react';import{renderToStaticMarkup}from'react-dom/server';
 import Home from './components/home/ApprovedHome.tsx';import{ServicesContent}from'./components/services/ApprovedServices.tsx';import{I18nProvider}from'./i18n.ts';
 export const render=(language,services=false)=>renderToStaticMarkup(<I18nProvider initialLanguage={language}>{services?<ServicesContent language={language}/>:<Home onNavigate={()=>{}}/>}</I18nProvider>);`,resolveDir:process.cwd(),loader:'tsx'},
 bundle:true,platform:'node',format:'cjs',packages:'external',write:false,loader:{'.css':'empty'},logLevel:'warning'});
const module={exports:{}};new Function('require','module','exports',bundle.outputFiles[0].text)(createRequire(import.meta.url),module,module.exports);
const decode=value=>value.replaceAll('&amp;','&').replaceAll('&#x27;',"'").replaceAll('&quot;','"').replaceAll('&lt;','<').replaceAll('&gt;','>');

test('business copy retains the live calculator scope, official hours and authoritative guarantee/payment in six languages',()=>{
 const before=JSON.stringify(getPublicPriceOffers()),offer=getPublicPriceOffers().find(value=>value.service==='end');
 for(const language of languages){
  const profile=getBusinessProfileCopy(language),policy=getTermsPolicy(language),number=value=>value.toLocaleString(language==='de'?'de-CH':language,{maximumFractionDigits:2});
  assert.equal(profile.locale,language);assert.ok(profile.description.includes(businessHoursLongLabel(language)));
  assert.ok(profile.description.includes(profile.visits));assert.ok(profile.description.includes('WhatsApp'));
  assert.deepEqual(profile.faqs.map(faq=>faq.id),['price','guarantee','areas','payment']);assert.deepEqual(getHomeFaqs(language),getBusinessProfileFaqs(language));
  assert.equal(profile.faqs.find(faq=>faq.id==='guarantee').answer,policy.guaranteeScope);
  const payment=profile.faqs.find(faq=>faq.id==='payment');assert.ok(payment.answer.startsWith(policy.prepayment));assert.equal(payment.termsSection,4);
  assert.match(payment.answer,/48/);assert.doesNotMatch(payment.answer,/15\s?%|Anzahlung|Restbetrag/);
  for(const text of [profile.services.end.description,profile.faqs[0].answer]){
   for(const value of [offer.minimumCents/100,offer.quote.appliedTier.rooms,offer.quote.appliedTier.maxAreaM2,offer.selection.bathrooms])assert.ok(text.includes(number(value)));
  }
  assert.equal(profile.faqs[0].calculator,true);
  assert.equal(Object.keys(profile.services).length,5);assert.ok(Object.values(profile.services).every(service=>service.title&&service.description));
  assert.doesNotMatch(JSON.stringify(profile),/\{(?:price|rooms|area|bathrooms|hours|visits)\}/);
  if(language!=='de'){assert.notEqual(profile.summary,getBusinessProfileCopy('de').summary);assert.notEqual(profile.faqs[0].answer,getBusinessProfileCopy('de').faqs[0].answer);}
 }
 assert.equal(JSON.stringify(getPublicPriceOffers()),before,'presentation never changes the calculator or its commercial rules');
 assert.deepEqual(getBusinessProfileCopy('de-CH'),getBusinessProfileCopy('de'));
 assert.deepEqual(getBusinessProfileCopy('unsupported'),getBusinessProfileCopy('de'));
 const source=readFileSync(new URL('../src/content/business-profile.ts',import.meta.url),'utf8');
 assert.doesNotMatch(source,/CHF\s*\d/,'the new copy has no independent monetary table');
});

test('visible Home and Services share all four complete FAQs and business descriptions with JSON-LD without replacing page metadata',()=>{
 for(const language of languages){
  const profile=getBusinessProfileCopy(language),home=decode(module.exports.render(language)),services=decode(module.exports.render(language,true));
  assert.ok(home.includes(profile.summary));assert.ok(services.includes(profile.description));
  for(const service of Object.values(profile.services))assert.ok(services.includes(service.description));
  for(const [path,html]of [['/',home],['/leistungen',services]]){
   const seo=getPageSeo(path,language),business=seo.structuredData.find(node=>node['@type']==='LocalBusiness');
   assert.equal(business.description,profile.summary);
   const faq=seo.structuredData.find(node=>node['@type']==='FAQPage');
   assert.deepEqual(faq.mainEntity.map(row=>({question:row.name,answer:row.acceptedAnswer.text})),profile.faqs.map(({question,answer})=>({question,answer})));
   for(const row of profile.faqs){assert.ok(html.includes(row.question));assert.ok(html.includes(row.answer));}
   assert.equal((html.match(/<h1\b/g)||[]).length,1);
   assert.equal(seo.description,getApprovedPageMetadata(path,language).description,'the profile description is not stuffed into page meta');
  }
  // Existing useful service questions remain, including their legal links.
  assert.ok(services.includes('/terms#agb-7'));assert.ok(services.includes('/terms#agb-6'));
 }
});
