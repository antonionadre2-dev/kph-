import crypto from 'node:crypto';
import type {BookingIntakeSnapshot,ServiceId,Locale} from '../src/dashboard/types.ts';

const clone=<T>(value:T):T=>JSON.parse(JSON.stringify(value));
const string=(value:unknown):string|null=>typeof value==='string'&&value.trim()?value.trim():null;
const positive=(value:unknown):number|null=>typeof value==='number'&&Number.isFinite(value)&&value>0?value:null;
const boolean=(value:unknown):boolean|null=>typeof value==='boolean'?value:null;
const languages=['de','en','es','pt','it','fr'];
export function intakeServiceId(record:any):ServiceId {
 const selection=record.selection||record.dashboard?.scopeSnapshot?.selection||{};
 const service=record.dashboard?.service||(selection.service==='endOfTenancy'?'moveout':selection.service==='regular'&&selection.cleaningKind==='deep'?'deep':selection.service);
 return ['windows','regular','deep','moveout','moving','construction'].includes(service)?service:'moving';
}
/** Takes only canonical, already validated record data. A legacy fallback never
 * reads today's profile or home and never fabricates missing boolean values. */
export function bookingIntakeSnapshot(record:any,source:'public'|'account'|'legacy'='legacy'):BookingIntakeSnapshot {
 if(record.intakeSnapshot?.version===1)return clone(record.intakeSnapshot);
 const property=record.dashboard?.propertySnapshot,scope=record.dashboard?.scopeSnapshot;
 const selection=scope?.selection||record.selection||null,customer=record.customer||{};
 const locale=(languages.includes(record.dashboard?.locale||record.language)?record.dashboard?.locale||record.language:'de') as Locale;
 const extras=new Set<string>((Array.isArray(scope?.extras)?scope.extras:[]).filter((value:unknown)=>typeof value==='string'));
 const extraKeys=['oven','fridge','ironingHours','guestWcs','slatBlinds','rollerShutters','smallBalconies','largeBalconies','storageRooms','garages','carpetRooms','heavySoiling','cementM2','filmWindows','extraArea','difficultAccess','winterGarden','additionalHelpers','largeWardrobes','disposalM3','boxes','piano','safe','furnitureLift','cleaning'];
 for(const key of extraKeys){const value=selection?.[key];if(value===true||typeof value==='number'&&value>0||key==='cleaning'&&value&&typeof value==='object')extras.add(key);}
 const at=Number.isFinite(record.createdAt)?record.createdAt:Date.parse(record.createdAt||'');
 const accountAtRequest=source==='public'?false:typeof record.ownerUid==='string'&&!record.accountLink;
 const completeProperty=property&&property.snapshotIncomplete!==true;
 const kind=completeProperty?property.type:selection?.propertyType;
 const hours=selection?.service==='moving'?selection?.estimatedHours:selection?.service==='regular'||selection?.mode==='hourly'?selection?.hours:null;
 return{version:1,source,capturedAt:Number.isFinite(at)?new Date(at).toISOString():'',
  customer:{name:string(customer.name),email:string(customer.email),phone:string(customer.phone),locale,accountAtRequest,customerNumber:string(record.customerNumber),previousBookings:null},
  address:{street:string(property?.street)||string(customer.address),number:property?string(property.number):null,postalCode:string(property?.postalCode)||string(customer.postalCode),city:string(property?.city)||string(customer.city),floor:completeProperty?string(property.floor):selection?.service==='moving'&&typeof selection.originFloor==='number'?String(selection.originFloor):null,elevator:completeProperty?boolean(property.elevator):selection?.service==='moving'?boolean(selection.originLift):null},
  home:{type:kind==='apartment'||kind==='house'?kind:null,rooms:positive(property?.rooms)||positive(selection?.rooms),areaM2:positive(property?.areaM2)||positive(selection?.areaM2),bathrooms:positive(property?.bathrooms)||positive(selection?.bathrooms),pets:completeProperty?boolean(property.pets):null,fragranceFree:completeProperty?boolean(property.fragranceFree):null},
  service:{id:intakeServiceId(record),frequency:string(selection?.frequency),hours:positive(hours),extras:[...extras].sort(),materials:boolean(selection?.materials),selection:selection?clone(selection):null},
  notes:{customer:string(scope?.notes)||string(record.notes),access:property?string(property.notes):null},photos:[]};
}
export function intakeSnapshotHash(snapshot:BookingIntakeSnapshot){
 const canonical=(value:any):any=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().filter(key=>value[key]!==undefined).map(key=>[key,canonical(value[key])])):value;
 return crypto.createHash('sha256').update(JSON.stringify(canonical(snapshot))).digest('hex');
}

export const INTAKE_CUSTOMER_COLLECTION='kraken_intake_customer_identities';
export const INTAKE_CUSTOMER_COUNTERS='kraken_intake_customer_counters';
export function intakeIdentityId(mode:string,email:string){return crypto.createHash('sha256').update(`${mode}\n${email.trim().toLowerCase()}`).digest('hex');}
const invalidIdentity=():never=>{throw Object.assign(Error('CUSTOMER_IDENTITY_REVIEW_REQUIRED'),{code:'CUSTOMER_IDENTITY_REVIEW_REQUIRED',status:503});};
/** The registry is server-only. It is initialized only while committing a NEW
 * request; old bookings are never rewritten. Concurrent public/account requests
 * share this transaction boundary and consume one monotonically increasing ID. */
export async function allocateIntakeIdentity(tx:{get:(collection:string,id:string)=>Promise<any>;set:(collection:string,id:string,value:any)=>void},record:any,existingBookings:number){
 if(record.intakeSnapshot?.version!==1||!['public','account'].includes(record.intakeSnapshot.source))return record;
 const email=String(record.customer?.email||'').trim().toLowerCase(),mode=record.mode;
 // A missing payment configuration must not block an otherwise valid enquiry.
 // Its mode is unknown, so do not invent a LIVE/TEST numbering namespace.
 if(mode==='unconfigured')return record;
 if(!['test','live'].includes(mode)||!/^\S+@\S+\.\S+$/.test(email)||!Number.isSafeInteger(existingBookings)||existingBookings<0)invalidIdentity();
 const id=intakeIdentityId(mode,email),previous=await tx.get(INTAKE_CUSTOMER_COLLECTION,id);
 let customerNumber=previous?.customerNumber;
 if(previous&&(previous.mode!==mode||previous.emailDigest!==id||!Number.isSafeInteger(previous.requestCount)||previous.requestCount<0||!new RegExp(`^${mode==='test'?'TEST-':''}KD-[1-9][0-9]{4,}$`).test(customerNumber)))invalidIdentity();
 if(!previous){
  const counter=await tx.get(INTAKE_CUSTOMER_COUNTERS,mode);
  if(counter&&(!Number.isSafeInteger(counter.value)||counter.value<10000||counter.value>=999999999))invalidIdentity();
  const value=(counter?.value||10000)+1;customerNumber=`${mode==='test'?'TEST-':''}KD-${value}`;
  tx.set(INTAKE_CUSTOMER_COUNTERS,mode,{value,mode});
 }
 const previousBookings=Math.max(existingBookings,previous?.requestCount||0);
 tx.set(INTAKE_CUSTOMER_COLLECTION,id,{emailDigest:id,customerNumber,mode,requestCount:previousBookings+1});
 return{...record,intakeSnapshot:{...record.intakeSnapshot,customer:{...record.intakeSnapshot.customer,customerNumber,previousBookings}}};
}
