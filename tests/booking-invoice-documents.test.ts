import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { BookingInvoiceDocumentSource } from '../server/booking-invoices.ts';
import { createBookingInvoiceDocuments, createFirestoreBookingInvoiceArchive, MAX_BOOKING_INVOICE_PDF_BYTES,
  renderBookingInvoicePdf, type BookingInvoiceArchive, type BookingInvoiceDocument } from '../server/booking-invoice-documents.ts';
import { createResendEmailAdapter } from '../server/booking-email.ts';

const locales = ['de','en','es','pt','it','fr'] as const;
const translations = (text:string) => Object.fromEntries(locales.map(locale=>[locale,text])) as Record<typeof locales[number],string>;
function source(testMode=false):BookingInvoiceDocumentSource {
  const address={name:'María TEST Müller',street:'Teststrasse',houseNumber:'12',postalCode:'8203',city:'Schaffhausen',country:'CH'};
  const number=(testMode?'TEST-':'')+'R-2026-0001';
  return {documentVersion:1,agreementHash:'a'.repeat(64),issuerSnapshot:{companyName:'Kraken PFM TEST',owner:'Antonio TEST',address:'Seewadelstrasse 3, 8203 Schaffhausen',uid:'CHE-TEST',email:'fixture@example.invalid',phone:'+41 00 000 00 00',updatedAt:'2026-11-29'},
    invoice:{id:number,number,bookingId:'K-TEST-1',customerId:'fixture-customer',locale:'es',customer:{...address},serviceAddress:{...address},serviceName:translations('Limpieza TEST'),
      serviceDate:'2026-12-04T08:00:00.000Z',issuedAt:'2026-11-29T10:00:00.000Z',dueAt:'2026-12-02T08:00:00.000Z',currency:'CHF',
      lines:[{description:translations('Limpieza según el acuerdo TEST'),quantity:1,unitCents:45000,totalCents:45000},{description:translations('Descuento TEST'),quantity:1,unitCents:-5000,totalCents:-5000}],
      totalCents:40000,status:'open',refundedCents:0,test:testMode,bookingRevision:1,canCheckout:true}};
}
const copyDocument=(value:BookingInvoiceDocument)=>({...value,bytes:Buffer.from(value.bytes)});
function memoryArchive():BookingInvoiceArchive&{data:Map<string,BookingInvoiceDocument>} {
  const data=new Map<string,BookingInvoiceDocument>(),key=(id:string,mode:boolean)=>`${mode}:${id}`;
  return {data,get:async(id,mode)=>data.has(key(id,mode))?copyDocument(data.get(key(id,mode))!):null,
    putIfAbsent:async doc=>{const k=key(doc.documentId,doc.test);if(!data.has(k))data.set(k,copyDocument(doc));return copyDocument(data.get(k)!);}};
}
function paidSource(){const value=source();return {...value,invoice:{...value.invoice,status:'paid' as const,canCheckout:false,
  paymentProof:{transactionId:'verified-payrexx-TEST-transaction',amountCents:value.invoice.totalCents,verifiedAt:'2026-11-30T10:00:00.000Z'}}};}

test('production renderer uses the frozen agreement and issuer in six languages without a bank or QR',()=>{
  for(const locale of locales){
    const value=source();const bytes=renderBookingInvoicePdf(value,'invoice',locale),pdf=bytes.toString('latin1');
    assert.equal(bytes.subarray(0,5).toString(),'%PDF-');assert.match(pdf,/%%EOF/);
    assert.ok(bytes.length<MAX_BOOKING_INVOICE_PDF_BYTES);
    assert.ok(pdf.includes('Kraken PFM TEST'));assert.ok(pdf.includes('R-2026-0001'));
    assert.doesNotMatch(pdf,/CH5800791123000889012|SwissQR|SPC\n0200|NICHT ZUR ZAHLUNG VERWENDEN/);
    assert.doesNotMatch(pdf,/TEST - NO REAL INVOICE|PRUEBA - SIN FACTURA/);
    const receipt=renderBookingInvoicePdf(paidSource(),'receipt',locale);
    assert.equal(receipt.subarray(0,5).toString(),'%PDF-');
    assert.ok(receipt.toString('latin1').includes('verified-payrexx-TEST-transaction'));
  }
  assert.match(renderBookingInvoicePdf(source(true),'invoice').toString('latin1'),/PRUEBA - SIN FACTURA NI PAGO REALES/);
});

