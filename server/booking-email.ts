import { journeyCopy } from '../src/booking/journeyCopy.ts';
import { bookingLineLabel, bookingText } from '../src/booking/uiCopy.ts';
import { pricingUiText } from '../src/booking/pricingUiCopy.ts';
import { BookingError } from './booking-store.ts';
import { safeProviderName } from './booking-mail-safety.ts';
import { bookingTermsPresentation, termsPresentationText } from '../src/booking/termsPresentation.ts';
import { serviceName } from '../src/booking/serviceNames.ts';
import { businessHoursLabel, businessHoursTimeZoneLabel } from '../src/config/business-hours.mjs';
import { publicHref } from '../src/routing/site-paths.ts';

const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]!));
const money=(cents:number)=>`CHF ${(cents/100).toFixed(2)}`;

const accountInvitation:Record<string,{sentence:string;link:string}>={
  de:{sentence:'Für Ihre nächste Anfrage können Sie Ihre Angaben in Mein Kraken speichern:',link:'Konto erstellen'},
  en:{sentence:'For your next request, you can save your details in My Kraken:',link:'Create an account'},
  es:{sentence:'Para su próxima solicitud, puede guardar sus datos en Mi Kraken:',link:'Crear cuenta'},
  pt:{sentence:'Para o seu próximo pedido, pode guardar os seus dados em O meu Kraken:',link:'Criar conta'},
  it:{sentence:'Per la Sua prossima richiesta, può salvare i Suoi dati in Il mio Kraken:',link:'Creare un account'},
  fr:{sentence:'Pour votre prochaine demande, vous pouvez enregistrer vos coordonnées dans Mon Kraken :',link:'Créer un compte'},
};
/** Optional account access, not an email-auth capability or customer-data URL.
 * Call only when freshly rendering the initial request acknowledgement. */
export function appendRequestAccountInvitation<T extends {html:string;text:string}>(message:T,language:string,origin:string):T{
  const locale=Object.hasOwn(accountInvitation,language)?language:'de',copy=accountInvitation[locale];
  const url=new URL(publicHref('/register',locale),origin).href;
  const paragraph=`<p style="max-width:620px;margin:24px auto;padding:0 24px;color:#062d52;font:14px Arial,sans-serif;line-height:1.6">${escape(copy.sentence)} <a href="${escape(url)}" style="color:#062d52;text-decoration:underline">${escape(copy.link)}</a>.</p>`;
  return{...message,text:`${message.text}\n\n${copy.sentence} ${copy.link}.\n${url}`,
    html:message.html.replace(/<\/body>/i,`${paragraph}</body>`)};
}

const termsAttachmentNotice = {
  de:'Die Bedingungen Ihres Auftrags finden Sie als PDF im Anhang.',
  en:'Your order terms are attached as a PDF.',
  es:'Adjuntamos en PDF las condiciones de su encargo.',
  fr:'Les conditions de votre commande sont jointes au format PDF.',
  it:'Le condizioni del Suo incarico sono allegate in formato PDF.',
  pt:'As condições do seu serviço seguem em anexo em PDF.',
} as const;

export function appendBookingTermsAttachmentNotice<T extends {html:string;text:string}>(message:T,language:keyof typeof termsAttachmentNotice):T {
  const note=termsAttachmentNotice[language];
  const paragraph=`<p style="margin:20px auto;padding:0 24px;max-width:620px;color:#062d52;font:14px Arial,sans-serif">${escape(note)}</p>`;
  return {...message,text:`${message.text}\n\n${note}`,html:message.html.replace(/<\/body>/i,`${paragraph}</body>`)};
}

const MAX_PDF_ATTACHMENT_BYTES = 768 * 1024;
const trustedOwnerImages = new WeakMap<object, {recipient:string;bookingId:string;intakeHash:string;images:Array<{filename:string;content:string;content_id:string}>}>();
/** Called only after the owner outbox has checked its allowlisted destination
 * and hydrated sanitized private thumbnails. The capability never survives JSON
 * serialization, so customer envelopes cannot enable image attachments. */
