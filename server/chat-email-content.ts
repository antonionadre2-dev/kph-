import {chatBookingReference} from './chat-booking-reference.ts';
import { businessHoursLabel, businessHoursTimeZoneLabel } from '../src/config/business-hours.mjs';
import { publicHref } from '../src/routing/site-paths.ts';

const copy = {
  de: { subject: 'Neue Nachricht von Kraken', intro: 'Kraken hat Ihnen geschrieben.', cta: 'Im Chat antworten', privacy: 'Bitte senden Sie keine Zugangscodes oder Zahlungsdaten.', settings: 'Sie können E-Mail-Hinweise in Mein Konto deaktivieren.', owner: 'Neue Kundennachrichten', ownerIntro: 'Diese Nachrichten warten auf Ihre Antwort.', ownerCta: 'Nachrichten öffnen' },
  en: { subject: 'New message from Kraken', intro: 'Kraken has sent you a message.', cta: 'Reply in the chat', privacy: 'Please do not send access codes or payment details.', settings: 'You can disable email notifications in My Account.', owner: 'New customer messages', ownerIntro: 'These messages are waiting for your reply.', ownerCta: 'Open messages' },
  es: { subject: 'Nuevo mensaje de Kraken', intro: 'Kraken le ha enviado un mensaje.', cta: 'Responder en el chat', privacy: 'No envíe códigos de acceso ni datos de pago.', settings: 'Puede desactivar los avisos por correo en Mi cuenta.', owner: 'Nuevos mensajes de clientes', ownerIntro: 'Estos mensajes están pendientes de su respuesta.', ownerCta: 'Abrir mensajes' },
  pt: { subject: 'Nova mensagem da Kraken', intro: 'A Kraken enviou-lhe uma mensagem.', cta: 'Responder no chat', privacy: 'Não envie códigos de acesso nem dados de pagamento.', settings: 'Pode desativar os avisos por e-mail em A minha conta.', owner: 'Novas mensagens de clientes', ownerIntro: 'Estas mensagens aguardam a sua resposta.', ownerCta: 'Abrir mensagens' },
  it: { subject: 'Nuovo messaggio da Kraken', intro: 'Kraken Le ha inviato un messaggio.', cta: 'Rispondere nella chat', privacy: 'Non invii codici di accesso o dati di pagamento.', settings: 'Può disattivare le notifiche e-mail in Il mio account.', owner: 'Nuovi messaggi dei clienti', ownerIntro: 'Questi messaggi attendono una Sua risposta.', ownerCta: 'Aprire i messaggi' },
  fr: { subject: 'Nouveau message de Kraken', intro: 'Kraken vous a envoyé un message.', cta: 'Répondre dans le chat', privacy: 'Ne transmettez pas de codes d’accès ni de données de paiement.', settings: 'Vous pouvez désactiver les notifications par e-mail dans Mon compte.', owner: 'Nouveaux messages des clients', ownerIntro: 'Ces messages attendent votre réponse.', ownerCta: 'Ouvrir les messages' },
} as const;
const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
export const chatEmailLocale = (value: unknown): keyof typeof copy => typeof value === 'string' && Object.hasOwn(copy, value) ? value as keyof typeof copy : 'de';

/** Plain text is escaped for HTML; messages never become email markup. */
export function renderChatEmail(input: { audience: 'customer' | 'owner'; locale: string; origin: string; isTest?:boolean; messages: Array<{ text: string; name?: string; bookingId?: string | null;bookingReference?:string;photoCount?:number }> }) {
  const isTest=input.isTest!==false,brand=isTest?'Kraken PFM · TEST':'Kraken PFM';
  const locale = chatEmailLocale(input.locale), t = copy[locale], owner = input.audience === 'owner';
  const subject = owner ? t.owner : t.subject, intro = owner ? t.ownerIntro : t.intro;
  const url = new URL(publicHref(owner ? '/admin?tab=messages' : '/dashboard?tab=bookings&chat=1', locale), input.origin).href;
  const cta = owner ? t.ownerCta : t.cta;
  const hours = `${businessHoursLabel(locale)} · ${businessHoursTimeZoneLabel(locale)}`;
  const photoLabel=({de:'Fotos',en:'photos',es:'fotos',pt:'fotografias',it:'foto',fr:'photos'} as const)[locale];
  const blocks = input.messages.map(message => {
    const count=Number.isSafeInteger(message.photoCount)&&message.photoCount!>0&&message.photoCount!<=8?message.photoCount:0;
    const content=message.text||(count?`${count} ${photoLabel}`:'');
    return [owner&&message.name?message.name:'',chatBookingReference(message.bookingReference)?`#${message.bookingReference}`:'',content].filter(Boolean).join('\n');
  });
  return {
    subject: `${isTest?'[TEST] ':''}${subject}`,
    text: [brand, intro, ...blocks, `${cta}: ${url}`, t.privacy, owner ? '' : t.settings, hours].filter(Boolean).join('\n\n'),
    html: `<!doctype html><html lang="${locale}"><body style="margin:0;background:#f1f6f8;color:#062d52;font:16px Arial,sans-serif"><table role="presentation" style="max-width:620px;margin:24px auto;background:white;border-radius:20px" width="100%"><tr><td style="padding:28px"><strong>${brand}</strong><h1 style="font-size:24px">${escape(subject)}</h1><p>${escape(intro)}</p>${blocks.map(block => `<p style="padding:16px;background:#f1f6f8;white-space:pre-wrap;overflow-wrap:anywhere">${escape(block)}</p>`).join('')}<p><a href="${escape(url)}" style="display:inline-block;padding:14px 20px;background:#a1f1d0;color:#062d52;border-radius:12px">${escape(cta)}</a></p><p>${escape(t.privacy)}</p>${owner ? '' : `<p>${escape(t.settings)}</p>`}<p>${escape(hours)}</p></td></tr></table></body></html>`,
    url,
  };
}