test('documents reject incorrect money, unsupported customer text and unverified receipts',()=>{
  const value=source();
  assert.throws(()=>renderBookingInvoicePdf({...value,invoice:{...value.invoice,totalCents:1}},'invoice'),{code:'INVOICE_DOCUMENT_INVALID_SOURCE'});
  assert.throws(()=>renderBookingInvoicePdf({...value,invoice:{...value.invoice,customer:{...value.invoice.customer,name:'Customer 🐙'}}},'invoice'),{code:'INVOICE_DOCUMENT_UNSUPPORTED_TEXT'});
  assert.throws(()=>renderBookingInvoicePdf(value,'receipt'),{code:'INVOICE_RECEIPT_NOT_VERIFIED'});
  const paid=paidSource();
  assert.throws(()=>renderBookingInvoicePdf({...paid,invoice:{...paid.invoice,paymentProof:{...paid.invoice.paymentProof,amountCents:1}}},'receipt'),{code:'INVOICE_DOCUMENT_INVALID_SOURCE'});
  const withoutTime={...paid,invoice:{...paid.invoice,paymentProof:{...paid.invoice.paymentProof,verifiedAt:null}}};
  assert.match(renderBookingInvoicePdf(withoutTime,'receipt').toString('latin1'),/Fecha de verificaci/);
});

test('long descriptions paginate instead of clipping the invoice',()=>{
  const value=source(),lines=Array.from({length:30},()=>({description:translations('Descripción extensa TEST con detalle del alcance acordado. '.repeat(20)),quantity:1,unitCents:100,totalCents:100}));
  const bytes=renderBookingInvoicePdf({...value,invoice:{...value.invoice,lines,totalCents:3000}},'invoice');
  assert.ok((bytes.toString('latin1').match(/\/Type \/Page\b/g)||[]).length>1);
});

test('frozen branding version adds the original logo without changing historical unbranded documents',async()=>{
  const value=source(),legacy=renderBookingInvoicePdf(value,'invoice');
  assert.doesNotMatch(legacy.toString('latin1'),/\/Subtype \/Image/);
  const branded={...value,brandingVersion:1 as const},fresh=renderBookingInvoicePdf(branded,'invoice');
  assert.match(fresh.toString('latin1'),/\/Subtype \/Image/);
  assert.match(fresh.toString('latin1'),/Properties & Facilities Management/);
  assert.match(fresh.toString('latin1'),/Kraken PFM TEST/);
  const archive=memoryArchive(),documents=createBookingInvoiceDocuments({archive});
  const original=await documents.getOrCreate(value,'invoice');
  await assert.rejects(()=>documents.getOrCreate(branded,'invoice'),{code:'INVOICE_DOCUMENT_INTEGRITY_MISMATCH'});
  assert.deepEqual((await documents.getOrCreate(value,'invoice')).bytes,original.bytes);
});

