import {useId,useState,type ReactNode} from 'react';
import {Copy,ExternalLink,Images,MessageSquareText,Phone} from 'lucide-react';
import type {Booking,BookingIntakeSnapshot,Locale} from '../../src/dashboard/types';
import type {ChatMediaClient} from '../../src/chat/types';
import {serviceName} from '../../src/config/service-names.mjs';
import {bookingText} from '../../src/booking/uiCopy';
import {ADMIN_LOCALE_NAMES} from './adminCopy';
import {Badge,Money} from './ui';
import {PrivateChatPhotos} from './chat/PrivateChatPhotos';
import {bookingDetailText,type BookingDetailKey} from './booking-detail-copy';
import {contactLinks} from '../../src/dashboard/contact-links';

/** Older in-memory/demo rows have no API projection. Never substitute today's profile contact. */
export function bookingDetailSnapshot(booking:Booking):BookingIntakeSnapshot{
 if(booking.intakeSnapshot)return booking.intakeSnapshot;
 const p=booking.propertySnapshot,selection=booking.scopeSnapshot.selection||null;
 const positive=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)&&value>0?value:null;
 return{version:1,source:'legacy',capturedAt:booking.createdAt,customer:{name:null,email:null,phone:null,locale:booking.locale,accountAtRequest:!booking.customerId.startsWith('guest:'),customerNumber:null,previousBookings:null},
 address:{street:p.street||null,number:p.number||null,postalCode:p.postalCode||null,city:p.city||null,floor:p.snapshotIncomplete?null:p.floor||null,elevator:p.snapshotIncomplete?null:p.elevator},
 home:{type:p.snapshotIncomplete?null:p.type,rooms:positive(p.rooms),areaM2:positive(p.areaM2),bathrooms:positive(p.bathrooms),pets:p.snapshotIncomplete?null:p.pets,fragranceFree:p.snapshotIncomplete?null:p.fragranceFree},
 service:{id:booking.service,frequency:selection?.service==='regular'?selection.frequency:null,hours:selection?.service==='moving'?positive(selection.estimatedHours):selection&&(selection.service==='regular'||'mode'in selection&&selection.mode==='hourly')&&'hours'in selection?positive(selection.hours):null,extras:booking.scopeSnapshot.extras,materials:selection?.service==='regular'?selection.materials:null,selection},
 notes:{customer:booking.scopeSnapshot.notes||null,access:p.notes||null},photos:[]};
}
export function originalBookingCustomerName(booking:Booking){return bookingDetailSnapshot(booking).customer.name;}
export function bookingHasInstructions(booking:Booking){const notes=bookingDetailSnapshot(booking).notes;return Boolean(notes.customer?.trim()||notes.access?.trim());}
export function BookingContentIndicators({booking,language}:{booking:Booking;language:string}){
 const snapshot=bookingDetailSnapshot(booking),hasNotes=bookingHasInstructions(booking);
 if(!hasNotes&&!snapshot.photos.length)return null;
 return <span className="admin-booking-indicators">{hasNotes&&<span role="img" aria-label={bookingDetailText(language,'hasNotes')} title={bookingDetailText(language,'hasNotes')}><MessageSquareText size={16} strokeWidth={1.8} aria-hidden="true"/></span>}{snapshot.photos.length>0&&<span role="img" aria-label={bookingDetailText(language,'hasPhotos')} title={bookingDetailText(language,'hasPhotos')}><Images size={16} strokeWidth={1.8} aria-hidden="true"/><span aria-hidden="true">{snapshot.photos.length}</span></span>}</span>;
}

