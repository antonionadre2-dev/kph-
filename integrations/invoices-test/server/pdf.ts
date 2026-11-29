import PDFDocument from 'pdfkit';
import { fileURLToPath } from 'node:url';
import { SwissQRBill } from 'swissqrbill/pdf';
import type { Invoice, Locale, Address } from '../shared/invoice.js';
import { INVOICE_STATUS, PAYMENT_METHOD, VAT_NOTICE } from '../shared/invoice.js';
import { createInvoiceQr, resolveBillingEnvironment, type BillingEnvironment, type QrMode } from './qr.js';
import type { InvoiceDocumentSource } from './model.js';

type Copy = {
  invoice: string; receipt: string; issued: string; due: string; booking: string;
  billTo: string; service: string; serviceDate: string; description: string; quantity: string;
  amount: string; total: string; status: string; paidAt: string; method: string; paidAmount: string;
  refunded: string; test: string; testDescription: string; noPayment: string; qrLanguage: string;
  paymentDelay: string; receiptDescription: string; remaining: string; continued: string;
};
const COPY: Record<Locale, Copy> = {
  de: {
    invoice:'Rechnung', receipt:'Zahlungsbeleg', issued:'Ausgestellt am', due:'Zahlbar bis', booking:'Auftragsreferenz',
    billTo:'Rechnung an', service:'Leistungsort', serviceDate:'Leistungsdatum', description:'Leistung', quantity:'Menge',
    amount:'Betrag', total:'Gesamtbetrag', status:'Status', paidAt:'Bezahlt am', method:'Zahlungsart', paidAmount:'Bezahlter Betrag',
    refunded:'Zurückerstattet', test:'TEST - KEINE ZAHLUNG',
    testDescription:'Vorschau mit fiktiven Auftragsdaten. Der Rechnungsbetrag dient nur zur Darstellung. Keine echte Rechnung.',
    noPayment:'Der QR-Zahlteil ist eine Mitteilung über CHF 0.00. NICHT ZUR ZAHLUNG VERWENDEN.',
    qrLanguage:'', paymentDelay:'Die Zahlung wird nach Eingang auf unserem Konto bestätigt. Das kann 1-2 Werktage dauern.',
    receiptDescription:'Dieser Beleg bestätigt den zur Rechnung erfassten Zahlungseingang.', remaining:'Verbleibend nach Rückerstattung', continued:'Fortsetzung',
  },
  es: {
    invoice:'Factura', receipt:'Justificante de pago', issued:'Fecha de emisión', due:'Pagar hasta el', booking:'Referencia del encargo',
    billTo:'Facturado a', service:'Dirección del servicio', serviceDate:'Fecha del servicio', description:'Concepto', quantity:'Cantidad',
    amount:'Importe', total:'Importe total', status:'Estado', paidAt:'Pagada el', method:'Forma de pago', paidAmount:'Importe pagado',
    refunded:'Reembolsado', test:'TEST - NO REALICE NINGÚN PAGO',
    testDescription:'Datos ficticios TEST. El importe es ilustrativo. Este documento no es una factura real.',
    noPayment:'El talón QR es un aviso de CHF 0.00. No lo utilice para pagar ni haga una transferencia.',
    qrLanguage:'El talón suizo se presenta en alemán; el estándar no incluye español.',
    paymentDelay:'Su pago se confirmará cuando lo recibamos en nuestra cuenta. Esto puede tardar 1-2 días laborables.',
    receiptDescription:'Este justificante acredita el pago registrado para esta factura.', remaining:'Importe restante tras el reembolso', continued:'Continuación',
  },
  en: {
    invoice:'Invoice', receipt:'Payment receipt', issued:'Issued on', due:'Payable by', booking:'Order reference',
    billTo:'Billed to', service:'Service address', serviceDate:'Service date', description:'Description', quantity:'Quantity',
    amount:'Amount', total:'Total amount', status:'Status', paidAt:'Paid on', method:'Payment method', paidAmount:'Amount paid',
    refunded:'Refunded', test:'TEST - DO NOT PAY',
    testDescription:'Preview with fictional order details. The invoice amount is shown for illustration only. This is not a real invoice.',
    noPayment:'The QR payment slip is a CHF 0.00 notification. DO NOT USE FOR PAYMENT.',
    qrLanguage:'', paymentDelay:'Payment is confirmed once it reaches our bank account. This can take 1-2 working days.',
    receiptDescription:'This receipt confirms the payment recorded against this invoice.', remaining:'Remaining after refund', continued:'Continued',
  },
  fr: {
    invoice:'Facture', receipt:'Justificatif de paiement', issued:'Date d’émission', due:'À payer avant le', booking:'Référence de la commande',
    billTo:'Facturé à', service:'Adresse de la prestation', serviceDate:'Date de la prestation', description:'Description', quantity:'Quantité',
    amount:'Montant', total:'Montant total', status:'Statut', paidAt:'Payée le', method:'Moyen de paiement', paidAmount:'Montant payé',
    refunded:'Remboursé', test:'TEST - AUCUN PAIEMENT',
    testDescription:'Aperçu avec des données fictives. Le montant de la facture est indiqué à titre d’exemple. Ce document n’est pas une facture réelle.',
    noPayment:'La section de paiement QR est un avis de CHF 0.00. NE PAS UTILISER POUR LE PAIEMENT.',
    qrLanguage:'', paymentDelay:'Le paiement sera confirmé après réception sur notre compte. Cela peut prendre 1-2 jours ouvrables.',
    receiptDescription:'Ce justificatif confirme le paiement enregistré pour cette facture.', remaining:'Montant restant après remboursement', continued:'Suite',
  },
  it: {
    invoice:'Fattura', receipt:'Ricevuta di pagamento', issued:'Data di emissione', due:'Da pagare entro il', booking:'Riferimento dell’ordine',
    billTo:'Fatturato a', service:'Indirizzo del servizio', serviceDate:'Data del servizio', description:'Descrizione', quantity:'Quantità',
    amount:'Importo', total:'Importo totale', status:'Stato', paidAt:'Pagata il', method:'Metodo di pagamento', paidAmount:'Importo pagato',
    refunded:'Rimborsato', test:'TEST - NON EFFETTUARE PAGAMENTI',
    testDescription:'Anteprima con dati fittizi. L’importo della fattura è mostrato solo come esempio. Questa non è una fattura reale.',
    noPayment:'La sezione QR è un avviso di CHF 0.00. NON UTILIZZARE PER IL PAGAMENTO.',
    qrLanguage:'', paymentDelay:'Il pagamento sarà confermato dopo la ricezione sul nostro conto. Possono essere necessari 1-2 giorni lavorativi.',
    receiptDescription:'Questa ricevuta conferma il pagamento registrato per la fattura.', remaining:'Importo rimanente dopo il rimborso', continued:'Segue',
  },
  pt: {
    invoice:'Fatura', receipt:'Comprovativo de pagamento', issued:'Data de emissão', due:'Pagar até', booking:'Referência do serviço',
    billTo:'Faturado a', service:'Morada do serviço', serviceDate:'Data do serviço', description:'Descrição', quantity:'Quantidade',
    amount:'Montante', total:'Montante total', status:'Estado', paidAt:'Paga em', method:'Meio de pagamento', paidAmount:'Montante pago',
    refunded:'Reembolsado', test:'TEST - NÃO EFETUE QUALQUER PAGAMENTO',
    testDescription:'Dados fictícios TEST. O montante é ilustrativo. Este documento não é uma fatura real.',
    noPayment:'O talão QR é um aviso de CHF 0.00. Não o utilize para pagar nem efetue uma transferência.',
    qrLanguage:'O talão suíço é apresentado em alemão; o padrão não inclui português.',
    paymentDelay:'O pagamento será confirmado após a receção na nossa conta. Pode demorar 1-2 dias úteis.',
    receiptDescription:'Este comprovativo confirma o pagamento registado para esta fatura.', remaining:'Montante restante após o reembolso', continued:'Continuação',
  },
};

