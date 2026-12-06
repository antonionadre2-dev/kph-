import { getMetadataForPath, normalizeCanonicalPath } from '../../seoConfig.ts';
import { homeText, normalizeHomeLanguage } from '../../components/home/homeTranslations.ts';
import { languageFromSearch } from '../locale.ts';
import { isIndexablePath, isPrivateUrl } from './crawl-policy.ts';
import { CORE_SERVICE_CATALOG, SITE_IDENTITY } from './site-identity.ts';
import { publicHref, pathLanguage, toLegacyPath } from '../routing/site-paths.ts';
import { getEndOfTenancyMetadata, getEndOfTenancyOfferRows } from './end-of-tenancy-metadata.ts';
import { getMovingTariffs, getPublicPriceOffers } from '../booking/publicPricing.ts';
import { publicPriceText } from '../booking/publicPricingCopy.ts';
import { getHomeFaqs, getServicePageFaqs } from './page-faqs.ts';
import { getRegionalPageMetadata } from './regional-metadata.ts';
import { getContactCopy } from '../contact/contact-copy.ts';
import { getTermsUiCopy } from '../legal/terms-tools.ts';
import { getImpressumMetadata } from '../legal/impressum-metadata.ts';
import { businessOpeningHoursSpecification } from '../config/business-hours.mjs';
import {parseInvoicePaymentPath} from '../invoicing/payment-page-path.ts';
import {paymentPageText} from '../invoicing/payment-page-copy.ts';
import { getBusinessProfileCopy, getBusinessProfileFaqs } from '../content/business-profile.ts';

export { normalizeCanonicalPath } from '../../seoConfig.ts';

export type StructuredData = Record<string, unknown>;
export const SEO_LANGUAGES = ['de', 'en', 'es', 'pt', 'it', 'fr'] as const;

/** German keeps its established URL; translated pages retain their existing language URL. */
export function localizedCanonicalUrl(pathname: string, language: string): string {
  return new URL(publicHref(normalizeCanonicalPath(pathname), language), SITE_IDENTITY.origin).href;
}

export function localizedAlternates(pathname: string): { lang: string; href: string }[] {
  return [
    ...SEO_LANGUAGES.map(language => ({
      lang: language === 'de' ? 'de-CH' : language,
      href: localizedCanonicalUrl(pathname, language),
    })),
    { lang: 'x-default', href: localizedCanonicalUrl(pathname, 'de') },
  ];
}

export type PageSeo = ReturnType<typeof getMetadataForPath> & {
  indexable: boolean;
  robots: 'index, follow' | 'noindex, follow' | 'noindex, nofollow';
  language: string;
  structuredData: StructuredData[];
};

