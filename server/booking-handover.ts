import { earliestHandoverStart, handoverInstant, handoverRequest, type HandoverPlan } from '../src/booking/handover.ts';
import { defaultSelection, type PriceQuote } from '../src/booking/pricing.ts';
import type { AvailabilityAdmin, HandoverSlotQuery } from './availability-admin.ts';
import { BookingError } from './booking-store.ts';

const required = (code: string, status = 400): never => { throw new BookingError(code, status); };

export function readHandoverRequest(input: any, quote: PriceQuote, now: number): HandoverPlan | undefined {
  if (input.handover === undefined) return undefined;
  if (input.selection?.service !== 'endOfTenancy' || input.selection.mode !== 'fixed' ||
      input.selection.propertyType !== 'apartment' || quote.priceType !== 'fixed') return required('INVALID_HANDOVER');
  let plan: HandoverPlan;
  try { plan = handoverRequest(input.handover, now); }
  catch { return required('INVALID_HANDOVER'); }
  if (plan.mode === 'flexible') {
    if (input.requestedDate || input.requestedTime) return required('INVALID_HANDOVER');
    return plan;
  }
  const start = parseAppointment(input.requestedDate, input.requestedTime);
  if (Date.parse(start) < earliestHandoverStart(plan.at!) || Date.parse(start) >= Date.parse(plan.at!)) {
    return required('HANDOVER_OUTSIDE_WINDOW', 409);
  }
  return plan;
}

function parseAppointment(date: unknown, time: unknown) {
  try { return handoverInstant(date, time); }
  catch { return required('INVALID_HANDOVER'); }
}

export function handoverUsesQuotedExtras(quote: PriceQuote) {
  return quote.lines.some(line => line.id !== 'eot-package' && line.id !== 'eot-extra-area');
}
export function handoverSlotQuery(value: Record<string, unknown>, now: number): HandoverSlotQuery {
  const names = ['handoverDate', 'handoverTime', 'postalCode', 'city', 'rooms', 'areaM2', 'bathrooms', 'extras'];
  if (Object.keys(value).some(key => !names.includes(key)) ||
      typeof value.postalCode !== 'string' || !/^[1-9]\d{3}$/.test(value.postalCode) ||
      typeof value.city !== 'string' || value.city.trim().length < 2 || value.city.length > 100 ||
      (value.extras !== '0' && value.extras !== '1')) return required('INVALID_HANDOVER');
  const numeric = (field: unknown): number => {
    if (typeof field !== 'string' || !/^\d{1,4}(?:\.5)?$/.test(field)) return required('INVALID_HANDOVER');
    return Number(field);
  };
  const rooms = numeric(value.rooms), areaM2 = numeric(value.areaM2), bathrooms = numeric(value.bathrooms);
  if (rooms < 1 || rooms > 99 || areaM2 < 1 || bathrooms < 1 ||
      !Number.isSafeInteger(bathrooms)) return required('INVALID_HANDOVER');
  let at: string;
  try { at = handoverRequest({ date: value.handoverDate, time: value.handoverTime }, now).at!; }
  catch { return required('INVALID_HANDOVER'); }
  return { at, postalCode: value.postalCode, rooms, areaM2, bathrooms, extras: value.extras === '1' };
}

/** Do not use a public duration estimate to authorize the agreed work. */
export function createHandoverChecker(availability: AvailabilityAdmin) {
  return async (value: {
    handover: HandoverPlan; customer: {postalCode: string}; selection: ReturnType<typeof defaultSelection>;
    quote: PriceQuote; requestedDate: string; requestedTime: string;
  }, exceptBookingId?: string): Promise<HandoverPlan> => {
    const { handover, selection, quote } = value;
    if (handover.mode === 'flexible') return handover;
    if (!handover.at || selection.service !== 'endOfTenancy') return required('INVALID_HANDOVER');
    const result = await availability.handoverSlots({
      at: handover.at, postalCode: value.customer.postalCode, rooms: selection.rooms,
      areaM2: selection.areaM2, bathrooms: selection.bathrooms, extras: handoverUsesQuotedExtras(quote),
    }, exceptBookingId);
    const slot = result.slots.find(candidate => candidate.date === value.requestedDate && candidate.time === value.requestedTime);
    if (!slot || (handover.slotId && handover.slotId !== slot.slotId) ||
        (handover.endsAt && handover.endsAt !== slot.endsAt)) return required('AVAILABILITY_CHANGED', 409);
    return { ...handover, endsAt: slot.endsAt, slotId: slot.slotId };
  };
}
