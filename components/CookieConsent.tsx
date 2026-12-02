import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from '../i18n';
import { publicHref } from '../src/routing/site-paths';
import { necessaryCookieCopy, readCookieAcknowledgement, saveCookieAcknowledgement } from '../src/privacy/necessary-cookies';
import './necessary-cookies.css';

/** An information notice for essential storage, not an offer of unused tracking. */
export default function CookieConsent({ onNavigate }: { onNavigate: (page: string) => void }) {
  const { language } = useTranslation();
  const copy = necessaryCookieCopy(language);
  const [visible, setVisible] = useState(false);
  const [checked, setChecked] = useState(false);
  const banner = useRef<HTMLElement>(null);
  useEffect(() => {
    try { setVisible(!readCookieAcknowledgement(localStorage)); }
    catch { setVisible(true); }
    setChecked(true);
    return () => { document.documentElement.removeAttribute('data-kraken-cookie-notice-ready'); };
  }, []);
  useLayoutEffect(() => {
    if (!checked) return;
    const root = document.documentElement;
    if (!visible) {
      root.style.removeProperty('--kraken-cookie-notice-height');
      root.setAttribute('data-kraken-cookie-notice-ready', 'true');
      return;
    }
    if (!banner.current) return;
    const update = () => {
      root.style.setProperty('--kraken-cookie-notice-height', String(Math.ceil(banner.current?.getBoundingClientRect().height || 0)) + 'px');
      root.setAttribute('data-kraken-cookie-notice-ready', 'true');
    };
    update();
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
    resize?.observe(banner.current);
    return () => { resize?.disconnect(); root.style.removeProperty('--kraken-cookie-notice-height'); };
  }, [checked, visible, language]);
  if (!visible) return null;
  return <aside id="cookie-consent-banner" className="kr-cookie-notice" ref={banner} aria-label={copy.label}>
    <div className="kr-cookie-notice-inner">
      <p>{copy.message}</p>
      <div className="kr-cookie-notice-actions">
        <a id="cookie-link-learn-more" href={publicHref('/gdpr', language)} onClick={event => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault(); onNavigate(publicHref('/gdpr', language));
        }}>{copy.learnMore}</a>
        <button id="cookie-btn-acknowledge" type="button" onClick={() => {
          try { saveCookieAcknowledgement(localStorage); } catch { /* The notice still closes when browser storage is unavailable. */ }
          setVisible(false);
        }}>{copy.acknowledge}</button>
      </div>
    </div>
  </aside>;
}
