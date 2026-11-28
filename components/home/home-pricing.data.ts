import { getPublicPriceOffers, type PublicPriceOffer } from '../../src/booking/publicPricing';
import type { ServiceKey } from './home-pricing.copy';

export type HomePricingCard =
  | { service: 'end'; priceCents: number; unit: 'package'; maxRooms: number; maxAreaM2: number; bathrooms: number }
  | { service: 'regular' | 'deep'; priceCents: number; unit: 'hour'; minimumCents: number; minHours: number }
  | { service: 'windows'; priceCents: number; unit: 'visit' }
  | { service: 'moving'; priceCents: number; unit: 'hour'; minimumCents: number; minHours: number; travelCents: number };

const serviceOrder: readonly ServiceKey[] = ['end', 'regular', 'windows', 'deep', 'moving'];

function amount(value: number | null | undefined): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new Error('Missing authorised homepage price.');
  return value;
}

/** Presentation adapter for the existing executable calculator offers; no fallback tariff table. */
export function getHomePricingCards(): readonly HomePricingCard[] {
  const offers = getPublicPriceOffers();
  return serviceOrder.map<HomePricingCard>(service => {
    const offer: PublicPriceOffer | undefined = offers.find(item => item.service === service);
    if (!offer) throw new Error('Missing authorised homepage service.');
    if (service === 'end') {
      if (offer.selection.service !== 'endOfTenancy' || !offer.quote.appliedTier) throw new Error('Missing authorised package scope.');
      return { service, priceCents: amount(offer.minimumCents), unit: 'package', maxRooms: offer.quote.appliedTier.rooms, maxAreaM2: offer.quote.appliedTier.maxAreaM2, bathrooms: offer.selection.bathrooms };
    }
    if (service === 'windows') return { service, priceCents: amount(offer.minimumCents), unit: 'visit' };
    const priceCents = amount(offer.hourlyRateCents), minimumCents = amount(offer.minimumCents), minHours = offer.minimumHours;
    if (typeof minHours !== 'number' || !Number.isFinite(minHours) || minHours <= 0) throw new Error('Missing authorised minimum duration.');
    if (service === 'moving') {
      const travel = offer.quote.lines.find(line => line.id === 'moving-travel');
      return { service, priceCents, unit: 'hour', minimumCents, minHours, travelCents: amount(travel?.totalCents) };
    }
    return { service, priceCents, unit: 'hour', minimumCents, minHours };
  });
}
