import type { Booking, CancellationPreview, CleaningPreferences, Gateway, Property, Scope, ServiceId } from '../../src/dashboard/types';
import { WorkflowValidationError } from './workflowCopy';

export const preferenceExtras = (service:ServiceId):string[] => ['regular','deep'].includes(service)?['oven','fridge']:[];
export const emptyPreferences = ():CleaningPreferences => ({extras:[],includedAreas:[],excludedAreas:[],frequency:'once',important:''});
export function cleanAreas(areas:readonly string[] = []) { return [...new Set(areas.map(value=>value.trim()).filter(Boolean))]; }
export function cleanScope(scope:Scope):Scope {
  return {extras:[...scope.extras],notes:scope.notes,...(scope.selection?{selection:structuredClone(scope.selection)}:{}),
    ...(scope.includedAreas?{includedAreas:cleanAreas(scope.includedAreas)}:{}),...(scope.excludedAreas?{excludedAreas:cleanAreas(scope.excludedAreas)}:{}),
    ...(scope.important!==undefined?{important:scope.important}:{}),...(scope.frequency?{frequency:scope.frequency}:{})};
}
export function scopeFromProperty(property?:Property):Scope {
  const p=property?.preferences;if(!p)return {extras:[],notes:''};
  const scope:Scope={extras:[...p.extras],notes:'',includedAreas:[...p.includedAreas],excludedAreas:[...p.excludedAreas],important:p.important,frequency:p.frequency,...(p.selection?{selection:structuredClone(p.selection)}:{})};
  if(scope.selection?.service==='regular')scope.selection.frequency=p.frequency;
  return scope;
}
export function cleanPreferences(p:CleaningPreferences,property?:Pick<Property,'type'|'rooms'|'areaM2'|'bathrooms'>):CleaningPreferences {
  const selection=p.selection?structuredClone(p.selection):undefined;
  if(selection?.service==='regular'&&selection.cleaningKind==='deep'&&p.frequency!=='once')throw new WorkflowValidationError('deepFrequencyInfo');
  if(selection?.service==='regular'){selection.oven=p.extras.includes('oven');selection.fridge=p.extras.includes('fridge');selection.frequency=p.frequency;}
  if(selection?.service==='construction'&&property)selection.areaM2=property.areaM2;
  if(selection?.service==='endOfTenancy'&&property)Object.assign(selection,{propertyType:property.type,rooms:property.rooms,areaM2:property.areaM2,bathrooms:property.bathrooms});
  return {...p,extras:[...new Set(p.extras)],includedAreas:cleanAreas(p.includedAreas),excludedAreas:cleanAreas(p.excludedAreas),important:p.important.trim(),...(selection?{selection}:{})};
}
/** Creates an empty quantified form only after the user explicitly selects it. */
export function createMeasuredSelection(service:ServiceId,scope:Scope,property?:Pick<Property,'type'|'rooms'|'areaM2'|'bathrooms'>):Scope['selection'] {
  if(service==='deep'&&(scope.frequency??'once')!=='once')return undefined;
  if(service==='regular'||service==='deep')return {service:'regular',frequency:scope.frequency??'once',cleaningKind:service,hours:0,ironingHours:0,materials:false,oven:scope.extras.includes('oven'),fridge:scope.extras.includes('fridge')};
  if(service==='windows')return {service:'windows',standard:0,double:0,balconyDoors:0,roof:0,slatBlinds:0,rollerShutters:0,difficultAccess:false,winterGarden:false};
  if(service==='construction'&&property)return {service:'construction',mode:'area',level:'light',areaM2:property.areaM2,hours:0,cementM2:0,filmWindows:0,slatBlinds:0,extraArea:false};
  if(service==='moveout'&&property)return {service:'endOfTenancy',mode:'fixed',propertyType:property.type,rooms:property.rooms,areaM2:property.areaM2,bathrooms:property.bathrooms,hours:0,guestWcs:0,slatBlinds:0,rollerShutters:0,smallBalconies:0,largeBalconies:0,storageRooms:0,garages:0,carpetRooms:0,heavySoiling:false};
  return undefined;
}
/** Sends the exact reviewed server amounts. This helper never computes a refund. */
export async function submitReviewedCancellation(gateway:Gateway,booking:Booking,preview:CancellationPreview,reason:string,confirmed:boolean,key:string) {
  if(!gateway.cancelBooking)throw new WorkflowValidationError('unavailable');
  if(!confirmed||reason.trim().length<3)throw new WorkflowValidationError('reviewRequired');
  if(!preview.allowed||preview.bookingId!==booking.id||preview.bookingRevision!==booking.revision||preview.currency!=='CHF'||![preview.refundCents,preview.retainedCents].every(value=>Number.isSafeInteger(value)&&value>=0))throw new WorkflowValidationError('previewChanged');
  await gateway.cancelBooking(booking.id,preview.bookingRevision,{reason:reason.trim(),refundCents:preview.refundCents,retainedCents:preview.retainedCents},key);
}
export function workflowIdempotencyKey(keys:Map<string,string>,payload:unknown) {
  const signature=JSON.stringify(payload);let key=keys.get(signature);if(!key){key=crypto.randomUUID();keys.set(signature,key);}return key;
}
export function parseWorkflowAmount(value:string) {
  if(!/^\d{1,7}(?:[.,]\d{1,2})?$/.test(value.trim()))throw new WorkflowValidationError('amountInvalid');
  const [whole,fraction='']=value.trim().replace(',','.').split('.'),cents=Number(whole)*100+Number(fraction.padEnd(2,'0'));
  if(!Number.isSafeInteger(cents)||cents<=0)throw new WorkflowValidationError('amountInvalid');return cents;
}
export function zurichDateInput(iso:string) {
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Zurich',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(iso)).map(part=>[part.type,part.value]));
  return parts.year+'-'+parts.month+'-'+parts.day+'T'+parts.hour+':'+parts.minute;
}
export function zurichInputDate(value:string) {
  const match=value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);if(!match)throw new WorkflowValidationError('invalidDate');
  const [,year,month,day,hour,minute]=match.map(Number),wall=Date.UTC(year,month-1,day,hour,minute);
  const candidates=[1,2].map(offset=>new Date(wall-offset*3600000).toISOString()).filter(iso=>zurichDateInput(iso)===value);
  if(candidates.length!==1)throw new WorkflowValidationError('invalidDate');return candidates[0];
}
export function whatsAppLink(phone:string,message:string):string|null {
  if(!/^\+?[\d\s().-]{7,40}$/.test(phone.trim()))return null;let digits=phone.replace(/\D/g,'');if(digits.startsWith('00'))digits=digits.slice(2);
  if(!/^[1-9]\d{6,14}$/.test(digits)||!message.trim())return null;return 'https://wa.me/'+digits+'?text='+encodeURIComponent(message.trim());
}
export async function validateWorkflowDownload(blob:Blob,type:'pdf'|'csv') {
  if(!(blob instanceof Blob)||blob.size===0)throw new WorkflowValidationError('downloadError');
  const mime=blob.type.split(';')[0].toLowerCase(),prefix=await blob.slice(0,512).text();
  if(type==='pdf'&&(mime!=='application/pdf'||!prefix.startsWith('%PDF-')))throw new WorkflowValidationError('downloadError');
  if(type==='csv'&&(!['text/csv','application/csv'].includes(mime)||/^\s*(?:<!doctype|<html)/i.test(prefix.replace(/^\uFEFF/,''))))throw new WorkflowValidationError('downloadError');
}
export async function downloadWorkflowFile(blob:Blob,filename:string,type:'pdf'|'csv') {
  await validateWorkflowDownload(blob,type);const url=URL.createObjectURL(blob),anchor=document.createElement('a');anchor.href=url;anchor.download=filename.replace(/[^a-zA-Z0-9._-]/g,'_');document.body.append(anchor);anchor.click();anchor.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}
