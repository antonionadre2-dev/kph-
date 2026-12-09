export const EMAIL_ASSET_BASE_URL = 'https://krakenpfm.ch/kraken-emails/assets';

/** One distinct illustration for each event, shared across translations.
 * These images are decorative: status, amounts and next steps remain live HTML.
 * Generated image prompts and asset provenance live in docs/art-*-prompts.json.
 */
export const emailArtwork = Object.freeze({
  quote_saved: {file:'email-quote_saved.png',scene:'Kai guarda el presupuesto en una carpeta.'},
  quote_reminder_1: {file:'email-quote_reminder_1.png',scene:'Un recordatorio amable para retomar el cálculo.'},
  quote_reminder_2: {file:'email-quote_reminder_2.png',scene:'Una invitación tranquila a continuar cuando convenga.'},
  request_received: {file:'email-request_received.png',scene:'Kai recoge la solicitud en su bandeja.'},
  details_required: {file:'email-details_required.png',scene:'Kai revisa la información que falta.'},
  quote_ready: {file:'email-quote_ready.png',scene:'Kai presenta la propuesta preparada.'},
  booking_confirmed: {file:'email-booking_confirmed.png',scene:'El calendario de una reserva confirmada.'},
  reschedule_proposed: {file:'email-reschedule_proposed.png',scene:'Una propuesta de cambio entre dos fechas.'},
  booking_updated: {file:'email-booking_updated.png',scene:'Un calendario con los detalles actualizados.'},
  appointment_reminder: {file:'email-appointment_reminder.png',scene:'Reloj y llaves para preparar la próxima visita.'},
  team_on_the_way: {file:'email-team_on_the_way.png',scene:'Kai viaja en la Transit de Kraken.'},
  payment_requested: {file:'email-payment_requested.png',scene:'Un terminal de pago y una tarjeta.'},
  deposit_received: {file:'email-deposit_received.png',scene:'Un recibo representa el anticipo recibido.'},
  payment_received: {file:'email-payment_received.png',scene:'Un recibo confirmado representa el pago completo.'},
  payment_pending: {file:'email-payment_pending.png',scene:'Un reloj de arena representa la operación pendiente.'},
  payment_failed: {file:'email-payment_failed.png',scene:'Una tarjeta y una flecha permiten volver a intentarlo.'},
  balance_due: {file:'email-balance_due.png',scene:'Un documento distingue los dos componentes del pago.'},
  refund_issued: {file:'email-refund_issued.png',scene:'Una cartera y una flecha de retorno.'},
  service_completed: {file:'email-service_completed.png',scene:'Kai presenta un hogar listo y sus llaves.'},
  review_requested: {file:'email-review_requested.png',scene:'Kai invita a compartir una opinión.'},
  issue_received: {file:'email-issue_received.png',scene:'Kai examina una nota con atención.'},
  issue_resolved: {file:'email-issue_resolved.png',scene:'Kai termina una tarea de seguimiento.'},
  recurring_visit: {file:'email-recurring_visit.png',scene:'Kai organiza la siguiente visita periódica.'},
  recurring_updated: {file:'email-recurring_updated.png',scene:'Un calendario representa un plan actualizado.'},
  magic_link: {file:'email-magic_link.png',scene:'Una llave y una cerradura para el acceso personal.'},
  support_received: {file:'email-support_received.png',scene:'Kai recibe el mensaje en su mesa.'},
  support_reply: {file:'email-support_reply.png',scene:'Kai entrega una nota personal.'},
  cancellation_received: {file:'email-cancellation_received.png',scene:'Una petición de cancelación pendiente de revisar.'},
  cancellation_confirmed: {file:'email-cancellation_confirmed.png',scene:'Un calendario cerrado representa la cancelación confirmada.'},
  moving_guide: {file:'email-moving_guide.png',scene:'Kai prepara la mudanza con mapa y cajas.'}
});
