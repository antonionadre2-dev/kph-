import type { BookingSelection } from '../booking/pricing';
import type { Locale, PropertyInput, ServiceId } from '../dashboard/types';
import { routeLanguage } from '../routing/site-paths';

export const REGISTRATION_DRAFT_KEY = 'kraken.account.registration-draft.v1';
export const REGISTRATION_DRAFT_TTL = 30 * 60 * 1000;
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export type RegistrationDraft = { name: string; email: string; phone: string; locale: Locale; property: PropertyInput };
function storage(): Store | null { try { return typeof window === 'undefined' ? null : window.sessionStorage; } catch { return null; } }
function remove(store: Store | null) { try { store?.removeItem(REGISTRATION_DRAFT_KEY); } catch { /* Persistence is optional. */ } }
function text(value: unknown, max: number): string { return typeof value === 'string' ? value.trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, max) : ''; }
function finite(value: unknown, max: number): number { return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max ? value : 0; }
const homeNames = { de: 'Meine Wohnung', en: 'My home', es: 'Mi vivienda', pt: 'A minha casa', it: 'La mia abitazione', fr: 'Mon logement' };
/** An explicitly requested, short-lived form draft; never a booking capability or proof of ownership. */
export function createRegistrationDraft(customer: { name?: string; email?: string; phone?: string; address?: string; postalCode?: string; city?: string }, selection: BookingSelection | undefined, language: string): RegistrationDraft | null {
  const locale = (routeLanguage(language) || 'de') as Locale, email = text(customer.email, 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  const address = text(customer.address, 240), split = address.match(/^(.+?)\s+(\d+[A-Za-z]?(?:[-/]\d+[A-Za-z]?)?)$/);
  const service: ServiceId = selection?.service === 'endOfTenancy' ? 'moveout' : selection?.service === 'regular' && selection.cleaningKind === 'deep' ? 'deep' : selection?.service || 'windows';
  const source = (selection || {}) as unknown as Record<string, unknown>;
  return { name: text(customer.name, 120), email, phone: text(customer.phone, 40), locale,
    property: { name: homeNames[locale], type: source.propertyType === 'house' ? 'house' : 'apartment', street: split?.[1] || address, number: split?.[2] || '', postalCode: text(customer.postalCode, 12), city: text(customer.city, 120), rooms: finite(source.rooms, 30), areaM2: finite(source.areaM2, 10000), bathrooms: finite(source.bathrooms, 30), floor: '', elevator: false, fragranceFree: false, pets: false, notes: '', favoriteService: service } };
}
export function saveRegistrationDraft(draft: RegistrationDraft, store: Store | null = storage(), now = Date.now()): boolean {
  if (!store) return false;
  try { store.setItem(REGISTRATION_DRAFT_KEY, JSON.stringify({ version: 1, savedAt: now, expiresAt: now + REGISTRATION_DRAFT_TTL, draft })); return true; } catch { return false; }
}
export function readRegistrationDraft(store: Store | null = storage(), now = Date.now()): RegistrationDraft | null {
  try {
    const raw = store?.getItem(REGISTRATION_DRAFT_KEY); if (!raw) return null;
    const value = JSON.parse(raw), d = value?.draft;
    if (value.version !== 1 || !Number.isFinite(value.savedAt) || !Number.isFinite(value.expiresAt) || value.savedAt > now || value.expiresAt <= now || value.expiresAt - value.savedAt !== REGISTRATION_DRAFT_TTL || !d || !d.property) throw Error('INVALID');
    // Rebuild a strict whitelist. Storage can be changed by a visitor; it grants no server rights.
    const cleaned = createRegistrationDraft({ ...d, address: [text(d.property.street, 240), text(d.property.number, 30)].filter(Boolean).join(' '), postalCode: d.property.postalCode, city: d.property.city }, undefined, d.locale);
    if (!cleaned || !['windows','regular','deep','moveout','moving','construction'].includes(d.property.favoriteService)) throw Error('INVALID');
    cleaned.property = { ...cleaned.property, type: d.property.type === 'house' ? 'house' : 'apartment', rooms: finite(d.property.rooms, 30), areaM2: finite(d.property.areaM2, 10000), bathrooms: finite(d.property.bathrooms, 30), favoriteService: d.property.favoriteService };
    return cleaned;
  } catch { remove(store); return null; }
}
export function clearRegistrationDraft(store: Store | null = storage()) { remove(store); }
