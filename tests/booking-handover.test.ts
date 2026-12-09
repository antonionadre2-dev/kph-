import test from 'node:test';
import assert from 'node:assert/strict';
import { BOOKING_TERMS_VERSION, validateBookingRequest } from '../server/booking.ts';
import { defaultSelection, calculatePrice, PRICING_VERSION } from '../src/booking/pricing.ts';
import { handoverInstant, fitsHandover } from '../src/booking/handover.ts';
import { getPaymentDueAt } from '../src/booking/paymentDeadline.ts';
import { AVAILABILITY_DAY_COLLECTION, CAPACITY_CLAIMS, claimHandoverCapacity, cancelledCapacity } from '../server/booking-capacity.ts';
import { prepaymentExpiryDecision } from '../server/booking-prepayment-expiry.ts';

const now = Date.parse('2026-12-09T09:00:00Z'), hour = 3_600_000;
const at = handoverInstant('2026-12-18','10:00'), start = handoverInstant('2026-12-15','10:00');
const endsAt = handoverInstant('2026-12-15','16:00');

test('rejects an unsafe direct date regardless of UI and accepts an unknown handover only as a request', () => {
  const selection = { ...defaultSelection('endOfTenancy'), propertyType:'apartment', mode:'fixed' } as const;
  const request = { selection, acceptedTotalCents:calculatePrice(selection).totalCents, pricingVersion:PRICING_VERSION,
    language:'en', termsAccepted:true, termsVersion:BOOKING_TERMS_VERSION, idempotencyKey:'availability-isolated-request',
    customer:{name:'Review Customer', email:'customer@example.test', phone:'+41790000000', address:'Review 1', postalCode:'8200', city:'Schaffhausen'} };
  const handover = {date:'2026-12-18', time:'10:00'};
  assert.throws(() => validateBookingRequest({...request,handover,requestedDate:'2026-12-15',requestedTime:'09:59'},now), {code:'HANDOVER_OUTSIDE_WINDOW'});
  const selected = validateBookingRequest({...request,handover,requestedDate:'2026-12-15',requestedTime:'10:00'},now);
  assert.deepEqual(selected.handover,{at,mode:'selected'});
  const flexible = validateBookingRequest({...request,residentParkingOnly:true,handover:{unknown:true,flexible:true}},now);
  assert.equal(flexible.requestedDate,'');
  assert.equal(flexible.residentParkingOnly,true);
  assert.deepEqual(flexible.handover,{at:null,mode:'flexible'});
  assert.throws(() => validateBookingRequest({...request,handover:{unknown:true,flexible:true},requestedDate:'2026-12-15',requestedTime:'10:00'},now), {code:'INVALID_HANDOVER'});
  assert.ok(fitsHandover(start,endsAt,at));
  assert.equal(fitsHandover(start,handoverInstant('2026-12-18','10:01'),at),false);
});

test('same-day confirmations contend for one capacity claim and cancelled review stays closed', async () => {
  const day='2026-12-15', slotId='review-slot', key='test_'+day;
  const data = new Map<string,any>([[AVAILABILITY_DAY_COLLECTION+'/'+key,{blocked:false,slots:[
    {id:slotId,startsAt:start,endsAt,closed:false,postalCodes:['8200']},
  ]}]]);
  const entry=(id:string)=>({bookingId:id, mode:'test', customer:{postalCode:'8200'}});
  const tx={get:async (c:string,id:string)=>data.get(c+'/'+id),set:(c:string,id:string,row:any)=>data.set(c+'/'+id,row)};
  const plan={at,endsAt,slotId,mode:'selected'} as const;
  let tail=Promise.resolve();
  function reserve(id:string) {
    const promise=tail.then(async()=>{
      const row=entry(id);
      const capacityClaim=await claimHandoverCapacity(tx,row,plan,day,start);
      tx.set('kraken_bookings',id,{...row,capacityClaim,status:'confirmed'});
    });
    tail=promise.catch(()=>{});
    return promise;
  }
  const dayRow=data.get(AVAILABILITY_DAY_COLLECTION+'/'+key);
  data.set(AVAILABILITY_DAY_COLLECTION+'/'+key,{...dayRow,blocked:true});
  await assert.rejects(reserve('blocked'),{code:'AVAILABILITY_CHANGED'});
  assert.equal(data.has(CAPACITY_CLAIMS+'/'+key),false);
  data.set(AVAILABILITY_DAY_COLLECTION+'/'+key,dayRow);
  assert.deepEqual((await Promise.allSettled([reserve('first'),reserve('second')])).map(r=>r.status), ['fulfilled','rejected']);
  assert.equal(data.get(CAPACITY_CLAIMS+'/'+key).bookingId,'first');
  const row=data.get('kraken_bookings/first');
  const at72=Date.parse(start)-72*hour;
  assert.equal(cancelledCapacity(row,start,at72).capacityRelease?.state,'review');
  data.set('kraken_bookings/first',{...row,status:'cancelled',...cancelledCapacity(row,start,at72)});
  await assert.rejects(reserve('third'),{code:'AVAILABILITY_BOOKING_CONFLICT'});
  data.set('kraken_bookings/first',{...row,status:'cancelled',...cancelledCapacity(row,start,at72-1)});
  await reserve('fourth');
  assert.equal(data.get(CAPACITY_CLAIMS+'/'+key).bookingId,'fourth');
});

test('only a sent reminder and a settled absence of payment allow automatic expiry', () => {
  const startsAt=now+10*24*hour;
  const due=getPaymentDueAt({confirmedAt:now,serviceStartsAt:startsAt});
  assert.equal(due,startsAt-48*hour);
  assert.equal(getPaymentDueAt({confirmedAt:now,serviceStartsAt:now+40*hour}),now+24*hour);
  assert.equal(getPaymentDueAt({confirmedAt:now,serviceStartsAt:now+6*hour}),now);
  const paymentDueAt=new Date(due).toISOString();
  const record={ bookingId:'review-ref', capacityClaim:{day:'2026-12-15'}, termsVersion:BOOKING_TERMS_VERSION,
    status:'confirmed', scheduling:{status:'confirmed'}, payment:{paymentDueAt,model:'full_prepayment',
      amountPaidCents:0,refundedCents:0,status:'awaiting_payment'} };
  const sent={bookingId:record.bookingId,kind:'payment_reminder',paymentDueAt,status:'sent',providerId:'fixture-mail'};
  assert.equal(prepaymentExpiryDecision(record,sent,due-1),'skip');
  assert.equal(prepaymentExpiryDecision(record,sent,due),'expire');
  assert.equal(prepaymentExpiryDecision(record,{...sent,status:'scheduled'},due),'wait_for_reminder');
  assert.equal(prepaymentExpiryDecision({...record,checkout:{status:'created'}},sent,due),'needs_payment_review');
  assert.equal(prepaymentExpiryDecision({...record,capacityExpiryRequiresReview:true},sent,due),'needs_payment_review');
  assert.equal(prepaymentExpiryDecision({...record,payment:{...record.payment,amountPaidCents:45000}},sent,due),'skip');
});
