/** Existing personal contact routes. No customer details or capability URLs enter these links. */
const languages = ['de','en','es','pt','it','fr'] as const;
export type JourneyContactLanguage = typeof languages[number];
const rows = {
  title: ['Persönlicher Kontakt', 'Personal contact', 'Contacto personal', 'Contacto pessoal', 'Contatto personale', 'Contact personnel'],
  reference: ['Auftragsreferenz', 'Job reference', 'Referencia del encargo', 'Referência do serviço', 'Riferimento del servizio', 'Référence de la prestation'],
  messages: ['Nachricht zu diesem Auftrag', 'Message about this job', 'Mensaje sobre este encargo', 'Mensagem sobre este serviço', 'Messaggio su questo servizio', 'Message concernant cette prestation'],
  call: ['Antonio anrufen', 'Call Antonio', 'Llamar a Antonio', 'Ligar ao Antonio', 'Chiamare Antonio', 'Appeler Antonio'],
  existing: ['Öffnen Sie die bestehende Unterhaltung zu diesem Auftrag.', 'Open the existing conversation linked to this job.', 'Abra la conversación existente vinculada a este encargo.', 'Abra a conversa existente associada a este serviço.', 'Apra la conversazione esistente collegata a questo servizio.', 'Ouvrez la conversation existante liée à cette prestation.'],
  external: ['WhatsApp öffnet sich in einem neuen Tab. Ihre Angaben bleiben auf dieser Seite erhalten.', 'WhatsApp opens in a new tab. Your details stay on this page.', 'WhatsApp se abre en otra pestaña. Sus datos se conservan en esta página.', 'O WhatsApp abre noutro separador. Os seus dados permanecem nesta página.', 'WhatsApp si apre in una nuova scheda. I suoi dati restano su questa pagina.', 'WhatsApp s’ouvre dans un nouvel onglet. Vos informations restent sur cette page.'],
  withReference: ['Guten Tag Antonio, ich habe eine Frage zum Auftrag {reference}.', 'Hello Antonio, I have a question about job {reference}.', 'Hola Antonio, tengo una pregunta sobre el encargo {reference}.', 'Olá Antonio, tenho uma pergunta sobre o serviço {reference}.', 'Buongiorno Antonio, ho una domanda sul servizio {reference}.', 'Bonjour Antonio, j’ai une question concernant la prestation {reference}.'],
  withoutReference: ['Guten Tag Antonio, ich habe eine Frage zu meiner Anfrage.', 'Hello Antonio, I have a question about my enquiry.', 'Hola Antonio, tengo una pregunta sobre mi solicitud.', 'Olá Antonio, tenho uma pergunta sobre o meu pedido.', 'Buongiorno Antonio, ho una domanda sulla mia richiesta.', 'Bonjour Antonio, j’ai une question concernant ma demande.'],
} as const;

export function journeyContactLanguage(value: unknown): JourneyContactLanguage {
  const code = typeof value === 'string' ? value.toLowerCase().split(/[-_]/)[0] : '';
  return languages.includes(code as JourneyContactLanguage) ? code as JourneyContactLanguage : 'de';
}
export function journeyContactText(language: unknown, key: keyof typeof rows): string {
  return rows[key][languages.indexOf(journeyContactLanguage(language))];
}
export function bookingContactReference(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const reference = value.trim();
  return /^[A-Za-z0-9][A-Za-z0-9-]{2,79}$/.test(reference) ? reference : null;
}
export function bookingContactLinks(language: unknown, reference?: unknown) {
  const safeReference = bookingContactReference(reference);
  const text = safeReference ? journeyContactText(language, 'withReference').replace('{reference}', safeReference)
    : journeyContactText(language, 'withoutReference');
  return {reference: safeReference, telHref: 'tel:+41774505705', whatsappHref: 'https://wa.me/41774505705?text=' + encodeURIComponent(text)};
}
