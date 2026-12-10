import type { BookingSelection, PriceQuote } from './pricing';
import { handoverInstant, zurichDateAndTime, fitsHandover } from './handover';
export interface HandoverDraft { date:string; time:string; unknown:boolean; flexible:boolean }
export interface PublicCleaningSlot { date:string; time:string; startsAt:string; endsAt:string }
export const emptyHandover: HandoverDraft={date:'',time:'',unknown:false,flexible:false};
export function readHandoverDraft(value:unknown):HandoverDraft|undefined {
  if(!value||typeof value!=='object'||Array.isArray(value))return undefined;
  const v=value as Record<string,unknown>;
  if(typeof v.unknown!=='boolean'||typeof v.flexible!=='boolean'||typeof v.date!=='string'||typeof v.time!=='string')return undefined;
  if(v.date!==''&&!/^\d{4}-\d{2}-\d{2}$/.test(v.date)||v.time!==''&&!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v.time))return undefined;
  return v.unknown?{date:'',time:'',unknown:true,flexible:true}:{date:v.date,time:v.time,unknown:false,flexible:v.flexible};
}
export function handoverScopeKey(value:HandoverDraft,selection:BookingSelection|null,postalCode:string,city:string):string {
  return JSON.stringify([value.date,value.time,value.unknown,selection,postalCode.trim(),city.trim()]);
}
export function handoverExtras(quote:PriceQuote|null):boolean { return !!quote?.lines.some(line=>!['eot-package','eot-extra-area'].includes(line.id)); }
export function handoverIsFuture(value:HandoverDraft,now=Date.now()):boolean {
  if(value.unknown)return true;
  try{return Date.parse(handoverInstant(value.date,value.time))>now;}catch{return false;}
}
export function handoverPayload(value:HandoverDraft){return value.unknown?{unknown:true as const,flexible:true as const}:{date:value.date,time:value.time,...(value.flexible?{flexible:true as const}:{})};}
export function checkedCleaningAvailability(value:unknown,handover:HandoverDraft):{slots:PublicCleaningSlot[];reason:string|null}{
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('INVALID_AVAILABILITY');
  const v=value as any, reasons=[null,'no_work_window','service_does_not_fit','not_configured','area_unverified'];
  if(!Array.isArray(v.slots)||v.slots.length>100||!reasons.includes(v.reason))throw Error('INVALID_AVAILABILITY');
  const at=handoverInstant(handover.date,handover.time),seen=new Set<string>();
  const slots=v.slots.map((s:any)=>{
    if(!s||typeof s!=='object'||typeof s.startsAt!=='string'||typeof s.endsAt!=='string'||!/Z$/.test(s.startsAt)||!/Z$/.test(s.endsAt)
      ||!Number.isFinite(Date.parse(s.startsAt))||!Number.isFinite(Date.parse(s.endsAt))||!fitsHandover(s.startsAt,s.endsAt,at)||seen.has(s.startsAt))throw Error('INVALID_AVAILABILITY');
    const local=zurichDateAndTime(s.startsAt);if(s.date!==local.date||s.time!==local.time)throw Error('INVALID_AVAILABILITY');
    seen.add(s.startsAt);return{date:s.date,time:s.time,startsAt:s.startsAt,endsAt:s.endsAt};
  });
  if(slots.length&&v.reason!==null)throw Error('INVALID_AVAILABILITY');
  return{slots,reason:v.reason};
}
