import {useEffect,useRef,useState} from 'react';
import type {BookingSelection,PriceQuote} from '../src/booking/pricing';
import {HANDOVER_LIMIT_HOURS,zurichDateAndTime} from '../src/booking/handover';
import {bookingText} from '../src/booking/uiCopy';
import {checkedCleaningAvailability,handoverExtras,handoverIsFuture,type HandoverDraft,type PublicCleaningSlot} from '../src/booking/handoverUi';
import './handover-availability.css';
export default function HandoverAvailability({language,value,scopeKey,selection,quote,postalCode,city,selected,onChange,onSelect,disabled=false,autoConfirm=false}:{language:string;value:HandoverDraft;scopeKey:string;selection:BookingSelection;quote:PriceQuote|null;postalCode:string;city:string;selected:PublicCleaningSlot|null;onChange(value:HandoverDraft):void;onSelect(slot:PublicCleaningSlot):void;disabled?:boolean;autoConfirm?:boolean}){
 const t=(key:string)=>bookingText(language,key,{hours:HANDOVER_LIMIT_HOURS});
 const [result,setResult]=useState<{key:string;slots:PublicCleaningSlot[];reason:string|null}|null>(null),[loading,setLoading]=useState(false),[failed,setFailed]=useState(false),[attempt,setAttempt]=useState(0);
 const valid=handoverIsFuture(value),ready=!value.unknown&&valid&&/^[1-9]\d{3}$/.test(postalCode.trim())&&city.trim().length>=2;
 const latest=useRef(value);latest.current=value;
 useEffect(()=>{
  setResult(null);setFailed(false);setLoading(false);if(!ready)return;
  let active=true;const controller=new AbortController(),timeout=setTimeout(()=>{controller.abort();if(active){setFailed(true);setLoading(false);}},12000);
  const timer=setTimeout(()=>{setLoading(true);const p=new URLSearchParams({handoverDate:value.date,handoverTime:value.time,postalCode:postalCode.trim(),city:city.trim(),rooms:String((selection as any).rooms),areaM2:String((selection as any).areaM2),bathrooms:String((selection as any).bathrooms),extras:handoverExtras(quote)?'1':'0'});
   void fetch('/api/booking/availability?'+p.toString(),{method:'GET',credentials:'same-origin',cache:'no-store',redirect:'error',signal:controller.signal}).then(async response=>{if(!response.ok)throw Error('AVAILABILITY_UNAVAILABLE');return checkedCleaningAvailability(await response.json(),latest.current);}).then(data=>{if(!controller.signal.aborted)setResult({key:scopeKey,...data});}).catch(()=>{if(active)setFailed(true);}).finally(()=>{if(active)setLoading(false);clearTimeout(timeout);});
  },250);
  return()=>{active=false;clearTimeout(timer);clearTimeout(timeout);controller.abort();};
 },[scopeKey,ready,attempt]);
 const current=result?.key===scopeKey?result:null;
 const reason=current?.reason==='service_does_not_fit'?'handoverNoFit':current?.reason==='area_unverified'?'handoverArea':current?.reason==='no_work_window'?'handoverNoWindow':'handoverUnavailable';
 return <section className="kr-handover" aria-labelledby="kr-handover-title"><h3 id="kr-handover-title">{t('handoverTitle')}</h3><p>{t('handoverHint')}</p>
  <label className="kr-handover-choice"><input type="checkbox" checked={value.unknown} disabled={disabled} onChange={e=>onChange({...value,unknown:e.target.checked,flexible:e.target.checked})}/><span>{t('handoverUnknown')}</span></label>
  {!value.unknown&&<div className="kr-calc-fields"><div className="kr-calc-field"><label htmlFor="kr-calc-handover-date">{t('handoverDate')}</label><input id="kr-calc-handover-date" type="date" required min={zurichDateAndTime(Date.now()).date} value={value.date} disabled={disabled} onChange={e=>onChange({...value,date:e.target.value,flexible:false})}/></div><div className="kr-calc-field"><label htmlFor="kr-calc-handover-time">{t('handoverTime')}</label><input id="kr-calc-handover-time" type="time" required value={value.time} disabled={disabled} onChange={e=>onChange({...value,time:e.target.value,flexible:false})}/></div></div>}
  {!value.unknown&&value.date&&value.time&&!valid&&<p className="kr-calc-alert" role="alert">{t('invalidDate')}</p>}
  {loading&&<p role="status">{t('handoverLoading')}</p>}
  {!value.unknown&&ready&&!loading&&current&&current.slots.length>0&&<fieldset className="kr-handover-slots" disabled={disabled}><legend>{t('handoverChoose')}</legend>{current.slots.map(slot=><label key={slot.startsAt} className="kr-handover-slot"><input type="radio" name="handover-cleaning-slot" checked={!value.flexible&&selected?.startsAt===slot.startsAt} onChange={()=>onSelect(slot)}/><span><strong>{new Intl.DateTimeFormat(language==='de'?'de-CH':language,{timeZone:'Europe/Zurich',dateStyle:'medium'}).format(new Date(slot.startsAt))}</strong><span>{slot.time}–{zurichDateAndTime(slot.endsAt).time}</span></span></label>)}</fieldset>}
  {!value.unknown&&ready&&!loading&&(failed||current&&!current.slots.length)&&<p role="status">{t(failed?'handoverUnavailable':reason)}</p>}
  {failed&&<button className="kr-calc-secondary" type="button" disabled={disabled} onClick={()=>setAttempt(n=>n+1)}>{t('retry')}</button>}
  <label className="kr-handover-choice"><input type="checkbox" checked={value.unknown||value.flexible} disabled={disabled||value.unknown} onChange={e=>onChange({...value,flexible:e.target.checked})}/><span>{t('handoverFlexible')}</span></label>
  {value.flexible||value.unknown
   ? <p className="kr-calc-inline-note">{t('handoverPending')}</p>
   : <p className="kr-calc-hint">{t(autoConfirm?'autoConfirmSlotHint':'handoverNoHold')}</p>}
 </section>;
}
