import { getPublicPriceOffers } from '../booking/publicPricing.ts';
import { pricingConfig } from '../booking/pricingConfig.ts';
import { publicPriceText } from '../booking/publicPricingCopy.ts';
import { ROUTE_MUNICIPALITIES as MUNICIPALITIES } from '../routing/municipalities.ts';
import { toLegacyPath, publicHref } from '../routing/site-paths.ts';
import { normalizeHomeLanguage } from '../../components/home/homeTranslations.ts';
import { localText } from './local-translations.ts';
import { getApprovedPageMetadata } from './local-metadata.ts';
import { getEndOfTenancyMetadata } from './end-of-tenancy-metadata.ts';
import { getGuideByPath } from './guide-content.ts';
import { GUIDE_PATH_PATTERN } from '../routing/guide-paths.ts';

export const LOCAL_CITIES = [
  { id: 'schaffhausen', municipalitySlug: 'schaffhausen', regionId: 'schaffhausen', name: 'Schaffhausen', regionPath: '/reinigung/kanton-schaffhausen' },
  { id: 'zurich', municipalitySlug: 'zurich', regionId: 'zuerich', name: 'Zürich', regionPath: '/reinigung/region-zuerich' },
  { id: 'winterthur', municipalitySlug: 'winterthur', regionId: 'winterthur', name: 'Winterthur', regionPath: '/reinigung/region-winterthur' },
] as const;

export const LOCAL_SERVICES = [
  {
    id: 'window-cleaning', calculatorService: 'windows', anchor: 'fensterreinigung', title: 'Fensterreinigung',
    description: 'Einzelne Fenster oder die ganze Wohnung: Wir helfen Ihnen, wieder freie Sicht zu bekommen. Unsere Fensterreinigung für Privathaushalte richtet sich auch an kleine Aufträge. Glasflächen, Rahmen und Fensterbänke stimmen wir auf Ihren Bedarf ab. Welche Innen- und Aussenseiten gereinigt werden können, klären wir anhand der Zugänglichkeit.',
    preparation: 'Anzahl, Grösse und Zugänglichkeit der Fenster.',
    metadata: 'Fensterreinigung in {city} für Privathaushalte, auch einzelne Fenster. Glas, Rahmen und Fensterbänke nach Absprache. Umfang und Zugänglichkeit im Rechner planen.',
  },
  {
    id: 'end-of-tenancy', calculatorService: 'end', anchor: 'umzugsreinigung', title: 'Umzugsreinigung',
    description: 'Der Auszug steht an? Wir übernehmen die Endreinigung Ihrer Wohnung bis 5.5 Zimmer und besprechen, was für die Wohnungsabgabe gereinigt werden soll. Küche, Bad, Böden und weitere Bereiche planen wir nach dem vereinbarten Umfang. Anforderungen Ihrer Verwaltung und besondere Verschmutzungen können Sie bei der Anfrage angeben.',
    preparation: 'Zimmerzahl, Zustand und gewünschter Reinigungstermin.',
    metadata: 'Umzugsreinigung in {city} für private Wohnungen bis 5.5 Zimmer. Küche, Bad und Wohnräume nach Absprache. Umfang und Termin im Rechner planen.',
  },
  {
    id: 'daily-cleaning', calculatorService: 'regular', anchor: 'regelmaessige-reinigung', title: 'Regelmässige Reinigung',
    description: 'Ein gepflegtes Zuhause, auch wenn der Alltag voll ist. Unsere regelmässige Wohnungsreinigung entlastet Sie bei wiederkehrenden Aufgaben. Wir besprechen Ihre Prioritäten, die Räume und den gewünschten Rhythmus. Ob Küche, Bad, Böden oder Oberflächen: Sie bestimmen mit, welche Arbeiten Ihnen im Haushalt am meisten helfen.',
    preparation: 'Wohnungsgrösse, gewünschte Häufigkeit und Prioritäten.',
    metadata: 'Regelmässige Reinigung in {city} für Wohnungen bis 5.5 Zimmer. Aufgaben, Rhythmus und Prioritäten nach Absprache. Ihre Unterstützung im Rechner planen.',
  },
  {
    id: 'deep-cleaning', calculatorService: 'deep', anchor: 'grundreinigung', title: 'Grundreinigung',
    description: 'Manchmal braucht Ihr Zuhause mehr Aufmerksamkeit als bei der üblichen Reinigung. Mit einer Grundreinigung gehen wir die vereinbarten Bereiche intensiver an – etwa Küche, Bad oder häufig genutzte Oberflächen. Für einen Frühlingsputz, eine einmalige Auffrischung oder gezielte Unterstützung: Beschreiben Sie uns, was gründlicher gereinigt werden soll.',
    preparation: 'Betroffene Räume, Zustand und gewünschte Schwerpunkte.',
    metadata: 'Grundreinigung in {city} für Ihr Zuhause. Küche, Bad oder ausgewählte Bereiche intensiver reinigen lassen. Schwerpunkte und Umfang im Rechner planen.',
  },
  {
    id: 'moving-furniture', calculatorService: 'moving', anchor: 'kleine-umzuege', title: 'Kleine Umzüge',
    description: 'Sie zügeln mit wenig Hausrat oder möchten einzelne Möbel und Kartons transportieren lassen? Für Ihren Kleinumzug nutzen wir einen Ford Transit. Wir stimmen den Möbeltransport auf Start, Ziel und Zugänge ab. Welcher Arbeitsaufwand und wie viele Fahrten nötig sind, klären wir anhand Ihres Umzugsguts.',
    preparation: 'Start und Ziel, Möbel, Stockwerke, Lift und Parkmöglichkeiten.',
    metadata: 'Kleine Umzüge in {city} mit Ford Transit für einzelne Möbel und Kartons. Start, Ziel, Zugänge und Umzugsgut gemeinsam planen. Anfrage im Rechner starten.',
  },
] as const;

