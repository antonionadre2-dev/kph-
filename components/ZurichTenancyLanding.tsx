import React from 'react';
import {normalizeHomeLanguage} from './home/homeTranslations';
import {publicHref} from '../src/routing/site-paths';
import {getEndOfTenancyMetadata,getEndOfTenancyOfferRows,endOfTenancyCityName} from '../src/seo/end-of-tenancy-metadata';
import {getEndOfTenancyIntro,endOfTenancyText} from '../src/seo/end-of-tenancy-copy';
import {zurichTenancyText} from '../src/seo/zurich-tenancy-copy';
import {tenancyGuideText,TENANCY_HUB_PATH,ZURICH_CHECKLIST_PATH,ZURICH_PARKING_SOURCE,ZURICH_DISTRICTS_SOURCE} from '../src/seo/tenancy-guide-copy';
import {publicEndPriceRules,publicPriceText} from '../src/booking/publicPricingCopy';
import {publicPolicyContent} from '../src/kai/policyContent';
import {calculatorCta} from '../src/home/cta';
import {responsiveImage} from '../src/media/images';
import {getCityServiceContent} from '../src/seo/city-content';
import './end-of-tenancy-landing.css';
import './tenancy-guide.css';

/** Zurich address planning is not a city-name substitution of the common article. */
export default function ZurichTenancyLanding({language}:{language:string}) {
  const l=normalizeHomeLanguage(language),meta=getEndOfTenancyMetadata('zuerich',l)!,intro=getEndOfTenancyIntro('zuerich',l);
  const t=(key:Parameters<typeof endOfTenancyText>[1])=>endOfTenancyText(l,key),z=(key:Parameters<typeof zurichTenancyText>[1])=>zurichTenancyText(l,key),g=(key:Parameters<typeof tenancyGuideText>[1])=>tenancyGuideText(l,key);
  const href=(p:string)=>publicHref(p,l),quote=href('/offerte?service=end'),rows=getEndOfTenancyOfferRows(l),name=endOfTenancyCityName('zuerich',l);
  const money=(c:number)=>new Intl.NumberFormat(l==='de'?'de-CH':l,{style:'currency',currency:'CHF',maximumFractionDigits:c%100?2:0}).format(c/100);
  const cityFacts=getCityServiceContent('zuerich','end-of-tenancy',l)!.facts;
  return <main id="main" className="kr-eot kr-tenancy-guide" lang={l==='de'?'de-CH':l} data-local-page="service" data-eot-city="zuerich" data-verified-city="zuerich">
    <section className="kr-eot-hero"><div className="kr-eot-container"><nav className="kr-eot-breadcrumb" aria-label={t('home')}><a href={href('/')}>{t('home')}</a><span aria-hidden="true">/</span><a href={href(TENANCY_HUB_PATH)}>{t('title')}</a><span aria-hidden="true">/</span><span aria-current="page">{name}</span></nav>
      <div className="kr-eot-hero-grid"><div><p className="kr-eot-eyebrow">Kraken · {name}</p><h1 id="eot-title">{meta.h1}</h1><p className="kr-eot-lead">{intro[0]}</p><div className="kr-eot-starting">{rows[0].priceCents!==null&&<strong>{endOfTenancyText(l,'starting',{price:money(rows[0].priceCents)})}</strong>}<span>{publicPriceText(l,'vat')}</span><span>{t('startScope')}</span></div><p className="kr-eot-guarantee-short">{publicPolicyContent(l).guaranteeScope}</p><a href={href('/terms#agb-9')}>{t('terms')}</a><div className="kr-eot-actions"><a className="kr-button kr-button--primary" href={quote}>{calculatorCta(l,'end')}</a><a className="kr-button kr-button--discreet" href={href(ZURICH_CHECKLIST_PATH)}>{g('guideLink')}</a></div></div><figure><img {...responsiveImage('/home-approved/assets/service-end-v5.webp','(max-width:760px) 100vw, 50vw')} alt={t('imageAlt')} width="1254" height="1254" fetchPriority="high"/><figcaption>{t('imageCaption')}</figcaption></figure></div>
    </div></section>
    <div className="kr-eot-container"><section className="kr-eot-section"><p>{intro[1]}</p><h2>{z('localHeading')}</h2><div className="kr-eot-local-plan">
      <article><h3>{z('addressTitle')}</h3><p>{cityFacts.find(fact=>fact.id==='districts')!.text}</p><p>{z('addressBody')}</p><a href={ZURICH_DISTRICTS_SOURCE} target="_blank" rel="noopener noreferrer">{g('districts')}</a></article>
      <article><h3>{z('parkingTitle')}</h3><p>{cityFacts.find(fact=>fact.id==='parking')!.text}</p><p>{z('parkingBody')}</p><a href={ZURICH_PARKING_SOURCE} target="_blank" rel="noopener noreferrer">{g('parking')}</a></article>
      <article><h3>{z('accessTitle')}</h3><p>{z('accessBody')}</p></article>
      <article><h3>{z('appointmentTitle')}</h3><p>{z('appointmentBody')}</p></article>
      <article><h3>{z('locationTitle')}</h3><p>{z('locationBody')}</p></article>
      <article><h3>{z('detailsTitle')}</h3><p>{z('detailsBody')}</p></article>
    </div></section>
    <section className="kr-eot-section" aria-labelledby="eot-prices-title"><h2 id="eot-prices-title">{t('pricesTitle')}</h2><p>{z('priceIntro')}</p><div className="kr-eot-price-table"><table><caption className="kr-eot-sr-only">{t('pricesTitle')} · {name}</caption><thead><tr><th scope="col">{t('rooms')}</th><th scope="col">{t('area')}</th><th scope="col">{t('price')}</th></tr></thead><tbody>{rows.map(row=><tr key={row.rooms}><th scope="row">{row.rooms.toLocaleString(l==='de'?'de-CH':l)}</th><td>{row.maxAreaM2} m²</td><td>{row.priceCents===null?'—':money(row.priceCents)}</td></tr>)}</tbody></table></div><p>{publicPriceText(l,'vat')}</p><p>{publicEndPriceRules(l)}</p><p>{t('totalNote')} <a href={href('/terms')}>{t('terms')}</a></p><a className="kr-button kr-button--primary" href={quote}>{calculatorCta(l,'end')}</a></section>
    <section className="kr-eot-section"><h2>{t('zonesTitle')}</h2><p>{t('zonesZurich')}</p><ul className="kr-eot-districts" aria-label="Zürich">{Array.from({length:12},(_,i)=><li key={i}>{t('district')} {i+1}</li>)}</ul><a href="https://www.stadt-zuerich.ch/kreise-und-quartiere" target="_blank" rel="noopener noreferrer">{t('districts')}</a></section>
    <section className="kr-eot-section" aria-labelledby="eot-faq-title"><h2 id="eot-faq-title">{t('faq')}</h2><div className="kr-eot-faqs">{meta.faqs.map(faq=><details key={faq.question}><summary>{faq.question}</summary><p>{faq.answer}{faq.termsSection&&<>{' '}<a href={href(`/terms#agb-${faq.termsSection}`)}>{t('terms')}</a></>}</p></details>)}</div></section>
    <nav className="kr-eot-section kr-tenancy-links" aria-label={g('hubLink')}><h2>{g('hubLink')}</h2><a href={href(TENANCY_HUB_PATH)}>{g('hubLink')}</a><br/><a href={href(ZURICH_CHECKLIST_PATH)}>{g('guideLink')}</a><div>{['schaffhausen','winterthur'].map(city=><a key={city} href={href(`/umzugsreinigung/${city}`)}>{endOfTenancyCityName(city,l)}</a>)}</div><a href={href('/reinigung/region-zuerich')}>{t('areas')} · {name}</a></nav>
    <section className="kr-eot-closing"><div><h2>{t('contact')}</h2><p>{t('hours')}</p><address>Seewadelstrasse 3<br/>8203 Schaffhausen<br/><a href="tel:+41774505705">+41 77 450 57 05</a><br/><a href="mailto:kai@krakenpfm.ch">kai@krakenpfm.ch</a></address></div><a className="kr-button kr-button--primary" href={quote}>{calculatorCta(l,'end')}</a></section>
    </div>
  </main>;
}