/** Safe for script text as well as JSON: content can never close the script tag. */
export function serializeStructuredData(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

export const safeSchemaJson = serializeStructuredData;

/** One metadata source for the HTTP response and subsequent client navigation. */
export function getPageSeo(pathOrUrl: string, language?: string): PageSeo {
  let url: URL;
  let validUrl = true;
  try { url = new URL(pathOrUrl, SITE_IDENTITY.origin); }
  catch { validUrl = false; url = new URL('/', SITE_IDENTITY.origin); }
  const locale = normalizeHomeLanguage(language || pathLanguage(url.href) || 'de');
  let baseMeta = getMetadataForPath(url.pathname + url.search, locale);
  const payment=parseInvoicePaymentPath(url.pathname);
  if(payment)return {...baseMeta,title:paymentPageText(payment.language,'title')+' | Kraken PFM',description:paymentPageText(payment.language,'verifyHint'),h1:paymentPageText(payment.language,'title'),bodyText:paymentPageText(payment.language,'verifyHint'),canonical:SITE_IDENTITY.origin+'/'+payment.language+'/zahlung',hreflangs:[],indexable:false,robots:'noindex, nofollow',language:payment.language==='de'?'de-CH':payment.language,structuredData:[]};
  const canonicalPath = normalizeCanonicalPath(url.pathname);
  const legacyPath = toLegacyPath(canonicalPath);
  if (canonicalPath === '/terms') {
    const termsCopy = getTermsUiCopy(locale);
    baseMeta = { ...baseMeta, title: termsCopy.seoTitle, description: termsCopy.seoDescription,
      h1: termsCopy.seoTitle.replace(/ \| Kraken PFM$/, ''), bodyText: termsCopy.seoDescription };
  }
  if (canonicalPath === '/impressum') {
    const noticeCopy = getImpressumMetadata(locale);
    baseMeta = { ...baseMeta, title: `${noticeCopy.title} | Kraken PFM`, description: noticeCopy.lead,
      h1: noticeCopy.title, bodyText: noticeCopy.lead };
  }
  const endOfTenancyMatch = /^\/services\/(schaffhausen|zurich|winterthur)\/end-of-tenancy$/.exec(legacyPath);
  const endOfTenancy = endOfTenancyMatch ? getEndOfTenancyMetadata(endOfTenancyMatch[1], locale) : null;
  if (endOfTenancy) baseMeta = { ...baseMeta, title: endOfTenancy.title, description: endOfTenancy.description, h1: endOfTenancy.h1, bodyText: endOfTenancy.description };
  const indexable = validUrl && isIndexablePath(canonicalPath) && !isPrivateUrl(url.pathname + url.search);
  const meta = {
    ...baseMeta,
    canonical: localizedCanonicalUrl(canonicalPath, locale),
    hreflangs: indexable || (validUrl && canonicalPath === '/impressum' && !isPrivateUrl(url.pathname + url.search)) ? localizedAlternates(canonicalPath) : [],
  };
  const result: PageSeo = {
    ...meta,
    indexable,
    robots: indexable ? 'index, follow' : 'noindex, follow',
    language: locale === 'de' ? 'de-CH' : locale,
    structuredData: [],
  };
  if (!indexable) return result;

  const origin = SITE_IDENTITY.origin;
  const publicOffers = getPublicPriceOffers();
  const endMinimum = publicOffers.find(offer => offer.service === 'end')!;
  const movingMinimum = publicOffers.find(offer => offer.service === 'moving')!;
  const publicMoney = (cents: number) => 'CHF ' + (cents / 100).toFixed(2);
  const businessId = `${origin}/#business`;
  const websiteId = `${origin}/#website`;
  const serviceCatalog = CORE_SERVICE_CATALOG.map(service => ({
    '@type': 'Service',
    name: homeText(locale, service.name),
    url: `${localizedCanonicalUrl('/leistungen', locale)}#${service.anchor}`,
    provider: { '@id': businessId },
  }));
  const website: StructuredData = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': websiteId,
    url: localizedCanonicalUrl('/', locale),
    name: SITE_IDENTITY.shortName,
    publisher: { '@id': businessId },
    inLanguage: result.language,
  };
  const business: StructuredData = {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    '@id': businessId,
    name: SITE_IDENTITY.shortName,
    alternateName: SITE_IDENTITY.shortName,
    description: getBusinessProfileCopy(locale).summary,
    url: `${origin}/`,
    logo: origin + SITE_IDENTITY.logoPath,
    image: origin + SITE_IDENTITY.imagePath,
    email: SITE_IDENTITY.email,
    telephone: SITE_IDENTITY.telephone,
    address: { '@type': 'PostalAddress', ...SITE_IDENTITY.address },
    geo: { '@type': 'GeoCoordinates', ...SITE_IDENTITY.geo },
    priceRange: `${homeText(locale, 'Umzugsreinigung')}: ${publicPriceText(locale, 'from', { price: publicMoney(endMinimum.minimumCents!) })}; ${homeText(locale, 'Kleine Umzüge')}: ${publicPriceText(locale, 'from', { price: publicMoney(movingMinimum.hourlyRateCents!) })}/h, ${publicPriceText(locale, 'minimumOrder', { price: publicMoney(movingMinimum.minimumCents!) })}. ${publicPriceText(locale, 'vat')}`,
    areaServed: SITE_IDENTITY.areas.map(name => ({ '@type': 'City', name })),
    openingHoursSpecification: businessOpeningHoursSpecification(),
    hasOfferCatalog: {
      '@type': 'OfferCatalog',
      name: homeText(locale, 'Reinigung und kleine Umzüge in Zürich, Schaffhausen und Winterthur.'),
      itemListElement: serviceCatalog,
    },
  };
  const page: StructuredData = {
    '@context': 'https://schema.org',
    '@type': legacyPath === '/about' ? 'AboutPage' : legacyPath === '/kontakt' ? 'ContactPage' : 'WebPage',
    '@id': `${meta.canonical}#webpage`,
    url: meta.canonical,
    name: meta.title,
    description: meta.description,
    inLanguage: result.language,
    isPartOf: { '@id': websiteId },
    about: { '@id': businessId },
  };
  const schema: StructuredData[] = [website, business, page];
  let visibleFaqs = legacyPath === '/kontakt' ? getContactCopy(locale).faqs : canonicalPath === '/' ? getHomeFaqs(locale) : canonicalPath === '/leistungen' ? getBusinessProfileFaqs(locale) : getRegionalPageMetadata(canonicalPath,locale)?.faqs;
  if (canonicalPath !== '/') {
    const breadcrumbs: { name: string; item: string }[] = [
      { name: SITE_IDENTITY.shortName, item: localizedCanonicalUrl('/', locale) },
    ];
    const serviceMatch = /^\/services\/(schaffhausen|zurich|winterthur)\/([^/]+)$/.exec(legacyPath);
    if (serviceMatch) {
      breadcrumbs.push({ name: homeText(locale, 'Leistungen'), item: localizedCanonicalUrl('/leistungen', locale) });
      const service = CORE_SERVICE_CATALOG.find(item => item.slug === serviceMatch[2]);
      if (service) {
        const serviceId = `${meta.canonical}#service`;
        const city = serviceMatch[1] === 'zurich' ? 'Zürich' : serviceMatch[1] === 'schaffhausen' ? 'Schaffhausen' : 'Winterthur';
        schema.push({
          '@context': 'https://schema.org', '@type': 'Service', '@id': serviceId,
          name: meta.h1,
          serviceType: homeText(locale, service.name),
          description: meta.description,
          url: meta.canonical,
          provider: { '@id': businessId },
          areaServed: { '@type': 'City', name: city },
        });
        if (endOfTenancy) {
          const rows = getEndOfTenancyOfferRows(locale).filter(row => row.priceCents !== null);
          const node = schema[schema.length - 1];
          node.offers = rows.map(row => ({ '@type': 'Offer', name: row.name, description: publicPriceText(locale, 'vat'), priceCurrency: 'CHF', price: (row.priceCents! / 100).toFixed(2), url: localizedCanonicalUrl('/offerte', locale) + '?service=end', seller: { '@id': businessId } }));
          visibleFaqs = endOfTenancy.faqs;
        } else {
          const key = ({ 'window-cleaning': 'windows', 'daily-cleaning': 'regular', 'deep-cleaning': 'deep', 'moving-furniture': 'moving' } as Record<string, string>)[serviceMatch[2]];
          const offer = getPublicPriceOffers().find(item => item.service === key);
          visibleFaqs = getServicePageFaqs(key,locale);
          if (key === 'moving') {
            const tariffs = getMovingTariffs();
            const target = new URL(publicHref('/offerte?service=moving', locale), origin).href;
            const common = { '@type': 'Offer', priceCurrency: 'CHF', url: target, seller: { '@id': businessId } };
            schema[schema.length - 1].offers = [
              ...tariffs.hourly.map(row => ({ ...common, name: `${publicPriceText(locale, row.team === 1 ? 'oneMover' : 'twoMovers')} · ${publicPriceText(locale, 'hours', { hours: String(row.minimumHours) })}`,
                price: (row.quote.totalCents! / 100).toFixed(2),
                description: `${publicPriceText(locale, 'hours', { hours: String(row.minimumHours) })}; ${publicPriceText(locale, 'hourlyRules', { travel: publicMoney(tariffs.travelCents), minutes: String(tariffs.billingMinutes) })} ${publicPriceText(locale, 'vat')}`,
                priceSpecification: { '@type': 'UnitPriceSpecification', price: (row.hourlyRateCents / 100).toFixed(2), priceCurrency: 'CHF', unitCode: 'HUR' },
                eligibleDuration: { '@type': 'QuantitativeValue', minValue: row.minimumHours, unitCode: 'HUR' } })),
              // A provisional "from" price is not a binding offer or an immediate payment amount.
              ...tariffs.fixed.filter(row => row.priceType === 'fixed').map((row, index) => ({ ...common,
                name: publicPriceText(locale, 'roomBand', { min: String(Math.floor(row.rooms)), max: String(row.rooms) }),
                price: (row.quote.totalCents! / 100).toFixed(2),
                description: `${publicPriceText(locale, 'fixedRules', { distance: String(tariffs.maxDistanceKm) })} ${publicPriceText(locale, 'vat')}` })),
            ];
          } else if (offer?.minimumCents !== null && offer?.minimumCents !== undefined) schema[schema.length - 1].offers = {
            '@type': 'Offer', name: meta.h1, priceCurrency: offer.quote.currency,
            price: (offer.minimumCents / 100).toFixed(2),
            url: new URL(publicHref(`/offerte?service=${key}`, locale), origin).href,
            seller: { '@id': businessId },
          };
        }
        page.mainEntity = { '@id': serviceId };
      }
    } else if (canonicalPath.startsWith('/reinigung/')) {
      breadcrumbs.push({ name: homeText(locale, 'Reinigung und kleine Umzüge in Zürich, Schaffhausen und Winterthur.'), item: localizedCanonicalUrl('/einsatzgebiete', locale) });
    }
    breadcrumbs.push({ name: meta.h1, item: meta.canonical });
    const breadcrumbId = `${meta.canonical}#breadcrumb`;
    schema.push({
      '@context': 'https://schema.org', '@type': 'BreadcrumbList', '@id': breadcrumbId,
      itemListElement: breadcrumbs.map((item, index) => ({ '@type': 'ListItem', position: index + 1, ...item })),
    });
    page.breadcrumb = { '@id': breadcrumbId };
  }
  if (visibleFaqs?.length) schema.push({ '@type': 'FAQPage', '@id': meta.canonical + '#faq', mainEntity: visibleFaqs.map(faq => ({ '@type': 'Question', name: faq.question, acceptedAnswer: { '@type': 'Answer', text: faq.answer } })) });
  result.structuredData = schema;
  return result;
}
