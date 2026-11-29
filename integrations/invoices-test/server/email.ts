import { INVOICE_STATUS, PAYMENT_METHOD, VAT_NOTICE, type Invoice, type Locale } from '../shared/invoice.js';
import type { OutboxRecord } from './model.js';

export interface InvoiceEmail { locale: Locale; subject: string; text: string; html: string; statusLabel: string; }
const COPY: Record<Locale, { invoice: string; receipt: string; reminder: string; hello: string;
  confirmed: string; reminderBody: string; receiptBody: string; amount: string; due: string;
  issued: string; status: string; service: string; date: string; view: string; paid: string; test: string; }> = {
  de: {invoice:'Ihre Rechnung',receipt:'Ihr Zahlungsbeleg',reminder:'Zahlungserinnerung',hello:'Guten Tag',
    confirmed:'Ihr Auftrag wurde von Kraken bestätigt. Ihre Rechnung steht für Sie bereit.',
    reminderBody:'Für Ihre Rechnung ist noch eine Zahlung offen. Falls Sie bereits überwiesen haben, warten Sie bitte die Verbuchung ab.',
    receiptBody:'Wir haben Ihre Zahlung bestätigt. Vielen Dank.',amount:'Betrag',due:'Zahlbar bis',issued:'Rechnungsdatum',status:'Status',service:'Leistung',date:'Leistungsdatum',view:'Rechnung ansehen',paid:'Bezahlt am',test:'TEST — keine Zahlungsaufforderung'},
  es: {invoice:'Su factura',receipt:'Su justificante de pago',reminder:'Recordatorio de pago',hello:'Buenos días',
    confirmed:'Kraken ha confirmado su encargo. Ya puede consultar su factura.',
    reminderBody:'Su factura tiene un pago pendiente. Si ya ha realizado una transferencia, espere a que confirmemos su recepción.',
    receiptBody:'Hemos confirmado su pago. Muchas gracias.',amount:'Importe',due:'Pagar antes del',issued:'Fecha de emisión',status:'Estado',service:'Servicio',date:'Fecha del servicio',view:'Ver factura',paid:'Pagada el',test:'TEST — no es una solicitud de pago'},
  en: {invoice:'Your invoice',receipt:'Your payment receipt',reminder:'Payment reminder',hello:'Hello',
    confirmed:'Kraken has confirmed your booking. Your invoice is ready to view.',
    reminderBody:'Your invoice has an outstanding payment. If you have already made a bank transfer, please allow time for us to confirm receipt.',
    receiptBody:'We have confirmed your payment. Thank you.',amount:'Amount',due:'Payable by',issued:'Issue date',status:'Status',service:'Service',date:'Service date',view:'View invoice',paid:'Paid on',test:'TEST — not a payment request'},
  fr: {invoice:'Votre facture',receipt:'Votre reçu de paiement',reminder:'Rappel de paiement',hello:'Bonjour',
    confirmed:'Kraken a confirmé votre prestation. Votre facture est disponible.',
    reminderBody:'Un paiement reste ouvert pour votre facture. Si vous avez déjà effectué un virement, veuillez attendre la confirmation de sa réception.',
    receiptBody:'Nous avons confirmé votre paiement. Merci.',amount:'Montant',due:'Payable au',issued:'Date d’émission',status:'Statut',service:'Prestation',date:'Date de la prestation',view:'Voir la facture',paid:'Payée le',test:'TEST — aucune demande de paiement'},
  it: {invoice:'La Sua fattura',receipt:'La Sua ricevuta di pagamento',reminder:'Promemoria di pagamento',hello:'Buongiorno',
    confirmed:'Kraken ha confermato il Suo incarico. La fattura è disponibile.',
    reminderBody:'La Sua fattura presenta un pagamento in sospeso. Se ha già effettuato un bonifico, attenda la conferma della ricezione.',
    receiptBody:'Abbiamo confermato il Suo pagamento. Grazie.',amount:'Importo',due:'Pagabile entro il',issued:'Data di emissione',status:'Stato',service:'Servizio',date:'Data del servizio',view:'Visualizzare la fattura',paid:'Pagata il',test:'TEST — non è una richiesta di pagamento'},
  pt: {invoice:'A sua fatura',receipt:'O seu comprovativo de pagamento',reminder:'Lembrete de pagamento',hello:'Bom dia',
    confirmed:'A Kraken confirmou o seu serviço. A sua fatura está disponível.',
    reminderBody:'A sua fatura tem um pagamento pendente. Se já efetuou uma transferência, aguarde a confirmação da receção.',
    receiptBody:'Confirmámos o seu pagamento. Obrigado.',amount:'Montante',due:'Pagar até',issued:'Data de emissão',status:'Estado',service:'Serviço',date:'Data do serviço',view:'Ver fatura',paid:'Paga em',test:'TEST — não é um pedido de pagamento'},
};
const escape = (value: string) => value.replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]!));
export function buildInvoiceEmail(invoice: Invoice, kind: OutboxRecord['kind'], accessUrl: string): InvoiceEmail {
  const url = new URL(accessUrl);
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Invoice email requires an HTTPS access URL from the existing access service');
  const locale = invoice.locale;
  const copy = COPY[locale];
  const title = kind === 'payment_receipt' ? copy.receipt : kind === 'payment_reminder' ? copy.reminder : copy.invoice;
  const body = kind === 'payment_receipt' ? copy.receiptBody : kind === 'payment_reminder' ? copy.reminderBody : copy.confirmed;
  const number = new Intl.NumberFormat(`${locale}-CH`, { style: 'currency', currency:'CHF' }).format(invoice.totalCents / 100);
  const date = (value: string) => new Intl.DateTimeFormat(`${locale}-CH`, { timeZone:'Europe/Zurich', dateStyle:'medium' }).format(new Date(value));
  const rows = [
    [copy.amount, number], [copy.due, date(invoice.dueAt)], [copy.status, INVOICE_STATUS[invoice.status][locale]],
    [copy.service, invoice.serviceName[locale]], [copy.date, date(invoice.serviceDate)],
    ...(invoice.payment ? [[copy.paid, `${date(invoice.payment.paidAt)} · ${PAYMENT_METHOD[invoice.payment.method][locale]}`]] : []),
  ];
  const subject = `${invoice.test ? '[TEST] ' : ''}${title} ${invoice.number}`;
  const text = `${invoice.test ? copy.test + '\n\n' : ''}${copy.hello} ${invoice.customer.name},\n\n${body}\n\n${title} ${invoice.number}\n${rows.map(([label,value])=>`${label}: ${value}`).join('\n')}\n${VAT_NOTICE[locale]}\n\n${copy.view}: ${url.href}\n\nKrakenPFM`;
  const html = `<div lang="${locale}" style="font:16px/1.6 Arial,sans-serif;color:#05294b;max-width:600px;margin:auto;padding:24px"><div style="font-weight:700;font-size:22px">KrakenPFM</div>${invoice.test ? `<p style="background:#fff1cf;padding:12px;border-radius:10px">${escape(copy.test)}</p>` : ''}<p>${escape(copy.hello)} ${escape(invoice.customer.name)},</p><p>${escape(body)}</p><h1 style="font-size:26px">${escape(title)} ${escape(invoice.number)}</h1><table style="width:100%;border-collapse:collapse">${rows.map(([label,value])=>`<tr><th style="text-align:left;padding:10px 0;border-bottom:1px solid #e2e8ee">${escape(label)}</th><td style="text-align:right;padding:10px 0;border-bottom:1px solid #e2e8ee">${escape(value)}</td></tr>`).join('')}</table><p>${escape(VAT_NOTICE[locale])}</p><p><a href="${escape(url.href)}" style="display:inline-block;background:#05294b;color:#fff;text-decoration:none;padding:14px 20px;border-radius:12px">${escape(copy.view)}</a></p></div>`;
  return { locale, subject, text, html, statusLabel: INVOICE_STATUS[invoice.status][locale] };
}
