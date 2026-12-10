import {createHash} from 'node:crypto';
import {jsPDF} from 'jspdf';
import {bookingTermsPresentation,termsPresentationText} from '../src/booking/termsPresentation.ts';
import {bookingText} from '../src/booking/uiCopy.ts';
import {serviceName} from '../src/booking/serviceNames.ts';
import {termsMetadata,type TermsLanguage} from '../src/legal/terms-registry.ts';
import {getTermsUiCopy} from '../src/legal/terms-tools.ts';
import {isCalendarDate,zurichDateTime} from '../src/availability/rules.ts';
import {invoiceBrandLogo} from './booking-invoice-brand.ts';

const languages:TermsLanguage[]=['de','en','es','pt','it','fr'];
const locales:Record<TermsLanguage,string>={de:'de-CH',en:'en-GB',es:'es-ES',pt:'pt-PT',it:'it-CH',fr:'fr-CH'};
const MAX_BYTES=96*1024;
const sha256=(text:string)=>createHash('sha256').update(text).digest('hex');
const timestamp=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>0&&Number.isFinite(new Date(value).getTime());
const object=(value:unknown):value is Record<string,any>=>Boolean(value&&typeof value==='object'&&!Array.isArray(value));
const printable=/[^\u0020-\u007e\u00a0-\u00ff\u0152\u0153\u0160\u0161\u0178\u017d\u017e\u0192\u02c6\u02dc\u2013\u2014\u2018\u2019\u201a\u201c\u201d\u201e\u2020\u2021\u2022\u2026\u2030\u2039\u203a\u20ac\u2122]/u;
function text(value:unknown):string{
  if(typeof value!=='string'||value.length>20_000)throw new Error('INVALID_TERMS_DOCUMENT_TEXT');
  const clean=value.replace(/\s/gu,' ');
  if(printable.test(clean))throw new Error('UNSUPPORTED_TERMS_DOCUMENT_TEXT');
  return clean;
}

/** Internal rendering only. The caller must load the booking from its private
 * server store; an HTTP request or browser-supplied summary is not this input.
 * A missing or inconsistent historical acceptance never becomes current terms. */
