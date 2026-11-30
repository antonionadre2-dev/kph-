import { useId, type MouseEvent } from 'react';
import { ArrowRight, CalendarDays, Check, ClipboardList, Home, RotateCcw } from 'lucide-react';
import { publicHref, routeLanguage } from '../../src/routing/site-paths';
import { getMiKrakenCopy } from './mi-kraken.copy';
import './mi-kraken.css';

export type MiKrakenSectionProps = {
  language: string;
  variant?: 'full' | 'confirmation';
  /** Supply an actual resolved session; the presentation never infers or creates authentication. */
  session?: { name?: string | null } | null;
  onNavigate?(href: string): void;
  onDismiss?(): void;
  /** Only true when the host has a real, authorized confirmation-to-account continuation. */
  confirmationDataReady?: boolean;
  /** A host may avoid duplicate fragment IDs when rendering another placement on the same page. */
  id?: string;
};

/** One non-interactive illustration. Its fictional data never comes from a customer or a session. */
export function MiKrakenPreview({ language }: { language: string }) {
  const copy = getMiKrakenCopy(language).preview;
  return <div className="mi-kraken-preview" role="img" aria-label={copy.label}>
    <div className="mi-kraken-preview-content" aria-hidden="true">
      <div className="mi-kraken-preview-top"><span className="mi-kraken-preview-eyebrow">{getMiKrakenCopy(language).name}</span><span className="mi-kraken-example">{copy.example}</span></div>
      <p className="mi-kraken-greeting">{copy.greeting}</p>
      <div className="mi-kraken-example-block">
        <span className="mi-kraken-preview-icon"><CalendarDays size={23} strokeWidth={1.8}/></span>
        <div><p className="mi-kraken-preview-label">{copy.next}</p><p className="mi-kraken-preview-service">{copy.service}</p><p className="mi-kraken-preview-detail">{copy.date}</p><span className="mi-kraken-example-status"><Check size={16} strokeWidth={2}/>{copy.confirmed}</span></div>
      </div>
      <div className="mi-kraken-example-block mi-kraken-example-home">
        <span className="mi-kraken-preview-icon"><Home size={23} strokeWidth={1.8}/></span>
        <div><p className="mi-kraken-preview-label">{copy.home}</p><p className="mi-kraken-preview-detail">{copy.homeDetails}</p></div>
      </div>
      <div className="mi-kraken-example-repeat"><span><RotateCcw size={20} strokeWidth={1.8}/>{copy.repeat}</span><ArrowRight size={21} strokeWidth={1.8}/></div>
    </div>
  </div>;
}

/** Presentation only: no auth SDK, draft persistence, analytics, requests or mutation on mount. */
export default function MiKrakenSection({ language, variant = 'full', session = null, onNavigate, onDismiss, confirmationDataReady = false, id = 'mi-kraken' }: MiKrakenSectionProps) {
  const locale = routeLanguage(language) || 'de', copy = getMiKrakenCopy(locale), titleId = useId();
  const compact = variant === 'confirmation', signedIn = Boolean(session);
  const name = session?.name?.trim().split(/\s+/)[0]?.slice(0, 64) || '';
  const title = signedIn ? name ? copy.welcome.replace('{name}', name) : copy.welcomeUnnamed : compact ? copy.compactTitle : copy.title;
  function navigate(event: MouseEvent<HTMLAnchorElement>) {
    if (!onNavigate || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault(); onNavigate(event.currentTarget.getAttribute('href')!);
  }
  const link = (path: string) => publicHref(path, locale);
  const icons = [Home, ClipboardList, RotateCcw];
  return <section className={`mi-kraken-section${compact ? ' mi-kraken-compact' : ''}`} id={id} lang={locale} aria-labelledby={titleId} data-account-presentation={signedIn ? 'authenticated' : 'guest'}>
    <div className="mi-kraken-layout">
      <div className="mi-kraken-copy">
        <p className="mi-kraken-kicker">{copy.name}</p>
        <h2 className="mi-kraken-title" id={titleId}>{title}</h2>
        <p className="mi-kraken-intro">{signedIn ? copy.returningIntro : compact ? confirmationDataReady ? copy.compactReadyIntro : copy.compactIntro : copy.intro}</p>
        {!signedIn && !compact && <ul className="mi-kraken-benefits">{copy.benefits.map((benefit, index) => { const Icon = icons[index]; return <li key={index}><span className="mi-kraken-benefit-icon" aria-hidden="true"><Icon size={23} strokeWidth={1.8}/></span><div><p className="mi-kraken-benefit-title">{benefit.title}</p><p className="mi-kraken-benefit-description">{benefit.description}</p></div></li>; })}</ul>}
        <div className="mi-kraken-actions">
          <a className="mi-kraken-primary" href={link(signedIn ? '/dashboard' : '/register')} onClick={navigate}>{signedIn ? copy.dashboard : compact ? copy.compactRegister : copy.register}<ArrowRight size={19} strokeWidth={1.8} aria-hidden="true"/></a>
          {!signedIn && !compact && <a className="mi-kraken-secondary" href={link('/login')} onClick={navigate}>{copy.login}</a>}
          {!signedIn && compact && onDismiss && <button className="mi-kraken-secondary" type="button" onClick={onDismiss}>{copy.dismiss}</button>}
        </div>
        {!signedIn && <p className="mi-kraken-trust">{copy.trust}{' '}<a href={link('/offerte')} onClick={navigate}>{copy.guest}</a>.{' '}<a href={link('/gdpr')} onClick={navigate}>{copy.privacy}</a></p>}
      </div>
      {!compact && <MiKrakenPreview language={locale}/>}
    </div>
  </section>;
}