export default function AdminBookingSnapshot({booking,language,media}:{booking:Booking;language:Locale;media?:ChatMediaClient}){
 const d=(key:BookingDetailKey)=>bookingDetailText(language,key),snapshot=bookingDetailSnapshot(booking),prefix=useId(),[copyState,setCopyState]=useState<'copied'|'copyFailed'|null>(null);
 const number=(value:number)=>new Intl.NumberFormat(language==='de'?'de-CH':language).format(value);
 const unknown=<span className="admin-not-provided">{d('unknown')}</span>;
 const value=(input:ReactNode)=>input===null||input===undefined||input===''?unknown:input;
 const boolean=(input:boolean|null)=>input===null?unknown:input?d('yes'):d('no');
 const row=(key:BookingDetailKey,input:ReactNode)=><div key={key}><dt>{d(key)}</dt><dd>{value(input)}</dd></div>;
 const date=(input:string|null)=>input&&Number.isFinite(Date.parse(input))?<time dateTime={input}>{new Intl.DateTimeFormat(language,{timeZone:'Europe/Zurich',dateStyle:'medium',timeStyle:'short'}).format(new Date(input))}</time>:unknown;
 const section=(key:BookingDetailKey,children:ReactNode)=> <section className={'admin-intake-section admin-intake-'+key} aria-labelledby={prefix+'-'+key}><h3 id={prefix+'-'+key}>{d(key)}</h3>{children}</section>;
 const contact=contactLinks(snapshot.customer.phone),email=snapshot.customer.email;
 const address=[snapshot.address.street,snapshot.address.number].filter(Boolean).join(' '),city=[snapshot.address.postalCode,snapshot.address.city].filter(Boolean).join(' '),fullAddress=[address,city].filter(Boolean).join(', ');
 async function copyEmail(){if(!email)return;try{await navigator.clipboard.writeText(email);setCopyState('copied');}catch{setCopyState('copyFailed');}}
 const extraLabels=snapshot.service.extras.map(extra=>extra==='cleaning'?serviceName(language,'endOfTenancy'):bookingText(language,extra==='ironingHours'?'ironing':extra));
 return <div className="admin-booking-snapshot">
 {section('customer',<><p className="admin-intake-caption">{d('original')}</p><dl className="admin-intake-definition">{row('name',snapshot.customer.name)}{row('phone',snapshot.customer.phone)}{row('email',email)}{row('language',ADMIN_LOCALE_NAMES[snapshot.customer.locale])}{row('account',snapshot.customer.accountAtRequest?d('registered'):d('guest'))}{row('number',snapshot.customer.customerNumber)}{row('previous',snapshot.customer.previousBookings===null?null:number(snapshot.customer.previousBookings))}</dl><div className="admin-intake-contact-actions">{contact.telHref&&<a className="button secondary" href={contact.telHref}><Phone size={17} strokeWidth={1.8} aria-hidden="true"/>{d('call')}</a>}{contact.whatsappHref&&<a className="button secondary" href={contact.whatsappHref} target="_blank" rel="noopener noreferrer">WhatsApp</a>}{email&&<button type="button" className="button secondary" onClick={()=>void copyEmail()}><Copy size={17} strokeWidth={1.8} aria-hidden="true"/>{d('copy')}</button>}</div><p role="status" className="admin-intake-copy-status">{copyState?d(copyState):''}</p></>)}
 {section('address',<>{fullAddress?<address>{address&&<span>{address}</span>}{city&&<span>{city}</span>}</address>:<p>{unknown}</p>}<dl className="admin-intake-definition">{row('floor',snapshot.address.floor)}{row('lift',boolean(snapshot.address.elevator))}</dl>{fullAddress&&<a className="button secondary admin-intake-map" href={'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(fullAddress)} target="_blank" rel="noopener noreferrer"><ExternalLink size={17} strokeWidth={1.8} aria-hidden="true"/>{d('maps')}</a>}</>)}
 {section('home',<dl className="admin-intake-definition">{row('type',snapshot.home.type?d(snapshot.home.type):null)}{row('rooms',snapshot.home.rooms===null?null:number(snapshot.home.rooms))}{row('area',snapshot.home.areaM2===null?null:number(snapshot.home.areaM2)+' m²')}{row('bathrooms',snapshot.home.bathrooms===null?null:number(snapshot.home.bathrooms))}{row('pets',boolean(snapshot.home.pets))}{row('fragrance',boolean(snapshot.home.fragranceFree))}</dl>)}
 {section('service',<><dl className="admin-intake-definition">{row('serviceType',serviceName(language,snapshot.service.id))}{row('frequency',snapshot.service.frequency?bookingText(language,snapshot.service.frequency):null)}{row('hours',snapshot.service.hours===null?null:number(snapshot.service.hours))}{row('extras',extraLabels.length?extraLabels.join(' · '):snapshot.source!=='legacy'&&snapshot.service.selection?d('none'):null)}{row('materials',boolean(snapshot.service.materials))}</dl><ServiceSelection selection={snapshot.service.selection} language={language}/></>)}
 {section('notes',<div className="admin-intake-notes"><div><h4>{d('customerNotes')}</h4><p>{value(snapshot.notes.customer)}</p></div><div><h4>{d('accessNotes')}</h4><p>{value(snapshot.notes.access)}</p></div></div>)}
 {section('photos',snapshot.photos.length?<PrivateChatPhotos key={booking.id} photos={snapshot.photos} media={media} language={language} owner/>:<p className="admin-not-provided">{d('noPhotos')}</p>)}
 {section('dates',<><p className="admin-intake-caption">{d('timezone')}</p><dl className="admin-intake-definition">{row('created',date(booking.createdAt))}{row('requested',date(booking.requestedStart))}{booking.proposedStart&&row('proposed',date(booking.proposedStart))}{booking.confirmedStart&&row('confirmed',date(booking.confirmedStart))}{row('price',<Money cents={booking.price.totalCents}/>)}{booking.confirmedPrice&&row('confirmedPrice',<Money cents={booking.confirmedPrice.totalCents}/>)}{row('payment',<Badge kind="payment" value={booking.paymentStatus}/>)}{row('paid',<Money cents={booking.paidCents}/>)}{booking.refundedCents>0&&row('refunded',<Money cents={booking.refundedCents}/>)}{row('due',date(booking.paymentDueAt||null))}</dl></>)}
 {section('terms',<dl className="admin-intake-definition">{row('version',booking.terms.version)}{row('accepted',date(booking.terms.acceptedAt))}</dl>)}
 </div>;
}

/** Values are the saved selection, never a recalculation of scope, time or price. */
function ServiceSelection({selection,language}:{selection:BookingIntakeSnapshot['service']['selection'];language:Locale}){
 if(!selection)return null;
 const facts:Array<[string,string|number]>=[];
 const num=(key:string,value:unknown,suffix='',zero=false)=>{if(typeof value==='number'&&Number.isFinite(value)&&(value>0||zero&&value===0))facts.push([bookingText(language,key),new Intl.NumberFormat(language==='de'?'de-CH':language).format(value)+suffix]);};
 const flag=(key:string,value:unknown)=>{if(value===true)facts.push([bookingText(language,key),bookingDetailText(language,'yes')]);};
 if(selection.service==='regular')num('ironing',selection.ironingHours);
 if(selection.service==='moving'){
  if(selection.mode)facts.push([bookingText(language,'movingMode'),bookingText(language,selection.mode==='fixed'?'movingFixed':'movingHourly')]);
  if(selection.team)facts.push([bookingText(language,'team'),bookingText(language,selection.team===1?'teamOne':'teamTwo')]);
  for(const key of ['additionalHelpers','distanceKm','largeWardrobes','disposalM3','boxes']as const)num(key,selection[key]);
  for(const key of ['originFloor','destinationFloor']as const)num(key,selection[key],'',true);
  for(const key of ['originLift','destinationLift']as const)if(typeof selection[key]==='boolean')facts.push([bookingText(language,key),bookingDetailText(language,selection[key]?'yes':'no')]);
  for(const key of ['piano','safe','furnitureLift']as const)flag(key,selection[key]);
  if(selection.details?.trim())facts.push([bookingDetailText(language,'customerNotes'),selection.details]);
 }
 if(selection.service==='endOfTenancy'){facts.push([bookingText(language,'billingMode'),bookingText(language,selection.mode==='hourly'?'hourly':'fixed')]);for(const key of ['guestWcs','slatBlinds','rollerShutters','smallBalconies','largeBalconies','storageRooms','garages','carpetRooms']as const)num(key,selection[key]);flag('heavySoiling',selection.heavySoiling);}
 if(selection.service==='windows'){for(const key of ['standard','double','balconyDoors','roof','slatBlinds','rollerShutters']as const)num(key,selection[key]);flag('difficultAccess',selection.difficultAccess);flag('winterGarden',selection.winterGarden);}
 if(selection.service==='construction'){facts.push([bookingDetailText(language,'level'),bookingText(language,selection.level)]);flag('extraArea',selection.extraArea);facts.push([bookingText(language,'billingMode'),bookingText(language,selection.mode==='hourly'?'movingHourly':'perM2')]);num('cementM2',selection.cementM2,' m²');num('filmWindows',selection.filmWindows);num('slatBlinds',selection.slatBlinds);}
 if(!facts.length&&!(selection.service==='moving'&&selection.cleaning))return null;
 return <><dl className="admin-intake-definition admin-intake-scope-facts">{facts.map(([label,value],index)=><div key={index}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>{selection.service==='moving'&&selection.cleaning&&<section className="admin-intake-linked-cleaning"><h4>{serviceName(language,'endOfTenancy')}</h4><dl className="admin-intake-definition"><div><dt>{bookingDetailText(language,'rooms')}</dt><dd>{selection.cleaning.rooms}</dd></div><div><dt>{bookingDetailText(language,'area')}</dt><dd>{selection.cleaning.areaM2} m²</dd></div><div><dt>{bookingDetailText(language,'bathrooms')}</dt><dd>{selection.cleaning.bathrooms}</dd></div></dl><ServiceSelection selection={selection.cleaning} language={language}/></section>}</>;
}