test('immutable documents keep first concurrent bytes, freeze issuer and survive current payment changes',async()=>{
  const archive=memoryArchive();let renders=0;
  const documents=createBookingInvoiceDocuments({archive,clock:()=>1_800_000_000_000,render:(value,kind,locale)=>{
    const bytes=renderBookingInvoicePdf(value,kind,locale);renders++;return Buffer.concat([bytes,Buffer.from(`\n% render ${renders}`)]);
  }});
  const value=source();
  const results=await Promise.all(Array.from({length:20},()=>documents.getOrCreate(value,'invoice')));
  for(const result of results){assert.equal(result.id,result.documentId);assert.deepEqual(result.bytes,results[0].bytes);}
  assert.equal(archive.data.size,1);
  assert.deepEqual((await documents.getOrCreate(paidSource(),'invoice')).bytes,results[0].bytes);
  const linked={...value,invoice:{...value.invoice,customerId:'newly-verified-firebase-uid',bookingRevision:77}};
  assert.deepEqual((await documents.getOrCreate(linked,'invoice')).bytes,results[0].bytes);
  assert.deepEqual((await documents.getOrCreate({...value,invoice:{...value.invoice,status:'void'}},'invoice')).bytes,results[0].bytes);
  await assert.rejects(()=>documents.getOrCreate({...value,issuerSnapshot:{...value.issuerSnapshot,address:'Different TEST address'}},'invoice'),{code:'INVOICE_DOCUMENT_INTEGRITY_MISMATCH'});
  results[0].bytes[0]=0;
  assert.equal((await documents.getOrCreate(value,'invoice')).bytes.subarray(0,5).toString(),'%PDF-');
});

test('missing originals, oversized documents and corrupt archives fail closed',async()=>{
  const archive=memoryArchive(),documents=createBookingInvoiceDocuments({archive});
  await assert.rejects(()=>documents.getOrCreate(paidSource(),'invoice'),{code:'ORIGINAL_INVOICE_DOCUMENT_NOT_ARCHIVED'});
  const stored=await documents.getOrCreate(source(),'invoice');
  archive.data.get(`false:${stored.id}`)!.bytes[20]^=1;
  await assert.rejects(()=>documents.getOrCreate(source(),'invoice'),{code:'INVOICE_DOCUMENT_INTEGRITY_MISMATCH'});
  const huge=createBookingInvoiceDocuments({archive:memoryArchive(),render:()=>Buffer.alloc(MAX_BOOKING_INVOICE_PDF_BYTES+1)});
  await assert.rejects(()=>huge.getOrCreate(source(),'invoice'));
});

test('issuance state distinguishes a newly issued paid invoice from a lost historical original',async()=>{
  const documents=createBookingInvoiceDocuments({archive:memoryArchive()});
  const value={...source(),issuanceSnapshot:{status:'open' as const,refundedCents:0}};
  const original=await documents.getOrCreate(value,'invoice');
  const later={...value,invoice:{...paidSource().invoice,bookingRevision:900}};
  assert.deepEqual((await documents.getOrCreate(later,'invoice')).bytes,original.bytes);
  const fresh=createBookingInvoiceDocuments({archive:memoryArchive()});
  await assert.rejects(()=>fresh.getOrCreate(later,'invoice'),{code:'ORIGINAL_INVOICE_DOCUMENT_NOT_ARCHIVED'});
  const paid=paidSource();
  const newlyIssued={...paid,invoice:{...paid.invoice,issuedAt:'2026-12-03T11:00:00.000Z'},
    issuanceSnapshot:{status:'paid' as const,paymentProof:paid.invoice.paymentProof,refundedCents:0}};
  const document=await fresh.getOrCreate(newlyIssued,'invoice');
  assert.match(document.bytes.toString('latin1'),/Pagada/);
  assert.match(document.bytes.toString('latin1'),/03\/12\/2026/);
});

