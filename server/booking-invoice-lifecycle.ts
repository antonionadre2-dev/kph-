import type { BookingInvoiceDocument, BookingInvoiceAttachmentDescriptor } from './booking-invoice-documents.ts';
import type { BookingInvoiceDocumentSource } from './booking-invoices.ts';
import type { BookingInvoice } from '../src/invoicing/types.ts';
import type { Locale } from '../integrations/invoices-test/shared/invoice';
import {BOOKING_TERMS_VERSION} from '../src/booking/terms.ts';
import {languageForBackgroundEmail,normalizeEmailLanguage} from '../integrations/email-collection/language.mjs';
import {matchesInvoicePaymentInstructions} from './invoice-payment-instructions.ts';

interface Dependencies {
  invoices: {
    captureConfirmedBooking(id: string, revision: number): Promise<BookingInvoice>;
    getInternalDocumentSource(id: string): Promise<BookingInvoiceDocumentSource>;
    lookupInternalForBooking(id: string): Promise<BookingInvoiceDocumentSource | null>;
    getInternalPaymentAccessSource?(id:string):Promise<{source:BookingInvoiceDocumentSource;record:any}>;
  };
  store: {
    listPending(limit?: number): Promise<Array<{ bookingId: string; revision: number }>>;
    markProcessed(id: string, revision: number): Promise<boolean>;
    markDocumentReady(invoiceId:string,test:boolean,documentId:string,sourceHash:string):Promise<boolean>;
  };
  documents: {
    getOrCreate(source: BookingInvoiceDocumentSource, kind: 'invoice' | 'receipt', locale?: Locale): Promise<BookingInvoiceDocument>;
    getForCommunication?(source: BookingInvoiceDocumentSource, kind: 'invoice' | 'receipt', locale: Locale): Promise<BookingInvoiceDocument>;
    hydrate(descriptor: BookingInvoiceAttachmentDescriptor, expectedInvoiceId?: string, expectedLocale?: Locale): Promise<{ filename: string; content: Buffer }>;
  };
}
const descriptor = (document: BookingInvoiceDocument, locale: Locale): BookingInvoiceAttachmentDescriptor => {
  if(document.locale!==locale)return failed('INVOICE_EMAIL_LANGUAGE_MISMATCH');
  return {documentId: document.documentId, sha256: document.sha256, filename: document.filename, test: document.test, locale};
};
function failed(code: string): never { throw Object.assign(new Error(code), { code, definitelyNotSent: true }); }
/** Enrich one existing unprepared request or reminder from its current private invoice.
 * The stored notification event and any already prepared provider envelope keep their original bytes. */
export async function withIssuedInvoiceInstructions(record: any, job: any,
  lookup?: (id: string) => Promise<BookingInvoiceDocumentSource>) {
  const { notification } = job;
  const proof = record?.invoicePaymentInstructions, data = notification?.renderData;
  if (!lookup || !proof || job.prepared || typeof proof.invoiceId !== 'string'
    || !['payment_ready', 'payment_reminder'].includes(job.kind) || job.bookingId !== record.bookingId
    || notification?.templateId !== 'payment_requested' || notification.entityId !== record.bookingId
    || notification.recipientEmail !== record.customer?.email || data?.extraPayment === true
    || data?.paymentModel !== 'full_prepayment' || data?.pricing?.paidRappen !== 0) return notification;
  try {
    const { invoice, agreementHash, documentVersion } = await lookup(proof.invoiceId);
    if (invoice.paymentInstructionsIssued === true && invoice.bookingId === record.bookingId && invoice.bookingRevision === record.revision
      && invoice.totalCents === data.pricing.totalRappen && invoice.dueAt === data.paymentDueAt
      && ['test', 'live'].includes(record.mode) && invoice.test === (record.mode === 'test')
      && matchesInvoicePaymentInstructions(proof, {
        invoiceId: invoice.id, agreementHash, documentVersion, mode: record.mode, totalCents: invoice.totalCents,
      })) return { ...notification, renderData: { ...data, paymentInstructionsIssued: true } };
  } catch { /* Optional context does not block the original payment request. */ }
  return notification;
}

function emailLanguage(record: any, job: any, renderedLanguage?: unknown): Locale {
  let selected:string,rendered:string|undefined;
  try {
    // A queued notification owns its language. The legacy renderer instead
    // reads record.language; neither path uses an administrator/browser locale.
    selected = job.notification ? languageForBackgroundEmail(job.notification.languageSnapshot) : normalizeEmailLanguage(record.language);
    if(renderedLanguage!==undefined)rendered=normalizeEmailLanguage(renderedLanguage);
  } catch { return failed('INVOICE_EMAIL_LANGUAGE_REQUIRED'); }
  if(rendered!==undefined&&rendered!==selected)return failed('INVOICE_EMAIL_LANGUAGE_MISMATCH');
  return selected as Locale;
}

/** Server-only orchestration. Confirmation commits first; the persisted pending
 * marker survives failures. No provider call or browser price can issue a bill. */
