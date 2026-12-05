import type {Booking,AdminWorkday} from '../src/dashboard/types.ts';
type AdminBookingPresentation=NonNullable<Booking['adminPresentation']>;
import {usesFullPrepayment} from '../src/booking/fullPrepayment.ts';
import {bookingAppointmentStart} from './customer-notifications.ts';
import {isTestBookingRecord,isTestCustomerIdentity} from './booking-classification.ts';

export const WORKDAY_TIME_ZONE='Europe/Zurich';
export function zurichCalendarDay(stamp:number|string){return new Intl.DateTimeFormat('sv-SE',{timeZone:WORKDAY_TIME_ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(stamp));}
export function operationalAppointment(record:any):string|null{
 const proposed=record.dashboard?.requiresCustomerAcceptance&&record.dashboard?.proposal?.start;
 const value=proposed||bookingAppointmentStart(record);
 return typeof value==='string'&&Number.isFinite(Date.parse(value))?new Date(value).toISOString():null;
}
export function archivedBooking(record:any){return record.dashboardAdmin?.archived===true;}
export function expiredUnconfirmed(record:any,now:number){
 if(record.confirmedAt&&!record.dashboard?.requiresCustomerAcceptance||['cancelled','completed','in_progress'].includes(record.status))return false;
 const date=operationalAppointment(record);return Boolean(date&&Date.parse(date)<=now);
}
export function canCompleteFixed(record:any){
 const total=record.dashboard?.confirmedPrice?.totalCents??record.payment?.totalDueCents??record.quote?.totalCents;
 return Boolean(usesFullPrepayment(record)&&!archivedBooking(record)&&!isTestBookingRecord(record)&&record.confirmedAt
  &&['confirmed','in_progress'].includes(record.status)&&!record.dashboard?.requiresCustomerAcceptance&&record.quote?.priceType==='fixed'
  &&Array.isArray(record.quote?.manualReviewReasons)&&record.quote.manualReviewReasons.length===0&&Number.isSafeInteger(total)&&total>0&&record.payment?.status==='paid'
  &&record.payment.amountPaidCents===total&&record.payment.refundedCents===0
  &&!(record.payment.refunds||[]).some((r:any)=>['creating','pending','unknown'].includes(r.status))
  &&!['queued','processing','unknown','failed'].includes(record.dashboard?.refundRequest?.status));
}
export function adminBookingPresentation(record:any,now:number):AdminBookingPresentation{
 const at=record.dashboardAdmin?.archivedAt;
 return{archived:archivedBooking(record),archivedAt:Number.isFinite(at)?new Date(at).toISOString():null,dateExpired:expiredUnconfirmed(record,now),canComplete:canCompleteFixed(record)};
}
/** Shared canonical operational chat classification. TEST identity labels are
 * checked on both the conversation and its existing Kraken profile. */
export function buildAdminUnansweredQueue(conversations:any[]|null,profiles:any[]):AdminWorkday['queues']['unanswered']{
 const profilesByUid=new Map(profiles.map(profile=>[profile.id,profile]));
 return conversations===null?null:conversations.filter(row=>row&&row.id===row.ownerUid&&row.needsReply===true&&row.isTest===false&&!isTestCustomerIdentity(row)&&!isTestCustomerIdentity(profilesByUid.get(row.ownerUid))).sort((a,b)=>String(a.updatedAt||'').localeCompare(String(b.updatedAt||''))||a.id.localeCompare(b.id)).map(row=>({conversationId:row.id,customerId:row.ownerUid,name:typeof row.name==='string'?row.name:'',updatedAt:typeof row.updatedAt==='string'?row.updatedAt:'',lastText:typeof row.lastText==='string'?row.lastText:''}));
}
/** A bounded metadata read may be absent independently of bookings. Never
 * pretend an unavailable chat queue means zero unanswered clients. */
export function buildAdminWorkday({records,bookings,conversations,profiles,mailIncidentBookingIds,now}:{records:any[];bookings:Booking[];conversations:any[]|null;profiles:any[];mailIncidentBookingIds:string[];now:number}):AdminWorkday{
 const today=zurichCalendarDay(now),tomorrowDate=new Date(today+'T12:00:00Z');tomorrowDate.setUTCDate(tomorrowDate.getUTCDate()+1);const tomorrow=tomorrowDate.toISOString().slice(0,10);
 const byId=new Map(records.map(record=>[record.bookingId,record]));
 const eligible=bookings.filter(booking=>{const record=byId.get(booking.id);return record&&!isTestBookingRecord(record)&&!archivedBooking(record);});
 const ordered=(rows:Booking[])=>rows.sort((a,b)=>(operationalAppointment(byId.get(a.id))||'').localeCompare(operationalAppointment(byId.get(b.id))||'')||a.id.localeCompare(b.id)).map(row=>row.id);
 const unconfirmed=ordered(eligible.filter(b=>['requested','date_proposed'].includes(b.status)&&!expiredUnconfirmed(byId.get(b.id),now)));
 const unpaid=ordered(eligible.filter(b=>{const record=byId.get(b.id),at=operationalAppointment(record),total=b.confirmedPrice?.totalCents??b.price.totalCents;return['confirmed','in_progress'].includes(b.status)&&!b.requiresCustomerAcceptance&&at&&zurichCalendarDay(at)>=today&&typeof total==='number'&&Number.isSafeInteger(total)&&total>0&&b.paidCents<total&&b.paymentStatus!=='paid'&&b.refundStatus==='none';}));
 const servicesTodayTomorrow=ordered(eligible.filter(b=>{const at=operationalAppointment(byId.get(b.id));return['confirmed','in_progress'].includes(b.status)&&at&&[today,tomorrow].includes(zurichCalendarDay(at));}));
 const agendaBookingIds=ordered(eligible.filter(b=>b.status!=='cancelled'&&!expiredUnconfirmed(byId.get(b.id),now)&&Boolean(operationalAppointment(byId.get(b.id)))));
 const allowedIds=new Set(eligible.map(b=>b.id)),incidents=[...new Set(mailIncidentBookingIds)].filter(id=>allowedIds.has(id)).sort();
 const unanswered=buildAdminUnansweredQueue(conversations,profiles);
 return{version:1,generatedAt:new Date(now).toISOString(),timeZone:WORKDAY_TIME_ZONE,today,tomorrow,counts:{unconfirmed:unconfirmed.length,unpaid:unpaid.length,unanswered:unanswered===null?null:unanswered.length,servicesTodayTomorrow:servicesTodayTomorrow.length},queues:{unconfirmed,unpaid,unanswered,servicesTodayTomorrow},agendaBookingIds,mailIncidentBookingIds:incidents};
}
