import test from 'node:test';
import assert from 'node:assert/strict';
import { booking, customer, otherCustomer, owner, fixture } from './invoice-fixtures.js';
import { buildInvoiceEmail } from '../server/email.js';
import { INVOICE_STATUS, LOCALES } from '../shared/invoice.js';
import { InvoiceError } from '../server/model.js';
import { MemoryInvoiceRepository } from '../server/repository.js';

test('concurrent confirmation is idempotent and sequence allocation is atomic', async () => {
  const {service,repository} = fixture();
  const same = await Promise.all(Array.from({length:30},()=>service.issueForConfirmedBooking(owner,booking())));
  assert.equal(new Set(same.map(i=>i.number)).size,1);
  assert.equal(same[0].number,'R-2026-0001');
  const distinct = await Promise.all(Array.from({length:20},(_,i)=>service.issueForConfirmedBooking(owner,booking({id:`TEST-booking-${i+2}`}))));
  assert.equal(new Set(distinct.map(i=>i.number)).size,20);
  assert.equal((await repository.list('invoices')).length,21);
  assert.equal((await repository.list('outbox')).length,21);
  assert.deepEqual((await repository.get('invoiceCounters','2026')),{value:21});
});
test('server snapshot is frozen; due date and cents remain authoritative', async () => {
  const {service} = fixture();
  const input = booking(); const pending = service.issueForConfirmedBooking(owner,input);
  input.customer.name='MUTATION'; input.totalCents=1; input.lines[0].totalCents=1;
  const issued = await pending;
  assert.equal(issued.totalCents,45000); assert.notEqual(issued.customer.name,'MUTATION');
  assert.equal(issued.dueAt,'2026-12-02T09:00:00+01:00');
  issued.lines[0].totalCents=2;
  assert.equal((await service.get(customer,issued.id)).lines[0].totalCents,45000);
});
test('unconfirmed jobs and inconsistent server totals cannot create invoices', async () => {
  const {service} = fixture();
  await assert.rejects(service.issueForConfirmedBooking(owner,booking({status:'requested'})),{code:'CONFIRMED_BOOKING_REQUIRED'});
  await assert.rejects(service.issueForConfirmedBooking(owner,booking({totalCents:1})),{code:'LINE_TOTAL_MISMATCH'});
  await assert.rejects(service.issueForConfirmedBooking(customer,booking()),{code:'FORBIDDEN'});
});
test('price/date amendment voids prior invoice, preserves it and allocates a new number', async () => {
  const {service} = fixture();
  const first = await service.issueForConfirmedBooking(owner,booking());
  const revised = booking({revision:2,serviceDate:'2026-12-05T09:00:00+01:00',totalCents:46000});
  revised.lines[0].unitCents=46000; revised.lines[0].totalCents=46000;
  const second = await service.issueForConfirmedBooking(owner,revised);
  const old = await service.get(customer,first.id);
  assert.equal(old.number,'R-2026-0001'); assert.equal(old.status,'void');
  assert.equal(old.totalCents,45000); assert.equal(old.replacementInvoiceId,second.id);
  assert.equal(second.number,'R-2026-0002'); assert.equal(second.previousInvoiceId,first.id);
  assert.equal((await service.list(customer)).length,2);
  await assert.rejects(service.issueForConfirmedBooking(owner,booking()),{code:'STALE_BOOKING_REVISION'});
});
test('revision cannot be reused with changed data; nonfinancial revision keeps invoice number', async () => {
  const {service} = fixture();
  const first=await service.issueForConfirmedBooking(owner,booking());
  await assert.rejects(service.issueForConfirmedBooking(owner,booking({serviceDate:'2026-12-06'})),{code:'REVISION_REUSED_WITH_DIFFERENT_DATA'});
  const duplicate=await service.issueForConfirmedBooking(owner,booking({revision:2,status:'scheduled'}));
  assert.equal(first.number,duplicate.number);
});
test('customer and existing verified guest grants isolate invoices; owner sees all', async () => {
  const {service} = fixture();
  const mine=await service.issueForConfirmedBooking(owner,booking());
  const theirs=await service.issueForConfirmedBooking(owner,booking({id:'TEST-other',customerId:otherCustomer.uid}));
  assert.deepEqual((await service.list(customer)).map(i=>i.id),[mine.id]);
  assert.equal((await service.list(owner)).length,2);
  await assert.rejects(service.get(otherCustomer,mine.id),{code:'INVOICE_NOT_FOUND',httpStatus:404});
  const guest={uid:'TEST-verified-guest',role:'guest' as const,invoiceIds:[mine.id]};
  assert.equal((await service.get(guest,mine.id)).id,mine.id);
  await assert.rejects(service.get(guest,theirs.id),{code:'INVOICE_NOT_FOUND'});
});
test('manual payment is owner-only, exact, idempotent and audited with identity/date/note', async () => {
  const {service,repository}=fixture();
  const invoice=await service.issueForConfirmedBooking(owner,booking());
  const input={idempotencyKey:'TEST-transfer-001',date:'2026-11-29T09:00:00Z',amountCents:45000,method:'bank_transfer' as const,note:'TEST Kontoauszug 001'};
  await assert.rejects(service.recordManualPayment(customer,invoice.id,input),{code:'FORBIDDEN'});
  const paid=await service.recordManualPayment(owner,invoice.id,input);
  await Promise.all(Array.from({length:10},()=>service.recordManualPayment(owner,invoice.id,input)));
  assert.equal(paid.status,'paid'); assert.equal(paid.payment?.recordedBy,owner.uid);
  assert.equal(paid.payment?.note,input.note); assert.equal(paid.payment?.paidAt,new Date(input.date).toISOString());
  assert.equal(paid.payment?.recordedAt,'2026-11-29T10:00:00.000Z');
  assert.equal((await repository.list('paymentEvents')).length,1);
  assert.equal((await repository.list('outbox')).length,2);
  assert.equal((await service.auditTrail(owner,invoice.id)).filter(a=>a.action==='manual_payment_recorded').length,1);
  await assert.rejects(service.recordManualPayment(owner,invoice.id,{...input,note:'different'}),{code:'IDEMPOTENCY_KEY_REUSED'});
});
test('a partial/manual amount mismatch stays open and creates an owner alert', async () => {
  const {service}=fixture();
  const invoice=await service.issueForConfirmedBooking(owner,booking());
  await assert.rejects(service.recordManualPayment(owner,invoice.id,{idempotencyKey:'TEST-partial',date:'2026-11-29',amountCents:20000,method:'qr_bill',note:'TEST partial'}),{code:'MANUAL_AMOUNT_MISMATCH'});
  assert.equal((await service.get(customer,invoice.id)).status,'open');
  assert.equal((await service.alerts(owner))[0].code,'MANUAL_AMOUNT_MISMATCH');
});
test('paid invoice amendment is held for explicit settlement review, never allocated silently', async () => {
  const {service}=fixture();
  const invoice=await service.issueForConfirmedBooking(owner,booking());
  await service.recordManualPayment(owner,invoice.id,{idempotencyKey:'TEST-paid-change',date:'2026-11-29',amountCents:45000,method:'qr_bill',note:'TEST received'});
  await assert.rejects(service.issueForConfirmedBooking(owner,booking({revision:2,serviceDate:'2026-12-06'})),{code:'PAID_AMENDMENT_REQUIRES_SETTLEMENT_REVIEW'});
  assert.equal((await service.get(customer,invoice.id)).status,'paid');
  assert.equal((await service.list(owner)).length,1);
});
test('overdue state comes from server time, and yearly numbers use Europe/Zurich', async () => {
  let now=new Date('2026-12-31T22:59:00Z');
  const {service}=fixture({now:()=>now});
  const old=await service.issueForConfirmedBooking(owner,booking());
  assert.equal(old.status,'overdue'); assert.equal(old.number,'R-2026-0001');
  now=new Date('2026-12-31T23:01:00Z');
  const next=await service.issueForConfirmedBooking(owner,booking({id:'TEST-new-year'}));
  assert.equal(next.number,'R-2027-0001');
  assert.equal((await service.list(customer,'overdue')).length,2);
});
test('emails share all six invoice status labels, escape customer text and send nothing', async () => {
  const {service,repository}=fixture();
  const invoice=await service.issueForConfirmedBooking(owner,booking());
  for(const locale of LOCALES){
    const preview=buildInvoiceEmail({...invoice,locale,customer:{...invoice.customer,name:'<script>alert(1)</script>'}},'invoice_issued','https://kraken-test.example.invalid/invoice/TEST');
    assert.equal(preview.statusLabel,INVOICE_STATUS.open[locale]);
    assert.ok(preview.subject.includes(invoice.number)); assert.ok(preview.text.includes('450'));
    assert.ok(!preview.html.includes('<script>'));
    assert.ok(preview.html.includes('&lt;script&gt;'));
  }
  const preview=await service.reminderPreview(owner,invoice.id,'https://kraken-test.example.invalid/invoice/TEST');
  assert.ok(preview.text.includes(invoice.number));
  assert.deepEqual(await service.queueReminder(owner,invoice.id,'TEST-reminder-001'),{queued:true,sent:false});
  await service.queueReminder(owner,invoice.id,'TEST-reminder-001');
  assert.equal((await repository.list('outbox')).length,2);
});
test('memory transactions roll back; implementation catches read-after-write', async () => {
  const repo=new MemoryInvoiceRepository({testOnly:true});
  await assert.rejects(repo.runTransaction(async tx=>{tx.set('invoiceCounters','2026',{value:99});throw new InvoiceError('ROLLBACK');}));
  assert.equal(await repo.get('invoiceCounters','2026'),undefined);
  await assert.rejects(repo.runTransaction(async tx=>{tx.set('invoiceCounters','2026',{value:1});await tx.get('invoiceCounters','2026');}),/Read after write/);
  assert.equal(await repo.get('invoiceCounters','2026'),undefined);
});

test('customer and guest responses omit the owner manual-payment note and audit identity',async()=>{
 const context=fixture();
 const invoice=await context.service.issueForConfirmedBooking(owner,booking());
 await context.service.recordManualPayment(owner,invoice.id,{idempotencyKey:'TEST-private-note',date:'2026-11-28T10:00:00+01:00',amountCents:invoice.totalCents,method:'bank_transfer',note:'TEST internal reconciliation note'});
 const ownerView=await context.service.get(owner,invoice.id);
 assert.equal(ownerView.payment?.note,'TEST internal reconciliation note');
 for(const actor of [customer,{uid:'guest-test',role:'guest' as const,invoiceIds:[invoice.id]}]){
  const view=await context.service.get(actor,invoice.id);
  assert.equal(view.payment?.note,undefined);
  assert.equal(view.payment?.recordedBy,undefined);
  assert.equal(view.payment?.recordedAt,undefined);
  assert.equal(view.payment?.method,'bank_transfer');
  assert.ok(view.payment?.paidAt);
 }
});
