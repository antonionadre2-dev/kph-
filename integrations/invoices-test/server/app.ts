import express, { type Request, type Response, type NextFunction } from 'express';
import type { Actor, BookingSnapshot, Invoice, InvoiceStatus } from '../shared/invoice.js';
import { INVOICE_STATUS } from '../shared/invoice.js';
import { InvoiceError, type InvoiceDocumentSource } from './model.js';
import { InvoiceService } from './service.js';

export interface InvoiceApplicationDependencies {
  service: InvoiceService;
  verifyActor: (request: Request) => Promise<Actor>;
  /** Reuse host CSRF/session policy. Bearer-only APIs may verify Authorization here.
   * Required, including for TEST adapters; there is no permissive default. */
  authorizeMutation: (request: Request, actor: Actor) => Promise<void>;
  loadConfirmedBooking: (id: string) => Promise<BookingSnapshot>;
  renderInvoicePdf: (invoice: InvoiceDocumentSource) => Promise<Buffer>;
  renderReceiptPdf: (invoice: InvoiceDocumentSource) => Promise<Buffer>;
  invoiceAccessUrl: (invoice: Invoice) => Promise<string>;
  paymentDetails?: (invoice: InvoiceDocumentSource) => Promise<unknown>;
}
/** Mount under a dedicated TEST API prefix, before any parent JSON parser.
 * Unrelated paths leave this router before parsing, authentication or a 404. */