export type LocalSeoRoute =
  | { kind: 'coverage' }
  | { kind: 'region'; regionId: string }
  | { kind: 'municipality'; municipalitySlug: string }
  | { kind: 'service'; cityId: string; serviceId: string }
  | { kind: 'guide'; guideId: string };

export const getLocalCity = (value: string) => LOCAL_CITIES.find(city =>
  city.id === value || city.municipalitySlug === value || city.regionId === value);
export const getLocalService = (value: string) => LOCAL_SERVICES.find(service => service.id === value);

/** Existing routes only: no generated municipality × service URL expansion. */
export function resolveLocalSeoRoute(pathname: string): LocalSeoRoute | null {
  const path = toLegacyPath(pathname);
  if (path === '/einsatzgebiete') return { kind: 'coverage' };
  const guide = GUIDE_PATH_PATTERN.exec(path);
  if (guide) return getGuideByPath(path, 'de') ? { kind: 'guide', guideId: guide[1] } : null;
  const cityForRegion = LOCAL_CITIES.find(city => city.regionPath === path);
  if (cityForRegion) return { kind: 'region', regionId: cityForRegion.regionId };
  const service = path.match(/^\/(?:services|seo|dienstleistungen)\/([^/]+)\/([^/]+)$/i);
  if (service) return { kind: 'service', cityId: service[1] === 'zuerich' ? 'zurich' : service[1], serviceId: service[2] };
  const municipality = path.match(/^\/reinigung\/([^/]+)$/i);
  if (municipality && MUNICIPALITIES.some(item => item.slug === municipality[1])) {
    return { kind: 'municipality', municipalitySlug: municipality[1] };
  }
  return null;
}

