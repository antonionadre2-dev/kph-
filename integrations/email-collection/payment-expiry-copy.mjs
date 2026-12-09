/** Expiry without a verified payment is not a refund event. */
export const paymentExpiryMessages = Object.freeze({
  de: {
    title:'Zahlungsfrist abgelaufen',
    intro:'Die Zahlungsfrist für den Auftrag {{bookingReference}} ist ohne bestätigten Zahlungseingang abgelaufen.',
    body:'Die Anfrage ist abgelaufen. Wenn Sie den Service weiterhin benötigen, kontaktieren Sie Antonio oder stellen Sie eine neue Anfrage.',
    next:'Wenn Sie bereits bezahlt haben, kontaktieren Sie Antonio, damit der Zahlungseingang geprüft werden kann.',
    note:'Ein neuer Termin erfordert eine Bestätigung.', cta:'Anfrage ansehen',
  },
  en: {
    title:'The payment deadline has passed',
    intro:'The payment deadline for job {{bookingReference}} has passed without a verified payment being recorded.',
    body:'This request has expired. If you still need the service, contact Antonio or make a new request.',
    next:'If you have already paid, contact Antonio so the payment can be checked.',
    note:'Any new appointment requires confirmation.', cta:'View request',
  },
  es: {
    title:'Ha vencido el plazo de pago',
    intro:'El plazo de pago del encargo {{bookingReference}} ha vencido sin que conste un pago verificado.',
    body:'La solicitud ha caducado. Si aún necesita el servicio, contacte con Antonio o envíe una nueva solicitud.',
    next:'Si ya ha pagado, contacte con Antonio para revisar el ingreso.',
    note:'Una nueva fecha requiere confirmación.', cta:'Ver solicitud',
  },
  fr: {
    title:'Le délai de paiement est dépassé',
    intro:'Le délai de paiement de la prestation {{bookingReference}} est dépassé sans paiement vérifié enregistré.',
    body:'Cette demande a expiré. Si vous avez toujours besoin du service, contactez Antonio ou envoyez une nouvelle demande.',
    next:'Si vous avez déjà payé, contactez Antonio afin de vérifier le paiement.',
    note:'Tout nouveau rendez-vous nécessite une confirmation.', cta:'Voir la demande',
  },
  it: {
    title:'Termine di pagamento scaduto',
    intro:'Il termine di pagamento del servizio {{bookingReference}} è scaduto senza un pagamento verificato registrato.',
    body:'La richiesta è scaduta. Se ha ancora bisogno del servizio, contatti Antonio o invii una nuova richiesta.',
    next:'Se ha già pagato, contatti Antonio per verificare il pagamento.',
    note:'Un nuovo appuntamento richiede conferma.', cta:'Vedere la richiesta',
  },
  pt: {
    title:'O prazo de pagamento terminou',
    intro:'O prazo de pagamento do serviço {{bookingReference}} terminou sem que conste um pagamento verificado.',
    body:'O pedido caducou. Se ainda precisar do serviço, contacte Antonio ou envie um novo pedido.',
    next:'Se já pagou, contacte Antonio para verificar o pagamento.',
    note:'Uma nova data requer confirmação.', cta:'Ver pedido',
  },
});
