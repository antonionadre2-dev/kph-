import { createHash } from 'node:crypto';
import { businessHoursLongLabel } from '../src/config/business-hours.mjs';
import { normalizeEmailLanguage } from '../integrations/email-collection/language.mjs';
import { INVOICE_PAYMENT_OTP_TTL_MS } from './invoice-payment-access.ts';

export type InvoicePaymentCodeLanguage = 'de' | 'en' | 'es' | 'pt' | 'it' | 'fr';
export interface InvoicePaymentCodeMessage {
  email: string; code: string; challengeId: string; expiresAt: number; invoiceId: string; mode: 'live' | 'test';
}
export interface InvoicePaymentCodeEnvelope {
  from: string; to: string; replyTo: string; subject: string; html: string; text: string; idempotencyKey: string; headers: Record<string, string>;
}
export class InvoicePaymentCodeEmailError extends Error {
  constructor(public code: string, public definitelyNotSent = true) { super(code); }
}
const copy = {
  de: ['Ihr Code für die Kraken-Rechnung', 'Ihre Rechnung sicher öffnen.', 'Geben Sie diesen Code auf der geöffneten Kraken-Seite ein, um Ihre Rechnung anzusehen und die Zahlung zu verwalten.', 'Gültig bis', 'Uhr (Zürich), höchstens 10 Minuten.', 'Geben Sie den Code nicht weiter. Kraken fragt Sie niemals telefonisch oder im Chat nach diesem Code.', 'Falls Sie dies nicht angefordert haben, ignorieren Sie diese E-Mail.', 'Persönlich für Sie da'],
  en: ['Your code for the Kraken invoice', 'Open your invoice securely.', 'Enter this code on the Kraken page you have open to view your invoice and manage payment.', 'Valid until', '(Zurich time), for no more than 10 minutes.', 'Do not share this code. Kraken will never ask for it by phone or chat.', 'If you did not request this, ignore this email.', 'Here to help you'],
  es: ['Su código para la factura de Kraken', 'Abra su factura con seguridad.', 'Introduzca este código en la página de Kraken que tiene abierta para consultar su factura y gestionar el pago.', 'Válido hasta las', '(hora de Zúrich), durante un máximo de 10 minutos.', 'No comparta este código. Kraken nunca se lo pedirá por teléfono ni por el chat.', 'Si no lo ha solicitado, ignore este correo.', 'Estamos a su disposición'],
  pt: ['O seu código para a fatura Kraken', 'Abra a sua fatura em segurança.', 'Introduza este código na página Kraken que tem aberta para consultar a sua fatura e gerir o pagamento.', 'Válido até às', '(hora de Zurique), durante um máximo de 10 minutos.', 'Não partilhe este código. A Kraken nunca o pedirá por telefone ou pelo chat.', 'Se não pediu este código, ignore este e-mail.', 'Estamos à sua disposição'],
  it: ['Il suo codice per la fattura Kraken', 'Apra la sua fattura in sicurezza.', 'Inserisca questo codice nella pagina Kraken aperta per consultare la fattura e gestire il pagamento.', 'Valido fino alle', '(ora di Zurigo), per un massimo di 10 minuti.', 'Non condivida questo codice. Kraken non glielo chiederà mai per telefono o in chat.', 'Se non ha richiesto questo codice, ignori questa e-mail.', 'Siamo a sua disposizione'],
  fr: ['Votre code pour la facture Kraken', 'Ouvrez votre facture en toute sécurité.', 'Saisissez ce code sur la page Kraken ouverte pour consulter votre facture et gérer le paiement.', 'Valable jusqu’à', '(heure de Zurich), pendant 10 minutes au maximum.', 'Ne partagez pas ce code. Kraken ne vous le demandera jamais par téléphone ou dans le chat.', 'Si vous n’avez pas demandé ce code, ignorez cet e-mail.', 'À votre disposition'],
} as const;
const escape = (value: string) => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!));
const validEmail = (value: unknown): value is string => typeof value === 'string' && value.length <= 254 && /^[^\s@<>(),;]+@[^\s@<>(),;]+\.[^\s@<>(),;]+$/.test(value);
const fail = (code: string): never => { throw new InvoicePaymentCodeEmailError(code); };

/** Security mail is sent once, only after the access service persisted its pending
 * challenge. The existing transport owns suppression and Resend delivery. A provider
 * timeout is not queued/retried here, nor is provider acceptance called delivery. */