const COLORS = { navy:'#092F4F', muted:'#526B7D', line:'#D9E5EA', light:'#F3F8F9', mint:'#DDF5ED', darkMint:'#1D6658', amber:'#FFF1D5' };
const PAGE = { width:595.27559, height:841.88976, margin:42, contentBottom:526 };
const LOCALE_TAG: Record<Locale, string> = { de:'de-CH', es:'es-ES', en:'en-GB', fr:'fr-CH', it:'it-CH', pt:'pt-PT' };
function money(cents: number) { return `CHF ${(cents / 100).toFixed(2)}`; }
function date(value: string, locale: Locale) {
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.valueOf())) throw new Error('Invalid server invoice date');
  return new Intl.DateTimeFormat(LOCALE_TAG[locale], { day:'2-digit', month:'2-digit', year:'numeric', timeZone:'Europe/Zurich' }).format(parsed);
}
function addressLines(a: Address) { return [a.name, `${a.street} ${a.houseNumber}`.trim(), `${a.postalCode} ${a.city}`, a.country]; }

function validateInvoice(invoice: Invoice): void {
  if (!Number.isSafeInteger(invoice.totalCents) || invoice.totalCents <= 0 || invoice.currency !== 'CHF') throw new Error('Invalid invoice total');
  if (!invoice.lines.length || invoice.lines.some(line => !Number.isSafeInteger(line.totalCents) || !Number.isSafeInteger(line.unitCents) || !Number.isFinite(line.quantity) || line.quantity <= 0)) throw new Error('Invalid invoice lines');
  if (invoice.lines.reduce((sum, line) => sum + line.totalCents, 0) !== invoice.totalCents) throw new Error('Invoice line sum mismatch');
  if (!Number.isSafeInteger(invoice.refundedCents) || invoice.refundedCents < 0 || invoice.refundedCents > (invoice.payment?.amountCents ?? 0)) throw new Error('Invalid refunded amount');
}

