import { useId, useRef, type MouseEvent } from 'react';
import { useResponsiveDisclosures } from '../../src/ui/use-responsive-disclosures';
import { CalendarDays, Check, Globe2, Home, LayoutGrid, Mail, MapPin, MessageCircle, ReceiptText, UserRound } from 'lucide-react';
import { publicHref, routeLanguage } from '../../src/routing/site-paths';
import { HOME_ACCOUNT_ASSETS } from './home-account-assets';
import { getHomeAccountCopy } from './home-account-copy';
import './home-account-showcase.css';

export type HomeAccountShowcaseProps = {
  language: string;
  session?: { name?: string | null } | null;
  onNavigate?(href: string): void;
};

const Logo = () => <img className="screen-logo" src={HOME_ACCOUNT_ASSETS.logo.src} width={HOME_ACCOUNT_ASSETS.logo.width} height={HOME_ACCOUNT_ASSETS.logo.height} alt="" loading="lazy" decoding="async"/>;
const House = ({ access = false }: { access?: boolean }) => <img className={`screen-house${access ? ' screen-access-house' : ''}`} src={HOME_ACCOUNT_ASSETS.house.src} width={370} height={218} alt="" loading="lazy" decoding="async"/>;

/** The package's three translated HTML screens are one clearly labelled illustration.
 * They contain no form controls, navigation, mutation or authentication behavior. */
export function HomeAccountScreens({ language }: { language: string }) {
  const copy = getHomeAccountCopy(language);
  return <figure className="kraken-showcase__visual">
    <div role="img" aria-label={copy.imageAlt}>
      <div className="kraken-screens" aria-hidden="true">
        <article className="screen screen--access">
          <p className="screen-kicker">{copy.accessLabel}</p><Logo/><House access/>
          <h3 className="screen-heading">{copy.screenAccessTitle}</h3><span className="screen-accent"/>
          <p className="screen-sub screen-access-sub">{copy.screenAccessSub}</p>
          <div className="screen-field screen-access-email"><span className="screen-field__label">{copy.screenEmailLabel}</span><div className="screen-field__value"><Mail strokeWidth={1.6}/><span>{copy.screenEmailValue}</span></div></div>
          <div className="screen-button">{copy.screenLogin}</div>
          <img className="screen-kai" src={HOME_ACCOUNT_ASSETS.kai.src} width={188} height={188} alt="" loading="lazy" decoding="async"/>
        </article>
        <article className="screen screen--register">
          <p className="screen-kicker">{copy.registerLabel}</p><Logo/>
          <h3 className="screen-heading">{copy.screenRegisterTitle}</h3><span className="screen-accent"/>
          <p className="screen-sub">{copy.screenOptional}</p>
          <div className="screen-field screen-register-detail"><span className="screen-field__label">{copy.screenNameLabel}</span><div className="screen-field__value"><UserRound strokeWidth={1.6}/><span>{copy.screenNameValue}</span></div></div>
          <div className="screen-field screen-register-detail"><span className="screen-field__label">{copy.screenEmailLabel}</span><div className="screen-field__value"><Mail strokeWidth={1.6}/><span>{copy.screenEmailValue}</span></div></div>
          <div className="screen-field screen-language-field"><span className="screen-field__label">{copy.screenLanguageLabel}</span><div className="screen-field__value"><Globe2 strokeWidth={1.6}/><span>{copy.screenLanguageValue}</span></div></div>
          <p className="screen-consent"><span/><span>{copy.screenPrivacy}</span></p>
          <div className="screen-button">{copy.screenCreate}</div>
        </article>
        <article className="screen screen--home">
          <p className="screen-kicker">{copy.homeLabel}</p><Logo/>
          <h3 className="screen-heading">{copy.screenHomeTitle}</h3><p className="screen-sub">{copy.screenHomeSub}</p><House/>
          <div className="screen-field screen-home-detail"><span className="screen-field__label">{copy.screenLocalityLabel}</span><div className="screen-field__value"><MapPin strokeWidth={1.6}/><span>{copy.screenLocalityValue}</span></div></div>
          <div className="screen-cleaning">{[copy.screenWindows, copy.screenKitchen, copy.screenBath].map(label => <div key={label}><span>{label}</span><Check strokeWidth={1.6}/></div>)}</div>
          <div className="screen-button">{copy.screenSave}</div>
        </article>
      </div>
    </div>
    <figcaption>{copy.caption}</figcaption>
  </figure>;
}

/** Compact homepage section adapted from the supplied ZIP. The active site
 * language and the already resolved session are the only application inputs. */
export default function HomeAccountShowcase({ language, session = null, onNavigate }: HomeAccountShowcaseProps) {
  const section = useRef<HTMLElement>(null);
  useResponsiveDisclosures(section);
  const locale = routeLanguage(language) || 'de', copy = getHomeAccountCopy(locale), titleId = useId();
  const previewLabel = { de:'Vorschau des Kundenbereichs', en:'Preview the customer area', es:'Vista previa del área de cliente', pt:'Pré-visualização da área de cliente', it:'Anteprima dell’area clienti', fr:'Aperçu de l’espace client' }[locale];
  const candidate = session?.name?.trim().split(/\s+/)[0]?.slice(0, 64) || '';
  const firstName = candidate.includes('@') ? '' : candidate;
  const title = session ? firstName ? copy.welcome.replace('{name}', firstName) : copy.welcomeUnnamed : copy.title;
  function navigate(event: MouseEvent<HTMLAnchorElement>) {
    if (!onNavigate || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault(); onNavigate(event.currentTarget.getAttribute('href')!);
  }
  const features = [[Home, copy.featureHomes], [CalendarDays, copy.featureOrders], [ReceiptText, copy.featureInvoices], [MessageCircle, copy.featureMessages]] as const;
  return <div className="home-account-showcase container">
    <section className="kraken-showcase" id="mi-kraken" aria-labelledby={titleId} lang={locale} data-account-showcase={session ? 'authenticated' : 'guest'} ref={section}>
      <ul className="kraken-showcase__features" aria-label={copy.featuresLabel}>{features.map(([Icon, text]) => <li key={text}><Icon strokeWidth={1.6} aria-hidden="true"/><span>{text}</span></li>)}</ul>
      <div className="kraken-showcase__copy">
        <p className="kraken-showcase__eyebrow"><span className="kraken-showcase__mark" aria-hidden="true"><LayoutGrid strokeWidth={1.5}/></span><span>{copy.eyebrow}</span></p>
        <h2 id={titleId}>{title}</h2>
        <p className="kraken-showcase__description">{session ? copy.returningDescription : copy.description}</p>
        <div className="kraken-showcase__actions">
          <a className="kraken-showcase__button" href={publicHref('/dashboard', locale)} onClick={navigate}><UserRound strokeWidth={1.6} aria-hidden="true"/><span>{copy.cta}</span></a>
          {!session && <a className="kraken-showcase__guest" href={publicHref('/offerte?service=end', locale)} onClick={navigate}>{copy.guestLink}</a>}
        </div>
        {!session && <p className="kraken-showcase__optional">{copy.optionalNote}</p>}
      </div>
      <details className="kraken-showcase__preview" data-compact-disclosure><summary>{previewLabel}</summary><HomeAccountScreens language={locale}/></details>
    </section>
  </div>;
}
