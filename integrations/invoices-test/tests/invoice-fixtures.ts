import { randomBytes } from 'node:crypto';
import type { Actor, BookingSnapshot, Invoice, Locale } from '../shared/invoice.js';
import { LOCALES } from '../shared/invoice.js';
import { MemoryInvoiceRepository } from '../server/repository.js';
import { InvoiceService } from '../server/service.js';
import type { InvoiceServiceConfig, PayrexxGatewayPort } from '../server/model.js';

export const owner: Actor = { uid:'TEST-owner', role:'owner' };
export const customer: Actor = { uid:'TEST-customer-a', role:'customer' };
export const otherCustomer: Actor = { uid:'TEST-customer-b', role:'customer' };
const translated = (value: string) => Object.fromEntries(LOCALES.map(locale => [locale, value])) as Record<Locale,string>;
export function booking(overrides: Partial<BookingSnapshot> = {}): BookingSnapshot {
  const address = { name:'TEST Musterkunde', street:'Teststrasse', houseNumber:'1', postalCode:'8203', city:'Schaffhausen', country:'CH' };
  return { id:'TEST-booking-1', customerId:customer.uid, locale:'de', customer:{...address}, serviceAddress:{...address},
    serviceName:translated('TEST Reinigung'), serviceDate:'2026-12-04T09:00:00+01:00', dueAt:'2026-12-02T09:00:00+01:00',
    lines:[{ description:translated('TEST bestätigte Leistung'), quantity:1, unitCents:45000, totalCents:45000 }],
    totalCents:45000, status:'confirmed', revision:1, ...overrides };
}
export function fixture(overrides: Partial<InvoiceServiceConfig> = {}) {
  const repository = new MemoryInvoiceRepository({ testOnly:true });
  const signingKey = randomBytes(32).toString('hex'); // ephemeral TEST secret; no production key is embedded.
  let gatewaySequence = 1000;
  const created: unknown[] = [];
  const checkout: PayrexxGatewayPort = {
    create: async payload => {
      created.push(structuredClone(payload));
      const id = ++gatewaySequence;
      return { id, link:`https://kraken-test.payrexx.com/?payment=TEST-${id}` };
    },
  };
  const config: InvoiceServiceConfig = { mode:'TEST', now:()=>new Date('2026-11-29T10:00:00Z'),
    webhookSigningKey:signingKey, payrexxInstance:'kraken-test', payrexxInstanceUuid:'test1234',
    returnOrigin:'https://kraken-test.example.invalid', checkout, ...overrides };
  return { repository, service:new InvoiceService(repository, config), signingKey, created, config };
}
export function webhook(invoice: Invoice, overrides: Record<string,unknown> = {}) {
  return { transaction: { id:123456, uuid:'test-payment-123456', amount:invoice.totalCents, status:'confirmed',
    time:'2026-11-29T09:00:00Z', mode:'TEST', referenceId:invoice.number,
    instance:{ name:'kraken-test', uuid:'test1234' }, payment:{brand:'twint'},
    invoice:{ referenceId:invoice.number, paymentRequestId:invoice.gatewayId, currency:'CHF', test:1,
      originalAmount:invoice.totalCents, refundedAmount:0 }, ...overrides } };
}
