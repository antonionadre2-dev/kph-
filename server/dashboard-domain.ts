import crypto from 'node:crypto';
import {normalizeLocalityLabel} from '../src/booking/postcodeLocation.ts';
import {calculatePrice,defaultSelection,PRICING_VERSION,type BookingSelection} from '../src/booking/pricing.ts';
import {normalizeEmailLanguage} from '../integrations/email-collection/language.mjs';
import {validateProperty} from '../src/dashboard/domain.ts';
import {BOOKING_TERMS_VERSION} from '../src/booking/terms.ts';
import {bookingAppointmentStart} from './customer-notifications.ts';
import type {Booking} from '../src/dashboard/types.ts';
import {bookingIntakeSnapshot} from './booking-intake-snapshot.ts';
import {isTestBookingRecord} from './booking-classification.ts';
import {cancellationRefundQuote,usesFullPrepayment} from '../src/booking/fullPrepayment.ts';

export class DashboardError extends Error{constructor(public code:string,public status=400,public fields:Record<string,string>={}){super(code);}}
export const clone=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
export const canonical=(v:any):string=>JSON.stringify(Array.isArray(v)?v.map(x=>JSON.parse(canonical(x))):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>[k,JSON.parse(canonical(v[k]))])):v);
export const canonicalHash=(v:any)=>crypto.createHash('sha256').update(canonical(v)).digest('hex');
export const uidId=()=>crypto.randomBytes(18).toString('base64url');
export const cents=(v:any)=>Number.isSafeInteger(v)&&v>=0&&v<=100_000_000;
export function only(v:any,keys:string[]){if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))throw new DashboardError('INVALID_BODY');}
export function text(v:any,max:number,min=0){if(typeof v!=='string'||v.trim().length<min||v.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v))throw new DashboardError('INVALID_INPUT');return v.trim();}
export function locale(v:any){try{return normalizeEmailLanguage(v);}catch{throw new DashboardError('INVALID_LOCALE');}}
export function propertyInput(v:any){only(v,['name','type','street','number','postalCode','city','rooms','areaM2','bathrooms','floor','elevator','fragranceFree','pets','notes','favoriteService']);const normalized={...v,city:typeof v.city==='string'?normalizeLocalityLabel(v.city):v.city};const fields=validateProperty(normalized);if(Object.keys(fields).length)throw new DashboardError('INVALID_PROPERTY',400,fields);return Object.fromEntries(Object.entries(normalized).map(([k,x])=>[k,typeof x==='string'?text(x,k==='notes'?2000:200):x]));}
export const serviceIds=['windows','regular','deep','moveout','moving','construction'];
export function scopeInput(v:any,service:string){only(v,['extras','notes','selection']);if(!Array.isArray(v.extras)||v.extras.length>20||v.extras.some((x:any)=>!['oven','fridge'].includes(x))||new Set(v.extras).size!==v.extras.length||v.extras.length&&!['regular','deep'].includes(service))throw new DashboardError('UNSUPPORTED_EXTRAS');return{extras:[...v.extras].sort(),notes:text(v.notes,2000),...(v.selection!==undefined?{selection:clone(v.selection)}:{})};}
export function quoteInput(v:any){only(v,['propertyId','service','scope','locale']);if(typeof v.propertyId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(v.propertyId)||!serviceIds.includes(v.service))throw new DashboardError('INVALID_QUOTE');return{propertyId:v.propertyId,service:v.service,scope:scopeInput(v.scope,v.service),locale:locale(v.locale)};}
/** Unknown hours/window quantities stay genuinely unpriced; no demo quantities become commercial scope. */
export function selectionQuote(input:any,property:any,validateMovingSelection=false){
 let selection:any;
 if(input.scope.selection!==undefined){
  selection=clone(input.scope.selection);const expected=input.service==='moveout'?'endOfTenancy':['regular','deep'].includes(input.service)?'regular':input.service;
  if(selection.service!==expected)throw new DashboardError('INVALID_SELECTION');
  const allowed=Object.keys(defaultSelection(expected));if(Object.keys(selection).some(k=>!allowed.includes(k)))throw new DashboardError('INVALID_SELECTION');
  if(expected==='regular'&&(input.service==='deep')!==(selection.cleaningKind==='deep'))throw new DashboardError('INVALID_SELECTION');
  if(expected==='endOfTenancy'&&(selection.rooms!==property.rooms||selection.areaM2!==property.areaM2||selection.bathrooms!==property.bathrooms||selection.propertyType!==property.type))throw new DashboardError('PROPERTY_SCOPE_MISMATCH');
  if(expected==='construction'&&selection.areaM2!==property.areaM2)throw new DashboardError('PROPERTY_SCOPE_MISMATCH');
  if(expected==='regular'&&(selection.oven!==input.scope.extras.includes('oven')||selection.fridge!==input.scope.extras.includes('fridge')))throw new DashboardError('SCOPE_MISMATCH');
 }else if(input.service==='moveout')selection={...defaultSelection('endOfTenancy'),propertyType:property.type,rooms:property.rooms,areaM2:property.areaM2,bathrooms:property.bathrooms};
 else if(input.service==='construction')selection={service:'construction',areaM2:property.areaM2};
 else if(input.service==='moving')selection={service:'moving',details:input.scope.notes};
 else selection={service:input.service==='deep'?'regular':input.service,cleaningKind:input.service==='deep'?'deep':'regular',frequency:input.service==='deep'?'once':undefined,oven:input.scope.extras.includes('oven'),fridge:input.scope.extras.includes('fridge')};
 let quote:any;
 if(validateMovingSelection&&input.service==='moving'&&input.scope.selection!==undefined){try{calculatePrice(selection as BookingSelection);}catch{throw new DashboardError('INVALID_SELECTION');}}
 if(input.service==='moving'||(!input.scope.selection&&['regular','deep','windows','construction'].includes(input.service))){
  quote={pricingVersion:PRICING_VERSION,currency:'CHF',service:selection.service,lines:[],subtotalCents:0,totalCents:null,totalPayableCents:null,minimumChargeCents:null,priceType:'personal',taxStatus:'not_registered',vatCents:0,vatComparisonCents:null,notices:[],manualReviewReasons:[{code:'dashboard_scope_review',label:'Scope requires operator review',labelKey:'individualReview'}]};
 }else{try{quote=calculatePrice(selection as BookingSelection);}catch{throw new DashboardError('INVALID_SELECTION');}}
 return{selection,quote,price:{totalCents:quote.totalCents,currency:'CHF',pricingVersion:PRICING_VERSION},requiresReview:quote.totalCents===null||quote.manualReviewReasons.length>0};
}
export function isoStart(value:any,now:number,validateAppointment:(d:string,t:string,n:number)=>number){
 if(typeof value!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/.test(value)||!Number.isFinite(Date.parse(value)))throw new DashboardError('INVALID_DATE');
 if(new Date(value.slice(0,10)+'T12:00:00Z').toISOString().slice(0,10)!==value.slice(0,10))throw new DashboardError('INVALID_DATE');
 const at=Date.parse(value),parts=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Zurich',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(at).replace(',','').split(' ');
 let checked;try{checked=validateAppointment(parts[0],parts[1],now);}catch{throw new DashboardError('INVALID_DATE');}
 if(checked!==at)throw new DashboardError('INVALID_DATE');return{start:new Date(at).toISOString(),date:parts[0],time:parts[1],at};
}
/** Only an existing contractual cancellation or reviewed settlement creates a refundable allowance. */
export function refundableAllowance(record:any):number{
 if(!usesFullPrepayment(record)||['chargeback','disputed','reconciliation_required'].includes(record.payment?.status))return 0;
 if(['queued','processing','unknown'].includes(record.dashboard?.refundRequest?.status)||(record.payment?.refunds||[]).some((p:any)=>['creating','pending','unknown'].includes(p.status)))return 0;
 const net=Math.max(0,(record.payment?.amountPaidCents||0)-(record.payment?.refundedCents||0)),start=bookingAppointmentStart(record);
 if(record.status==='cancelled'&&start&&Number.isFinite(record.cancelledAt))return Math.min(net,cancellationRefundQuote(record,Date.parse(start),record.cancelledAt).refundCents);
 const final=record.workSettlement?.finalTotalCents;
 return record.status==='completed'&&cents(final)?Math.max(0,net-final):0;
}
export function bookingDTO(record:any):Booking{
 const d=record.dashboard,selection=record.selection||{},start=bookingAppointmentStart(record)||null;
 const service=d?.service||(selection.service==='endOfTenancy'?'moveout':selection.service==='regular'&&selection.cleaningKind==='deep'?'deep':selection.service)||'moving';
 const property=d?.propertySnapshot||{id:`guest-${record.bookingId}`,ownerId:record.ownerUid||'',name:record.customer?.address||'',type:selection.propertyType||'apartment',street:record.customer?.address||'',number:'',postalCode:record.customer?.postalCode||'',city:record.customer?.city||'',rooms:selection.rooms??0,areaM2:selection.areaM2??0,bathrooms:selection.bathrooms??0,floor:'',elevator:false,fragranceFree:false,pets:false,notes:'',favoriteService:service,archived:false,revision:1,snapshotIncomplete:true};
 const original=d?.price||{totalCents:(record.originalQuote||record.quote)?.totalCents??null,currency:'CHF',pricingVersion:(record.originalQuote||record.quote)?.pricingVersion||''};
 const refunded=record.payment?.refundedCents||0,paid=record.payment?.amountPaidCents||0,pendingRefund=d?.refundRequest;
 const refundStatus:Booking['refundStatus']=pendingRefund&&['queued','processing','unknown'].includes(pendingRefund.status)?'processing':refunded>0?(refunded>=paid?'refunded':'partial'):record.status==='cancelled'&&paid>0?'review':pendingRefund?.status==='failed'?'failed':'none';
 const paymentStatus:Booking['paymentStatus']=['paid','test_paid','refunded','partially_refunded'].includes(record.payment?.status)?'paid':['creating','unknown','review_required'].includes(record.checkout?.status)||['reconciliation_required','chargeback','disputed'].includes(record.payment?.status)?'processing':record.payment?.status==='pending'?(record.payment.transactionId?'processing':'awaiting_payment'):record.payment?.status==='failed'?'failed':record.confirmedAt?'awaiting_payment':'not_requested';
 const status:Booking['status']=['cancelled','expired'].includes(record.status)?'cancelled':record.status==='completed'?'completed':record.dashboardExecution?.startedAt?'in_progress':d?.requiresCustomerAcceptance?'date_proposed':record.confirmedAt?'confirmed':'requested';
 return{...(record.handover?{handover:{at:record.handover.at,mode:record.handover.mode,endsAt:record.handover.endsAt}}:{}),
  ...(record.includedScope?{includedScope:clone(record.includedScope)}:{}),
  ...(record.expirationReason==='payment_deadline'?{paymentExpired:true}:{}),...(d?.customerDateRequest?{customerDateRequest:clone(d.customerDateRequest)}:{}),...(d?.customerCancellation?.quote?{customerCancellation:clone(d.customerCancellation.quote)}:{}),intakeSnapshot:bookingIntakeSnapshot(record),id:record.bookingId,reference:record.reference,customerId:record.ownerUid||`guest:${canonicalHash(record.customer?.email||record.bookingId).slice(0,24)}`,service,propertySnapshot:clone({...property,city:normalizeLocalityLabel(property.city||'')}),scopeSnapshot:clone(d?.scopeSnapshot||{extras:[],notes:record.notes||'',selection}),price:clone(original),confirmedPrice:clone(d?.confirmedPrice||(record.confirmedAt?{totalCents:record.payment?.totalDueCents??record.quote?.totalCents??null,currency:'CHF',pricingVersion:record.quote?.pricingVersion||''}:null)),requestedStart:d?.requestedStart||start,confirmedStart:record.confirmedAt?start:null,proposedStart:d?.proposal?.start||null,status,paymentStatus,refundStatus,paidCents:paid,refundedCents:refunded,refundableAllowanceCents:refundableAllowance(record),locale:d?.locale||record.language,terms:{version:record.termsVersion,acceptedAt:new Date(record.termsAcceptance?.acceptedAt||record.termsAcceptedAt||record.createdAt).toISOString()},createdAt:new Date(record.createdAt).toISOString(),revision:record.revision,isTest:isTestBookingRecord(record),requiresCustomerAcceptance:d?.requiresCustomerAcceptance===true,legacy:!usesFullPrepayment(record),paymentDueAt:typeof record.payment?.paymentDueAt==="string"&&Number.isFinite(Date.parse(record.payment.paymentDueAt))?record.payment.paymentDueAt:null,immediatePayment:record.payment?.immediatePayment===true,...(typeof record.payment?.deadlineRule==="string"?{paymentDeadlineRule:record.payment.deadlineRule}:{}),billingMode:record.payment?.billingMode==='monthly'?'monthly':'single_visit',...(record.payment?.billingPeriod?{billingPeriod:record.payment.billingPeriod}:{})};
}
