import { ArrowRight, Info } from 'lucide-react';
import { useRef } from 'react';
import { useResponsiveDisclosures } from '../../src/ui/use-responsive-disclosures';
import KrakenServiceIcon, { serviceIconNames } from '../KrakenServiceIcon';
import { normalizeHomeLanguage } from './homeTranslations';
import { publicHref } from '../../src/routing/site-paths';
import './kraken-home-pricing.css';
import { HANDOVER_GUARANTEE_COPY } from '../handover-guarantee.copy';
import {
  HOME_PRICING_COPY,
} from './home-pricing.copy';
import { getHomePricingCards, type HomePricingCard } from './home-pricing.data';

const NUMBER_LOCALES: Record<ReturnType<typeof normalizeHomeLanguage>, string> = {
  de: 'de-CH', es: 'es-CH', en: 'en-CH', fr: 'fr-CH', it: 'it-CH', pt: 'pt-CH',
};
const DETAIL_LABELS = { de:'Leistungsdetails', en:'Service details', es:'Detalles del servicio', pt:'Detalhes do serviço', it:'Dettagli del servizio', fr:'Détails de la prestation' };

function interpolate(template: string, values: Record<string, string>): string {
  return template.replace(/\{([a-zA-Z]+)\}/g, (match, name: string) => values[name] ?? match);
}

export function KrakenHomePricing({ language, id = 'home-prices' }: { language: string; id?: string }) {
  const locale = normalizeHomeLanguage(language);
  const section = useRef<HTMLElement>(null);
  useResponsiveDisclosures(section);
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
    <section id={id} className="kraken-home-pricing" lang={locale} aria-labelledby={headingId} ref={section}>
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
                <div className="kh-name"><KrakenServiceIcon name={serviceIconNames[card.service]} className="kh-service-icon" size={44} framed /><h3>{text.title}</h3></div>
                <span className="kh-from">{copy.from}</span>
                <p className="kh-amount"><span>{amount(card.priceCents)}</span><small>CHF{card.unit === 'hour' ? '/h' : ''}</small></p>
                <p className="kh-basis">{interpolate(text.basis, values)}</p>
                <p className="kh-minimum"><strong>{interpolate(text.highlightTitle, values)}</strong><span>{interpolate(text.highlightDetail, values)}</span>{card.service === 'end' && <span>{HANDOVER_GUARANTEE_COPY[locale].short}</span>}</p>
                <details className="kh-description" data-compact-disclosure><summary>{DETAIL_LABELS[locale]}</summary><p className="kh-copy">{text.important ? <><strong>{interpolate(text.important, values)}</strong>{' '}</> : null}{interpolate(text.description, values)}</p></details>
                <a className="kh-action" href={publicHref(`/quote?service=${card.service}`, locale)} aria-label={interpolate(copy.calculateAria, { service: text.title })}>
                  <span>{copy.calculate}</span><ArrowRight size={18} strokeWidth={1.8} aria-hidden="true" />
                </a>
              </article>
            );
          })}
        </div>

        <div className="kh-footnote"><Info size={19} strokeWidth={1.8} aria-hidden="true" /><p><strong>{copy.vatNote}</strong>{' '}{copy.travelNote}{' '}{copy.extrasNote}</p></div>
      </div>
    </section>
  );
}

export default KrakenHomePricing;
