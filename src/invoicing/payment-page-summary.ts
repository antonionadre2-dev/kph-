import {CURRENT_APPOINTMENT_POLICY} from '../booking/appointmentPolicy.ts';
/** Authorized, invoice-bound facts only; absent fields never imply a guarantee. */
export interface InvoicePaymentSummary {
  version: 1;
  firstVisit?: true;
  currentTerms?: true;
  cancellation?: {freeUntil: string; freeWindowEnded: boolean};
  handover?: {at: string; cleaningEndsAt: string; withinGuaranteeWindow: true};
  includedScope?: {version:'kraken-eot-included-2026-12-09-v1';language:'de'|'en'|'es'|'pt'|'it'|'fr';items:string[];standardWindow:string};
}
const iso = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value));
/** Reject malformed or unrecognised proof rather than displaying plausible copy. */
export function checkedPaymentSummary(value: unknown): InvoicePaymentSummary | undefined {
  if(value===undefined)return undefined;
  const v=value as InvoicePaymentSummary;
  if(!v||v.version!==1||Object.keys(v).some(key=>!['version','firstVisit','currentTerms','cancellation','handover','includedScope'].includes(key))
    ||v.firstVisit!==undefined&&v.firstVisit!==true||v.currentTerms!==undefined&&v.currentTerms!==true)throw new Error('INVALID_PAYMENT_SUMMARY');
  if(v.cancellation&&(!v.currentTerms||!iso(v.cancellation.freeUntil)||typeof v.cancellation.freeWindowEnded!=='boolean'
    ||Object.keys(v.cancellation).some(key=>!['freeUntil','freeWindowEnded'].includes(key))))throw new Error('INVALID_PAYMENT_SUMMARY');
  if(v.handover&&(!v.currentTerms||!iso(v.handover.at)||!iso(v.handover.cleaningEndsAt)||v.handover.withinGuaranteeWindow!==true
    ||Date.parse(v.handover.at)<Date.parse(v.handover.cleaningEndsAt)
    ||Date.parse(v.handover.at)-Date.parse(v.handover.cleaningEndsAt)>CURRENT_APPOINTMENT_POLICY.handoverHours*3_600_000
    ||Object.keys(v.handover).some(key=>!['at','cleaningEndsAt','withinGuaranteeWindow'].includes(key))))throw new Error('INVALID_PAYMENT_SUMMARY');
  const scope=v.includedScope;
  if(scope&&(scope.version!=='kraken-eot-included-2026-12-09-v1'||!['de','en','es','pt','it','fr'].includes(scope.language)
    ||!Array.isArray(scope.items)||scope.items.length!==4||scope.items.some(item=>typeof item!=='string'||!item.trim()||item.length>500)
    ||typeof scope.standardWindow!=='string'||!scope.standardWindow.trim()||scope.standardWindow.length>500))throw new Error('INVALID_PAYMENT_SUMMARY');
  return {version:1,...(v.firstVisit?{firstVisit:true}:{}),...(v.currentTerms?{currentTerms:true}:{}),
    ...(v.cancellation?{cancellation:{...v.cancellation}}:{}),...(v.handover?{handover:{...v.handover}}:{}),
    ...(scope?{includedScope:{version:scope.version,language:scope.language,items:[...scope.items],standardWindow:scope.standardWindow}}:{})};
}