export function attachOwnerRequestImages(message:any, files:Array<{filename:string;content:Buffer;contentId:string}>){
  const invalid=():never=>{throw Object.assign(new BookingError('OWNER_EMAIL_IMAGES_INVALID',400),{definitelyNotSent:true});};
  if(!message?.ownerRequest||message.ownerRequest.version!==1||message.ownerRequest.recipient!==message.to
    ||typeof message.ownerRequest.bookingId!=='string'||!Array.isArray(message.ownerRequestPhotos)||message.ownerRequestPhotos.length>12
    ||!Array.isArray(files)||files.length!==message.ownerRequestPhotos.length||message.attachments||message.invoiceAttachments)return invalid();
  let total=0;
  const images=message.ownerRequestPhotos.map((photo:any,index:number)=>{
    const file=files[index];
    if(!photo||!/^[a-f0-9]{32}$/.test(photo.id)||photo.contentId!=='kraken-booking-'+photo.id||!file
      ||file.contentId!==photo.contentId||file.filename!==`kraken-${photo.id}.jpg`||!Buffer.isBuffer(file.content)
      ||file.content.length<4||file.content.length>256*1024||file.content[0]!==0xff||file.content[1]!==0xd8
      ||file.content.at(-2)!==0xff||file.content.at(-1)!==0xd9)return invalid();
    total+=file.content.length;
    if(total>3*1024*1024)return invalid();
    return{filename:file.filename,content:file.content.toString('base64'),content_id:file.contentId};
  });
  const outgoing={...message};trustedOwnerImages.set(outgoing,{recipient:message.to,bookingId:message.ownerRequest.bookingId,intakeHash:message.ownerRequest.intakeHash,images});return outgoing;
}
/** Only server-produced PDFs are accepted. Remote paths and arbitrary payloads
 * are deliberately excluded; archived bytes are hydrated just before sending. */
function pdfAttachments(value:unknown):Array<{filename:string;content:string}>|undefined {
  if(value===undefined)return undefined;
  const invalid=():never=>{const error=new BookingError('EMAIL_ATTACHMENT_INVALID',400) as BookingError&{definitelyNotSent:boolean};error.definitelyNotSent=true;throw error;};
  if(!Array.isArray(value)||value.length>2)return invalid();
  const attachments=value.map(item=>{
    if(!item||typeof item!=='object'||Array.isArray(item)||Object.keys(item).some(key=>!['filename','content'].includes(key))
      ||typeof item.filename!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}\.pdf$/i.test(item.filename)||item.filename.includes('..'))return invalid();
    let bytes:Buffer;
    if(Buffer.isBuffer(item.content))bytes=item.content;
    else if(typeof item.content==='string'){
      if(!item.content.length||item.content.length>4*Math.ceil(MAX_PDF_ATTACHMENT_BYTES/3)||item.content.length%4!==0
        ||!/^[A-Za-z0-9+/]+={0,2}$/.test(item.content))return invalid();
      bytes=Buffer.from(item.content,'base64');
      if(bytes.toString('base64')!==item.content)return invalid();
    }else return invalid();
    if(bytes.length<12||bytes.length>MAX_PDF_ATTACHMENT_BYTES||bytes.subarray(0,5).toString()!=='%PDF-'
      ||!bytes.subarray(-1024).toString('latin1').includes('%%EOF'))return invalid();
    return {filename:item.filename,content:bytes.toString('base64')};
  });
  return attachments.length?attachments:undefined;
}

