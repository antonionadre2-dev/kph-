import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fullPaymentDeadline, paymentDeadlineSnapshot, PAYMENT_DEADLINE_TERMS_VERSION } from '../src/booking/paymentDeadline.ts';
import { usesFullPrepayment } from '../src/booking/fullPrepayment.ts';
import { termsMetadata } from '../src/legal/terms-registry.ts';

const hour=3600000,service=Date.parse('2026-12-15T12:00:00+01:00');
test('approved 48/24/12 rule has exact boundaries and elapsed-hour behavior across both Zurich DST changes',()=>{
  const cases=[
    ['2026-12-05T12:00:00+01:00','2026-12-13T12:00:00+01:00',false],
    ['2026-12-13T00:00:00+01:00','2026-12-14T00:00:00+01:00',false],
    ['2026-12-14T06:00:00+01:00','2026-12-15T00:00:00+01:00',false],
    ['2026-12-15T04:00:00+01:00','2026-12-15T04:00:00+01:00',true],
  ] as const;
  for(const[c,d,immediate]of cases){const snapshot=paymentDeadlineSnapshot(Date.parse(c),service,PAYMENT_DEADLINE_TERMS_VERSION);assert.equal(snapshot.paymentDueAt,new Date(d).toISOString());assert.equal(snapshot.immediatePayment,immediate);}
  assert.equal(fullPaymentDeadline(service-72*hour,service),service-48*hour);
  assert.equal(fullPaymentDeadline(service-72*hour+1,service),service-48*hour+1);
  assert.equal(paymentDeadlineSnapshot(service-12*hour,service,PAYMENT_DEADLINE_TERMS_VERSION).immediatePayment,false);
  assert.equal(paymentDeadlineSnapshot(service-12*hour+1,service,PAYMENT_DEADLINE_TERMS_VERSION).immediatePayment,true);
  for(const date of ['2027-03-28T12:00:00+02:00','2027-10-31T12:00:00+01:00']){const start=Date.parse(date);assert.equal(fullPaymentDeadline(start-60*hour,start),start-36*hour);assert.equal(fullPaymentDeadline(start-100*hour,start),start-48*hour);}
  assert.throws(()=>fullPaymentDeadline(NaN,service),RangeError);assert.throws(()=>fullPaymentDeadline(service,service),RangeError);assert.throws(()=>fullPaymentDeadline(service-hour,service,'unrecognized-version'),RangeError);
});

test('historical v3 confirmation keeps its old deadline and does not acquire current urgent flags',()=>{
  const c=Date.parse('2026-12-05T12:00:00+01:00'),v3='kraken-agb-2026-11-28-v3';
  assert.equal(fullPaymentDeadline(c,service,v3),Date.parse('2026-12-08T12:00:00+01:00'));
  assert.deepEqual(paymentDeadlineSnapshot(c,service,v3),{paymentDueAt:'2026-12-08T11:00:00.000Z'});
  assert.equal(usesFullPrepayment({termsVersion:v3}),true);assert.equal(usesFullPrepayment({termsVersion:PAYMENT_DEADLINE_TERMS_VERSION}),true);
  assert.equal(termsMetadata(v3,'de')?.date,'2026-11-28');
});

test('new immutable six-language terms change only clause4.1, version and date; all old clauses remain untouched',async()=>{
  for(const language of ['de','en','es','pt','it','fr']){
    const previous=JSON.parse(await readFile(new URL(`../src/legal/versions/kraken-agb-2026-11-28-v3/${language}.json`,import.meta.url),'utf8'));
    const current=JSON.parse(await readFile(new URL(`../src/legal/versions/${PAYMENT_DEADLINE_TERMS_VERSION}/${language}.json`,import.meta.url),'utf8'));
    const old=structuredClone(previous),next=structuredClone(current);delete old.version;delete next.version;delete old.dateLabel;delete next.dateLabel;
    const a=old.sections.find((s:any)=>s.number===4).blocks[0],b=next.sections.find((s:any)=>s.number===4).blocks[0];
    assert.notEqual(a.text,b.text);assert.match(b.text,/72/);assert.match(b.text,/48/);assert.match(b.text,/24/);assert.match(b.text,/12/);b.text=a.text;
    assert.deepEqual(next,old,language+' must preserve all other clauses');
  }
});
