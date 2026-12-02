/** Production provider screen checked on 2 December 2026. The only configured
 * provider, Payrexx Pay/Pay Plus, reports "Account Details Incomplete"; the
 * other providers are under "Add new payment providers". Capability logos
 * therefore are not advertised as active customer payment methods. */
export const paymentMethodsVerifiedAt: string | null = '2026-12-02';
export const verifiedPayrexxMethods: readonly string[] = [];

/** Customer-facing new checkout availability; technical readiness and legacy
 * payment processing remain independent of the verified LIVE provider list. */
export function onlineCheckoutOffered(mode: string | undefined): boolean {
  return mode === 'test' || mode === 'live' && Boolean(paymentMethodsVerifiedAt) && verifiedPayrexxMethods.length > 0;
}

export function paymentMethodsSentence(language: string): string {
  const locale = language === 'de-CH' ? 'de' : language;
  const methods = paymentMethodsVerifiedAt ? verifiedPayrexxMethods.join(', ') : '';
  const prefix = methods ? `${methods}, ` : '';
  const copy: Record<string, string> = {
    de: `Zahlung nach unserer Terminbestätigung: ${prefix}Banküberweisung oder QR-Rechnung.`,
    en: `Payment after we confirm your appointment: ${prefix}bank transfer or QR invoice.`,
    es: `Pago tras nuestra confirmación de la cita: ${prefix}transferencia bancaria o factura QR.`,
    pt: `Pagamento após a nossa confirmação da marcação: ${prefix}transferência bancária ou fatura QR.`,
    it: `Pagamento dopo la nostra conferma dell’appuntamento: ${prefix}bonifico bancario o fattura QR.`,
    fr: `Paiement après notre confirmation du rendez-vous : ${prefix}virement bancaire ou facture QR.`,
  };
  return copy[locale] || copy.de;
}