export function getLocalRoutePlace(route: LocalSeoRoute): { city?: typeof LOCAL_CITIES[number]; name: string } {
  if (route.kind === 'coverage' || route.kind === 'guide') return { name: '' };
  const placeId = route.kind === 'municipality' ? route.municipalitySlug : route.kind === 'region' ? route.regionId : route.cityId;
  const city = getLocalCity(placeId);
  if (city) return { city, name: city.name };
  const slug = placeId === 'neuhausen' ? 'neuhausen-am-rheinfall' : placeId;
  return { name: MUNICIPALITIES.find(municipality => municipality.slug === slug)?.name || placeId };
}

export function localHref(path: string, language: string): string { return publicHref(path, language); }

export const LOCAL_SCOPE = 'Persönliche Hilfe für Privathaushalte in Zürich, Schaffhausen und Winterthur. Für einzelne Fenster und Wohnungen bis 5.5 Zimmer.';
export const LOCAL_ADDRESS_CONFIRMATION = 'Diese Ortsseite bestätigt keinen verfügbaren Termin. Teilen Sie uns Adresse, Aufgabe und Wunschdatum mit, damit wir prüfen können, ob Ihr Auftrag in unsere Planung passt.';

/** Shared by HTTP metadata and the visible React body; deliberately contains no numeric prices. */
export function getLocalSeoDescriptor(pathname: string, language: string = 'de') {
  const route = resolveLocalSeoRoute(pathname);
  if (!route) return null;
  if (route.kind === 'guide') {
    const guide = getGuideByPath(toLegacyPath(pathname), language)!;
    return { title: guide.seo.title, h1: guide.h1, description: guide.seo.description, indexable: true, route };
  }
  const t = (source: string) => localText(language, source);
  const { city, name } = getLocalRoutePlace(route);
  const service = route.kind === 'service' ? getLocalService(route.serviceId) : undefined;
  const indexable = route.kind === 'coverage' || route.kind === 'region' || (route.kind === 'service' && !!city && !!service);
  const endOfTenancy = route.kind === 'service' && route.serviceId === 'end-of-tenancy' ? getEndOfTenancyMetadata(route.cityId, language) : null;
  if (endOfTenancy) return { title: endOfTenancy.title, h1: endOfTenancy.h1, description: endOfTenancy.description, indexable, route };
  const approved = getApprovedPageMetadata(pathname, language);
  if (approved?.h1) return { title: approved.title, h1: approved.h1, description: approved.description, indexable, route };
  const h1 = route.kind === 'coverage'
    ? t('Einsatzgebiete')
    : route.kind === 'service' && city && service
      ? `${t(service.title)} · ${name}`
      : route.kind === 'region'
        ? `${t('Reinigung und kleine Umzüge')} · ${name}`
        : `${t('Anfrage für Ihre Adresse')} · ${name}`;
  const descriptionSource = city && service ? service.metadata
    : route.kind === 'coverage' ? 'Reinigung und kleine Umzüge für Privathaushalte in Zürich, Schaffhausen und Winterthur. Leistungen für Ihr Zuhause, auch Wohnungen bis 5.5 Zimmer. Persönlich planen.'
      : route.kind === 'region' ? 'Reinigung und kleine Umzüge in {city} für Privathaushalte. Fenster, Umzugsreinigung, regelmässige Reinigung und Grundreinigung. Auftrag im Rechner planen.'
        : 'Reinigung oder kleinen Umzug für Ihre Adresse in {city} anfragen. Senden Sie Aufgabe und Wunschdatum; Verfügbarkeit und Umfang werden persönlich geprüft.';
  const moving = getPublicPriceOffers().find(offer => offer.service === 'moving')!;
  const description = service?.calculatorService === 'moving' ? publicPriceText(language, 'movingMeta', { city: name, price: 'CHF ' + (moving.hourlyRateCents! / 100), hours: String(moving.minimumHours), travel: 'CHF ' + (pricingConfig.moving.travelCents / 100), vat: publicPriceText(language, 'vat') }) : t(descriptionSource).replace('{city}', name);
  return { title: `${h1} | Kraken PFM`, h1, description, indexable, route };
}