function documentBuffer(draw: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size:'A4', margin:PAGE.margin, bufferPages:true, autoFirstPage:true, compress:true });
    doc.registerFont('Liberation Sans', fileURLToPath(new URL('../public/fonts/LiberationSans-Regular.ttf', import.meta.url)));
    doc.registerFont('Liberation Sans-Bold', fileURLToPath(new URL('../public/fonts/LiberationSans-Bold.ttf', import.meta.url)));
    doc.font('Liberation Sans');
    const parts: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => parts.push(chunk));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(parts)));
    try { draw(doc); doc.end(); } catch (error) {
      // PDFKit's runtime stream supports destroy; its public type omits it.
      const destroy = (doc as PDFKit.PDFDocument & { destroy?: () => void }).destroy;
      destroy?.call(doc);
      reject(error);
    }
  });
}

function header(doc: PDFKit.PDFDocument, invoice: Invoice, config: BillingEnvironment, c: Copy, title: string, continued = false) {
  doc.fillColor(COLORS.navy).font('Liberation Sans-Bold').fontSize(24).text('KRAKEN', PAGE.margin, 36, { width:225, lineBreak:false });
  doc.fillColor(COLORS.muted).font('Liberation Sans').fontSize(8).text('PROPERTIES & FACILITIES MANAGEMENT', PAGE.margin, 65, { width:300, lineBreak:false });
  if (invoice.test) {
    doc.roundedRect(354, 36, 199, 30, 7).fill(COLORS.amber);
    doc.fillColor(COLORS.navy).font('Liberation Sans-Bold').fontSize(8).text(c.test, 361, 46, { width:185, align:'center', lineBreak:false });
  }
  doc.fillColor(COLORS.navy).font('Liberation Sans-Bold').fontSize(26).text(title, PAGE.margin, 92, { width:370 });
  doc.font('Liberation Sans').fontSize(11).fillColor(COLORS.muted).text(`${invoice.number}${continued ? ` / ${c.continued}` : ''}`, PAGE.margin, 126, { width:500 });
  doc.moveTo(PAGE.margin, 150).lineTo(PAGE.width - PAGE.margin, 150).strokeColor(COLORS.line).stroke();
  if (!continued) {
    doc.fontSize(8).fillColor(COLORS.muted).text([...addressLines(config.biller), ...(config.biller.email ? [config.biller.email] : [])].join(' · '), PAGE.margin, 160, { width:511 });
  }
}