test('receipt refund versions and TEST/LIVE namespaces stay independent; hydration checks hashes and filenames',async()=>{
  const archive=memoryArchive(),documents=createBookingInvoiceDocuments({archive});
  const paid=paidSource(),first=await documents.getOrCreate(paid,'receipt');
  const laterCheck={...paid,invoice:{...paid.invoice,bookingRevision:99,paymentProof:{...paid.invoice.paymentProof,verifiedAt:'2026-12-01T10:00:00.000Z'}}};
  const same=await documents.getOrCreate(laterCheck,'receipt');
  assert.equal(same.id,first.id);assert.deepEqual(same.bytes,first.bytes);
  const refunded=await documents.getOrCreate({...paid,invoice:{...paid.invoice,status:'partially_refunded',refundedCents:10000}},'receipt');
  assert.notEqual(first.id,refunded.id);
  const trial=await documents.getOrCreate(source(true),'invoice'),live=await documents.getOrCreate(source(),'invoice');
  assert.notEqual(trial.id,live.id);assert.equal(archive.data.size,4);
  const descriptor={documentId:live.id,sha256:live.sha256,filename:live.filename,test:false};
  const attachment=await documents.hydrate(descriptor,source().invoice.id);
  assert.equal(createHash('sha256').update(attachment.content).digest('hex'),live.sha256);
  await assert.rejects(()=>documents.hydrate(descriptor,source().invoice.id,'es'),{code:'INVOICE_ATTACHMENT_INTEGRITY_MISMATCH'});
  assert.deepEqual((await documents.hydrate({...descriptor,locale:'es'},source().invoice.id,'es')).content,attachment.content);
  await assert.rejects(()=>documents.hydrate({...descriptor,test:true}),{code:'INVOICE_ATTACHMENT_INTEGRITY_MISMATCH'});
  await assert.rejects(()=>documents.hydrate({...descriptor,sha256:'b'.repeat(64)}),{code:'INVOICE_ATTACHMENT_INTEGRITY_MISMATCH'});
  await assert.rejects(()=>documents.hydrate({...descriptor,filename:'../invoice.pdf'}),{code:'INVOICE_ATTACHMENT_DESCRIPTOR_INVALID'});
  await assert.rejects(()=>documents.hydrate(descriptor,'R-2026-9999'),{code:'INVOICE_ATTACHMENT_INTEGRITY_MISMATCH'});
});

test('Firestore archive uses private mode-separated create-only documents',async()=>{
  const data=new Map<string,BookingInvoiceDocument>();let tail=Promise.resolve();const writes:string[]=[];
  const snapshot=(key:string)=>({exists:data.has(key),data:()=>data.has(key)?copyDocument(data.get(key)!):undefined});
  const fake={collection:(name:string)=>({doc:(id:string)=>({key:`${name}/${id}`,get:async()=>snapshot(`${name}/${id}`)})}),
    runTransaction:async(work:(tx:unknown)=>Promise<unknown>)=>{let release!:()=>void;const before=tail;tail=new Promise<void>(r=>{release=r;});await before;try{return await work({get:async(ref:{key:string})=>snapshot(ref.key),create:(ref:{key:string},doc:BookingInvoiceDocument)=>{assert.equal(data.has(ref.key),false);data.set(ref.key,copyDocument(doc));writes.push(ref.key);}});}finally{release();}}};
  const archive=createFirestoreBookingInvoiceArchive(fake as unknown as Parameters<typeof createFirestoreBookingInvoiceArchive>[0]);
  const documents=createBookingInvoiceDocuments({archive});
  const copies=await Promise.all(Array.from({length:10},()=>documents.getOrCreate(source(),'invoice')));
  assert.equal(new Set(copies.map(doc=>doc.sha256)).size,1);assert.equal(writes.length,1);
  assert.ok(writes[0].startsWith('kraken_invoice_documents/'));
  await documents.getOrCreate(source(true),'invoice');assert.equal(writes.length,2);
  assert.ok(writes[1].startsWith('kraken_test_invoice_documents/'));
});

