import crypto from 'node:crypto';
import type {AdminCustomerGroup,Booking,Locale} from '../src/dashboard/types.ts';
import {isTestBookingRecord,isTestCustomerIdentity} from './booking-classification.ts';

export const ADMIN_CUSTOMER_NOTES='kraken_admin_customer_notes';
const email=(value:unknown)=>typeof value==='string'&&/^\S+@\S+\.\S+$/.test(value.trim())?value.trim().toLowerCase():'';
const hash=(value:string)=>crypto.createHash('sha256').update(value).digest('hex').slice(0,40);
export const adminCustomerGroupId=(address:string,fallback:string)=>'customer_'+hash(address?'email:'+address:'unknown:'+fallback);
const id=(value:unknown):value is string=>typeof value==='string'&&/^[-_A-Za-z0-9]{1,128}$/.test(value);
const locale=(value:unknown):Locale=>['de','en','es','pt','it','fr'].includes(String(value))?value as Locale:'de';
const word=(value:unknown)=>typeof value==='string'?value.trim():'';
/** Staff presentation only. A shared email is never an ownership grant, UID
 * merge, message migration or permission to another account's home/photos. */
export function buildAdminCustomerGroups({profiles,records,bookings,properties,notes,mode}:{profiles:any[];records:any[];bookings:Booking[];properties:any[];notes:any[];mode:string}):AdminCustomerGroup[]{
 const groups=new Map<string,{email:string;profiles:any[];records:any[];customerIds:Set<string>;accountUids:Set<string>}>(),bookingById=new Map(bookings.map(row=>[row.id,row]));
 function group(address:unknown,fallback:string){const normalized=email(address),key=adminCustomerGroupId(normalized,fallback);if(!groups.has(key))groups.set(key,{email:normalized,profiles:[],records:[],customerIds:new Set(),accountUids:new Set()});return groups.get(key)!;}
 for(const profile of profiles){if(!id(profile.id))continue;const g=group(profile.email,profile.id);g.profiles.push(profile);g.customerIds.add(profile.id);g.accountUids.add(profile.id);}
 for(const record of records){if(!id(record.bookingId))continue;const g=group(record.customer?.email,record.ownerUid||record.bookingId);g.records.push(record);const shown=bookingById.get(record.bookingId);if(shown)g.customerIds.add(shown.customerId);if(id(record.ownerUid))g.accountUids.add(record.ownerUid);}
 return [...groups.entries()].map(([key,g])=>{
  g.records.sort((a,b)=>(Number(b.createdAt)||0)-(Number(a.createdAt)||0)||String(a.bookingId).localeCompare(String(b.bookingId)));
  const primary=g.profiles.find(row=>!isTestCustomerIdentity(row))||g.profiles[0],original=g.records[0]?.intakeSnapshot?.customer||g.records[0]?.customer||{};
  const bookingIds=[...new Set<string>(g.records.map(row=>row.bookingId))],realRecords=[...new Map<string,any>(g.records.filter(row=>row.mode===mode&&!isTestBookingRecord(row)).map(row=>[row.bookingId,row])).values()];
  let netPaidCents:number|null=0;
  for(const row of realRecords){const paid=row.payment?.amountPaidCents,refunded=row.payment?.refundedCents;if(!Number.isSafeInteger(paid)||paid<0||!Number.isSafeInteger(refunded)||refunded<0||refunded>paid||['reconciliation_required','chargeback','disputed'].includes(row.payment?.status)){netPaidCents=null;break;}netPaidCents+=paid-refunded;if(!Number.isSafeInteger(netPaidCents)||netPaidCents>100_000_000){netPaidCents=null;break;}}
  const stored=notes.find(note=>note?.groupId===key&&note.mode===mode),validNote=stored&&typeof stored.text==='string'&&Number.isSafeInteger(stored.revision)&&stored.revision>=1;
  const at=stored?.updatedAt;
  return{id:key,email:g.email,name:word(primary?.name)||word(original.name),phone:word(primary?.phone)||word(original.phone),locale:locale(primary?.locale||original.locale||g.records[0]?.language),customerIds:[...g.customerIds].sort(),accountUids:[...g.accountUids].sort(),bookingIds,propertyIds:properties.filter(property=>g.accountUids.has(property.ownerId)&&property.archived!==true&&id(property.id)).map(property=>property.id).sort(),netPaidCents,isTest:[...g.profiles.map(isTestCustomerIdentity),...g.records.map(isTestBookingRecord)].every(Boolean),internalNote:{text:validNote?stored.text:'',revision:validNote?stored.revision:1,updatedAt:validNote&&Number.isFinite(at)?new Date(at).toISOString():null,updatedByName:validNote&&typeof stored.updatedByName==='string'?stored.updatedByName:null}};
 }).sort((a,b)=>a.name.localeCompare(b.name)||a.email.localeCompare(b.email)||a.id.localeCompare(b.id));
}