export function renderBookingTermsDocument(record:any,language:TermsLanguage):{filename:string;content:Buffer}|null{
  try{
    if(!object(record)||!languages.includes(language)||!['live','test'].includes(record.mode)||!timestamp(record.confirmedAt)
      ||typeof record.bookingId!=='string'||!record.bookingId||record.bookingId.length>160
      ||typeof record.reference!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._-]{1,79}$/.test(record.reference))return null;
    const accepted=record.termsAcceptance;
    if(!object(accepted)||typeof record.termsVersion!=='string'||accepted.version!==record.termsVersion
      ||!languages.includes(accepted.language)||!timestamp(accepted.acceptedAt))return null;
    const acceptedMetadata=termsMetadata(accepted.version,accepted.language),german=termsMetadata(accepted.version,'de');
    if(!acceptedMetadata||!german||accepted.sourceLanguage!==acceptedMetadata.sourceLanguage
      ||accepted.documentSha256!==acceptedMetadata.sha256||accepted.germanSha256!==german.sha256
      ||accepted.documentUrl!==acceptedMetadata.documentUrl||accepted.pdfUrl!==acceptedMetadata.pdfUrl
      ||record.termsAcceptedAt!==undefined&&record.termsAcceptedAt!==accepted.acceptedAt
      ||accepted.acceptedAt>record.confirmedAt)return null;
    if(!object(record.selection)||!['windows','endOfTenancy','regular','moving','construction'].includes(record.selection.service))return null;
    const presentation=bookingTermsPresentation(language,{booking:record});
    const dateFormat=new Intl.DateTimeFormat(locales[language],{timeZone:'Europe/Zurich',dateStyle:'long',timeStyle:'short'});
    const acceptedDate=dateFormat.format(accepted.acceptedAt)+' · Europe/Zurich';
    const serviceCode=record.selection.service==='regular'&&(record.selection.cleaningKind==='deep'||!record.selection.cleaningKind&&record.selection.frequency==='once')?'deep':record.selection.service;
    const facts:[string,string][]=[
      [bookingText(language,'reference'),record.reference],
      [bookingText(language,'summaryService'),serviceName(language,serviceCode)],
    ];
    if(isCalendarDate(record.scheduling?.date)&&typeof record.scheduling?.time==='string'){
      const instant=zurichDateTime(record.scheduling.date,record.scheduling.time);
      const confirmed=['confirmed','completed'].includes(record.scheduling.status);
      facts.push([bookingText(language,confirmed?'appointmentConfirmed':'appointmentRequested'),dateFormat.format(new Date(instant))+' · Europe/Zurich']);
    }
    // Current presentations already include the persisted amount. Archived
    // presentations intentionally omit new clauses, but can retain a known sum.
    const amount=record.payment?.totalDueCents??record.quote?.totalPayableCents??record.quote?.totalCents;
    if(presentation.legacy&&Number.isSafeInteger(amount)&&amount>=0&&record.quote?.currency==='CHF'){
      facts.push([bookingText(language,'serviceAmount'),new Intl.NumberFormat(locales[language],{style:'currency',currency:'CHF'}).format(amount/100)]);
    }
    const metadata=[acceptedMetadata,termsMetadata(accepted.version,language),german].filter(Boolean);
    const links=[...new Map(metadata.map(entry=>[entry!.pdfUrl,entry!])).values()];
    const documentId=sha256(JSON.stringify({language,reference:record.reference,acceptance:accepted,facts,presentation}));
    const pdf=new jsPDF({orientation:'portrait',unit:'mm',format:'a4',compress:true,putOnlyUsedFonts:true,precision:4});
    pdf.setLanguage(language==='de'?'de-CH':language);
    pdf.setFileId(documentId.slice(0,32).toUpperCase());
    const date=new Date(accepted.acceptedAt).toISOString().slice(0,19).replace(/[-:T]/g,'');
    pdf.setCreationDate(`D:${date}+00'00'`);
    pdf.setProperties({title:text(presentation.title),subject:`${record.reference} | ${accepted.version} | ${language}`,
      author:'Kraken Properties and Facilities Management Gomes Mendes',creator:'Kraken PFM'});
    const left=18,right=192,bottom=276,width=right-left,lineHeight=4.65;
    let y=43;
    const font=(size=10,bold=false)=>{pdf.setFont('helvetica',bold?'bold':'normal');pdf.setFontSize(size);pdf.setTextColor(21,59,91);};
    const newPage=()=>{
      pdf.addPage();font(8,true);pdf.text('KRAKEN PFM',left,14);font(8);pdf.text(record.reference,right,14,{align:'right'});
      pdf.setDrawColor(210,226,234);pdf.line(left,19,right,19);y=28;
    };
    const ensure=(height:number)=>{if(y+height>bottom)newPage();};
    const paragraph=(value:string,{size=10,bold=false,space=3,indent=0}:{size?:number;bold?:boolean;space?:number;indent?:number}={})=>{
      font(size,bold);const lines=pdf.splitTextToSize(text(value),width-indent) as string[];
      for(let at=0;at<lines.length;){
        let count=Math.floor((bottom-y)/lineHeight)+1;
        if(count<1){newPage();continue;}
        count=Math.min(count,lines.length-at);
        if(lines.length-at-count===1&&count>1)count--;
        if(count===1&&lines.length-at>1){newPage();continue;}
        font(size,bold);for(let i=0;i<count;i++){pdf.text(lines[at+i],left+indent,y);y+=lineHeight;}
        at+=count;if(at<lines.length)newPage();
      }
      y+=space;
    };
    const heading=(value:string)=>{font(11,true);const lines=pdf.splitTextToSize(text(value),width) as string[];ensure(lines.length*lineHeight+12);paragraph(value,{size:11,bold:true,space:2});};
    const row=(label:string,value:string)=>{
      font(8.5,true);const a=pdf.splitTextToSize(text(label),width) as string[];
      font(10);const b=pdf.splitTextToSize(text(value),width) as string[];
      ensure(Math.min(3,a.length+b.length)*lineHeight+3);
      if(label)paragraph(label,{size:8.5,bold:true,space:0.5});
      paragraph(value,{space:3});
    };
    const logoWidth=35;
    pdf.addImage(invoiceBrandLogo.dataUri,'PNG',left,14,logoWidth,logoWidth*invoiceBrandLogo.height/invoiceBrandLogo.width,'kraken-original-logo','FAST');
    font(8);pdf.text('Properties & Facilities Management',right,21,{align:'right'});
    if(record.mode==='test'){font(9,true);pdf.text('TEST',right,28,{align:'right'});}
    font(18,true);const titleLines=pdf.splitTextToSize(text(presentation.title),width) as string[];
    for(const line of titleLines){pdf.text(line,left,y);y+=7;}
    y+=3;paragraph(presentation.state,{size:9,space:5});
    for(const [label,value] of facts)row(label,value);
    heading(termsPresentationText(language,'accepted'));
    paragraph(accepted.version,{size:9});
    row(termsPresentationText(language,'acceptedAt'),acceptedDate);
    if(presentation.notice)paragraph(presentation.notice,{size:9.5,space:5});
    if(!presentation.legacy)for(const item of presentation.rows)row(item.label,item.value);
    for(const section of presentation.sections){heading(section.label);paragraph(section.text,{size:9.5,space:5});}
    const copy=getTermsUiCopy(language);
    heading(termsPresentationText(language,'clause'));
    for(const entry of links){
      const href='https://krakenpfm.ch'+entry.pdfUrl;
      const label=entry.language===accepted.language?termsPresentationText(language,'pdf'):copy.documentLabel;
      ensure(lineHeight);
      font(9,true);pdf.setTextColor(20,87,120);
      pdf.textWithLink(`${text(label)} (${entry.language.toUpperCase()})`,left,y,{url:href});
      y+=lineHeight+2;
    }
    const pageCount=pdf.getNumberOfPages();
    for(let page=1;page<=pageCount;page++){
      pdf.setPage(page);pdf.setDrawColor(210,226,234);pdf.line(left,283,right,283);font(8);
      pdf.text('krakenpfm.ch · kai@krakenpfm.ch',left,290);
      pdf.text(`${copy.page} ${page} / ${pageCount}`,right,290,{align:'right'});
    }
    const content=Buffer.from(pdf.output('arraybuffer'));
    if(content.length>MAX_BYTES||content.subarray(0,5).toString()!=='%PDF-')return null;
    return {filename:`kraken-${record.reference}-terms-${language}.pdf`,content};
  }catch{return null;}
}
