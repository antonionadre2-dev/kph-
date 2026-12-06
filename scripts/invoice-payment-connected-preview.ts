/** Dedicated local integration fixture. Never import from the production server.
 * All persistence, provider results and email deliveries below are synthetic. */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import react from '@vitejs/plugin-react';
import { jsPDF } from 'jspdf';
import { createInvoicePaymentAccess, type InvoicePaymentChallenge } from '../server/invoice-payment-access.ts';
import { createInvoicePaymentCodeSender, type InvoicePaymentCodeEnvelope } from '../server/invoice-payment-code-email.ts';
import { createInvoicePaymentHandler, createInvoicePaymentService } from '../server/invoice-payment.ts';
import type { BookingInvoice } from '../src/invoicing/types.ts';
import type { Locale } from '../integrations/invoices-test/shared/invoice';

const port = Number(process.env.KRAKEN_INVOICE_CONNECTED_PREVIEW_PORT || 4331);
if (!Number.isSafeInteger(port) || port < 1024 || port > 65535) throw Error('INVALID_LOCAL_FIXTURE_PORT');
const origin = `http://127.0.0.1:${port}`, root = fileURLToPath(new URL('../', import.meta.url));
const languages: Locale[] = ['de', 'en', 'es', 'pt', 'it', 'fr'];
const invoiceId = 'TEST-R-2026-0003', email = 'synthetic-guest@example.test', capture = randomBytes(24).toString('hex');
const names = { de: 'Umzugsreinigung', en: 'End-of-tenancy cleaning', es: 'Limpieza de fin de alquiler', pt: 'Limpeza de fim de arrendamento', it: 'Pulizia di fine locazione', fr: 'Nettoyage de fin de bail' };
const address = { name: 'Cliente ficticio TEST', street: 'Teststrasse', houseNumber: '1', postalCode: '8004', city: 'Zürich', country: 'CH' };
const clone = <T>(value: T): T => structuredClone(value);
let locale: Locale = 'es', lastEmail: InvoicePaymentCodeEnvelope | null = null, provider: 'waiting' | 'confirmed' | 'declined' | 'cancelled' = 'waiting', checkoutCount = 0, reconcileCount = 0;
let invoice: BookingInvoice, record: any, source: any, entryPath = '';
const rates = new Map<string, { count: number; expiresAt: number }>(), challenges = new Map<string, InvoicePaymentChallenge>();
let serial = Promise.resolve();
const consumeRate = async (key: string, now: number, windowMs: number, limit: number) => {
  const previous = rates.get(key), active = previous && previous.expiresAt > now;
  const next = { count: active ? previous.count + 1 : 1, expiresAt: active ? previous.expiresAt : now + windowMs };
  rates.set(key, next); return next.count <= limit;
};
const accessStore = {
  consumeRate,
  async createChallenge(value: InvoicePaymentChallenge) { if (challenges.has(value.id)) throw Error('TEST_DUPLICATE_CHALLENGE'); challenges.set(value.id, clone(value)); },
  transactChallenge<T>(id: string, change: (value: InvoicePaymentChallenge | null) => { next: InvoicePaymentChallenge | null; result: T }): Promise<T> {
    const action = serial.then(() => { const changed = change(clone(challenges.get(id) || null)); if (changed.next) challenges.set(id, clone(changed.next)); else challenges.delete(id); return changed.result; });
    serial = action.then(() => undefined, () => undefined); return action;
  },
};
const sendCode = createInvoicePaymentCodeSender({ mode: 'test', sender: 'Kraken PFM <kai@krakenpfm.ch>', origin, allowedTestRecipients: [email],
  resolveLanguage: async input => {
    if (input.invoiceId !== invoiceId || input.email !== email || input.mode !== 'test' || record.tokenRevoked || invoice.status !== 'open') throw Error('TEST_STALE_DELIVERY');
    return source.communicationLocale;
  },
  sendEmail: async message => { lastEmail = clone(message); return { id: 'LOCAL-TEST-ACCEPTED-NOT-SENT' }; },
});
const access = createInvoicePaymentAccess({ secret: 'LOCAL-FIXTURE-ONLY-private-secret-not-a-production-credential', store: accessStore, sendCode });
function reset(language: Locale = 'es') {
  locale = language; lastEmail = null; provider = 'waiting'; checkoutCount = 0; reconcileCount = 0; rates.clear(); challenges.clear();
  invoice = { id: invoiceId, number: invoiceId, bookingId: 'TEST-connected-booking', customerId: 'guest:synthetic-local', locale,
    customer: clone(address), serviceAddress: clone(address), serviceName: clone(names), serviceDate: '2026-12-17T09:00:00.000Z',
    issuedAt: new Date().toISOString(), dueAt: '2026-12-15T09:00:00.000Z', currency: 'CHF', lines: [{ description: clone(names), quantity: 1, unitCents: 99000, totalCents: 99000 }],
    totalCents: 99000, status: 'open', refundedCents: 0, test: true, bookingRevision: 3, canCheckout: true, documentReady: true, receiptReady: false };
  record = { bookingId: invoice.bookingId, reference: 'K-TEST-CONNECTED', revision: 3, mode: 'test', ownerUid: null,
    customer: { ...clone(address), email }, tokenRevoked: false, payment: { status: 'awaiting_payment', totalDueCents: 99000, amountDueNowCents: 99000, amountPaidCents: 0, refundedCents: 0 } };
  source = { invoice, agreementHash: randomBytes(32).toString('hex'), documentVersion: 1, communicationLocale: locale };
  const locator = access.issueLocator({ invoiceId, agreementHash: source.agreementHash, version: 1, mode: 'test', ownerUid: null, email, status: invoice.status });
  entryPath = `/${locale}/zahlung/${locator}`; return entryPath;
}
reset();
const invoices: any = {
  async getInternalDocumentSource(id: string) { if (id !== invoiceId) throw Error('TEST_INVOICE_NOT_FOUND'); return clone(source); },
  async getInternalPaymentAccessSource(id: string) { return { source: await invoices.getInternalDocumentSource(id), record: clone(record) }; },
  async lookupInternalForBooking(id: string) { return id === record.bookingId ? clone(source) : null; },
  async lookupInternalForPaymentPage(id: string) { return id === record.bookingId ? clone(source) : null; },
  async getDocumentSource(actor: any, id: string) { if (!actor?.admin) throw Error('TEST_INVOICE_NOT_FOUND'); return invoices.getInternalDocumentSource(id); },
  async getInternalPaymentDetails() { throw Error('TEST_NO_BANK_CONFIGURATION'); },
};
const bookingService = {
  async authenticated(id: string, proof: string) { if (id !== record.bookingId || proof !== 'LOCAL-TEST-BOOKING-PROOF') throw Error('TEST_BOOKING_NOT_FOUND'); return clone(record); },
  async checkoutInvoice(id: string, context: any) {
    if (id !== record.bookingId || context.invoiceId !== invoiceId || context.agreementHash !== source.agreementHash || context.documentVersion !== 1 || !['open', 'overdue'].includes(invoice.status)) throw Error('TEST_CHECKOUT_NOT_AVAILABLE');
    if (!record.checkout) { checkoutCount++; record.checkout = { gatewayId: 77, status: 'created', reference: invoiceId }; record.payment.status = 'pending'; }
    return { link: 'https://isolated.payrexx.com/pay' };
  },
  async reconcileInvoice(id: string) {
    if (id !== invoiceId || !record.checkout?.gatewayId) throw Error('TEST_PAYMENT_NOT_STARTED');
    reconcileCount++;
    // Only the server-side synthetic provider response changes canonical state.
    // A browser success hint or the fixture provider button alone cannot do so.
    if (provider === 'confirmed') {
      record.payment.status = 'test_paid'; record.payment.transactionId = '42'; record.payment.amountPaidCents = 99000;
      Object.assign(invoice, { status: 'paid', canCheckout: false, receiptReady: true, paymentProof: { transactionId: '42', amountCents: 99000, verifiedAt: new Date().toISOString(), method: 'twint' } });
    } else if (provider === 'declined' || provider === 'cancelled') record.payment.status = provider === 'declined' ? 'failed' : 'cancelled';
  },
};
const documents = {
  async getForCommunication(_source: any, kind: 'invoice' | 'receipt', language: string) {
    const pdf = new jsPDF(); pdf.setFontSize(18); pdf.text('PRUEBA LOCAL - SIN FACTURA NI PAGO REAL', 14, 24);
    pdf.setFontSize(12); pdf.text(invoiceId, 14, 40); pdf.text(`${kind} / ${language}`, 14, 50); pdf.text('Synthetic integration fixture only.', 14, 65);
    return { filename: `${invoiceId}-${kind}-${language}.pdf`, bytes: Buffer.from(pdf.output('arraybuffer')) };
  },
};
const store = { get: async () => clone(record), consumeRate };
const service = createInvoicePaymentService({ access, invoices, documents, bookingService, store, origin, mode: 'test', paymentReady: true, allowedCheckoutOrigins: ['https://isolated.payrexx.com'] });
const runtime = { origin, store, invoicePayment: service };
const app = express(); app.use(express.json({ limit: '16kb' }));
app.get('/api/booking/config', (_req, res) => {
  res.set({ 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' });
  res.cookie('kraken_capture', capture, { httpOnly: true, sameSite: 'strict', secure: false, path: '/', maxAge: 3_600_000 });
  res.json({ available: true, paymentReady: true, invoicesReady: true, invoicePaymentPage: true, mode: 'test' });
});
app.get('/__test/state', (_req, res) => res.set('Cache-Control', 'no-store').json({ code: lastEmail?.text.match(/\n\n(\d{6})\n\n/)?.[1] || null,
  codeLocale: lastEmail?.headers['Content-Language'] || null, mailSubject: lastEmail?.subject || null, mailText: lastEmail?.text || null,
  provider, canonicalStatus: invoice.status, checkoutCount, reconcileCount, entryPath }));
app.post('/__test/provider', (req, res) => {
  if (req.get('Origin') !== origin || !['confirmed', 'declined', 'cancelled'].includes(req.body?.status)) return res.status(400).json({ code: 'INVALID_LOCAL_FIXTURE_ACTION' });
  provider = req.body.status; res.json({ provider, canonicalStatus: invoice.status });
});
app.post('/__test/reset', (req, res) => {
  if (req.get('Origin') !== origin || Object.keys(req.body || {}).some(key => key !== 'language') || !languages.includes(req.body?.language)) return res.status(400).json({ code: 'INVALID_LOCAL_FIXTURE_ACTION' });
  res.json({ path: reset(req.body.language) });
});
app.use(createInvoicePaymentHandler({ getRuntime: async () => runtime,
  getAuth: async () => { throw Error('LOCAL_FIXTURE_HAS_NO_FIREBASE_AUTH'); },
  validCapture: req => { const value = /(?:^|;\s*)kraken_capture=([a-f0-9]{48})(?:;|$)/.exec(req.get('Cookie') || '')?.[1]; return Boolean(value && timingSafeEqual(Buffer.from(value), Buffer.from(capture))); },
}));
const vite = await createViteServer({ root, configFile: false, plugins: [react()], publicDir: fileURLToPath(new URL('../public', import.meta.url)),
  server: { middlewareMode: true, hmr: false, host: '127.0.0.1' }, appType: 'custom' });
app.use(vite.middlewares);
app.use(async (req, res, next) => {
  if (req.method !== 'GET') return next();
  if (req.path === '/') return res.redirect(302, entryPath);
  if (!/^\/(?:de|en|es|pt|it|fr)\/zahlung\/[a-f0-9]{80,4096}$/.test(req.path)) return res.status(404).type('text/plain').send('Local fixture page not found.');
  const html = await vite.transformIndexHtml(req.originalUrl, '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><title>Kraken · pago conectado LOCAL TEST</title></head><body style="margin:0"><div id="root"></div><script type="module" src="/scripts/fixtures/invoice-payment-connected.tsx"></script></body></html>');
  res.set({ 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' }).type('html').send(html);
});
const server = app.listen(port, '127.0.0.1'); await once(server, 'listening');
process.stdout.write(`Local connected invoice TEST: ${origin}/\nNo Firebase, Payrexx or email requests are performed.\n`);
process.on('SIGINT', () => { void vite.close().then(() => { server.closeAllConnections(); server.close(() => process.exit(0)); }); });
