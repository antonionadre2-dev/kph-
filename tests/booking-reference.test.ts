import test from 'node:test';
import assert from 'node:assert/strict';
import {createBookingReference} from '../server/booking-reference.ts';
import {parseBookingReference,BOOKING_REFERENCE_PATTERN} from '../src/booking/reference.ts';

test('new customer references use independent cryptographic alphanumerics without ambiguous characters',()=>{
  const references=Array.from({length:1000},()=>createBookingReference());
  assert.equal(new Set(references).size,references.length);
  for(const reference of references)assert.match(reference,/^K[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{12}$/);
});

test('recovery and operator validation accept new and exact legacy references without accepting arbitrary IDs',()=>{
 for(const reference of ['K23456789ABCD','K-2026-_TGJ-DPT','K-2026-ABCD0123']){
  assert.equal(parseBookingReference(reference),reference);
  assert.equal(parseBookingReference(' '+reference.toLowerCase()+' '),reference);
  assert.ok(new RegExp(`^(?:${BOOKING_REFERENCE_PATTERN})$`,'v').test(reference),'The actual HTML Unicode-Sets input pattern must be valid for both formats');
 }
 for(const invalid of ['K23456789ABC','K23456789ABCDE','K23456789ABC0','K23456789ABCO','K23456789ABC1','K23456789ABCI','K23456789ABC_','K-2026-ABCDEFG','K-2026-ABCDEFGHI','client@example.test','booking-private-id','<script>','K-2026-ABCD/EFG','K-2026-ABC\\DEFG'])assert.equal(parseBookingReference(invalid),null,invalid);
 assert.equal(parseBookingReference(null),null);assert.equal(parseBookingReference({}),null);
});
