import {HANDOVER_GUARANTEE_COPY} from '../components/handover-guarantee.copy.ts';
import {publicPolicyContent} from '../src/kai/policyContent.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { getPublicPriceOffers } from '../src/booking/publicPricing.ts';
import { publicPriceText } from '../src/booking/publicPricingCopy.ts';
import { homeText } from '../components/home/homeTranslations.ts';
import { publicHref } from '../src/routing/site-paths.ts';
import { getBusinessProfileFaqs } from '../src/content/business-profile.ts';
import { getBrandTranslation, KRAKEN_COMPANY_DESCRIPTOR } from '../src/i18n/public-translations.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bundle = await build({
  stdin: { contents: `
    import React from 'react';import{renderToStaticMarkup}from'react-dom/server';
    import{I18nProvider}from'./i18n.ts';
    import ApprovedHome from'./components/home/ApprovedHome.tsx';
    import ApprovedHeader from'./components/home/ApprovedHeader.tsx';
    import{FooterContent}from'./components/Footer.tsx';
    import CustomerReviews from'./components/home/CustomerReviews.tsx';
    export const render=language=>renderToStaticMarkup(<I18nProvider initialLanguage={language}><ApprovedHome onNavigate={()=>{}}/></I18nProvider>);
    export const renderHeader=language=>renderToStaticMarkup(<I18nProvider initialLanguage={language}><ApprovedHeader onNavigate={()=>{}}/></I18nProvider>);
    export const renderFooter=language=>renderToStaticMarkup(<FooterContent language={language}/>);
    export const renderReviews=(language,reviews)=>renderToStaticMarkup(<CustomerReviews language={language} reviews={reviews}/>);
  `, resolveDir: root, loader: 'tsx' },
  bundle: true, platform: 'node', format: 'cjs', packages: 'external', write: false,
  loader: { '.css': 'empty' }, logLevel: 'warning',
});
const module = { exports: {} };
new Function('require', 'module', 'exports', bundle.outputFiles[0].text)(createRequire(import.meta.url), module, module.exports);
const { render, renderHeader, renderFooter, renderReviews } = module.exports;
const languages = ['de', 'en', 'es', 'pt', 'it', 'fr'];
const decode = value => value.replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'");
const escapeMarkup = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#x27;');

test('the first homepage action sells the calculated move-out package with the real service and canonical locale', () => {
  const offer = getPublicPriceOffers().find(item=>item.service==='end');
  assert.ok(offer.minimumCents > 0 && offer.quote.appliedTier);
  for (const language of languages) {
    const html=render(language),main=html.slice(html.indexOf('<main'));
    assert.match(main, /<h1 id="hero-title">/);
    assert.ok(main.includes('<h1 id="hero-title">'+homeText(language,'Umzugsreinigung Zürich')+'</h1>'));
    assert.ok(main.includes(homeText(language,'Für Ihr Zuhause in Schaffhausen, Winterthur und Zürich.')));
    const amount=new Intl.NumberFormat(language==='de'?'de-CH':language,{style:'currency',currency:offer.quote.currency,currencyDisplay:'code',minimumFractionDigits:0,maximumFractionDigits:0}).format(offer.minimumCents/100);
    assert.ok(main.includes(publicPriceText(language,'from',{price:amount})));
    const action=main.match(/<a[^>]*class="[^"]*hero-primary-action[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    assert.ok(action);
    assert.equal(decode(action[1]),publicHref('/quote?service=end',language));
    assert.ok(action[2].includes(homeText(language,'Umzugsreinigung berechnen')));
    assert.ok(main.indexOf(action[0])<main.indexOf('id="sceneOpen"'));
    assert.ok(main.indexOf(action[0])<main.indexOf('class="scene-hotspot'));
    const guarantee=main.match(/<p class="hero-guarantee" data-handover-guarantee="">([\s\S]*?)<\/p>/)?.[1];
    const copy=HANDOVER_GUARANTEE_COPY[language];
    assert.ok(guarantee?.includes(escapeMarkup(homeText(language,'Abnahmegarantie beim Pauschalpaket'))));
    assert.ok(guarantee.includes(escapeMarkup(homeText(language,'Wird die vereinbarte Reinigung bei der offiziellen Abgabe beanstandet, reinigen wir die betroffenen Bereiche kostenlos nach.'))));
    assert.ok(guarantee.includes('href="'+publicHref('/terms#agb-9-2',language)+'"'));
    assert.ok(!guarantee.includes(escapeMarkup(copy.hourly)));
    assert.ok(!guarantee.includes(escapeMarkup(copy.exclusions)));
    assert.ok(main.includes(escapeMarkup(publicPolicyContent(language).guaranteeScope)));
    assert.ok(main.includes('href="'+publicHref('/terms#agb-9',language)+'"'));
    // The guarantee/insurance marketing blocks cannot make blanket 100% claims.
    // The legal FAQ separately describes actual payment obligations rather than
    // using a percentage as an unconditional marketing guarantee.
    const marketing=main.slice(0,main.indexOf('<section class="faq-section'));
    assert.ok(marketing.length>0);
    assert.doesNotMatch(marketing.replace(/<style\b[^>]*>[\s\S]*?<\/style>/g,'').replace(/<[^>]+>/g,''), /100\s*%/);
    const faqs=getBusinessProfileFaqs(language);
    assert.deepEqual(faqs.map(faq=>faq.id),['price','guarantee','areas','payment']);
    for(const faq of faqs){assert.ok(main.includes(escapeMarkup(faq.question)));assert.ok(main.includes(escapeMarkup(faq.answer)));}
    assert.ok(main.includes('href="'+publicHref('/terms#agb-4',language)+'"'));
    assert.ok(faqs.find(faq=>faq.id==='payment').answer.startsWith(publicPolicyContent(language).prepayment));
    assert.ok(main.includes(escapeMarkup(publicPolicyContent(language).guaranteeScope)));
    assert.doesNotMatch(main, /AggregateRating|itemtype="[^"]*Review/);
  }
});