/** Transactional HTML/text reuses the approved six-language Journey copy. */
export function renderBookingEmail(booking:any, kind:'request'|'receipt', origin:string, token:string) {
  const copy=journeyCopy(booking.language), receipt=kind==='receipt';
  const hours=`${businessHoursLabel(booking.language)} · ${businessHoursTimeZoneLabel(booking.language)}`;
  const title=(booking.mode==='test'?'[TEST · NO LIVE PAYMENT] ':'')+(receipt ? copy.emailReceiptSubject : copy.emailRequestSubject);
  const body=receipt ? copy.emailReceiptBody : copy.emailRequestBody;
  const appointment=booking.scheduling.status==='confirmed' ? copy.emailConfirmed : copy.emailPending;
  const service=serviceName(booking.language,booking.selection || booking.quote.service);
  const rows:[string,string][]=[
    [copy.reference,booking.reference], [service,booking.quote.lines.map((line:any)=>`${bookingLineLabel(booking.language,line)} · ${money(line.totalCents)}`).join('\n')],
    [appointment,`${booking.scheduling.date} ${booking.scheduling.time} · Europe/Zurich`],
    [booking.customer.name,`${booking.customer.address}\n${booking.customer.postalCode} ${booking.customer.city}`],
    [booking.quote.priceType==='estimate' ? pricingUiText(booking.language,'estimate') : copy.total,booking.quote.priceType==='from' && booking.quote.fromPriceCents ? pricingUiText(booking.language,'fromPrice',{price:money(booking.quote.fromPriceCents)}) : booking.quote.totalCents===null ? bookingText(booking.language,'individual') : money(booking.payment.totalDueCents ?? booking.quote.totalCents)],
  ];
  if(receipt)rows.push([copy.amountPaid,money(booking.payment.amountPaidCents)],...(booking.payment.model==='full_prepayment'?[]:[[copy.remaining,money(booking.payment.remainingBalanceCents)] as [string,string]]));
  const terms=bookingTermsPresentation(booking.language,{booking});
  rows.push(...terms.rows.map(row=>[row.label,row.value] as [string,string]));
  rows.push([pricingUiText(booking.language,'finalPrice'),'']);
  const url=`${origin}/quote?booking=${encodeURIComponent(booking.bookingId)}&lang=${booking.language}#access=${token}`;
  const legalLinks=terms.links.map(link=>({label:link.label,url:new URL(link.href,origin).href}));
  const legalHtml=`<section aria-label="${escape(terms.title)}"><h2 style="font-size:19px">${escape(terms.title)}</h2><p>${escape(terms.state)}</p>${terms.notice?`<p>${escape(terms.notice)}</p>`:''}${terms.sections.map(section=>`<h3 style="font-size:16px">${escape(section.label)}</h3><p style="white-space:pre-line;line-height:1.6">${escape(section.text)}</p><p><a href="${escape(new URL(section.href,origin).href)}">${escape(termsPresentationText(booking.language,'clause'))} · ${section.clause}</a></p>`).join('')}<p>${legalLinks.map(link=>`<a href="${escape(link.url)}">${escape(link.label)}</a>`).join(' · ')}</p></section>`;
  const legalText=[terms.title,terms.state,terms.notice||'',...terms.sections.flatMap(section=>[section.label,section.text,new URL(section.href,origin).href]),...legalLinks.map(link=>`${link.label}: ${link.url}`)];
  const rendered={subject:title,text:[`Kraken · ${title}`,body,...rows.map(([label,value])=>`${label?label+': ':''}${value}`),...legalText,url,'Kraken PFM · Seewadelstrasse 3, 8203 Schaffhausen','+41 77 450 57 05 · kai@krakenpfm.ch',hours].join('\n\n'),html:`<!doctype html><html lang="${escape(booking.language)}"><body style="margin:0;background:#f1f6f8;color:#062d52;font:16px Arial,sans-serif"><table role="presentation" width="100%"><tr><td style="padding:24px"><table role="presentation" style="max-width:620px;margin:auto;background:white;border-radius:20px" width="100%"><tr><td style="padding:30px"><strong>Kraken · Properties &amp; Facilities Management</strong><h1>${escape(title)}</h1><p>${escape(body)}</p><table role="presentation" width="100%">${rows.map(([label,value])=>`<tr><th align="left" style="padding:12px 0;vertical-align:top">${escape(label)}</th><td style="padding:12px;white-space:pre-line">${escape(value)}</td></tr>`).join('')}</table>${legalHtml}<p><a href="${escape(url)}" style="display:inline-block;background:#a1f1d0;color:#062d52;padding:16px;border-radius:12px">${escape(copy.continuePlan)}</a></p><p>Kraken PFM<br>Seewadelstrasse 3, 8203 Schaffhausen<br><a href="tel:+41774505705">+41 77 450 57 05</a><br><a href="mailto:kai@krakenpfm.ch">kai@krakenpfm.ch</a><br>${escape(hours)}</p></td></tr></table></td></tr></table></body></html>`};
  return kind==='request'?appendRequestAccountInvitation(rendered,booking.language,origin):rendered;
}

