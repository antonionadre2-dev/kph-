/** Server-only commercial policy confirmed by the owner on 6 December 2026.
 * This records the owner's accepted methods, not a fresh provider/API probe.
 * Publish only getPublicPayrexxPaymentPolicy(); never import this module in a browser.
 */
const payMethods = Object.freeze([
  'twint', 'visa', 'mastercard', 'post-finance-pay', 'apple-pay', 'google-pay', 'samsung-pay',
] as const);
const plusMethods = Object.freeze(['american-express', 'klarna'] as const);
const gatewayMethods = Object.freeze([...payMethods, ...plusMethods]);
const gatewayProviders = Object.freeze([44, 36] as const);

export const PAYREXX_COMMERCIAL_POLICY = Object.freeze({
  source: 'owner-confirmed' as const,
  confirmedAt: '2026-12-06',
  liveInstance: 'krakenpfm',
  providers: Object.freeze([
    Object.freeze({
      id: 44, name: 'Payrexx Pay',
      availableMethods: Object.freeze([...payMethods, 'invoice', 'pay-by-bank'] as const),
    }),
    Object.freeze({ id: 36, name: 'Payrexx Pay Plus', availableMethods: plusMethods }),
  ]),
  gateway: Object.freeze({ psp: gatewayProviders, pm: gatewayMethods }),
});

/** New Gateway filters only. Fresh arrays cannot mutate the reviewed policy.
 * PSP selection does not set TEST/LIVE mode; that remains a provider setting.
 */
export function getPayrexxGatewayFilters(): { psp: number[]; pm: string[] } {
  return { psp: [...gatewayProviders], pm: [...gatewayMethods] };
}

const publicBrands = Object.freeze([
  Object.freeze({ id: 'twint', label: 'TWINT' }),
  Object.freeze({ id: 'visa', label: 'Visa' }),
  Object.freeze({ id: 'mastercard', label: 'Mastercard' }),
  Object.freeze({ id: 'post-finance-pay', label: 'PostFinance Pay' }),
  Object.freeze({ id: 'apple-pay', label: 'Apple Pay' }),
  Object.freeze({ id: 'google-pay', label: 'Google Pay' }),
]);
const publicPolicy = Object.freeze({ onlineCheckoutOffered: true as const, brands: publicBrands });

/** Safe public projection. Technical readiness, agreement and payment eligibility
 * must still be checked independently before offering or opening checkout.
 */
export function getPublicPayrexxPaymentPolicy(): typeof publicPolicy {
  return publicPolicy;
}
