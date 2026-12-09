import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultSelection,calculatePrice} from '../src/booking/pricing.ts';
import {emptyHandover,readHandoverDraft,handoverPayload,handoverScopeKey,handoverExtras,handoverIsFuture,checkedCleaningAvailability} from '../src/booking/handoverUi.ts';

const handover={date:'2027-01-15',time:'10:00',unknown:false,flexible:false};
const slot={date:'2027-01-12',time:'10:00',startsAt:'2027-01-12T09:00:00.000Z',endsAt:'2027-01-12T15:00:00.000Z'};
test('handover payload separates selected times, manual requests and unknown dates without invented scheduling',()=>{
 assert.deepEqual(handoverPayload(handover),{date:'2027-01-15',time:'10:00'});
 assert.deepEqual(handoverPayload({...handover,flexible:true}),{date:'2027-01-15',time:'10:00',flexible:true});
 assert.deepEqual(handoverPayload({...handover,unknown:true}),{unknown:true,flexible:true});
 assert.deepEqual(readHandoverDraft({...handover,unknown:true,privateToken:'discard'}),{date:'',time:'',unknown:true,flexible:true});
 assert.equal(readHandoverDraft({...handover,time:'28:00'}),undefined);
 assert.equal(handoverIsFuture(handover,Date.parse('2027-01-15T08:59:00Z')),true);
 assert.equal(handoverIsFuture(handover,Date.parse('2027-01-15T09:00:00Z')),false);
 assert.equal(handoverIsFuture({...handover,date:'2027-02-30'}),false);
 assert.equal(handoverIsFuture(emptyHandover),false);
 assert.equal(handoverIsFuture({...emptyHandover,unknown:true}),true);
});
test('availability selection key changes with every scope, postcode, city and handover edit',()=>{
 const selection=defaultSelection('endOfTenancy'),key=handoverScopeKey(handover,selection,'8203','Schaffhausen');
 for(const changed of [{...selection,rooms:3.5},{...selection,areaM2:90},{...selection,bathrooms:2},{...selection,slatBlinds:2}])assert.notEqual(handoverScopeKey(handover,changed,'8203','Schaffhausen'),key);
 assert.notEqual(handoverScopeKey(handover,selection,'8001','Schaffhausen'),key);
 assert.notEqual(handoverScopeKey(handover,selection,'8203','Zürich'),key);
 assert.notEqual(handoverScopeKey({...handover,time:'11:00'},selection,'8203','Schaffhausen'),key);
 assert.notEqual(handoverScopeKey({...handover,date:'2027-01-16'},selection,'8203','Schaffhausen'),key);
 assert.equal(handoverScopeKey({...handover,flexible:true},selection,'8203','Schaffhausen'),key,'a manual preference must not change the availability scope');
});
test('extras signal follows engine line items rather than guessed room durations',()=>{
 const selection=defaultSelection('endOfTenancy');
 assert.equal(handoverExtras(calculatePrice(selection)),false);
 assert.equal(handoverExtras(calculatePrice({...selection,areaM2:55})),false);
 assert.equal(handoverExtras(calculatePrice({...selection,bathrooms:2})),true);
 assert.equal(handoverExtras(calculatePrice({...selection,slatBlinds:2})),true);
});
test('public slots require matching Zurich dates and valid guarantee timing; malformed or mixed responses fail closed',()=>{
 assert.deepEqual(checkedCleaningAvailability({slots:[slot],reason:null},handover),{slots:[slot],reason:null});
 for(const reason of ['no_work_window','service_does_not_fit','not_configured','area_unverified'])assert.deepEqual(checkedCleaningAvailability({slots:[],reason},handover),{slots:[],reason});
 for(const invalid of [null,{slots:[slot],reason:'no_work_window'},{slots:[slot,slot],reason:null},{slots:[{...slot,time:'11:00'}],reason:null},{slots:[{...slot,endsAt:'2027-01-12T08:59:59.000Z'}],reason:null},{slots:[{...slot,endsAt:'2027-01-15T09:00:01.000Z'}],reason:null},{slots:[{...slot,startsAt:'2027-01-12T09:00:00+00:00'}],reason:null},{slots:[],reason:'invented'}])assert.throws(()=>checkedCleaningAvailability(invalid,handover),/INVALID_AVAILABILITY/);
 // AGB 9.3 uses the END of cleaning; do not incorrectly rewrite that as a start-time guarantee.
 const startsEarlier={date:'2027-01-12',time:'08:00',startsAt:'2027-01-12T07:00:00.000Z',endsAt:'2027-01-12T09:00:00.000Z'};
 assert.equal(checkedCleaningAvailability({slots:[startsEarlier],reason:null},handover).slots.length,1);
});