function cell(doc: PDFKit.PDFDocument, label: string, value: string, x: number, y: number, width: number) {
  doc.font('Liberation Sans').fontSize(8).fillColor(COLORS.muted).text(label, x, y, { width });
  doc.font('Liberation Sans-Bold').fontSize(10).fillColor(COLORS.navy).text(value, x, y + 14, { width });
}

function wrap(doc: PDFKit.PDFDocument, value: string, width: number): string[] {
  const result: string[] = [];
  for (const paragraph of value.replace(/\r/g, '').split('\n')) {
    let line = '';
    for (let word of paragraph.split(/\s+/u)) {
      while (doc.widthOfString(word) > width) {
        let split = word.length;
        while (split > 1 && doc.widthOfString(word.slice(0, split)) > width) split--;
        if (line) { result.push(line); line = ''; }
        result.push(word.slice(0, split)); word = word.slice(split);
      }
      const candidate = line ? `${line} ${word}` : word;
      if (doc.widthOfString(candidate) > width && line) { result.push(line); line = word; }
      else line = candidate;
    }
    result.push(line);
  }
  return result.length ? result : [''];
}

export interface InvoicePdfOptions { locale?: Locale; mode?: QrMode }

export async function renderInvoicePdf(invoice: InvoiceDocumentSource, config: BillingEnvironment, options: InvoicePdfOptions = {}): Promise<Buffer> {
  config = resolveBillingEnvironment(invoice, config);
  validateInvoice(invoice);
  const locale = options.locale ?? invoice.locale;
  const c = COPY[locale];
  const qr = createInvoiceQr(invoice, config, { locale, mode:options.mode ?? 'preview' });
  return documentBuffer(doc => {
    doc.info.Title = `${c.invoice} ${invoice.number}${invoice.test ? ' TEST' : ''}`;
    doc.info.Author = config.biller.name;
    doc.info.Subject = invoice.test ? c.test : c.invoice;
    header(doc, invoice, config, c, c.invoice);
    const statusText = INVOICE_STATUS[invoice.status][locale];
    cell(doc, c.issued, date(invoice.issuedAt, locale), 42, 184, 126);
    cell(doc, c.due, date(invoice.dueAt, locale), 178, 184, 126);
    cell(doc, c.booking, invoice.bookingId, 314, 184, 145);
    cell(doc, c.status, statusText, 467, 184, 86);

    doc.fillColor(COLORS.muted).font('Liberation Sans').fontSize(8).text(c.billTo, 42, 226, { width:240 });
    doc.text(c.service, 314, 226, { width:239 });
    doc.fillColor(COLORS.navy).fontSize(10);
    const customerText = addressLines(invoice.customer).join('\n');
    const serviceText = [...addressLines(invoice.serviceAddress), `${c.serviceDate}: ${date(invoice.serviceDate, locale)}`].join('\n');
    const addressHeight = Math.max(doc.heightOfString(customerText, { width:240, lineGap:3 }), doc.heightOfString(serviceText, { width:239, lineGap:3 }));
    doc.text(customerText, 42, 242, { width:240, lineGap:3 });
    doc.text(serviceText, 314, 242, { width:239, lineGap:3 });
    let y = 242 + addressHeight + 20;
    const columns = () => {
      doc.roundedRect(42, y, 511, 25, 4).fill(COLORS.light);
      doc.fillColor(COLORS.muted).font('Liberation Sans-Bold').fontSize(8);
      doc.text(`${c.description} - ${invoice.serviceName[locale]}`, 52, y + 9, { width:320, lineBreak:false });
      doc.text(c.quantity, 373, y + 9, { width:60, align:'right', lineBreak:false });
      doc.text(c.amount, 443, y + 9, { width:100, align:'right', lineBreak:false });
      y += 34;
    };
    const newPage = (withColumns: boolean) => {
      doc.addPage(); header(doc, invoice, config, c, c.invoice, true); y = 175;
      if (withColumns) columns();
    };
    if (y > 430) newPage(false);
    columns();
    for (const line of invoice.lines) {
      doc.font('Liberation Sans').fontSize(9);
      const lines = wrap(doc, line.description[locale], 302);
      while (lines.length) {
        let capacity = Math.floor((PAGE.contentBottom - y - 16) / 13);
        if (capacity < 1) { newPage(true); capacity = Math.floor((PAGE.contentBottom - y - 16) / 13); }
        const chunk = lines.splice(0, capacity);
        const height = Math.max(28, chunk.length * 13 + 12);
        doc.fillColor(COLORS.navy).font('Liberation Sans').fontSize(9);
        // Draw the measured lines explicitly: PDFKit must not wrap them a second time.
        chunk.forEach((text, index) => doc.text(text, 52, y + 4 + index * 13, { width:302, lineBreak:false }));
        if (!lines.length) {
          doc.text(String(line.quantity), 373, y + 4, { width:60, align:'right', lineBreak:false });
          doc.text(money(line.totalCents), 443, y + 4, { width:100, align:'right', lineBreak:false });
        }
        y += height;
        doc.moveTo(42, y).lineTo(553, y).strokeColor(COLORS.line).stroke();
        y += 5;
        if (lines.length) newPage(true);
      }
    }
    const detailRows = invoice.payment ? 1 + (invoice.refundedCents > 0 ? 1 : 0) : 0;
    const noticeText = invoice.test ? `${c.testDescription}\n${c.noPayment}${c.qrLanguage ? `\n${c.qrLanguage}` : ''}` : c.paymentDelay;
    doc.font('Liberation Sans').fontSize(8);
    const noticeHeight = doc.heightOfString(noticeText, { width:491, lineGap:3 });
    const summaryHeight = 65 + detailRows * 14 + noticeHeight + 20;
    if (y + summaryHeight > PAGE.contentBottom) newPage(false);
    y += 8;
    doc.fillColor(COLORS.navy).font('Liberation Sans-Bold').fontSize(13).text(c.total, 52, y, { width:310 });
    doc.fontSize(20).text(money(invoice.totalCents), 380, y - 3, { width:163, align:'right' });
    y += 32;
    doc.fillColor(COLORS.muted).font('Liberation Sans').fontSize(8).text(VAT_NOTICE[locale], 52, y, { width:491 });
    y += 20;
    if (invoice.payment) {
      doc.fontSize(9).text(`${c.paidAt}: ${date(invoice.payment.paidAt, locale)} · ${c.method}: ${PAYMENT_METHOD[invoice.payment.method][locale]}`, 52, y, { width:491 }); y += 14;
      if (invoice.refundedCents > 0) { doc.text(`${c.refunded}: ${money(invoice.refundedCents)}`, 52, y, { width:491 }); y += 14; }
    }
    doc.roundedRect(42, y + 4, 511, noticeHeight + 20, 6).fill(invoice.test ? COLORS.amber : COLORS.light);
    doc.fillColor(COLORS.navy).font('Liberation Sans').fontSize(8).text(noticeText, 52, y + 14, { width:491, lineGap:3 });
    // Reserve the final 105 mm, with mandatory cut lines. No brand styling enters the standardised slip.
    new SwissQRBill(qr.data, { language:qr.language, fontName:'Liberation Sans', outlines:true }).attachTo(doc);
    const range = doc.bufferedPageRange();
    for (let page = 0; page < range.count; page++) {
      doc.switchToPage(page);
      doc.fillColor(COLORS.muted).font('Liberation Sans').fontSize(8).text(`${page + 1} / ${range.count}`, 477, 127, { width:76, align:'right', lineBreak:false });
    }
  });
}

