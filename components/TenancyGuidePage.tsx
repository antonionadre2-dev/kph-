import React from 'react';
import { useTranslation } from '../i18n';
import { normalizeHomeLanguage } from './home/homeTranslations';
import { publicHref } from '../src/routing/site-paths';
import { publicPolicyContent } from '../src/kai/policyContent';
import { publicEndPriceRules, publicPriceText } from '../src/booking/publicPricingCopy';
import { endOfTenancyText } from '../src/seo/end-of-tenancy-copy';
import { endOfTenancyCityName, getEndOfTenancyOfferRows } from '../src/seo/end-of-tenancy-metadata';
import { calculatorCta } from '../src/home/cta';
import { HANDOVER_CHECKLIST, guideValue, TENANCY_HUB_PATH, ZURICH_CHECKLIST_PATH, tenancyGuideText, ZURICH_DISTRICTS_SOURCE, ZURICH_HANDOVER_SOURCE, ZURICH_PARKING_SOURCE } from '../src/seo/tenancy-guide-copy';
import './end-of-tenancy-landing.css';
import './tenancy-guide.css';

/** One content tree for server HTML and the existing React router; no embedded page. */
export function TenancyGuideContent({guide=false,language}:{guide?:boolean;language:string}) {
  const locale=normalizeHomeLanguage(language),t=(key:Parameters<typeof tenancyGuideText>[1])=>tenancyGuideText(locale,key);
  const e=(key:Parameters<typeof endOfTenancyText>[1])=>endOfTenancyText(locale,key);
  const href=(path:string)=>publicHref(path,locale),quote=href('/offerte?service=end');
  const rows=getEndOfTenancyOfferRows(locale),policy=publicPolicyContent(locale);
  const money=(cents:number)=>new Intl.NumberFormat(locale==='de'?'de-CH':locale,{style:'currency',currency:'CHF',maximumFractionDigits:cents%100?2:0}).format(cents/100);
  return <main id="main" className="kr-eot kr-tenancy-guide" lang={locale==='de'?'de-CH':locale} data-tenancy-guide={guide?'zuerich-checklist':'hub'}>
    <section className="kr-eot-hero"><div className="kr-eot-container">
      <nav className="kr-eot-breadcrumb" aria-label={e('home')}><a href={href('/')}>{e('home')}</a><span aria-hidden="true">/</span>{guide&&<><a href={href(TENANCY_HUB_PATH)}>{e('title')}</a><span aria-hidden="true">/</span></>}<span aria-current="page">{guide?t('guideTitle'):e('title')}</span></nav>
      <p className="kr-eot-eyebrow">Kraken PFM · {guide?endOfTenancyCityName('zuerich',locale):e('title')}</p>
      <h1>{t(guide?'guideTitle':'hubTitle')}</h1><p className="kr-eot-lead">{t(guide?'guideLead':'hubLead')}</p>
      {!guide&&<><p className="kr-eot-guarantee-short">{policy.guaranteeScope}</p><a href={href('/terms#agb-9')}>{e('terms')}</a></>}
      <div className="kr-eot-actions"><a className="kr-button kr-button--primary" href={quote}>{calculatorCta(locale,'end')}</a><a className="kr-button kr-button--discreet" href="#handover-checklist">{t('checklist')}</a></div>
    </div></section>
    <div className="kr-eot-container">
      {!guide&&<>
        <section className="kr-eot-section" aria-labelledby="guide-process"><h2 id="guide-process">{e('processTitle')}</h2><ol className="kr-eot-process">{([1,2,3,4] as const).map(step=><li key={step}><h3>{e(`process${step}Title`)}</h3><p>{e(`process${step}`)}</p></li>)}</ol></section>
        <section className="kr-eot-section" aria-labelledby="guide-prices"><h2 id="guide-prices">{e('pricesTitle')}</h2><p>{e('pricesIntro')}</p><div className="kr-eot-price-table"><table><caption className="kr-eot-sr-only">{e('pricesTitle')}</caption><thead><tr><th scope="col">{e('rooms')}</th><th scope="col">{e('area')}</th><th scope="col">{e('price')}</th></tr></thead><tbody>{rows.map(row=><tr key={row.rooms}><th scope="row">{row.rooms.toLocaleString(locale==='de'?'de-CH':locale)}</th><td>{row.maxAreaM2} m²</td><td>{row.priceCents===null?'—':money(row.priceCents)}</td></tr>)}</tbody></table></div><p>{publicPriceText(locale,'vat')}</p><p>{publicEndPriceRules(locale)}</p><a className="kr-button kr-button--primary" href={quote}>{calculatorCta(locale,'end')}</a></section>
        <section className="kr-eot-section" aria-labelledby="guide-guarantee"><h2 id="guide-guarantee">{e('guaranteeTitle')}</h2><p>{policy.guaranteeScope}</p><details className="kr-tenancy-guarantee"><summary>{t('guaranteeDetails')}</summary><blockquote data-guarantee-source="terms-section-9">{policy.guarantee}</blockquote></details><a href={href('/terms#agb-9')}>{e('terms')}</a></section>
      </>}
      <section id="handover-checklist" className="kr-eot-section" aria-labelledby="guide-checklist"><h2 id="guide-checklist">{t('checklist')}</h2><ol className="kr-tenancy-checklist">{HANDOVER_CHECKLIST.map((item,index)=><li key={index}><h3>{guideValue(item.title,locale)}</h3><p>{guideValue(item.body,locale)}</p></li>)}</ol><p className="kr-eot-price-note">{t('checklistNote')}</p></section>
      {guide?<section className="kr-eot-section" aria-labelledby="guide-sources"><h2 id="guide-sources">{t('sources')}</h2><ul className="kr-tenancy-source-list"><li><a href={ZURICH_PARKING_SOURCE} target="_blank" rel="noopener noreferrer">{t('parking')}</a></li><li><a href={ZURICH_DISTRICTS_SOURCE} target="_blank" rel="noopener noreferrer">{t('districts')}</a></li><li><a href={ZURICH_HANDOVER_SOURCE} target="_blank" rel="noopener noreferrer">{t('handover')}</a></li></ul></section>:null}
      <nav className="kr-eot-section kr-tenancy-links" aria-label={t('cityHeading')}><h2>{t('cityHeading')}</h2><div>{['zuerich','winterthur','schaffhausen'].map(city=><a key={city} href={href(`/umzugsreinigung/${city}`)}>{endOfTenancyCityName(city,locale)}<span aria-hidden="true"> →</span></a>)}</div><a href={href(guide?TENANCY_HUB_PATH:ZURICH_CHECKLIST_PATH)}>{t(guide?'hubLink':'guideLink')}</a></nav>
      <section className="kr-eot-closing"><div><h2>{e('contact')}</h2><p>{e('hours')}</p><a href="tel:+41774505705">+41 77 450 57 05</a><br/><a href="mailto:kai@krakenpfm.ch">kai@krakenpfm.ch</a></div><a className="kr-button kr-button--primary" href={quote}>{calculatorCta(locale,'end')}</a></section>
    </div>
  </main>;
}
export default function TenancyGuidePage({guide=false}:{guide?:boolean}) {const {language}=useTranslation();return <TenancyGuideContent guide={guide} language={language}/>;}