test('Resend receives validated PDF attachments as Base64 and retains its original idempotency semantics',async()=>{
  const bytes=renderBookingInvoicePdf(source(),'invoice');let payload:any,headers:any,calls=0;
  const send=createResendEmailAdapter('TEST-api-key',async(_url,options)=>{calls++;payload=JSON.parse(String(options!.body));headers=options!.headers;return new Response(JSON.stringify({id:'TEST-provider-id'}),{status:200});});
  const message={from:'fixture@example.invalid',to:'recipient@example.invalid',subject:'TEST',text:'TEST',html:'<p>TEST</p>',replyTo:'reply@example.invalid',idempotencyKey:'unchanged-stable-key'};
  await send({...message,attachments:[{filename:'R-2026-0001-invoice-es.pdf',content:bytes}]});
  assert.equal(headers['Idempotency-Key'],'unchanged-stable-key');assert.equal(payload.reply_to,'reply@example.invalid');
  assert.deepEqual(Buffer.from(payload.attachments[0].content,'base64'),bytes);
  await send({...message,attachments:[{filename:'receipt.pdf',content:bytes.toString('base64')}]});assert.equal(calls,2);
  await send(message);assert.equal('attachments' in payload,false);
  for(const attachments of [[{filename:'../x.pdf',content:bytes}],[{filename:'x.pdf',path:'https://example.invalid/private.pdf'}],[{filename:'x.pdf',content:'bad-base64'}],[{filename:'x.pdf',content:Buffer.from('<html>Not a PDF</html>')}],[{filename:'x.pdf',content:Buffer.alloc(MAX_BOOKING_INVOICE_PDF_BYTES+1)}]]){
    const before=calls;await assert.rejects(()=>send({...message,attachments}),{code:'EMAIL_ATTACHMENT_INVALID',definitelyNotSent:true});assert.equal(calls,before);
  }
  const unknown=createResendEmailAdapter('TEST',async()=>{throw new Error('TEST timeout');});
  await assert.rejects(()=>unknown({...message,attachments:[{filename:'x.pdf',content:bytes}]}),{code:'EMAIL_OUTCOME_UNKNOWN'});
});

test('layout version 2 uses the unchanged original logo alone and localizes its invoice and receipt hierarchy',()=>{
  const value={...source(true),brandingVersion:2 as const,issuanceSnapshot:{status:'open' as const,refundedCents:0}};
  const labels={de:['Rechnung','Rechnung an','Leistungsort','Gesamtbetrag'],en:['Invoice','Billed to','Service address','Total amount'],es:['Factura','Facturado a','Direcci','Importe total'],pt:['Fatura','Faturado a','Morada do servi','Montante total'],it:['Fattura','Fatturato a','Indirizzo del servizio','Importo totale'],fr:['Facture','Factur','Adresse de la prestation','Montant total']};
  for(const locale of locales){
    const pdf=renderBookingInvoicePdf(value,'invoice',locale).toString('latin1');
    assert.match(pdf,/\/Subtype \/Image/);assert.doesNotMatch(pdf,/Properties & Facilities Management/);
    assert.match(pdf,/Kraken PFM TEST/);assert.match(pdf,/TEST-R-2026-0001/);
    for(const label of labels[locale])assert.ok(pdf.includes(label),`${locale}: ${label}`);
    const paid={...value,invoice:{...value.invoice,status:'paid' as const,paymentProof:{transactionId:'TEST-payment-v2',amountCents:40000,verifiedAt:'2026-11-30T12:00:00Z'}}};
    const receipt=renderBookingInvoicePdf(paid,'receipt',locale).toString('latin1');
    assert.match(receipt,/TEST-payment-v2/);assert.match(receipt,/\/Subtype \/Image/);assert.doesNotMatch(receipt,/Properties & Facilities Management/);
  }
  assert.match(renderBookingInvoicePdf(value,'invoice','es').toString('latin1'),/Misma direcci/);
  const different={...value,invoice:{...value.invoice,serviceAddress:{...value.invoice.serviceAddress,street:'Different TEST street'}}};
  assert.match(renderBookingInvoicePdf(different,'invoice','es').toString('latin1'),/Different TEST street/);
  assert.doesNotMatch(renderBookingInvoicePdf(different,'invoice','es').toString('latin1'),/Misma direcci/);
});

