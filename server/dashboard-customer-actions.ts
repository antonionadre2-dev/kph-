import type {CustomerCancellationQuote} from '../src/dashboard/types.ts';
import {DashboardError,canonicalHash} from './dashboard-domain.ts';
import {bookingAppointmentStart} from './customer-notifications.ts';
import {usesFullPrepayment,cancellationRefundQuote} from '../src/booking/fullPrepayment.ts';
export function customerBooking(record:any,actor:any,mode:string){
 if(!actor?.verified||actor.admin)throw new DashboardError('FORBIDDEN',403);
 if(!record||record.ownerUid!==actor.uid||record.mode!==mode)throw new DashboardError('NOT_FOUND',404);
 return record;
}
/** Browser-supplied amounts never participate in the cancellation entitlement. */
export function customerCancellationQuote(record:any,now:number):CustomerCancellationQuote{
 let start:string|null=null;try{start=bookingAppointmentStart(record)||null;}catch{/* Legacy dates require review. */}
 let reason:string|null=null;
 if(!usesFullPrepayment(record))reason='MANUAL_REVIEW_REQUIRED';
 else if(['cancelled','completed','in_progress'].includes(record.status)||record.dashboardExecution?.startedAt)reason='CANCELLATION_NOT_ALLOWED';
 else if(!start||Date.parse(start)<=now)reason='CANCELLATION_NOT_ALLOWED';
 else if(record.checkout&&['creating','unknown'].includes(record.checkout.status)||['pending','reconciliation_required','disputed','chargeback'].includes(record.payment?.status)||record.payment?.refunds?.some((r:any)=>['queued','processing','unknown'].includes(r.status))||record.dashboard?.refundRequest&&['queued','processing','unknown'].includes(record.dashboard.refundRequest.status))reason='PAYMENT_REVIEW_REQUIRED';
 const paid=record.payment?.amountPaidCents,refunded=record.payment?.refundedCents,total=record.workSettlement?.finalTotalCents??record.payment?.totalDueCents??record.quote?.totalCents;
 if(![paid,refunded,total].every(v=>Number.isSafeInteger(v)&&v>=0)||refunded>paid)reason='PAYMENT_REVIEW_REQUIRED';
 const financial=reason?{refundPercent:0,refundCents:0,retainedCents:0,paidCents:Number.isSafeInteger(paid)?paid:0,alreadyRefundedCents:Number.isSafeInteger(refunded)?refunded:0}:cancellationRefundQuote(record,Date.parse(start!),now);
 const value={bookingId:record.bookingId,revision:record.revision,eligible:reason===null,reason,termsVersion:record.termsVersion||'',...financial,appointmentStart:start,calculatedAt:new Date(now).toISOString()};
 return{...value,quoteId:canonicalHash({...value,calculatedAt:undefined})};
}
