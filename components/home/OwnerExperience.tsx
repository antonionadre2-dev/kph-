import React from 'react';
import { publicHref } from '../../src/routing/site-paths';
import { normalizeHomeLanguage } from './homeTranslations';

const copy = {
  de: ['Inhaber und Ansprechpartner', 'Berufserfahrung seit 2015'],
  en: ['Owner and your point of contact', 'Career in cleaning and facilities since 2015'],
  es: ['Propietario y su persona de contacto', 'Trayectoria en limpieza y gestión de inmuebles desde 2015'],
  pt: ['Proprietário e o seu contacto', 'Experiência em limpeza e gestão de imóveis desde 2015'],
  it: ['Titolare e suo referente', 'Esperienza nelle pulizie e nella gestione di immobili dal 2015'],
  fr: ['Propriétaire et votre interlocuteur', 'Parcours dans le nettoyage et la gestion de bâtiments depuis 2015'],
} as const;

export default function OwnerExperience({language}:{language:string}) {
  const [role, experience] = copy[normalizeHomeLanguage(language)];
  return <p className="kr-owner-experience">
    <a href={publicHref('/ueber-uns#geschichte', language)}>Antonio Nadre Gomes Mendes</a>
    <span>{role} · {experience}</span>
  </p>;
}
