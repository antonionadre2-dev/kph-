import React from 'react';
import { useTranslation } from '../../i18n';
import { publicHref } from '../../src/routing/site-paths';
import './minimal-account-footer.css';

const labels: Record<string, readonly [string, string, string, string]> = {
  de: ['Rechtliches', 'Impressum', 'Datenschutz', 'AGB'],
  en: ['Legal information', 'Legal notice', 'Privacy', 'Terms'],
  es: ['Información legal', 'Aviso legal', 'Privacidad', 'Condiciones'],
  pt: ['Informações legais', 'Aviso legal', 'Privacidade', 'Condições'],
  it: ['Informazioni legali', 'Note legali', 'Privacy', 'Condizioni'],
  fr: ['Informations légales', 'Mentions légales', 'Confidentialité', 'Conditions'],
};

export default function MinimalAccountFooter() {
  const { language } = useTranslation();
  const text = labels[language.toLowerCase().split('-')[0]] || labels.de;
  return <footer className="kr-account-legal-footer">
    <nav aria-label={text[0]}>{['/impressum', '/gdpr', '/terms'].map((path, index) =>
      <a key={path} href={publicHref(path, language)}>{text[index + 1]}</a>
    )}</nav>
  </footer>;
}
