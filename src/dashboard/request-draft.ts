import type {Locale,Scope,ServiceId} from './types';
export interface CustomerRequestDraftSeed {propertyId?:string;service?:ServiceId;scope?:Scope;locale?:Locale;date?:string;time?:string;photoIds?:string[]}
export const CUSTOMER_REQUEST_DRAFT_PREFIX='kraken.customer-request-draft.v1:';
export const CUSTOMER_REQUEST_DRAFT_TTL_MS=24*60*60*1000;
const services=['windows','regular','deep','moveout','construction','moving'],locales=['de','en','es','pt','it','fr'];
const uid=(value:string)=>/^[A-Za-z0-9_-]{1,128}$/.test(value),photo=(value:unknown)=>typeof value==='string'&&/^[a-f0-9]{32}$/.test(value);
const selectionKeys:Record<string,readonly string[]>={regular:['service','frequency','hours','cleaningKind','materials','oven','fridge','ironingHours'],endOfTenancy:['service','mode','propertyType','rooms','areaM2','hours','bathrooms','guestWcs','slatBlinds','rollerShutters','smallBalconies','largeBalconies','storageRooms','garages','carpetRooms','heavySoiling'],construction:['service','mode','level','areaM2','hours','cementM2','filmWindows','slatBlinds','extraArea'],windows:['service','standard','double','balconyDoors','roof','slatBlinds','rollerShutters','difficultAccess','winterGarden'],moving:['service','mode','team','estimatedHours','additionalHelpers','rooms','distanceKm','originFloor','originLift','destinationFloor','destinationLift','largeWardrobes','disposalM3','boxes','piano','safe','furnitureLift','cleaning','sameAddress','details']};
function selectionValid(value:any,child=false):boolean{
 if(!value||typeof value!=='object'||Array.isArray(value)||!selectionKeys[value.service]||child&&value.service!=='endOfTenancy')return false;
 return Object.entries(value).every(([key,item])=>selectionKeys[value.service].includes(key)&&(key==='cleaning'?selectionValid(item,true):typeof item==='number'?Number.isFinite(item):typeof item==='boolean'||typeof item==='string'&&item.length<=2000));
}
const storage=()=>{try{return typeof sessionStorage==='undefined'?null:sessionStorage;}catch{return null;}};
function validate(value:any):value is CustomerRequestDraftSeed{
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!['propertyId','service','scope','locale','date','time','photoIds'].includes(key)))return false;
 if(value.propertyId!==undefined&&(typeof value.propertyId!=='string'||!uid(value.propertyId)))return false;
 if(value.service!==undefined&&!services.includes(value.service)||value.locale!==undefined&&!locales.includes(value.locale))return false;
 if(value.date!==undefined&&(typeof value.date!=='string'||value.date!==''&&!/^\d{4}-\d{2}-\d{2}$/.test(value.date))||value.time!==undefined&&(typeof value.time!=='string'||value.time!==''&&!/^\d{2}:\d{2}$/.test(value.time)))return false;
 if(value.photoIds!==undefined&&(!Array.isArray(value.photoIds)||value.photoIds.length>12||!value.photoIds.every(photo)||new Set(value.photoIds).size!==value.photoIds.length))return false;
 if(value.scope!==undefined){const scope=value.scope;if(!scope||typeof scope!=='object'||Array.isArray(scope)||Object.keys(scope).some(key=>!['notes','extras','selection'].includes(key))||typeof scope.notes!=='string'||scope.notes.length>2000||!Array.isArray(scope.extras)||scope.extras.length>20||scope.extras.some((extra:unknown)=>typeof extra!=='string'||extra.length>100))return false;if(scope.selection!==undefined&&!selectionValid(scope.selection))return false;}
 return true;
}
/** A per-account, short-lived form draft. Quotes, prices, acceptance and credentials are never stored. */
export function saveCustomerRequestDraft(ownerUid:string,seed:CustomerRequestDraftSeed,now=Date.now()){
 if(!uid(ownerUid)||!validate(seed)||!Number.isSafeInteger(now))return false;const store=storage();if(!store)return false;
 try{const value=JSON.stringify({version:1,ownerUid,savedAt:now,seed});if(value.length>32768)return false;store.setItem(CUSTOMER_REQUEST_DRAFT_PREFIX+ownerUid,value);return true;}catch{return false;}
}
export function readCustomerRequestDraft(ownerUid:string,ownedPropertyIds:readonly string[],now=Date.now()):CustomerRequestDraftSeed|null{
 if(!uid(ownerUid))return null;const store=storage();if(!store)return null;const key=CUSTOMER_REQUEST_DRAFT_PREFIX+ownerUid;
 try{const text=store.getItem(key);if(!text)return null;if(text.length>32768)throw Error();const value=JSON.parse(text);if(value?.version!==1||value.ownerUid!==ownerUid||!Number.isSafeInteger(value.savedAt)||value.savedAt>now+10000||now-value.savedAt>=CUSTOMER_REQUEST_DRAFT_TTL_MS||!validate(value.seed)||value.seed.propertyId&&!ownedPropertyIds.includes(value.seed.propertyId))throw Error();return value.seed;}catch{try{store.removeItem(key);}catch{}return null;}
}
/** Sign-out can run during a data outage. Checking for unsent data must not
 * discard a draft simply because its home list could not be loaded. */
export function hasCustomerRequestDraft(ownerUid:string,now=Date.now()){
 if(!uid(ownerUid))return false;try{const text=storage()?.getItem(CUSTOMER_REQUEST_DRAFT_PREFIX+ownerUid);if(!text||text.length>32768)return false;const value=JSON.parse(text);return value?.version===1&&value.ownerUid===ownerUid&&Number.isSafeInteger(value.savedAt)&&value.savedAt<=now+10000&&now-value.savedAt<CUSTOMER_REQUEST_DRAFT_TTL_MS&&validate(value.seed);}catch{return false;}
}
export function clearCustomerRequestDraft(ownerUid:string){try{if(uid(ownerUid))storage()?.removeItem(CUSTOMER_REQUEST_DRAFT_PREFIX+ownerUid);}catch{}}
export function clearAllCustomerRequestDrafts(){const store=storage();if(!store)return;try{for(let index=store.length-1;index>=0;index--){const key=store.key(index);if(key?.startsWith(CUSTOMER_REQUEST_DRAFT_PREFIX))store.removeItem(key);}}catch{}}
