import type { ReactNode } from 'react';
import { normalizeHomeLanguage } from './homeTranslations';
import { publicHref } from '../../src/routing/site-paths';
import './kraken-home-pricing.css';
import {
  HOME_PRICING_COPY,
  type ServiceKey,
} from './home-pricing.copy';
import { getHomePricingCards, type HomePricingCard } from './home-pricing.data';

const NUMBER_LOCALES: Record<ReturnType<typeof normalizeHomeLanguage>, string> = {
  de: 'de-CH', es: 'es-CH', en: 'en-CH', fr: 'fr-CH', it: 'it-CH', pt: 'pt-CH',
};

function Icon({ name }: { name: ServiceKey | 'arrow' | 'info' }) {
  const shapes: Record<ServiceKey | 'arrow' | 'info', ReactNode> = {
    end: <><circle cx="8" cy="8" r="4" /><path d="m11 11 10 10m-5-5 3-3m-6 3 3-3" /></>,
    regular: <><path d="m3 10 9-7 9 7v11h-6v-7H9v7H3Z" /></>,
    windows: <><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18M9 9v12" /></>,
    deep: <><path d="m12 2 2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4Z" /></>,
    moving: <><path d="M2 6h12v11H2Zm12 4h4l4 4v3h-8" /><circle cx="6" cy="18" r="2" /><circle cx="18" cy="18" r="2" /></>,
    arrow: <><path d="M5 12h14m-6-6 6 6-6 6" /></>,
    info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7h.01" /></>,
  };
  return <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{shapes[name]}</svg>;
}

function interpolate(template: string, values: Record<string, string>): string {
  return template.replace(/\{([a-zA-Z]+)\}/g, (match, name: string) => values[name] ?? match);
}

export function KrakenHomePricing({ language, id = 'home-prices' }: { language: string; id?: string }) {
  const locale = normalizeHomeLanguage(language);
  const copy = HOME_PRICING_COPY[locale];
  const cards = getHomePricingCards();
  const headingId = `${id}-title`;
  const number = new Intl.NumberFormat(NUMBER_LOCALES[locale], { maximumFractionDigits: 2 });

  function amount(cents: number): string {
    if (!Number.isSafeInteger(cents) || cents < 0) {
      throw new Error('KrakenHomePricing requires non-negative integer amounts in CHF cents.');
    }
    return number.format(cents / 100);
  }
  const money = (cents: number) => `${amount(cents)} CHF`;

  function valuesFor(card: HomePricingCard): Record<string, string> {
    const values: Record<string, string> = {};
    if (card.service === 'end') {
      values.rooms = number.format(card.maxRooms);
      values.area = number.format(card.maxAreaM2);
      values.bathrooms = number.format(card.bathrooms);
    }
    if ('minimumCents' in card) {
      values.minimum = money(card.minimumCents);
      values.hours = number.format(card.minHours);
    }
    if (card.service === 'moving') values.travel = money(card.travelCents);
    return values;
  }

  return (
    <section id={id} className="kraken-home-pricing" lang={locale} aria-labelledby={headingId}>
      <div className="kh-shell">
        <header className="kh-header">
          <p className="kh-eyebrow">{copy.eyebrow}</p>
          <h2 id={headingId}>{copy.title}</h2>
          <p className="kh-intro">{copy.intro}</p>
        </header>

        <div className="kh-grid">
          {cards.map((card) => {
            const text = copy.cards[card.service];
            const values = valuesFor(card);
            return (
              <article className="kh-price-card" key={card.service} data-public-price-service={card.service}>
                <div className="kh-name"><Icon name={card.service} /><h3>{text.title}</h3></div>
                <span className="kh-from">{copy.from}</span>
                <p className="kh-amount"><span>{amount(card.priceCents)}</span><small>CHF{card.unit === 'hour' ? '/h' : ''}</small></p>
                <p className="kh-basis">{interpolate(text.basis, values)}</p>
                <p className="kh-minimum"><strong>{interpolate(text.highlightTitle, values)}</strong><span>{interpolate(text.highlightDetail, values)}</span></p>
                <p className="kh-copy">{text.important ? <><strong>{interpolate(text.important, values)}</strong>{' '}</> : null}{interpolate(text.description, values)}</p>
                <a className="kh-action" href={publicHref(`/quote?service=${card.service}`, locale)} aria-label={interpolate(copy.calculateAria, { service: text.title })}>
                  <span>{copy.calculate}</span><Icon name="arrow" />
                </a>
              </article>
            );
          })}
        </div>

        <div className="kh-footnote"><Icon name="info" /><p><strong>{copy.vatNote}</strong>{' '}{copy.travelNote}{' '}{copy.extrasNote}</p></div>
      </div>
    </section>
  );
}

export default KrakenHomePricing;