/** Provider acceptance is not delivery. Unknown results are never automatically retried. */
export function createResendEmailAdapter(apiKey:string, fetcher:typeof fetch=fetch, clock:()=>number=Date.now, senderOverride?:string) {
  const send = async (message:any)=>{
    let response:Response;
    const from=senderOverride??(typeof message.from==='object'?`${JSON.stringify(message.from.name)} <${message.from.email}>`:message.from);
    const trusted=trustedOwnerImages.get(message);
    if(trusted&&(message.to!==trusted.recipient||message.ownerRequest?.recipient!==trusted.recipient||message.ownerRequest?.bookingId!==trusted.bookingId||message.ownerRequest?.intakeHash!==trusted.intakeHash))throw Object.assign(new BookingError('OWNER_EMAIL_IMAGES_INVALID',400),{definitelyNotSent:true});
    if(message.ownerRequestPhotos?.length&&!trusted)throw Object.assign(new BookingError('OWNER_EMAIL_IMAGES_NOT_HYDRATED',400),{definitelyNotSent:true});
    const attachments=trusted?.images.length?trusted.images:pdfAttachments(message.attachments);
    try { response=await fetcher('https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${apiKey}`,'Content-Type':'application/json','Idempotency-Key':message.idempotencyKey},body:JSON.stringify({from,to:[message.to],subject:message.subject,html:message.html,text:message.text,...(message.replyTo?{reply_to:message.replyTo}:{}),...(message.headers?{headers:message.headers}:{}),...(message.scheduledAt?{scheduled_at:message.scheduledAt}:{}),...(attachments?{attachments}:{})}),signal:AbortSignal.timeout(10000)}); }
    catch { throw new BookingError('EMAIL_OUTCOME_UNKNOWN',503); }
    const parsed=await response.json().catch(()=>null);
    if(!response.ok) {
      const error:any=new BookingError('EMAIL_PROVIDER_REJECTED',503);
      error.providerStatus=response.status;
      error.providerName=safeProviderName(parsed?.name);
      const retryable=response.status===429 && ['rate_limit_exceeded','daily_quota_exceeded','monthly_quota_exceeded'].includes(parsed?.name);
      error.definitelyNotSent=retryable || (response.status>=400 && response.status<500 && ![408,409,429].includes(response.status));
      if(retryable) {
        const header=response.headers.get('retry-after')?.trim()||'';
        const delay=/^\d+$/.test(header)?Number(header)*1000:0;
        error.retryable=true;
        error.retryAfterMs=Number.isSafeInteger(delay)&&delay>=0?delay:0;
      }
      throw error;
    }
    if(typeof parsed?.id!=='string')throw new BookingError('EMAIL_OUTCOME_UNKNOWN',503);
    return {id:parsed.id,...(message.scheduledAt?{scheduledAt:message.scheduledAt}:{})};
  };
  let schedulingCapability:Promise<boolean>|undefined;
  return Object.assign(send, {
    async schedule(message:any,scheduledAt:string) {
      const time=Date.parse(scheduledAt);
      if(!Number.isFinite(time)||new Date(time).toISOString()!==scheduledAt||time<=clock()||time>clock()+72*3_600_000)throw new BookingError('EMAIL_SCHEDULE_INVALID',400);
      return send({...message,scheduledAt});
    },
    async cancel(id:string) {
      if(typeof id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw new BookingError('EMAIL_SCHEDULE_ID_INVALID',400);
      let response:Response;
      try{response=await fetcher(`https://api.resend.com/emails/${id}/cancel`,{method:'POST',headers:{Authorization:`Bearer ${apiKey}`,'Content-Type':'application/json'},signal:AbortSignal.timeout(10000)});}
      catch{throw new BookingError('EMAIL_SCHEDULE_CANCEL_UNKNOWN',503);}
      const data=await response.json().catch(()=>null);
      if(!response.ok){const error:any=new BookingError('EMAIL_SCHEDULE_CANCEL_REJECTED',503);error.providerStatus=response.status;error.providerName=safeProviderName(data?.name);throw error;}
      if(data?.id!==id)throw new BookingError('EMAIL_SCHEDULE_CANCEL_UNKNOWN',503);
      return {id};
    },
    canSchedule() {
      // A successful read of key metadata requires Full access according to the
      // provider's permission model. A 404 on a synthetic email is not proof.
      // Metadata stays in this server closure; no key or email content is exposed.
      return schedulingCapability ||= (async()=>{
        try{
          const response=await fetcher('https://api.resend.com/api-keys',{method:'GET',headers:{Authorization:`Bearer ${apiKey}`},signal:AbortSignal.timeout(5000)});
          if(!response.ok)return false;
          const metadata=await response.json().catch(()=>null);
          return metadata?.object==='list'&&Array.isArray(metadata.data);
        }catch{return false;}
      })();
    },
  });
}