export function createBookingInvoiceLifecycle({ invoices, store, documents }: Dependencies) {
  const capture = async (id: string, revision: number) => {
    const invoice = await invoices.captureConfirmedBooking(id, revision);
    const original=await documents.getOrCreate(await invoices.getInternalDocumentSource(invoice.id), 'invoice');
    if(!await store.markDocumentReady(invoice.id,invoice.test,original.documentId,original.sourceHash))return failed('INVOICE_ARCHIVE_BINDING_REQUIRED');
    if(!await store.markProcessed(id, revision))return failed('INVOICE_PENDING_REVISION_CHANGED');
    return (await invoices.getInternalDocumentSource(invoice.id)).invoice;
  };
  return {
    /** Internal exact-agreement lookups; callers must separately authorize viewers. */
    checkoutSource: (bookingId:string)=>invoices.lookupInternalForBooking(bookingId),
    checkoutSourceForInvoice: async(invoiceId:string)=>invoices.getInternalPaymentAccessSource?(await invoices.getInternalPaymentAccessSource(invoiceId)).source:invoices.getInternalDocumentSource(invoiceId),
    invoiceSource: (invoiceId:string)=>invoices.getInternalDocumentSource(invoiceId),
    capture,
    async runPending(limit = 6) {
      let processed = 0, deferred = 0;
      for (const pending of await store.listPending(Math.max(1, Math.min(6, limit)))) {
        try { await capture(pending.bookingId, pending.revision); processed++; }
        catch { deferred++; }
      }
      return { processed, deferred };
    },
    /** Freeze only private archive descriptors in the existing mail outbox.
     * Large PDF bytes are hydrated only immediately before provider dispatch. */
    async describe(record: any, job: any, recipient: string, renderedLanguage?: unknown): Promise<BookingInvoiceAttachmentDescriptor[]> {
      if (!['payment_ready', 'receipt'].includes(job.kind)) return [];
      if (!record || recipient !== record.customer?.email || job.bookingId !== record.bookingId) return failed('INVOICE_EMAIL_RECIPIENT_MISMATCH');
      // Do not auto-issue historical/legacy agreements or turn an extra-payment
      // receipt into an invoice for a different amount. Their existing emails
      // remain independent of this optional document integration.
      if(record.termsVersion!==BOOKING_TERMS_VERSION||record.payment?.model!=='full_prepayment')return [];
      let source:BookingInvoiceDocumentSource|null;
      try {
        source=await invoices.lookupInternalForBooking(record.bookingId);
        if(!source&&record.invoiceDocumentPending===true){await capture(record.bookingId,record.revision);source=await invoices.lookupInternalForBooking(record.bookingId);}
      }catch{console.warn('[booking:invoice]',{phase:'attachment_pending'});return [];}
      if(!source)return [];
      if(source.invoice.test!==(record.mode==='test'))return failed('INVOICE_EMAIL_AGREEMENT_MISMATCH');
      if(source.invoice.totalCents!==record.payment?.totalDueCents||source.invoice.paymentReviewCode||source.invoice.status==='void')return [];
      const notifiedTotal = job.notification?.renderData?.pricing?.totalRappen;
      if (notifiedTotal !== undefined && notifiedTotal !== source.invoice.totalCents) return [];
      const manual=source.invoice.payment;
      const manualEvidence=manual?.source==='owner_manual'&&['bank_transfer','qr_bill','cash','twint_direct'].includes(manual.method)&&manual.amountCents===source.invoice.totalCents;
      if(job.kind==='receipt'&&(!source.invoice.receiptReady||!source.invoice.paymentProof&&!manualEvidence))return [];
      const locale=emailLanguage(record,job,renderedLanguage);
      try {
        const documentSource=source;
        const localized=(kind:'invoice'|'receipt')=>documents.getForCommunication?documents.getForCommunication(documentSource,kind,locale):documents.getOrCreate(documentSource,kind,locale);
        const result = [descriptor(await localized('invoice'),locale)];
        if (job.kind === 'receipt') result.push(descriptor(await localized('receipt'),locale));
        return result;
      } catch(error:any) {
        // A name unsupported by the PDF font must never suppress the existing
        // HTML confirmation or receipt. The document remains pending review;
        // binding, authorization, archive and payment errors still fail closed.
        if(error?.code==='INVOICE_DOCUMENT_UNSUPPORTED_TEXT'){
          console.warn('[booking:invoice]',{phase:'font_review_required'});
          return [];
        }
        if(!error?.code||typeof error.code==='number'||/^(?:firestore\/|INVOICE_DOCUMENT_TOO_LARGE)/.test(error.code)){
          console.warn('[booking:invoice]',{phase:'attachment_pending'});return [];
        }
        throw error;
      }
    },
    async hydrate(record: any, recipient: string, values: unknown, renderedLanguage?: unknown) {
      if (!Array.isArray(values) || values.length > 2 || !record || recipient !== record.customer?.email) return failed('INVOICE_ATTACHMENT_BINDING_INVALID');
      const result: Array<{ filename: string; content: Buffer }> = [];
      if(!values.length)return result;
      const source=await invoices.lookupInternalForBooking(record.bookingId);
      if(!source||source.invoice.test!==(record.mode==='test'))return failed('INVOICE_ATTACHMENT_BINDING_INVALID');
      for (const value of values) {
        if (!value || value.test !== (record.mode === 'test')) return failed('INVOICE_ATTACHMENT_BINDING_INVALID');
        // New descriptors bind the archived locale to the frozen message. Old
        // prepared messages have no locale marker and keep their exact bytes.
        if(renderedLanguage!==undefined&&value.locale===undefined)return failed('INVOICE_EMAIL_LANGUAGE_MISMATCH');
        if(value.locale!==undefined){
          let locale:Locale;
          try{locale=normalizeEmailLanguage(value.locale) as Locale;if(renderedLanguage!==undefined&&normalizeEmailLanguage(renderedLanguage)!==locale)return failed('INVOICE_EMAIL_LANGUAGE_MISMATCH');}
          catch{return failed('INVOICE_EMAIL_LANGUAGE_MISMATCH');}
          result.push(await documents.hydrate(value,source.invoice.id,locale));
        }else result.push(await documents.hydrate(value,source.invoice.id));
      }
      return result;
    },
  };
}
