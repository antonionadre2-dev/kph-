import type { Booking, PropertyInput, ServiceId } from './types';
import { BOOKING_TERMS_VERSION } from '../booking/terms.ts';

/** Identificador de las condiciones existentes; no contiene ni modifica su texto. */
export const TERMS_VERSION = BOOKING_TERMS_VERSION;
export const SERVICE_IDS: readonly ServiceId[] = ['windows', 'regular', 'deep', 'moveout', 'moving', 'construction'];
export const LOCALES = ['es', 'de', 'en', 'fr', 'it', 'pt'] as const;
export const ZURICH_TIME_ZONE = 'Europe/Zurich';

export class GatewayError extends Error {
  constructor(public readonly code: string, message: string, public readonly status = 400,
    public readonly fields: Record<string, string> = {}) {
    super(message);
    this.name = 'GatewayError';
  }
}

export function isCents(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/** Una confirmación puede sustituir el total autorizado, nunca el presupuesto original. */
export function effectiveTotal(booking: Booking): number | null {
  const price = booking.confirmedPrice ?? booking.price;
  return price?.currency === 'CHF' && isCents(price.totalCents) ? price.totalCents : null;
}

export function refundableCents(booking: Booking): number {
  if (!isCents(booking.paidCents) || !isCents(booking.refundedCents) || booking.refundedCents > booking.paidCents) return 0;
  if(booking.refundableAllowanceCents!==undefined)return isCents(booking.refundableAllowanceCents)?Math.min(booking.refundableAllowanceCents,booking.paidCents-booking.refundedCents):0;
  return booking.paidCents - booking.refundedCents;
}

/** Cobro único del 100 % después de confirmación y aceptación, sin anticipos. */
export function canPay(booking: Booking): boolean {
  const total = effectiveTotal(booking);
  return booking.status === 'confirmed'
    && booking.confirmedPrice !== null
    && Boolean(booking.confirmedStart && Number.isFinite(Date.parse(booking.confirmedStart)))
    && !booking.requiresCustomerAcceptance
    && total !== null && total > 0
    && ['awaiting_payment', 'failed'].includes(booking.paymentStatus)
    && booking.refundStatus === 'none'
    && booking.paidCents === 0 && booking.refundedCents === 0;
}

export function validateProperty(input: PropertyInput): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!input || typeof input !== 'object') return { _form: 'Faltan los datos de la vivienda.' };
  const text = (key: keyof PropertyInput, min: number, max: number, label: string) => {
    const value = input[key];
    if (typeof value !== 'string' || value.trim().length < min || value.length > max) errors[key] = `${label}: entre ${min} y ${max} caracteres.`;
  };
  text('name', 2, 80, 'Nombre de la vivienda');
  text('street', 2, 160, 'Calle');
  text('number', 1, 20, 'Número');
  text('city', 2, 100, 'Localidad');
  text('floor', 0, 30, 'Planta');
  text('notes', 0, 2000, 'Notas');
  if (typeof input.postalCode !== 'string' || !/^\d{4}$/.test(input.postalCode)) errors.postalCode = 'Introduce un código postal suizo de cuatro cifras; no confirma cobertura.';
  if (!['apartment', 'house'].includes(input.type)) errors.type = 'Elige piso o casa.';
  if (!Number.isFinite(input.rooms) || input.rooms <= 0 || input.rooms > 50 || !Number.isInteger(input.rooms * 2)) errors.rooms = 'Introduce las habitaciones en incrementos de 0,5.';
  if (!Number.isFinite(input.areaM2) || input.areaM2 <= 0 || input.areaM2 > 10000) errors.areaM2 = 'Introduce una superficie válida en m².';
  if (!Number.isInteger(input.bathrooms) || input.bathrooms < 0 || input.bathrooms > 50) errors.bathrooms = 'Introduce un número entero de baños.';
  for (const key of ['elevator', 'fragranceFree', 'pets'] as const) if (typeof input[key] !== 'boolean') errors[key] = 'Selecciona sí o no.';
  if (!SERVICE_IDS.includes(input.favoriteService)) errors.favoriteService = 'Elige un servicio disponible.';
  return errors;
}

/** Caja real: los ejemplos TEST nunca se convierten en ingresos o saldos reales. */
export function ledgerSummary(bookings: Booking[]) {
  const result = { capturedCents: 0, refundedCents: 0, netCents: 0, pendingCents: 0,
    paidCount: 0, pendingCount: 0, excludedTestCount: 0, refundReviewCount: 0, refundProcessingCount: 0 };
  for (const booking of bookings) {
    if (booking.isTest) { result.excludedTestCount++; continue; }
    if (!isCents(booking.paidCents) || !isCents(booking.refundedCents) || booking.refundedCents > booking.paidCents) {
      throw new GatewayError('INVALID_LEDGER', 'Hay un registro financiero incoherente. Reconcílialo antes de mostrar la caja.');
    }
    result.capturedCents += booking.paidCents;
    result.refundedCents += booking.refundedCents;
    if (booking.paidCents > 0) result.paidCount++;
    const total = effectiveTotal(booking);
    if (booking.status === 'confirmed' && !booking.requiresCustomerAcceptance && total !== null
      && ['awaiting_payment', 'failed', 'processing'].includes(booking.paymentStatus) && total > booking.paidCents) {
      result.pendingCents += total - booking.paidCents;
      result.pendingCount++;
    }
    if (booking.refundStatus === 'review') result.refundReviewCount++;
    if (booking.refundStatus === 'processing') result.refundProcessingCount++;
  }
  result.netCents = result.capturedCents - result.refundedCents;
  if (![result.capturedCents, result.refundedCents, result.netCents, result.pendingCents].every(isCents)) {
    throw new GatewayError('LEDGER_OVERFLOW', 'Los importes superan el rango numérico seguro.');
  }
  return result;
}
