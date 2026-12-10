import {normalizeEmailLanguage} from '../../integrations/email-collection/language.mjs';

export type IncludedScopeLanguage = 'de' | 'en' | 'es' | 'fr' | 'it' | 'pt';
export type IncludedScopeSnapshot = Readonly<{
  version: string; language: IncludedScopeLanguage; items: readonly string[]; standardWindow: string;
}>;
export const INCLUDED_SCOPE_VERSION = 'kraken-eot-included-2026-12-09-v1';

/** Versioned transcription of the four existing END_OF_TENANCY_INCLUDED inclusions.
 * No appliance, extra, parking or technical-manual task is added to the base package.
 * Keep old versions available: a saved booking is never regenerated from this catalogue. */
const published = {
  de: {items: ['Komplette Küche', '1 Bad', 'Standardfenster', 'Böden'], standardWindow: 'Standardfenster: von innen ohne Hilfsmittel erreichbar.'},
  en: {items: ['Full kitchen', '1 bathroom', 'Standard windows', 'Floors'], standardWindow: 'Standard windows: reachable from inside without auxiliary equipment.'},
  es: {items: ['Cocina completa', '1 baño', 'Ventanas estándar', 'Suelos'], standardWindow: 'Ventanas estándar: accesibles desde el interior sin medios auxiliares.'},
  fr: {items: ['Cuisine complète', '1 salle de bains', 'Vitres standard', 'Sols'], standardWindow: 'Vitres standard : accessibles depuis l’intérieur sans moyens auxiliaires.'},
  it: {items: ['Cucina completa', '1 bagno', 'Finestre standard', 'Pavimenti'], standardWindow: 'Finestre standard: raggiungibili dall’interno senza mezzi ausiliari.'},
  pt: {items: ['Cozinha completa', '1 casa de banho', 'Janelas normais', 'Pavimentos'], standardWindow: 'Janelas normais: acessíveis pelo interior sem meios auxiliares.'},
} as const;

/** Called only when a new booking is created, with its explicitly selected language. */
export function publishedIncludedScope(selection: unknown, language: unknown): IncludedScopeSnapshot | null {
  if (!selection || typeof selection !== 'object' || Array.isArray(selection)
    || (selection as {service?: unknown}).service !== 'endOfTenancy'
    || (selection as {mode?: unknown}).mode !== 'fixed') return null;
  const selected = normalizeEmailLanguage(language) as IncludedScopeLanguage;
  const source = published[selected];
  return Object.freeze({version: INCLUDED_SCOPE_VERSION, language: selected,
    items: Object.freeze([...source.items]), standardWindow: source.standardWindow});
}
