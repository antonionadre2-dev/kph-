import type {BookingIntakeSnapshot} from '../src/dashboard/types.ts';
import {serviceName} from '../src/booking/serviceNames.ts';
import {bookingLineLabel,bookingText} from '../src/booking/uiCopy.ts';
import {bookingAppointmentStart} from './customer-notifications.ts';
import type {UrgentPaymentOwnerPolicy} from './booking-urgent-payment.ts';
import {intakeSnapshotHash} from './booking-intake-snapshot.ts';
import {EMAIL_ASSET_BASE_URL} from '../integrations/email-collection/artwork.mjs';

export type OwnerRequestPolicy = UrgentPaymentOwnerPolicy & {locale?: 'es'|'de'};
const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const mailbox=(v:unknown):v is string=>typeof v==='string'&&/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(v);
const fail=():never=>{throw Object.assign(new Error('OWNER_REQUEST_NOTICE_NOT_CONFIGURED'),{definitelyNotSent:true});};

/** One deterministic owner notice for a newly persisted intake, never for legacy reads. */
export function ownerRequestJob(record:any,now:number){
 if(record?.intakeSnapshot?.version!==1||record.intakeSnapshot.source==='legacy')return null;
 return{id:`${record.bookingId}:owner-request:v1`,bookingId:record.bookingId,kind:'owner_request',audience:'owner',mode:record.mode,status:'queued',dueAt:now,createdAt:now,intakeHash:intakeSnapshotHash(record.intakeSnapshot),
  requestedStart:record.dashboard?.requestedStart||bookingAppointmentStart(record)||null,
  requestedQuote:JSON.parse(JSON.stringify(record.originalQuote||record.quote||null))};
}
export function eligibleOwnerRequest(record:any,job:any){
 return Boolean(record?.intakeSnapshot?.version===1&&record.intakeSnapshot.source!=='legacy'&&job?.kind==='owner_request'&&job.audience==='owner'
  &&record.bookingId===job.bookingId&&record.mode===job.mode&&job.id===`${record.bookingId}:owner-request:v1`&&job.intakeHash===intakeSnapshotHash(record.intakeSnapshot));
}

const LABELS={
 es:{title:'Nueva solicitud de servicio',open:'Abrir encargo',customer:'Cliente',name:'Nombre',phone:'Teléfono',email:'Correo',language:'Idioma',account:'Cuenta al solicitar',number:'Número de cliente',previous:'Encargos anteriores',address:'Dirección',floor:'Planta',elevator:'Ascensor',home:'Vivienda',type:'Tipo',rooms:'Habitaciones',area:'Superficie',baths:'Baños',pets:'Mascotas',fragrance:'Sin fragancias',service:'Servicio',frequency:'Frecuencia',hours:'Horas solicitadas',extras:'Extras',materials:'Material de Kraken',scope:'Alcance solicitado',notes:'Indicaciones del cliente',access:'Indicaciones de acceso',photos:'Fotos de la vivienda',noPhotos:'Sin fotos adjuntas',created:'Solicitud recibida',activity:'Actividad inicial',when:'Fecha solicitada',price:'Precio solicitado',terms:'Condiciones aceptadas',version:'Versión',accepted:'Aceptadas el',unknown:'No indicado',yes:'Sí',no:'No',registered:'Con cuenta',guest:'Sin cuenta',apartment:'Apartamento',house:'Casa',none:'Ninguno',review:'Requiere revisión',pending:'Datos guardados al enviar la solicitud.',payment:'Pago',notPaid:'No consta un pago',dateZone:'hora de Zúrich',fixed:'Precio cerrado',estimate:'Estimación',from:'Desde',once:'Una vez',weekly:'Semanal',fortnightly:'Cada dos semanas',monthly:'Mensual',oven:'Horno',fridge:'Frigorífico'},
 de:{title:'Neue Serviceanfrage',open:'Auftrag öffnen',customer:'Kunde',name:'Name',phone:'Telefon',email:'E-Mail',language:'Sprache',account:'Konto bei der Anfrage',number:'Kundennummer',previous:'Frühere Aufträge',address:'Adresse',floor:'Stockwerk',elevator:'Aufzug',home:'Wohnung',type:'Art',rooms:'Zimmer',area:'Fläche',baths:'Bäder',pets:'Haustiere',fragrance:'Ohne Duftstoffe',service:'Leistung',frequency:'Häufigkeit',hours:'Angefragte Stunden',extras:'Extras',materials:'Kraken-Material',scope:'Angefragter Umfang',notes:'Hinweise des Kunden',access:'Zugangshinweise',photos:'Fotos der Wohnung',noPhotos:'Keine Fotos beigefügt',created:'Anfrage erhalten',activity:'Erste Aktivität',when:'Wunschtermin',price:'Angefragter Preis',terms:'Akzeptierte Bedingungen',version:'Version',accepted:'Akzeptiert am',unknown:'Nicht angegeben',yes:'Ja',no:'Nein',registered:'Mit Konto',guest:'Ohne Konto',apartment:'Wohnung',house:'Haus',none:'Keine',review:'Prüfung erforderlich',pending:'Angaben zum Zeitpunkt der Anfrage.',payment:'Zahlung',notPaid:'Kein Zahlungseingang erfasst',dateZone:'Zeit in Zürich',fixed:'Festpreis',estimate:'Schätzung',from:'Ab',once:'Einmalig',weekly:'Wöchentlich',fortnightly:'Alle zwei Wochen',monthly:'Monatlich',oven:'Backofen',fridge:'Kühlschrank'},
} as const;

