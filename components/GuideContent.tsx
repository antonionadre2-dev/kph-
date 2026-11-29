import React from 'react';
import { getGuide } from '../src/seo/guide-content';
import { localHref } from '../src/seo/local-content';
import { businessHoursLongLabel } from '../src/config/business-hours.mjs';
import './local-seo.css';
import './guide.css';

/** Pure article content: used by the server renderer and the interactive route. */
export function GuideContent({ guideId, language }: { guideId: string; language: string }) {
  const guide = getGuide(guideId, language);
  if (!guide) return null;
  const href = (path: string) => localHref(path, language);
  const quoteHref = href('/quote?service=end');
  return (
    <main id="main" className="local-seo guide-page" data-local-page="guide">
      <section className="local-seo-hero" aria-labelledby="guide-title">
        <div className="local-seo-container">
          <nav className="local-seo-breadcrumb" aria-label={guide.ui.breadcrumb}>
            <a href={href('/')}>{guide.ui.home}</a><span aria-hidden="true">/</span>
            <span>{guide.ui.guides}</span><span aria-hidden="true">/</span>
            <span aria-current="page">{guide.h1}</span>
          </nav>
          <div className="guide-hero">
            <p className="local-seo-eyebrow">{guide.eyebrow}</p>
            <h1 id="guide-title">{guide.h1}</h1>
            <p className="local-seo-lead">{guide.lead}</p>
            <div className="local-seo-actions">
              <a className="local-seo-button" href={quoteHref}>{guide.closing.ctaLabel}</a>
              <a className="local-seo-text-link" href="#guide-checklist">{guide.checklistTitle} <span aria-hidden="true">↓</span></a>
            </div>
          </div>
        </div>
      </section>

      <div className="local-seo-container local-seo-body">
        {guide.sections.slice(0, 1).map(section => <section className="local-seo-section guide-section" key={section.title}>
          <h2>{section.title}</h2>
          {section.paragraphs.map(paragraph => <p key={paragraph}>{paragraph}</p>)}
        </section>)}

        <section id="guide-checklist" className="local-seo-section" aria-labelledby="guide-checklist-title">
          <h2 id="guide-checklist-title">{guide.checklistTitle}</h2>
          <p>{guide.checklistIntro}</p>
          <div className="guide-checklist">
            {guide.checklist.map(group => <article className="local-seo-card" key={group.title}>
              <h3>{group.title}</h3>
              <ul>{group.items.map(item => <li key={item}>{item}</li>)}</ul>
            </article>)}
          </div>
        </section>

        {guide.sections.slice(1).map(section => <section className="local-seo-section guide-section" key={section.title}>
          <h2>{section.title}</h2>
          {section.paragraphs.map(paragraph => <p key={paragraph}>{paragraph}</p>)}
        </section>)}

        <section className="local-seo-section guide-section" aria-labelledby="guide-sources-title">
          <h2 id="guide-sources-title">{guide.sourcesTitle}</h2>
          <ul>{guide.sources.map(source => <li key={source.url}><a href={source.url} rel="noopener noreferrer" target="_blank">{source.label}</a></li>)}</ul>
          <p className="guide-note">{guide.note}</p>
        </section>

        <section className="local-seo-section" aria-labelledby="guide-faq-title">
          <h2 id="guide-faq-title">{guide.faqTitle}</h2>
          <div className="local-seo-faqs">{guide.faqs.map((faq, index) => <details key={faq.question}>
            <summary>{faq.question}</summary>
            <p>{faq.answer}{index === guide.faqs.length - 1 && <>{' '}<a href={href('/terms')}>{guide.ui.terms}</a></>}</p>
          </details>)}</div>
        </section>

        <section className="local-seo-section local-seo-price-plan" aria-labelledby="guide-closing-title">
          <h2 id="guide-closing-title">{guide.closing.title}</h2>
          <p>{guide.closing.body}</p>
          <a className="local-seo-button" href={quoteHref}>{guide.closing.ctaLabel}</a>
        </section>

        <nav className="local-seo-section local-seo-related" aria-label={guide.relatedTitle}>
          <div><h2>{guide.relatedTitle}</h2><ul>
            {guide.related.map(link => <li key={link.path}><a href={href(link.path)}>{link.label}</a></li>)}
          </ul></div>
        </nav>

        <section className="local-seo-contact" aria-labelledby="guide-contact-title">
          <div><h2 id="guide-contact-title">Kraken PFM</h2><p>{businessHoursLongLabel(language)}</p></div>
          <address>Seewadelstrasse 3<br />8203 Schaffhausen<br /><a href="tel:+41774505705">+41 77 450 57 05</a><br /><a href="mailto:kai@krakenpfm.ch">kai@krakenpfm.ch</a></address>
        </section>
      </div>
    </main>
  );
}

export default GuideContent;