test('header, home and footer advertise the current business and link to the Zurich landing in every language', () => {
  for (const language of languages) {
    const header=renderHeader(language),home=render(language),footer=renderFooter(language);
    assert.ok(header.includes(homeText(language,'Reinigung & kleine Umzüge').replace(/&/g,'&amp;')));
    assert.ok(header.includes('<span class="kr-brand-company" translate="no">'+escapeMarkup(KRAKEN_COMPANY_DESCRIPTOR)+'</span>'));
    assert.ok(header.includes('<span class="kr-brand-tagline">'+escapeMarkup(getBrandTranslation(language,'header.tagline'))+'</span>'));
    assert.doesNotMatch(header, /commercial|sustainability/);
    const strip=header.match(/<nav class="header-contact-bar"[^>]*>([\s\S]*?)<\/nav>/)?.[1];
    assert.ok(strip?.includes('href="tel:+41774505705"'));
    assert.ok(strip?.includes('href="https://wa.me/41774505705"'));
    assert.ok(strip?.includes('href="'+publicHref('/quote?service=end',language).replace(/&/g,'&amp;')+'"'));
    assert.ok(strip?.includes(homeText(language,'Offerte berechnen')));
    for (const html of [home,footer]) assert.ok(html.includes('href="'+publicHref('/umzugsreinigung/zuerich',language)+'"'));
    // Walk the generated SSR tags: aria-hidden is inherited by a decorative
    // group, while an empty alt outside such a group still needs its own flag.
    const ancestors=[],voidTags=new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);
    for (const [tag,name] of home.matchAll(/<\/?([A-Za-z][\w:-]*)\b[^>]*>/g)) {
      const lower=name.toLowerCase();
      if(tag.startsWith('</')){const index=ancestors.findLastIndex(item=>item.name===lower);if(index>=0)ancestors.splice(index);continue;}
      const hidden=/\baria-hidden="true"/.test(tag);
      if(lower==='img'){
        assert.match(tag,/alt="[^"]*"/);
        if(tag.includes('alt=""'))assert.ok(hidden||ancestors.some(item=>item.hidden),tag+' must be hidden itself or by an actual ancestor');
      }
      if(!voidTags.has(lower)&&!tag.endsWith('/>'))ancestors.push({name:lower,hidden});
    }
    assert.doesNotMatch(home,/ß/);
  }
});

test('reviews remain absent until original sources and a verification date have been supplied', () => {
  assert.equal(renderReviews('de'), '');
  const invalid={author:'Test fixture',text:'<test-only>',sourceLabel:'Fixture source',sourceUrl:'javascript:alert(1)',verifiedAt:'2026-01-01'};
  assert.equal(renderReviews('de',[invalid]),'');
  assert.equal(renderReviews('de',[{...invalid,sourceUrl:'https://example.com/review',verifiedAt:''}]),'');
  const html=renderReviews('es',[{...invalid,sourceUrl:'https://example.com/review'}]);
  assert.ok(html.includes('&lt;test-only&gt;'));
  assert.ok(html.includes('href="https://example.com/review"'));
  assert.ok(html.includes(homeText('es','Originalbewertung lesen')));
  assert.doesNotMatch(html,/AggregateRating|ratingValue|<script/);
});
