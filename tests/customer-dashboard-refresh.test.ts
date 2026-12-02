import test from 'node:test';
import assert from 'node:assert/strict';
import type {Booking,Property} from '../src/dashboard/types.ts';
import {customerBookingDate,customerBookingState,nextCustomerBooking,pastUnconfirmedBooking,customerRequestedDate,customerPricePreview,customerSelection,customerDeliveryLabel,scopeHasQuantities} from '../components/account/customerLogic.ts';
import {validateAppointment} from '../server/booking.ts';
import {pricingConfig} from '../src/booking/pricingConfig.ts';

const property:Property={id:'test-home',ownerId:'test-user',name:'Synthetic home',type:'apartment',street:'Teststrasse',number:'1',postalCode:'8203',city:'Schaffhausen',rooms:2.5,areaM2:65,bathrooms:1,floor:'1',elevator:true,fragranceFree:false,pets:false,notes:'',favoriteService:'regular',archived:false,revision:1};
function booking(id:string,start:string,overrides:Partial<Booking>={}):Booking{return {id,reference:'TEST-'+id,customerId:'test-user',service:'regular',propertySnapshot:property,scopeSnapshot:{extras:[],notes:''},price:{totalCents:10000,currency:'CHF',pricingVersion:'test'},confirmedPrice:null,requestedStart:start,confirmedStart:null,proposedStart:null,status:'requested',paymentStatus:'not_requested',refundStatus:'none',paidCents:0,refundedCents:0,locale:'de',terms:{version:'test',acceptedAt:'2026-11-28T10:00:00Z'},createdAt:'2026-11-28T10:00:00Z',revision:1,isTest:true,requiresCustomerAcceptance:false,...overrides};}

test('the next appointment skips expired and finished requests and uses the nearest actual proposed or confirmed date',()=>{
 const now=Date.parse('2026-12-02T09:00:00Z');
 const old=booking('expired','2026-11-30T09:00:00Z'),next=booking('nearest','2026-12-17T09:00:00Z'),later=booking('later','2026-12-20T09:00:00Z'),cancelled=booking('cancelled','2026-12-04T09:00:00Z',{status:'cancelled'}),done=booking('done','2026-12-03T09:00:00Z',{status:'completed'});
 const rows=[old,later,cancelled,next,done];assert.equal(nextCustomerBooking(rows,now)?.id,'nearest');assert.equal(rows[0],old);assert.equal(pastUnconfirmedBooking(old,now),true);
 const proposal=booking('proposal','2026-11-30T09:00:00Z',{status:'date_proposed',proposedStart:'2026-12-10T09:00:00Z',requiresCustomerAcceptance:true});
 assert.equal(nextCustomerBooking([...rows,proposal],now)?.id,'proposal');assert.equal(customerBookingDate(proposal).start,proposal.proposedStart);
 assert.equal(nextCustomerBooking([old,cancelled,done],now),undefined);
});

test('one customer status follows real progress and never invents a completed refund from a review marker',()=>{
 const row=booking('status','2026-12-17T09:00:00Z');
 assert.equal(customerBookingState(row),'Solicitud recibida');
 assert.equal(customerBookingState({...row,status:'confirmed'}),'Fecha confirmada · pendiente de pago');
 assert.equal(customerBookingState({...row,paymentStatus:'paid',paidCents:10000}),'Pagado');
 assert.equal(customerBookingState({...row,status:'completed'}),'Completado');
 assert.equal(customerBookingState({...row,refundStatus:'review'}),'Solicitud recibida');
 assert.equal(customerBookingState({...row,paidCents:10000,refundedCents:5000}),'Devuelto parcialmente');
 assert.equal(customerBookingState({...row,paidCents:10000,refundedCents:10000}),'Reembolsado');
 assert.equal(customerBookingState({...row,status:'cancelled'}),'Cancelado');
});

test('customer dates agree with the unchanged public appointment validator including Zurich summer/winter time and the 366-day horizon',()=>{
 for(const [now,date,time] of [[Date.parse('2026-12-02T08:00:00Z'),'2026-12-17','10:00'],[Date.parse('2026-12-02T08:00:00Z'),'2027-06-10','09:30'],[Date.parse('2026-12-02T08:00:00Z'),'2026-12-02','19:00']] as const){assert.equal(Date.parse(customerRequestedDate(date,time,now)),validateAppointment(date,time,now));}
 const now=Date.parse('2026-12-02T09:00:00Z');
 for(const [date,time] of [['2026-12-01','10:00'],['2026-12-02','10:00'],['2027-12-04','10:00'],['2027-02-30','10:00'],['2026-12-17','08:30'],['2026-12-17','19:30']]){
   assert.throws(()=>customerRequestedDate(date,time,now));assert.throws(()=>validateAppointment(date,time,now));
 }
 // The customer's requested 30-minute selector is intentionally a subset of the public 15-minute rule.
 assert.doesNotThrow(()=>validateAppointment('2026-12-17','10:15',now));assert.throws(()=>customerRequestedDate('2026-12-17','10:15',now));
 assert.equal(customerRequestedDate('2027-06-10','10:00',now),'2027-06-10T08:00:00.000Z');
});

test('estimates read current calculator tariffs and explicit quantities, without turning unknown scope into an invented payable total',()=>{
 assert.equal(customerPricePreview('windows',{extras:[],notes:''},property),null);
 const plain=customerSelection('regular',property);assert.equal(plain?.service,'regular');
 if(plain?.service!=='regular')throw Error('Fixture regular selection missing');
 const base=customerPricePreview('regular',{extras:[],notes:'',selection:plain},property)!;
 const withOven=customerPricePreview('regular',{extras:['oven'],notes:'',selection:{...plain,oven:true}},property)!;
 assert.equal(withOven.totalCents!-base.totalCents!,pricingConfig.regular.extras.ovenCents);
 assert.equal(customerSelection('deep',property)?.service,'regular');
 assert.equal(scopeHasQuantities({extras:[],notes:'',selection:plain}),true);
 const moving=customerSelection('moving',property);if(moving?.service!=='moving')throw Error('Fixture moving selection missing');
 assert.equal(customerPricePreview('moving',{extras:[],notes:'',selection:{...moving,piano:true}},property)?.totalCents,null);
 assert.equal(property.rooms,2.5);assert.equal(plain.oven,false);
});

test('provider acceptance and pending notifications are never presented as delivered customer messages',()=>{
 for(const value of ['queued','sent','unknown','draft','demo'])assert.equal(customerDeliveryLabel(value),'');
 assert.equal(customerDeliveryLabel('delivered'),'Entregado');assert.equal(customerDeliveryLabel('failed'),'No entregado · nos pondremos en contacto');
});
