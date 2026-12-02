import type { Booking, Property, Scope, ServiceId } from '../../src/dashboard/types';
import { calculatePrice, defaultSelection, getRegularMinimumHours, type BookingSelection } from '../../src/booking/pricing';
import { BUSINESS_HOURS } from '../../src/config/business-hours.mjs';

export function customerBookingDate(booking: Booking) {
  if (booking.requiresCustomerAcceptance || booking.status === 'date_proposed') return {label:'Fecha propuesta · pendiente de aceptar',start:booking.proposedStart ?? booking.confirmedStart ?? booking.requestedStart};
  return booking.confirmedStart ? {label:'Fecha confirmada',start:booking.confirmedStart} : {label:'Fecha solicitada',start:booking.requestedStart};
}
export function pastUnconfirmedBooking(booking: Booking, now=Date.now()) {
  return booking.status === 'requested' && !booking.confirmedStart && Number.isFinite(Date.parse(booking.requestedStart)) && Date.parse(booking.requestedStart) < now;
}
export function nextCustomerBooking(bookings: Booking[], now=Date.now()) {
  return bookings.filter(booking=>!['completed','cancelled'].includes(booking.status) && Date.parse(customerBookingDate(booking).start)>=now)
    .sort((a,b)=>Date.parse(customerBookingDate(a).start)-Date.parse(customerBookingDate(b).start))[0];
}
export function customerBookingState(booking: Booking, now=Date.now()) {
  if (booking.refundedCents>0) return booking.refundedCents<booking.paidCents ? 'Devuelto parcialmente' : 'Reembolsado';
  if (booking.status==='cancelled') return 'Cancelado';
  if (booking.status==='completed') return 'Completado';
  if (pastUnconfirmedBooking(booking,now)) return 'Fecha solicitada vencida';
  if (booking.paymentStatus==='paid') return 'Pagado';
  if (booking.status==='confirmed'&&!booking.requiresCustomerAcceptance) return 'Fecha confirmada · pendiente de pago';
  return 'Solicitud recibida';
}
export function scopeHasQuantities(scope: Scope) {
  return Boolean(scope.selection && Object.values(scope.selection).some(value=>typeof value==='number'&&value>0||value===true));
}
export function swissParts(date: Date) {
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:BUSINESS_HOURS.timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date);
  const get=(type:string)=>parts.find(part=>part.type===type)?.value??'';
  return {year:get('year'),month:get('month'),day:get('day'),hour:get('hour'),minute:get('minute')};
}
export function customerDateBoundary(now=Date.now(),offsetDays=0) { const p=swissParts(new Date(now+offsetDays*86400000));return `${p.year}-${p.month}-${p.day}`; }
export function customerRequestedDate(date:string,time:string,now=Date.now()) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^\d{2}:\d{2}$/.test(time)||date<customerDateBoundary(now)||date>customerDateBoundary(now,366)||time<BUSINESS_HOURS.opens||time>BUSINESS_HOURS.closes||Number(time.slice(3))%30!==0) throw Error('Seleccione una fecha disponible y una hora entre las 09:00 y las 19:00, en intervalos de 30 minutos.');
  const [year,month,day]=date.split('-').map(Number),[hour,minute]=time.split(':').map(Number),target=Date.UTC(year,month-1,day,hour,minute);
  let candidate=target;
  for(let attempt=0;attempt<3;attempt++){const p=swissParts(new Date(candidate));candidate+=target-Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute);}
  const p=swissParts(new Date(candidate));
  if(`${p.year}-${p.month}-${p.day}`!==date||`${p.hour}:${p.minute}`!==time||candidate<=now||candidate>now+366*86400000)throw Error('Seleccione una fecha disponible y una hora entre las 09:00 y las 19:00, en intervalos de 30 minutos.');
  return new Date(candidate).toISOString();
}
/** Uses only an explicit selection or the actual saved home; never invents quantities. */
export function customerPricePreview(service:ServiceId,scope:Scope,property?:Property) {
  let selection=scope.selection;
  if(!selection&&service==='moveout'&&property)selection={...defaultSelection('endOfTenancy'),propertyType:property.type,rooms:property.rooms,areaM2:property.areaM2,bathrooms:property.bathrooms};
  if(!selection)return null;
  try{return calculatePrice(selection);}catch{return null;}
}
export function customerSelection(service:ServiceId,property?:Property):BookingSelection|undefined {
  if(service==='regular'||service==='deep')return {...defaultSelection('regular'),cleaningKind:service,frequency:service==='deep'?'once':'weekly',hours:service==='deep'?getRegularMinimumHours({frequency:'once',cleaningKind:'deep'}):defaultSelection('regular').hours};
  if(service==='windows')return {...defaultSelection('windows'),standard:0,double:0};
  if(service==='moving')return defaultSelection('moving');
  if(service==='construction')return {...defaultSelection('construction'),areaM2:property?.areaM2??0};
  if(property)return {...defaultSelection('endOfTenancy'),propertyType:property.type,rooms:property.rooms,areaM2:property.areaM2,bathrooms:property.bathrooms};
}
export function customerDeliveryLabel(delivery:string) {return delivery==='delivered'?'Entregado':['failed','bounced'].includes(delivery)?'No entregado · nos pondremos en contacto':'';}
