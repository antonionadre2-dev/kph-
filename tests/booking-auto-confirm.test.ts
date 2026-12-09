import test from 'node:test';
import assert from 'node:assert/strict';
import { BOOKING_TERMS_VERSION, createBookingService } from '../server/booking.ts';
import { createFirestoreBookingStore } from '../server/booking-store.ts';
import { AVAILABILITY_DAY_COLLECTION, CAPACITY_CLAIMS } from '../server/booking-capacity.ts';
import { createAvailabilityAdmin } from '../server/availability-admin.ts';
import { createAvailabilityStore } from '../server/availability-store.ts';
import { createHandoverChecker } from '../server/booking-handover.ts';
import { createBookingInvoicesService } from '../server/booking-invoices.ts';
import { createFirestoreBookingInvoiceStore } from '../server/booking-invoice-store.ts';
import { createBookingInvoiceDocuments, createFirestoreBookingInvoiceArchive } from '../server/booking-invoice-documents.ts';
import { createBookingInvoiceLifecycle } from '../server/booking-invoice-lifecycle.ts';
import { createInvoicePaymentService } from '../server/invoice-payment.ts';
import { calculatePrice, defaultSelection, PRICING_VERSION } from '../src/booking/pricing.ts';
import { termsMetadata } from '../src/legal/terms-registry.ts';
import { zurichDateTime } from '../src/availability/rules.ts';
import { customerTestDatabase } from './helpers/dashboard-customer-runtime.ts';
import { syntheticBookingBankConfiguration } from './helpers/booking-bank-fixture.ts';

const now = Date.parse('2026-12-09T09:00:00Z');
const day = '2026-12-15';
const time = '10:00';
const startsAt = zurichDateTime(day, time);
const endsAt = zurichDateTime(day, '16:00');
const testEmails = ['first@example.test', 'second@example.test'];
const slot = {id:'published-one', zone:'SH', postalCodes:['8203'], startsAt, endsAt, closed:false, scope:'TEST', moveoutTierRooms:2.5};
const dayKey = AVAILABILITY_DAY_COLLECTION + '/test_' + day;
const claimKey = CAPACITY_CLAIMS + '/test_' + day;
const origin = 'https://kraken.example.test';
const selection = defaultSelection('endOfTenancy');
const total = calculatePrice(selection).totalCents;

function request(index = 0) {
  return {
    selection, acceptedTotalCents:total, pricingVersion:PRICING_VERSION,
    idempotencyKey:'automatic-reservation-' + index,
    handover:{date:'2026-12-16', time:'10:00'}, requestedDate:day, requestedTime:time,
    language:'es', termsAccepted:true, termsVersion:BOOKING_TERMS_VERSION,
    termsHash:termsMetadata(BOOKING_TERMS_VERSION,'es')!.sha256,
    confirmAvailableSlot:true, expectedSlotEndsAt:endsAt,
    customer:{name:'TEST customer', email:testEmails[index], phone:'+41790000000', address:'Testweg 1', postalCode:'8203', city:'Schaffhausen'},
  };
}

function fixture(enabled = true) {
  const { db, values } = customerTestDatabase();
  const store = createFirestoreBookingStore(db);
  const repository = createAvailabilityStore(db,'test');
  const clock = () => now;
  const checker = createHandoverChecker(createAvailabilityAdmin({repository,mode:'test',clock}));
  const sent:any[]=[];
  const service = createBookingService({
    store, origin, clock, mode:'test', tokenSecret:'isolated-automatic-booking-fixture-only',
    availabilityEnabled:true, emailCollectionEnabled:true, paymentExpirationEnabled:true,
    sender:'booking@example.test',
    sendEmail:async (message:any)=>{sent.push(message);return {id:'fixture-email-' + sent.length};},
    payment:{create:async()=>assert.fail('Confirming must not create a payment')},
    urgentPaymentOwner:{recipient:'owner@example.test',allowedRecipients:['owner@example.test'],locale:'es'},
  });
  const invoiceStore=createFirestoreBookingInvoiceStore(db);
  const invoices=createBookingInvoicesService({store:invoiceStore,bookingService:service,mode:'test',clock,bankConfiguration:syntheticBookingBankConfiguration()});
  const documents=createBookingInvoiceDocuments({archive:createFirestoreBookingInvoiceArchive(db),clock});
  service.setInvoiceIntegration(createBookingInvoiceLifecycle({invoices,documents,store:invoiceStore}));
  service.setHandoverCheck(checker);
  if(enabled)service.enableAutomaticConfirmation(async (postalCode, city)=>{
    assert.equal(postalCode,'8203');
    assert.equal(city,'Schaffhausen');
  },testEmails);
  values.set(dayKey,{date:day,mode:'test',blocked:false,slots:[slot]});
  return {service,store,invoices,documents,values,sent,checker};
}

