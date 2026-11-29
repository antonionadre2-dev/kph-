/** Loopback-only review server. Never imported by server.ts or a Vercel entry. */
import express from 'express';
import { createHmac, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { parse } from 'dotenv';
import { createInvoiceRouter } from '../../integrations/invoices-test/server/app';
import { InvoiceService } from '../../integrations/invoices-test/server/service';
import { MemoryInvoiceRepository } from '../../integrations/invoices-test/server/repository';
import { InvoiceError } from '../../integrations/invoices-test/server/model';
import { readBillingEnvironment, captureBillingSnapshot, derivePaymentReference } from '../../integrations/invoices-test/server/qr';
import { renderInvoicePdf, renderPaymentReceiptPdf } from '../../integrations/invoices-test/server/pdf';
import { TestInvoiceDocuments, type ArchivedInvoiceDocument } from '../../integrations/invoices-test/server/documents';
import type { Actor, BookingSnapshot, Invoice } from '../../integrations/invoices-test/shared/invoice';
import { prepareInvoiceTestIssueIntent } from '../../server/invoice-test-bridge';
import { createConfirmedTestBookingFixture } from './booking-fixture';

export const REVIEW_ORIGIN = 'http://127.0.0.1:4319';
export const REVIEW_SESSIONS = {
  customer: { token: 'TEST-review-customer', actor: { uid: 'TEST-customer-a', role: 'customer' } as Actor },
  other: { token: 'TEST-review-other', actor: { uid: 'TEST-customer-b', role: 'customer' } as Actor },
  owner: { token: 'TEST-review-owner', actor: { uid: 'TEST-local-owner', role: 'owner' } as Actor },
};
export async function createInvoiceReviewApplication() {
  if (process.env.VERCEL || process.env.NODE_ENV === 'production') throw new Error('LOCAL_TEST_REVIEW_ONLY');
  const billing = readBillingEnvironment(parse(await readFile(new URL('../../integrations/invoices-test/.env.test.example', import.meta.url))));
  const repository = new MemoryInvoiceRepository({ testOnly: true });
  const signingKey = randomBytes(32).toString('hex');
  let gateway = 1000;
  const service = new InvoiceService(repository, {
    mode: 'TEST', now: () => new Date('2026-11-29T10:00:00Z'), webhookSigningKey: signingKey,
    payrexxInstance: 'kraken-test', payrexxInstanceUuid: 'test1234', returnOrigin: REVIEW_ORIGIN,
    billingSnapshot: captureBillingSnapshot(billing), referenceForNumber: number => derivePaymentReference(number, billing.bank.iban),
    // Pure local mock: never contacts this illustrative provider URL.
    checkout: { create: async () => ({ id: ++gateway, link: `https://kraken-test.payrexx.com/?payment=TEST-${gateway}` }) },
  });
  const archived = new Map<string, ArchivedInvoiceDocument>();
  const copyDocument = (value: ArchivedInvoiceDocument) => ({ ...value, bytes: Buffer.from(value.bytes) });
  const documents = new TestInvoiceDocuments({
    get: async key => archived.has(key) ? copyDocument(archived.get(key)!) : undefined,
    putIfAbsent: async value => { if (!archived.has(value.key)) archived.set(value.key, copyDocument(value)); return copyDocument(archived.get(value.key)!); },
  }, { mode: 'TEST', invoice: (invoice, config, locale) => renderInvoicePdf(invoice, config, { locale, mode: 'preview' }),
    receipt: (invoice, config, locale) => renderPaymentReceiptPdf(invoice, config, { locale }) });
  const snapshots = new Map<string, BookingSnapshot>();
  const owner = REVIEW_SESSIONS.owner.actor;
  async function issue(options: { overdue?: boolean; other?: boolean; locale?: 'de' | 'es' } = {}) {
    const made = await createConfirmedTestBookingFixture({ locale: options.locale || 'es',
      ...(options.overdue ? { now: Date.parse('2026-11-19T10:00:00Z'), requestedDate: '2026-11-30' } : {}) });
    // A fictional ownership link within this local-only fixture, never a Firebase write.
    made.record.ownerUid = (options.other ? REVIEW_SESSIONS.other : REVIEW_SESSIONS.customer).actor.uid;
    const intent = prepareInvoiceTestIssueIntent(made.record);
    snapshots.set(intent.snapshot.id, intent.snapshot);
    const invoice = await service.issueForConfirmedBooking(owner, intent.snapshot);
    await documents.getOrCreate(await service.getDocumentSource(owner, invoice.id), 'invoice');
    return invoice;
  }
  await issue();
  const manual = await issue({ locale: 'de' });
  await service.recordManualPayment(owner, manual.id, { idempotencyKey: 'TEST-seed-transfer-001', amountCents: manual.totalCents,
    date: '2026-11-29', method: 'bank_transfer', note: 'Internal TEST note: not delivered to the client.' });
  let transaction = 120000;
  async function signedRefund(invoice: Invoice, partial: boolean) {
    await service.checkout(REVIEW_SESSIONS.customer.actor, invoice.id);
    const source = await service.get(owner, invoice.id), originalId = ++transaction;
    const event = (status: string, id: number, refundedAmount = 0) => ({ transaction: {
      id, uuid: 'TEST-local-' + id, amount: status === 'confirmed' ? source.totalCents : refundedAmount,
      status, time: '2026-11-29T09:00:00Z', mode: 'TEST', referenceId: source.number,
      instance: { name: 'kraken-test', uuid: 'test1234' }, payment: { brand: 'twint' },
      ...(status !== 'confirmed' ? { originalTransactionId: originalId } : {}),
      invoice: { referenceId: source.number, paymentRequestId: source.gatewayId, currency: 'CHF', test: 1, originalAmount: source.totalCents, refundedAmount },
    } });
    const apply = async (value: unknown) => { const raw = Buffer.from(JSON.stringify(value)); return service.processPayrexxWebhook(raw, createHmac('sha256', signingKey).update(raw).digest('hex')); };
    await apply(event('confirmed', originalId));
    await apply(event(partial ? 'partially-refunded' : 'refunded', ++transaction, partial ? 10000 : source.totalCents));
  }
  await signedRefund(await issue(), true);
  await signedRefund(await issue(), false);
  const replaced = await issue();
  const revised = { ...snapshots.get(replaced.bookingId)!, revision: snapshots.get(replaced.bookingId)!.revision + 1, serviceDate: '2026-12-11T09:00:00.000Z' };
  snapshots.set(revised.id, revised);
  const replacement = await service.issueForConfirmedBooking(owner, revised);
  await documents.getOrCreate(await service.getDocumentSource(owner, replacement.id), 'invoice');
  await issue({ overdue: true });
  await issue({ other: true });

  const app = express();
  app.disable('x-powered-by');
  app.use((request, response, next) => {
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(request.hostname)) { response.status(403).json({ error: 'LOCAL_TEST_REVIEW_ONLY' }); return; }
    response.set('X-Robots-Tag', 'noindex, nofollow'); next();
  });
  app.get('/review/config', (_request, response) => response.set('Cache-Control', 'no-store').json({ test: true, bankConfigured: false, externalPayments: false, emailSending: false }));
  app.get('/review/session', (request, response) => {
    const selected = Object.values(REVIEW_SESSIONS).find(session => request.header('Authorization') === 'Bearer ' + session.token);
    if (!selected) { response.status(401).json({ error: 'UNAUTHENTICATED' }); return; }
    response.set('Cache-Control', 'private, no-store').json({ actor: selected.actor, test: true });
  });
  app.use('/api/kraken-invoices-test', createInvoiceRouter({
    service,
    verifyActor: async request => {
      const selected = Object.values(REVIEW_SESSIONS).find(session => request.header('Authorization') === 'Bearer ' + session.token);
      if (!selected) throw new InvoiceError('UNAUTHENTICATED', 401); return selected.actor;
    },
    authorizeMutation: async request => { if (request.header('Origin') !== REVIEW_ORIGIN) throw new InvoiceError('CSRF_REQUIRED', 403); },
    loadConfirmedBooking: async id => { const snapshot = snapshots.get(id); if (!snapshot) throw new InvoiceError('BOOKING_NOT_FOUND', 404); return structuredClone(snapshot); },
    renderInvoicePdf: invoice => documents.getOrCreate(invoice, 'invoice'),
    renderReceiptPdf: invoice => documents.getOrCreate(invoice, 'receipt'),
    invoiceAccessUrl: async invoice => `${REVIEW_ORIGIN}/reference/invoices-test-review/index.html#${encodeURIComponent(invoice.id)}`,
  }));
  // No live Kraken API, credentials or network mail/payment adapter is mounted.
  app.use('/api', (_request, response) => response.status(404).json({ error: 'LOCAL_TEST_API_ONLY' }));
  return { app, service, repository, snapshots, documents };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { createServer } = await import('vite');
  const { app } = await createInvoiceReviewApplication();
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
  app.get(/^\/(?:en\/|es\/|pt\/|it\/|fr\/)?reference\/invoices-test-review\/index\.html$/, async (request, response) => {
    const html = await readFile(new URL('./index.html', import.meta.url), 'utf8');
    response.type('html').set('Cache-Control', 'no-store').send(await vite.transformIndexHtml(request.originalUrl, html));
  });
  app.get('/reference/invoices-live-review/:file',async(request,response,next)=>{
    if(!['open-es.html','open-fr.html','paid-es.html','cash-fr.html'].includes(request.params.file))return next();
    const html=await readFile(new URL('../invoices-live-review/'+request.params.file,import.meta.url),'utf8');
    response.type('html').set('Cache-Control','no-store').send(html);
  });
  app.use(vite.middlewares);
  const listener = app.listen(4319, '127.0.0.1', () => console.log(REVIEW_ORIGIN + '/reference/invoices-test-review/index.html'));
  const close = () => { listener.close(); void vite.close(); };
  process.once('SIGINT', close); process.once('SIGTERM', close);
}