/** Destinations and photo descriptors come only from validated server state. */
export function ownerRequestEnvelope(record:any,job:any,policy:OwnerRequestPolicy|undefined,origin:string,sender:string){
 const recipient=policy?.recipient?.trim().toLowerCase();
 if(!mailbox(recipient)||!policy?.allowedRecipients.some(v=>mailbox(v)&&v.trim().toLowerCase()===recipient)||!eligibleOwnerRequest(record,job))return fail();
 const language=policy.locale==='de'?'de':'es',c=LABELS[language],s=record.intakeSnapshot as BookingIntakeSnapshot;
 const value=(v:unknown):string=>v===null||v===undefined||v===''?c.unknown:typeof v==='boolean'?(v?c.yes:c.no):typeof v==='number'?new Intl.NumberFormat(language==='de'?'de-CH':'es-CH').format(v):String(v);
 const date=(v:unknown)=>{const stamp=typeof v==='number'?v:typeof v==='string'?Date.parse(v):NaN;return Number.isFinite(stamp)?new Intl.DateTimeFormat(language==='de'?'de-CH':'es-CH',{timeZone:'Europe/Zurich',dateStyle:'medium',timeStyle:'short'}).format(stamp)+` (${c.dateZone})`:c.unknown;};
 const rows=(data:Array<[string,unknown]>)=>data.map(([label,v])=>({label,value:value(v)}));
 const requestedAddress=[s.address.street,s.address.number].filter(Boolean).join(' '),locality=[s.address.postalCode,s.address.city].filter(Boolean).join(' ');
 const extras=s.service.extras.map(v=>{if(v==='cleaning')return serviceName(language,'endOfTenancy');const key=v==='ironingHours'?'ironing':v,label=bookingText(language,key);return label===key?c.review:label;}).join(', ')||c.none;
 const frequency=s.service.frequency&&Object.hasOwn(c,s.service.frequency)?c[s.service.frequency as 'once']:s.service.frequency;
 const quote=job.requestedQuote;
 const scope=Array.isArray(quote?.lines)?quote.lines.map((line:any)=>`${line.quantity} × ${bookingLineLabel(language,line)}`).join('\n'):'';
 const total=quote?.totalCents,price=Number.isSafeInteger(total)?new Intl.NumberFormat(language==='de'?'de-CH':'es-CH',{style:'currency',currency:'CHF'}).format(total/100):c.review;
 const priceKind=quote?.priceType==='estimate'?c.estimate:quote?.priceType==='from'?c.from:quote?.priceType==='fixed'?c.fixed:c.review;
 const automatic=record.confirmedBy==='published-availability';
 const title=automatic?(language==='de'?'Termin automatisch bestätigt':'Cita confirmada automáticamente'):c.title;
 const when=automatic?(language==='de'?'Bestätigter Termin':'Cita confirmada'):c.when;
 const sections=[
  {title:c.customer,rows:rows([[c.name,s.customer.name],[c.phone,s.customer.phone],[c.email,s.customer.email],[c.language,s.customer.locale.toUpperCase()],[c.account,s.customer.accountAtRequest?c.registered:c.guest],[c.number,s.customer.customerNumber],[c.previous,s.customer.previousBookings]])},
  {title:c.address,rows:rows([[c.address,[requestedAddress,locality].filter(Boolean).join('\n')],[c.floor,s.address.floor],[c.elevator,s.address.elevator]])},
  {title:c.home,rows:rows([[c.type,s.home.type==='apartment'?c.apartment:s.home.type==='house'?c.house:null],[c.rooms,s.home.rooms],[c.area,s.home.areaM2===null?null:s.home.areaM2+' m²'],[c.baths,s.home.bathrooms],[c.pets,s.home.pets],[c.fragrance,s.home.fragranceFree]])},
  {title:c.service,rows:rows([[c.service,serviceName(language,s.service.id)],[c.frequency,frequency],[c.hours,s.service.hours],[c.extras,extras],[c.materials,s.service.materials],[c.scope,scope]])},
  {title:c.notes,rows:rows([[c.notes,s.notes.customer],[c.access,s.notes.access]])},
  {title:when,rows:rows([[c.created,date(s.capturedAt)],[when,date(job.requestedStart)],[c.price,`${priceKind} · ${price}`],[c.payment,c.notPaid]])},
  {title:c.terms,rows:rows([[c.version,record.termsVersion],[c.accepted,date(record.termsAcceptance?.acceptedAt||record.termsAcceptedAt)]])},
  {title:c.activity,rows:rows([[c.created,`${date(s.capturedAt)} · ${value(s.customer.name)}`]])},
 ];
 const photos=Array.isArray(s.photos)?s.photos:[];
 if(photos.length>12||photos.some(p=>!/^[a-f0-9]{32}$/.test(p.id)))return fail();
 const descriptors=photos.map(p=>({id:p.id,contentId:'kraken-booking-'+p.id}));
 const link=new URL(`/${language}/admin`,origin);link.searchParams.set('tab','orders');link.searchParams.set('bookingId',record.bookingId);
 const subject=`${record.mode==='test'?'TEST · ':''}${title} · ${record.reference}`;
 const text=[subject,c.pending,...sections.flatMap(section=>[section.title,...section.rows.map(row=>`${row.label}: ${row.value}`)]),`${c.photos}: ${photos.length||c.noPhotos}`,`${c.open}: ${link.href}`].join('\n\n');
 const html=`<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(subject)}</title></head><body style="margin:0;background:#eff6f8;color:#092d4f;font:15px/1.6 Arial,sans-serif"><table role="presentation" width="100%"><tr><td style="padding:24px 12px"><table role="presentation" width="100%" style="max-width:680px;margin:auto;background:white;border-radius:20px"><tr><td style="padding:28px"><img src="${EMAIL_ASSET_BASE_URL}/kraken-logo.png" width="150" alt="Kraken"><h1 style="font-size:26px">${esc(subject)}</h1><p>${esc(c.pending)}</p>${sections.map(section=>`<section><h2 style="font-size:19px;margin:26px 0 8px">${esc(section.title)}</h2><table role="presentation" width="100%">${section.rows.map(row=>`<tr><th style="text-align:left;vertical-align:top;width:40%;padding:7px;border-bottom:1px solid #e3ebef;font-weight:600">${esc(row.label)}</th><td style="padding:7px;border-bottom:1px solid #e3ebef;white-space:pre-line;overflow-wrap:anywhere;${row.value===c.unknown?'color:#596b77':''}">${esc(row.value)}</td></tr>`).join('')}</table></section>`).join('')}<h2 style="font-size:19px">${esc(c.photos)}</h2>${descriptors.length?descriptors.map((p,i)=>`<img src="cid:${p.contentId}" alt="${esc(c.photos)} ${i+1}" width="180" style="max-width:100%;height:auto;border-radius:12px;margin:4px">`).join(''):`<p>${esc(c.noPhotos)}</p>`}<p style="margin-top:28px"><a href="${esc(link.href)}" style="display:inline-block;padding:14px 20px;background:#a1f1d0;color:#092d4f;text-decoration:none;border-radius:12px;font-weight:bold">${esc(c.open)}</a></p><p>Kraken PFM · +41 77 450 57 05 · kai@krakenpfm.ch</p></td></tr></table></td></tr></table></body></html>`;
 return{from:sender,to:recipient,replyTo:'kai@krakenpfm.ch',subject,html,text,language,idempotencyKey:`kraken-booking:${job.id}`,
  ownerRequest:{version:1,bookingId:record.bookingId,intakeHash:job.intakeHash,recipient},ownerRequestPhotos:descriptors};
}
