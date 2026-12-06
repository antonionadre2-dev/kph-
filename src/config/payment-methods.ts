/** Public presentation only. Availability and provider routing come from the server. */
export interface PublicPaymentCapability {
  onlineCheckoutOffered?: boolean;
  paymentReady?: boolean;
  paymentBrands?: readonly { id: string; label: string }[];
}

/** Fail closed until the current server confirms both commercial and technical readiness. */
export function onlineCheckoutOffered(policy: PublicPaymentCapability | undefined): boolean {
  return policy?.onlineCheckoutOffered === true && policy.paymentReady === true;
}

export function paymentMethodsSentence(language: string, policy?: PublicPaymentCapability): string {
  const locale = language === 'de-CH' ? 'de' : language;
  const online = onlineCheckoutOffered(policy);
  const copy: Record<string, string> = {
    de: `Zahlung nach unserer Terminbestätigung: ${online ? 'online, ' : ''}Banküberweisung oder QR-Rechnung.`,
    en: `Payment after we confirm your appointment: ${online ? 'online, ' : ''}bank transfer or QR invoice.`,
    es: `Pago tras nuestra confirmación de la cita: ${online ? 'en línea, ' : ''}transferencia bancaria o factura QR.`,
    pt: `Pagamento após a nossa confirmação da marcação: ${online ? 'online, ' : ''}transferência bancária ou fatura QR.`,
    it: `Pagamento dopo la nostra conferma dell’appuntamento: ${online ? 'online, ' : ''}bonifico bancario o fattura QR.`,
    fr: `Paiement après notre confirmation du rendez-vous : ${online ? 'en ligne, ' : ''}virement bancaire ou facture QR.`,
  };
  return copy[locale] || copy.de;
}