export function createInvoiceRouter(dependencies: InvoiceApplicationDependencies) {
  const app = express.Router();
  app.use((request, _response, next) => {
    const ownPath = /^\/invoices(?:\/|$)/.test(request.path) ||
      /^\/admin\/invoices(?:\/|$)/.test(request.path) ||
      /^\/admin\/bookings\/[^/]+\/confirm-invoice\/?$/.test(request.path) ||
      /^\/admin\/alerts\/?$/.test(request.path) ||
      /^\/payrexx\/webhook\/?$/.test(request.path);
    if (!ownPath) { next('router'); return; }
    next();
  });
  app.use((_request, response, next) => {
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });
  // This route MUST precede express.json(), including parsers in the parent app.
  app.post('/payrexx/webhook', express.raw({ type:'application/json', limit:'128kb' }), async (request, response) => {
    if (!Buffer.isBuffer(request.body)) throw new InvoiceError('JSON_RAW_BODY_REQUIRED', 415);
    const result = await dependencies.service.processPayrexxWebhook(request.body, request.header('X-Webhook-Signature'));
    // Signature errors are 401. Authentic but mismatched events are durably flagged and
    // acknowledged so provider retries don't create an alert storm.
    response.status(200).json(result);
  });
  app.use(express.json({ limit:'32kb' }));
  app.use(async (request, response, next) => {
    const actor = await dependencies.verifyActor(request);
    if (!actor?.uid) throw new InvoiceError('UNAUTHENTICATED', 401);
    response.locals.actor = actor;
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) await dependencies.authorizeMutation(request, actor);
    next();
  });
  const actor = (response: Response) => response.locals.actor as Actor;
  const id = (request: Request) => String(request.params.id);
  app.get('/invoices', async (request, response) => {
    const value = typeof request.query.status === 'string' ? request.query.status : undefined;
    if (value && !Object.hasOwn(INVOICE_STATUS, value)) throw new InvoiceError('INVALID_STATUS_FILTER');
    response.json({ invoices: await dependencies.service.list(actor(response), value as InvoiceStatus | undefined) });
  });
  app.get('/invoices/:id', async (request, response) => response.json(await dependencies.service.get(actor(response), id(request))));
  app.get('/invoices/:id/pdf', async (request, response) => {
    const invoice = await dependencies.service.getDocumentSource(actor(response), id(request));
    const pdf = await dependencies.renderInvoicePdf(invoice);
    response.type('application/pdf').setHeader('Content-Disposition', `attachment; filename="${invoice.number}.pdf"`);
    response.send(pdf);
  });
  app.get('/invoices/:id/receipt', async (request, response) => {
    const invoice = await dependencies.service.getDocumentSource(actor(response), id(request));
    if (!invoice.payment) throw new InvoiceError('PAYMENT_RECEIPT_NOT_AVAILABLE', 409);
    const pdf = await dependencies.renderReceiptPdf(invoice);
    response.type('application/pdf').setHeader('Content-Disposition', `attachment; filename="${invoice.number}-receipt.pdf"`);
    response.send(pdf);
  });
  app.get('/invoices/:id/payment-details', async (request, response) => {
    const invoice = await dependencies.service.getDocumentSource(actor(response), id(request));
    if (invoice.paymentReviewCode) throw new InvoiceError('PAYMENT_RECONCILIATION_REQUIRED', 409);
    if (!['open', 'overdue'].includes(invoice.status) || invoice.payment) throw new InvoiceError('INVOICE_NOT_PAYABLE', 409);
    if (!dependencies.paymentDetails) throw new InvoiceError('BANK_CONFIGURATION_REQUIRED', 503);
    response.json(await dependencies.paymentDetails(invoice));
  });
  app.post('/invoices/:id/checkout', async (request, response) => response.json(
    await dependencies.service.checkout(actor(response), id(request), { renew: request.body?.renew === true })));
  app.post('/admin/bookings/:id/confirm-invoice', async (request, response) => {
    if (actor(response).role !== 'owner') throw new InvoiceError('FORBIDDEN', 403);
    const snapshot = await dependencies.loadConfirmedBooking(id(request));
    if (snapshot.id !== id(request)) throw new InvoiceError('BOOKING_REFERENCE_MISMATCH', 409);
    // Request body amounts, dates and statuses are deliberately unused.
    response.status(201).json(await dependencies.service.issueForConfirmedBooking(actor(response), snapshot));
  });
  app.post('/admin/invoices/:id/manual-payment', async (request, response) => {
    response.json(await dependencies.service.recordManualPayment(actor(response), id(request), {
      idempotencyKey: request.header('Idempotency-Key') || '', date: request.body?.date,
      amountCents: request.body?.amountCents, method: request.body?.method, note: request.body?.note,
    }));
  });
  app.get('/admin/invoices/:id/audit', async (request, response) => response.json(await dependencies.service.auditTrail(actor(response), id(request))));
  app.get('/admin/alerts', async (_request, response) => response.json(await dependencies.service.alerts(actor(response))));
  app.get('/admin/invoices/:id/reminder-preview', async (request, response) => {
    if (actor(response).role !== 'owner') throw new InvoiceError('FORBIDDEN', 403);
    const invoice = await dependencies.service.get(actor(response), id(request));
    response.json(await dependencies.service.reminderPreview(actor(response), id(request), await dependencies.invoiceAccessUrl(invoice)));
  });
  app.post('/admin/invoices/:id/reminders', async (request, response) => response.status(202).json(
    await dependencies.service.queueReminder(actor(response), id(request), request.header('Idempotency-Key') || '')));
  app.use((_request, response) => { response.status(404).json({ error: 'NOT_FOUND' }); });
  app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
    if (error instanceof InvoiceError) response.status(error.httpStatus).json({ error:error.code });
    else if ((error as { type?: string })?.type === 'entity.parse.failed') response.status(400).json({ error:'INVALID_JSON' });
    else if ((error as { type?: string })?.type === 'entity.too.large') response.status(413).json({ error:'REQUEST_TOO_LARGE' });
    else response.status(500).json({ error:'INTERNAL_ERROR' }); // No raw provider errors/secrets in responses.
  });
  return app;
}

/** Standalone TEST app retained for the package's local HTTP tests. */
export function createInvoiceApp(dependencies: InvoiceApplicationDependencies) {
  const app = express();
  app.disable('x-powered-by');
  app.use('/api', createInvoiceRouter(dependencies));
  return app;
}
