import type {AdminAlert,Booking} from '../src/dashboard/types.ts';

const HOUR=3_600_000;
const validStamp=(value:unknown)=>typeof value==='string'&&value.trim()?Date.parse(value):NaN;
/** Only the authenticated server calls this projection. The browser renders its result;
 * it never decides whether a service, payment or request is urgent. */
export function buildDashboardAlerts(bookings:readonly Booking[],{now,mode}:{now:number;mode:'test'|'live'}):AdminAlert[]{
 if(!Number.isFinite(now)||!['test','live'].includes(mode))return[];
 const result:AdminAlert[]=[];
 for(const booking of bookings){
  if(booking.isTest!==(mode==='test')||!booking.id||!booking.reference)continue;
  if(booking.status==='confirmed'&&!booking.requiresCustomerAcceptance){
   const appointment=validStamp(booking.confirmedStart),until=appointment-now;
   const total=booking.confirmedPrice?.totalCents??booking.price.totalCents;
   if(until>0&&until<48*HOUR&&typeof total==='number'&&Number.isSafeInteger(total)&&total>0&&Number.isSafeInteger(booking.paidCents)&&booking.paidCents>=0&&booking.paidCents<total&&booking.paymentStatus!=='paid'){
    result.push({id:`unpaid_service_48h:${booking.id}`,kind:'unpaid_service_48h',bookingId:booking.id,reference:booking.reference,appointmentStart:new Date(appointment).toISOString(),canResendPaymentLink:!booking.legacy&&['awaiting_payment','failed'].includes(booking.paymentStatus)&&booking.refundStatus==='none'});
   }
  }
  if(['requested','date_proposed'].includes(booking.status)){
   const appointment=validStamp(booking.status==='date_proposed'?booking.proposedStart||booking.requestedStart:booking.requestedStart),until=appointment-now;
   if(until>0&&until<72*HOUR)result.push({id:`unconfirmed_request_72h:${booking.id}`,kind:'unconfirmed_request_72h',bookingId:booking.id,reference:booking.reference,appointmentStart:new Date(appointment).toISOString(),canResendPaymentLink:false});
  }
 }
 return result.sort((a,b)=>a.appointmentStart.localeCompare(b.appointmentStart)||a.id.localeCompare(b.id));
}