test('two simultaneous direct bookings confirm once and the same submission is replayable', async () => {
  const {service, store, invoices, documents, values, sent}=fixture();
  assert.equal(service.autoConfirmAvailable,true);
  const requests=[request(),request(1)];
  const attempts=await Promise.allSettled(requests.map(value=>service.create(value)));
  const index=attempts.findIndex(item=>item.status==='fulfilled');
  assert.ok(index>=0);
  const confirmed=await service.create(requests[index]);
  const rejected=attempts[1-index];
  assert.equal(rejected.status,'rejected');
  assert.match((rejected as PromiseRejectedResult).reason.code,/^AVAILABILITY_(CHANGED|BOOKING_CONFLICT)$/);
  assert.equal(confirmed.bookingId,(attempts[index] as PromiseFulfilledResult<typeof confirmed>).value.bookingId);
  assert.equal(confirmed.status,'confirmed');
  assert.equal(confirmed.scheduling.endTime,'16:00');
  assert.equal(confirmed.payment.amountPaidCents,0);
  assert.equal(confirmed.payment.totalDueCents,total);
  assert.equal(values.get(claimKey).bookingId,confirmed.bookingId);
  assert.equal([...values.keys()].filter(key=>key.startsWith('kraken_bookings/')).length,1);
  const jobs=await store.listMailForBooking(confirmed.bookingId);
  assert.deepEqual(jobs.map(job=>job.kind).sort(),['owner_request','payment_ready','payment_reminder']);
  assert.equal(sent.length,0,'sending happens after commit');

  const dispatched=await service.dispatchCreatedBooking(confirmed.bookingId,confirmed.publicToken!);
  await service.dispatchCreatedBooking(confirmed.bookingId,confirmed.publicToken!);
  assert.equal(dispatched.canCheckout,true);
  const source=await invoices.lookupInternalForBooking(confirmed.bookingId);
  assert.equal(source?.invoice.status,'open');
  assert.equal(source?.invoice.totalCents,total);
  assert.equal(source?.invoice.serviceDate,startsAt);
  assert.equal(source?.communicationLocale,'es');
  assert.equal(sent.filter(message=>message.templateId==='payment_requested').length,1);
  assert.equal(sent.filter(message=>message.subject?.includes('Cita confirmada automáticamente')).length,1);

  const payments=createInvoicePaymentService({
    bookingService:service, store, invoices, documents, origin, mode:'test', paymentReady:true,
    access:{issueLocator(binding:any){
      assert.equal(binding.ownerUid,null);
      assert.equal(binding.email,requests[index].customer.email);
      return 'isolated-generated-locator';
    }}, clock:()=>now,
  });
  const actor={uid:'fixture-client',email:requests[index].customer.email,name:'TEST',verified:true,admin:false};
  const payload={bookingId:confirmed.bookingId,language:'es'};
  const viewer={actor,identity:null,cookieHeader:''};
  assert.equal((await payments.link(payload,viewer,confirmed.publicToken)).path,'/es/zahlung/isolated-generated-locator');
  await assert.rejects(payments.link(payload,{...viewer,actor:{...actor,email:'other@example.test'}},confirmed.publicToken));
  await assert.rejects(payments.link(payload,viewer,'invalid-booking-token'));
});

test('a slot blocked after the public check never saves a booking or email', async () => {
  const {service, checker, values}=fixture();
  service.setHandoverCheck(async (...args)=>{
    const plan=await checker(...args);
    values.set(dayKey,{...values.get(dayKey),blocked:true});
    return plan;
  });
  await assert.rejects(service.create(request()),{code:'AVAILABILITY_CHANGED'});
  assert.equal(values.has(claimKey),false);
  assert.equal([...values.keys()].filter(key=>key.startsWith('kraken_booking_outbox/')).length,0);
  assert.equal([...values.keys()].filter(key=>key.startsWith('kraken_bookings/')).length,0);
});

test('automatic confirmation must be enabled and accept the displayed terms and slot', async () => {
  const disabled=fixture(false);
  await assert.rejects(disabled.service.create(request()),{code:'AUTO_CONFIRM_UNAVAILABLE'});
  const {service,values}=fixture();
  await assert.rejects(service.create({...request(),termsHash:undefined}),{code:'TERMS_REQUIRED'});
  await assert.rejects(service.create({...request(),expectedSlotEndsAt:zurichDateTime(day,'15:00')}),{code:'AVAILABILITY_CHANGED'});
  await assert.rejects(service.create({...request(),customer:{...request().customer,email:'outside@example.test'}}),{code:'AUTO_CONFIRM_UNAVAILABLE'});
  const {confirmAvailableSlot,expectedSlotEndsAt,...manual}=request();
  const flexible=await service.create({...manual,handover:{unknown:true,flexible:true},requestedDate:'',requestedTime:''});
  assert.equal(flexible.status,'awaiting_confirmation');
  assert.equal(values.has(claimKey),false);
});