/** No payment QR and no payment action are embedded in a receipt. Internal owner notes are excluded. */
export async function renderPaymentReceiptPdf(invoice: InvoiceDocumentSource, config: BillingEnvironment, options: { locale?: Locale } = {}): Promise<Buffer> {
  config = resolveBillingEnvironment(invoice, config);
  validateInvoice(invoice);
  if (!invoice.payment || !['paid', 'partially_refunded', 'refunded'].includes(invoice.status)) throw new Error('No verified recorded payment for this invoice');
  if (!['payrexx_signed', 'owner_manual'].includes(invoice.payment.source)) throw new Error('Unverified payment source');
  if (!Number.isSafeInteger(invoice.payment.amountCents) || invoice.payment.amountCents !== invoice.totalCents) throw new Error('Receipt amount mismatch');
  const locale = options.locale ?? invoice.locale;
  const c = COPY[locale];
  return documentBuffer(doc => {
    doc.info.Title = `${c.receipt} ${invoice.number}${invoice.test ? ' TEST' : ''}`;
    doc.info.Author = config.biller.name;
    header(doc, invoice, config, c, c.receipt);
    doc.roundedRect(42, 200, 511, 112, 10).fill(COLORS.mint);
    doc.fillColor(COLORS.darkMint).font('Liberation Sans-Bold').fontSize(11).text(INVOICE_STATUS[invoice.status][locale], 62, 220, { width:471 });
    doc.fillColor(COLORS.navy).fontSize(32).text(money(invoice.payment!.amountCents), 62, 246, { width:471 });
    cell(doc, c.paidAt, date(invoice.payment!.paidAt, locale), 42, 339, 230);
    cell(doc, c.method, PAYMENT_METHOD[invoice.payment!.method][locale], 314, 339, 239);
    cell(doc, c.booking, invoice.bookingId, 42, 390, 230);
    cell(doc, c.invoice, invoice.number, 314, 390, 239);
    doc.fillColor(COLORS.muted).font('Liberation Sans').fontSize(8).text(c.billTo, 42, 442, { width:511 });
    doc.fillColor(COLORS.navy).fontSize(10).text(addressLines(invoice.customer).join('\n'), 42, 457, { width:511, lineGap:3 });
    let y = 548;
    if (invoice.refundedCents > 0) {
      cell(doc, c.refunded, money(invoice.refundedCents), 42, y, 230);
      cell(doc, c.remaining, money(invoice.payment!.amountCents - invoice.refundedCents), 314, y, 239);
      y += 60;
    }
    const text = invoice.test ? `${c.test}\n${c.testDescription}\n${c.receiptDescription}` : c.receiptDescription;
    doc.font('Liberation Sans').fontSize(9);
    const textHeight = doc.heightOfString(text, { width:471, lineGap:4 });
    doc.roundedRect(42, y, 511, textHeight + 35, 8).fill(invoice.test ? COLORS.amber : COLORS.light);
    doc.fillColor(COLORS.navy).text(text, 62, y + 17, { width:471, lineGap:4 });
    doc.fillColor(COLORS.muted).fontSize(8).text(VAT_NOTICE[locale], 42, 775, { width:511 });
  });
}
