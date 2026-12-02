import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {assertCompleteWhyHtml} from '../scripts/render-about.mjs';
registerHooks({load(url,context,next){return url.endsWith('.css')?{format:'module',source:'export {};',shortCircuit:true}:next(url,context);}});
const {default:WhyKrakenSection}=await import('../components/home/WhyKrakenSection.tsx');
const {homeText}=await import('../components/home/homeTranslations.ts');
const {whyTranslations}=await import('../components/home/whyTranslations.ts');
const render=language=>renderToStaticMarkup(React.createElement(WhyKrakenSection,{language,t:source=>whyTranslations[language]?.[source]??homeText(language,source)}));

test('the real six-language Why section retains its guarantee and all five compact native disclosures',()=>{
  for(const language of ['de','en','es','pt','it','fr'])assert.doesNotThrow(()=>assertCompleteWhyHtml(render(language)),language);
});

test('missing original or compact content and unsupported insurance claims still stop About pre-rendering',()=>{
  const html=render('de');
  for(const corrupt of [
    html.replace('id="warum-kraken"','id="missing"'),
    html.replace('class="why-assurance"','class="missing"'),
    html.replace('class="why-personal-details"','class="missing"'),
    html.replace('why-compact-panel','missing-panel'),
    html.replace('why-compact-promise','missing-promise'),
    html.replace('class="why-tax-comparison"','class="missing"'),
    html.replace('/terms#agb-9','/terms'),
    html+'<p>Versicherungsschutz</p>',
  ])assert.throws(()=>assertCompleteWhyHtml(corrupt),/Incomplete Warum Kraken HTML/);
});