test('version 2 long names and multi-page descriptions remain bounded, with totals after all line items in every locale',()=>{
  const value=source(true),name='TEST fictitious customer with a seventy-character name for layout review';
  const descriptions=translations('TEST v2sentinel long line description within the frozen agreed service. '.repeat(20));
  const lines=Array.from({length:24},()=>({description:descriptions,quantity:1,unitCents:1000,totalCents:1000}));
  const long={...value,brandingVersion:2 as const,invoice:{...value.invoice,customer:{...value.invoice.customer,name},serviceAddress:{...value.invoice.serviceAddress,name,street:'A different TEST service address'},lines,totalCents:24000}};
  for(const locale of locales){
    const pdf=renderBookingInvoicePdf(long,'invoice',locale),text=pdf.toString('latin1');
    assert.ok((text.match(/\/Type \/Page\b/g)||[]).length>2);assert.ok(pdf.length<MAX_BOOKING_INVOICE_PDF_BYTES);
    assert.equal((text.match(/v2sentinel/g)||[]).length,24*20);
    assert.ok(text.lastIndexOf('v2sentinel')<text.lastIndexOf(locale==='es'?'Importe total':locale==='de'?'Gesamtbetrag':locale==='en'?'Total amount':locale==='pt'?'Montante total':locale==='it'?'Importo totale':'Montant total'));
  }
});

test('language copies require an intact original and preserve archived bytes across payment, refunds and customer linkage',async()=>{
  const archive=memoryArchive(),documents=createBookingInvoiceDocuments({archive}),value={...source(true),brandingVersion:2 as const,issuanceSnapshot:{status:'open' as const,refundedCents:0}};
  const original=await documents.getOrCreate(value,'invoice');
  const paid={...value,invoice:{...value.invoice,status:'paid' as const,paymentProof:{transactionId:'TEST-verified-language',amountCents:40000,verifiedAt:'2026-11-30T12:00:00Z'},bookingRevision:12,customerId:'TEST-linked-account'}};
  const copy=await documents.getForCommunication(paid,'invoice','fr');
  assert.match(copy.bytes.toString('latin1'),/Copie traduite/);assert.equal(copy.locale,'fr');
  assert.equal(copy.translationCopy?.originalDocumentId,original.documentId);assert.equal(copy.translationCopy?.originalSha256,original.sha256);
  assert.equal(copy.translationCopy?.paymentPart,false);
  const refunded={...paid,invoice:{...paid.invoice,status:'partially_refunded' as const,refundedCents:10000,bookingRevision:90}};
  assert.deepEqual((await documents.getForCommunication(refunded,'invoice','fr')).bytes,copy.bytes);
  assert.deepEqual((await documents.getForCommunication(refunded,'invoice','es')).bytes,original.bytes);
  const missing=createBookingInvoiceDocuments({archive:memoryArchive()});
  await assert.rejects(()=>missing.getForCommunication(paid,'invoice','de'),{code:'ORIGINAL_INVOICE_DOCUMENT_NOT_ARCHIVED'});
  archive.data.get(`true:${original.id}`)!.bytes[20]^=1;
  await assert.rejects(()=>documents.getForCommunication(paid,'invoice','fr'),{code:'INVOICE_DOCUMENT_INTEGRITY_MISMATCH'});
});

test('new attachment descriptors bind the document to the frozen communication language while old descriptors remain compatible',async()=>{
  const documents=createBookingInvoiceDocuments({archive:memoryArchive()}),document=await documents.getForCommunication({...source(true),brandingVersion:2},'invoice','fr');
  const descriptor={documentId:document.id,sha256:document.sha256,filename:document.filename,test:true,locale:'fr' as const};
  assert.equal((await documents.hydrate(descriptor,source(true).invoice.id,'fr')).filename,document.filename);
  await assert.rejects(()=>documents.hydrate(descriptor,source(true).invoice.id,'de'),{code:'INVOICE_ATTACHMENT_INTEGRITY_MISMATCH'});
  await assert.rejects(()=>documents.hydrate({...descriptor,locale:'es'},source(true).invoice.id,'es'),{code:'INVOICE_ATTACHMENT_INTEGRITY_MISMATCH'});
  const {locale:_newMarker,...oldDescriptor}=descriptor;
  // Only old envelopes with no language marker use the legacy contract.
  assert.equal((await documents.hydrate(oldDescriptor,source(true).invoice.id)).filename,document.filename);
  await assert.rejects(()=>documents.hydrate(oldDescriptor,source(true).invoice.id,'fr'),{code:'INVOICE_ATTACHMENT_INTEGRITY_MISMATCH'});
});