export function createInvoicePaymentCodeSender({ mode, sender, origin, sendEmail, resolveLanguage, allowedTestRecipients = [], clock = Date.now }: {
  mode: 'live' | 'test'; sender: string; origin: string;
  sendEmail(message: InvoicePaymentCodeEnvelope): Promise<{ id: string }>;
  /** Must resolve the current persisted invoice and verify its recipient, mode,
   * agreement and unpaid eligibility before returning its communication locale. */
  resolveLanguage(input: Pick<InvoicePaymentCodeMessage, 'invoiceId' | 'email' | 'mode'>): Promise<unknown>;
  allowedTestRecipients?: readonly string[];
  clock?: () => number;
}) {
  let base: URL;
  try { base = new URL(origin); } catch { return fail('INVOICE_PAYMENT_CODE_NOT_CONFIGURED'); }
  const secureOrigin = base.protocol === 'https:' || mode === 'test' && base.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname);
  if (!['live', 'test'].includes(mode) || !secureOrigin || base.username || base.password || base.pathname !== '/' || base.search || base.hash
    || typeof sendEmail !== 'function' || typeof resolveLanguage !== 'function'
    || typeof sender !== 'string' || !/^(?:[^<>\r\n]{1,80}<(?:kai|noreply)@krakenpfm\.ch>|(?:kai|noreply)@krakenpfm\.ch)$/i.test(sender)) return fail('INVOICE_PAYMENT_CODE_NOT_CONFIGURED');
  const testRecipients = new Set(allowedTestRecipients.filter(validEmail).map(value => value.trim().toLowerCase()));
  if (mode === 'test' && (!testRecipients.size || !allowedTestRecipients.every(validEmail))) return fail('INVOICE_PAYMENT_CODE_TEST_RECIPIENTS_REQUIRED');
  return async (message: InvoicePaymentCodeMessage): Promise<void> => {
    const now = clock();
    if (!message || message.mode !== mode || !validEmail(message.email) || !/^\d{6}$/.test(message.code) || !/^[a-f0-9]{48}$/.test(message.challengeId)
      || !(mode === 'test' ? /^TEST-R-\d{4}-\d{4,12}$/ : /^R-\d{4}-\d{4,12}$/).test(message.invoiceId)
      || !Number.isSafeInteger(now) || !Number.isSafeInteger(message.expiresAt) || message.expiresAt <= now || message.expiresAt - now > INVOICE_PAYMENT_OTP_TTL_MS) return fail('INVALID_INVOICE_PAYMENT_CODE');
    const email = message.email.toLowerCase();
    if (mode === 'test' && !testRecipients.has(email)) return fail('INVOICE_PAYMENT_CODE_TEST_RECIPIENT_NOT_ALLOWED');
    let language: InvoicePaymentCodeLanguage;
    try { language = normalizeEmailLanguage(await resolveLanguage({ invoiceId: message.invoiceId, email, mode })) as InvoicePaymentCodeLanguage; }
    catch { return fail('INVOICE_PAYMENT_CODE_LANGUAGE_REQUIRED'); }
    if (!Object.hasOwn(copy, language)) return fail('INVOICE_PAYMENT_CODE_LANGUAGE_REQUIRED');
    if (clock() >= message.expiresAt) return fail('INVOICE_PAYMENT_CODE_EXPIRED');
    const t = copy[language], hours = businessHoursLongLabel(language);
    const time = new Intl.DateTimeFormat(language === 'de' ? 'de-CH' : language, { timeZone: 'Europe/Zurich', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(message.expiresAt));
    const expires = `${t[3]} ${time} ${t[4]}`;
    const idempotencyKey = `kraken-invoice-code:${mode}:${createHash('sha256').update(message.challengeId).digest('hex')}`;
    const text = ['Kraken PFM · Properties & Facilities Management', t[1], t[2], message.code, expires, t[5], t[6], t[7],
      '+41 77 450 57 05 · kai@krakenpfm.ch', hours, 'Seewadelstrasse 3 · 8203 Schaffhausen'].join('\n\n');
    const envelope: InvoicePaymentCodeEnvelope = { from: sender, to: email, replyTo: 'kai@krakenpfm.ch', subject: `Kraken · ${t[0]}`, idempotencyKey,
      headers: { 'Content-Language': language, 'X-Entity-Ref-ID': idempotencyKey }, text,
      html: `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;background:#f2f7fa;color:#062d52;font:16px Arial,sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 16px"><table role="presentation" width="100%" style="max-width:600px;background:#fff;border:1px solid #dce8ef;border-radius:20px"><tr><td style="padding:30px"><img src="https://krakenpfm.ch/kraken-emails/assets/kraken-logo.png" alt="Kraken" width="140" style="display:block;width:140px;max-width:100%;height:auto;border:0"><p style="font-size:12px;color:#577083">Properties &amp; Facilities Management</p><h1 style="font-size:28px;line-height:1.2;margin-top:32px">${escape(t[1])}</h1><p style="line-height:1.7">${escape(t[2])}</p><p style="padding:20px;background:#e9faf3;border-radius:12px;text-align:center;font:700 32px/1.4 Arial,sans-serif;letter-spacing:8px;color:#062d52">${message.code}</p><p style="font-weight:bold">${escape(expires)}</p><p style="font-size:14px;line-height:1.6;color:#577083">${escape(t[5])}</p><p style="font-size:14px;line-height:1.6;color:#577083">${escape(t[6])}</p><hr style="border:0;border-top:1px solid #e1ebf0;margin:28px 0"><p style="font-weight:bold">${escape(t[7])}</p><p style="font-size:13px;line-height:1.7">Kraken PFM<br>Seewadelstrasse 3 · 8203 Schaffhausen<br><a href="mailto:kai@krakenpfm.ch" style="color:#245b7b">kai@krakenpfm.ch</a> · <a href="tel:+41774505705" style="color:#245b7b">+41 77 450 57 05</a><br>${escape(hours)}</p></td></tr></table></td></tr></table></body></html>` };
    const accepted = await sendEmail(envelope);
    if (!accepted || typeof accepted.id !== 'string' || !accepted.id.trim()) throw new InvoicePaymentCodeEmailError('INVOICE_PAYMENT_CODE_DELIVERY_UNKNOWN', false);
  };
}
