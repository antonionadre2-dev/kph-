import React, { useRef } from 'react';
import { useResponsiveDisclosures } from '../../src/ui/use-responsive-disclosures';
import {normalizeHomeLanguage} from './homeTranslations';
import {publicPolicyContent} from '../../src/kai/policyContent';
import {publicHref} from '../../src/routing/site-paths';
import './why-kraken.css';

type WhyKrakenSectionProps = {
  quoteHref?: string;
  language?: string;
  t: (source: string, params?: Record<string, string | number>) => string;
};

/** Personal introduction and the actual request/confirmation process. */
export default function WhyKrakenSection({ t, quoteHref = '/offerte', language = 'de' }: WhyKrakenSectionProps) {
  const section = useRef<HTMLElement>(null);
  useResponsiveDisclosures(section);
  const policy=publicPolicyContent(normalizeHomeLanguage(language));
  return (
    <section className="why-section" id="warum-kraken" aria-labelledby="why-title" ref={section}>
      <span id="ueber-uns" className="why-legacy-anchor" aria-hidden="true">
      </span>
      <div className="why-container">
      <div className="why-editorial">
      <div className="why-introduction">
      <p className="why-eyebrow">{t("Warum Kraken?")}</p>
      <h2 id="why-title">{t("Warum Kraken für Ihre Reinigung?")}</h2>
      <details className="why-personal-details" data-compact-disclosure><summary>{t('Antonio')}{' · '}{t('Inhaber & Ihr Ansprechpartner')}</summary>
      <p className="why-intro">{' '}{t("Ich bin Antonio, Ihr Ansprechpartner bei Kraken. Gemeinsam klären wir, was Sie brauchen. Die vereinbarten Arbeiten erledige ich sorgfältig und passend zu Ihrem Zuhause, bei Bedarf mit Helfern.")}{' '}</p>
      <div className="why-signature">
      <strong>{t("Antonio")}</strong>
      <span>{t("Inhaber & Ihr Ansprechpartner")}</span>
      </div>
      <div className="why-primary-action">
      <a className="why-button kr-button kr-button--primary" href={quoteHref} data-calculator="">{t("Offerte berechnen")}</a>
      <p>{t("Die nächsten Schritte besprechen wir persönlich.")}</p>
      </div>
      <div className="why-private-benefit">
      <svg className="why-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M5 3l2 1.5L9 3l3 1.5L15 3l2 1.5L19 3v18l-2-1.5-2 1.5-3-1.5L9 21l-2-1.5L5 21V3ZM9 9h6M9 13h6M9 17h3" />
      </svg>
      <p>{t("Sie sehen, welche Arbeiten und Extras zu Ihrem Auftrag gehören.")}{' '}<strong>{t("Erst prüfen, dann bestätigen.")}</strong>
      </p>
      </div>
      <div className="why-local">
      <svg className="why-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z" />
      <circle cx="12" cy="10" r="2.5" />
      </svg>
      <div>
      <span>{t("Für Privathaushalte in")}</span>
      <p>{t("Zürich, Schaffhausen und Winterthur")}</p>
      </div>
      </div>
      </details>
      </div>
      <details className="why-promise-panel why-compact-panel" data-compact-disclosure><summary>
      <span className="why-panel-label">{t("Gut zu wissen")}</span>
      <h3 className="why-tax-title">
      <span>{t("Ihr Auftrag.")}</span>{' '}{t("Vorher klar.")}</h3>
      </summary>
      <p className="why-tax-intro">{t("Vor der Bestätigung kennen Sie den vereinbarten Umfang, den Preis und den Termin.")}</p>
      <dl className="why-tax-comparison">
      <div className="why-tax-company why-tax-kraken">
      <dt>{t("Leistungsumfang")}</dt>
      <dd>
      <strong>{t("Nach Ihrer Auswahl")}</strong>
      <span>{t("Zusätze werden vorab vereinbart.")}</span>
      </dd>
      </div>
      <div className="why-tax-company">
      <dt>{t("Termin")}</dt>
      <dd>
      <strong>{t("Persönlich bestätigt")}</strong>
      <span>{t("Ihr Wunschtermin ist noch keine bestätigte Buchung.")}</span>
      </dd>
      </div>
      </dl>
      <p className="why-tax-note">{t("Die nächsten Schritte besprechen wir persönlich.")}</p>
      </details>
      </div>
      <div className="why-promises" aria-label={t("Weitere Vorteile für Ihren Haushalt")}>
      <details className="why-promise why-compact-promise" data-compact-disclosure><summary>
      <span className="why-glass-icon">
      <svg className="why-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="m3 10 9-7 9 7M5 9v12h14V9M9 21v-8h6v8M16 4V2h3v4" />
      </svg>
      </span>
      <h3>{t("Auch für kleine Aufträge.")}</h3>
      </summary>
      <p>{' '}{t("Einzelne Fenster, Wohnungen bis 5.5 Zimmer und kleine Umzüge sind willkommen. Beschreiben Sie, welche Bereiche Sie entlasten möchten und ob eine einmalige oder wiederkehrende Unterstützung gesucht ist. Wählen Sie dafür die passende Leistung im Rechner; besondere Anforderungen klären wir persönlich.")}{' '}</p>
      </details>
      <details className="why-promise why-compact-promise" data-compact-disclosure><summary>
      <span className="why-glass-icon">
      <svg className="why-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="m5 12 4 4L19 6" />
      </svg>
      </span>
      <h3>{t("Vorher klar vereinbart.")}</h3>
      </summary>
      <p>{' '}{t("Umfang und Preis besprechen wir vorab – ohne versteckte Zuschläge. Im Rechner sehen Sie die gewählten Arbeiten und Extras einzeln. Geben Sie Zustand, zusätzliche Räume und Besonderheiten möglichst genau an, damit die angefragte Leistung und die spätere Bestätigung übereinstimmen.")}{' '}</p>
      </details>
      <details className="why-promise why-compact-promise" data-compact-disclosure><summary>
      <span className="why-glass-icon">
      <svg className="why-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M21 11.5a8.5 8.5 0 0 1-9 8.5 10 10 0 0 1-4-1l-6 2 2-6a10 10 0 0 1-1-4A8.5 8.5 0 0 1 12 3a8.5 8.5 0 0 1 9 8.5Z" />
      <path d="M8 11h.01M12 11h.01M16 11h.01" />
      </svg>
      </span>
      <h3>{t("Einfach starten. Gut begleitet.")}</h3>
      </summary>
      <p>{' '}{t("Beginnen Sie im Rechner. Fragen und besondere Wünsche klären wir persönlich. Für eine Anfrage brauchen Sie kein Kundenkonto. Wenn Zugang, Schlüsselübergabe oder Termin noch offen sind, schreiben Sie diese Punkte in die Nachricht; der Wunschtermin wird erst von Kraken bestätigt.")}{' '}</p>
      </details>
      </div>
      <div className="why-assurances" aria-label={t("Abnahmegarantie bei Umzugsreinigungen")}>
      <details className="why-assurance">
      <summary>
      <svg className="why-icon why-assurance-symbol" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6l-8-3Z" />
      <path d="m8 12 3 3 5-6" />
      </svg>
      <span className="why-assurance-title">{' '}{t("Abnahmegarantie bei Umzugsreinigungen")}{' '}<span>{t("Für die vereinbarten Reinigungsarbeiten")}</span>
      </span>
      <span className="why-disclosure" aria-hidden="true">
      <svg className="why-icon" viewBox="0 0 24 24" focusable="false">
      <path d="M12 5v14M5 12h14" />
      </svg>
      </span>
      </summary>
      <p>{policy.guaranteeScope}{' '}<a href={publicHref('/terms#agb-9',language)}>{t("AGB ansehen")}</a></p>
      </details>

      </div>
      <div className="why-process" aria-labelledby="why-process-title">
      <h3 id="why-process-title">{t("So einfach geht es.")}</h3>
      <ol className="why-process-steps">
      <li>{t("Im Rechner starten")}</li>
      <li>{t("Persönlich abstimmen")}</li>
      <li>{t("Arbeit erledigen lassen")}</li>
      </ol>
      </div>
      </div>
      </section>
  );
}
