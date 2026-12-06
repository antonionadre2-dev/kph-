import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseEnv} from 'node:util';
import {isSCORReferenceValid} from 'swissqrbill/utils';
import {SwissQRCode} from 'swissqrbill/svg';
import type {Data as SwissQrData} from 'swissqrbill/types';
// Inspect the installed official encoder's payload as well as its actual symbol;
// no independent QR decoder is installed, and no bank/portal check is claimed.
import {generateQRData} from '../node_modules/swissqrbill/lib/esm/shared/qr-code.js';
import {bookingInvoicePaymentDetails,createBookingInvoiceDocuments,renderBookingInvoicePdf,type BookingInvoiceArchive,type BookingInvoiceDocument} from '../server/booking-invoice-documents.ts';
import {captureBookingInvoiceBankSnapshot,bookingBankTestNotices} from '../server/booking-bank-config.ts';
import type {BookingInvoiceDocumentSource} from '../server/booking-invoices.ts';
import type {BookingInvoiceBankSnapshotV1} from '../src/invoicing/types.ts';

// Only the package's PUBLIC SIX examples are used. No owner banking data.
const env=parseEnv(readFileSync(new URL('../integrations/invoices-test/.env.test.example',import.meta.url),'utf8'));
const locales=['de','en','es','pt','it','fr'] as const;
const translated=(value:string)=>Object.fromEntries(locales.map(locale=>[locale,value])) as Record<typeof locales[number],string>;
function fixture(mode:'live'|'test'='test'):BookingInvoiceDocumentSource&{bankSnapshot:BookingInvoiceBankSnapshotV1}{
 const number=(mode==='test'?'TEST-':'')+'R-2026-9003',address={name:'TEST Musterkunde',street:'Testweg',houseNumber:'4',postalCode:'8203',city:'Schaffhausen',country:'CH'};
 const bank={name:env.KRAKEN_BANK_HOLDER_NAME,street:env.KRAKEN_BANK_STREET,houseNumber:env.KRAKEN_BANK_HOUSE_NUMBER,postalCode:env.KRAKEN_BANK_POSTAL_CODE,
  city:env.KRAKEN_BANK_CITY,country:'CH' as const,iban:env.KRAKEN_BANK_IBAN};
 const bankSnapshot=captureBookingInvoiceBankSnapshot({version:1,[mode]:{source:mode==='test'?'test_fixture':'owner_supplied',bank}},mode,number);
 if(bankSnapshot?.version!==1)throw Error('V1_TEST_FIXTURE_REQUIRED');
 return{documentVersion:1,agreementHash:'d'.repeat(64),issuerSnapshot:{companyName:'Kraken TEST',owner:'TEST owner',address:'Testweg 4, 8203 Schaffhausen',uid:'CHE-TEST',email:'test@example.invalid',phone:'+41 00 000 00 00',updatedAt:'2026-11-30'},
  bankSnapshot,issuanceSnapshot:{status:'open',refundedCents:0},invoice:{id:number,number,bookingId:'TEST-ONLY-9003',customerId:'TEST-customer',locale:'es',customer:{...address},serviceAddress:{...address},
   serviceName:translated('TEST service'),serviceDate:'2026-12-04T09:00:00.000Z',issuedAt:'2026-11-29T10:00:00.000Z',dueAt:'2026-12-02T09:00:00.000Z',currency:'CHF',
   lines:[{description:translated('Fictional TEST service only'),quantity:1,unitCents:45000,totalCents:45000}],totalCents:45000,status:'open',refundedCents:0,test:mode==='test',bookingRevision:1,canCheckout:true}};
}
function memory():BookingInvoiceArchive{
 const rows=new Map<string,BookingInvoiceDocument>(),clone=(v:BookingInvoiceDocument)=>({...v,bytes:Buffer.from(v.bytes)});
 return{get:async(id,mode)=>rows.has(`${mode}:${id}`)?clone(rows.get(`${mode}:${id}`)!):null,putIfAbsent:async value=>{const key=`${value.test}:${value.id}`;if(!rows.has(key))rows.set(key,clone(value));return clone(rows.get(key)!);}};
}
const nonMessage=bookingBankTestNotices.EN;
function nonFixture(paymentMessage:string=nonMessage,mode:'test'|'live'='test'):BookingInvoiceDocumentSource{
 const source=fixture(mode);
 const bank={...source.bankSnapshot!.bank,name:'TEST LT CREDITOR',street:'Testo gatve',houseNumber:'99',postalCode:'01100',city:'Vilnius',country:'LT' as const};
 return{...source,bankSnapshot:captureBookingInvoiceBankSnapshot({version:2,[mode]:{source:mode==='test'?'test_fixture':'owner_supplied',bank,paymentReferenceType:'NON',paymentMessage}},mode,source.invoice.number)};
}
function officialNonData(source:BookingInvoiceDocumentSource,paymentMessage:string):SwissQrData{
 const bank=source.bankSnapshot!.bank,customer=source.invoice.customer;
 const address=(value:typeof bank|typeof customer)=>({name:value.name,address:value.street,buildingNumber:value.houseNumber,zip:value.postalCode,city:value.city,country:value.country});
 return{currency:'CHF',amount:source.invoice.test?0:source.invoice.totalCents/100,creditor:{...address(bank),account:bank.iban},debtor:address(customer),message:paymentMessage};
}
function officialSymbol(data:SwissQrData){const code=new SwissQRCode(data);code.element.setAttribute('x','5mm');code.element.setAttribute('y','5mm');return code.toString();}

test('TEST QR is the official zero-amount SCOR notification with explicit provenance and language fallback',()=>{
 const source=fixture(),details=bookingInvoicePaymentDetails(source,'es');
 assert.equal(details.test,true);assert.equal(details.qrAmountCents,0);assert.equal(details.totalCents,45000);assert.equal(details.paymentReferenceType,'SCOR');
 assert.equal(details.bank.holderName,env.KRAKEN_BANK_HOLDER_NAME);assert.equal(details.bank.iban,env.KRAKEN_BANK_IBAN);
 assert.equal(details.ownershipVerified,false);assert.equal(details.validation.sixPortalChecked,false);assert.equal(details.source,'test_fixture');
 assert.equal(isSCORReferenceValid(details.paymentReference),true);assert.equal(details.paymentReference,source.bankSnapshot!.paymentReference);
 assert.match(details.qrSvg,/^<svg[^>]*width="56mm"[^>]*height="56mm"/);assert.match(details.qrSvg,/x="5mm" y="5mm"/);assert.match(details.qrSvg,/fill="white"/);assert.match(details.paymentPartSvg,/width="210mm" height="105mm"/);
 assert.match(details.paymentPartSvg,/DO NOT USE FOR PAYMENT/);assert.equal(details.slipLanguage,'EN');
 assert.deepEqual(locales.map(locale=>bookingInvoicePaymentDetails(source,locale).slipLanguage),['DE','EN','EN','EN','IT','FR']);
});

test('synthetic LIVE calculations use the exact frozen cents and reference without producing any deliverable or bank call',()=>{
 const source=fixture('live'),details=bookingInvoicePaymentDetails(source,'de');
 assert.equal(details.test,false);assert.equal(details.qrAmountCents,45000);assert.equal(details.source,'owner_supplied');assert.equal(details.ownershipVerified,false);
 assert.equal(isSCORReferenceValid(details.paymentReference),true);assert.doesNotMatch(details.paymentPartSvg,/DO NOT USE FOR PAYMENT|NICHT ZUR ZAHLUNG VERWENDEN/);
 assert.match(details.paymentPartSvg,/450\.00/);assert.match(details.paymentPartSvg,/TEST Musterkunde/);
});

test('bank details fail closed for wrong binding, unsupported QR-IBAN, paid, void or reviewed invoices',()=>{
 const source=fixture();
 assert.throws(()=>bookingInvoicePaymentDetails({...source,bankSnapshot:undefined}),{code:'INVOICE_BANK_NOT_CONFIGURED'});
 assert.throws(()=>bookingInvoicePaymentDetails({...source,bankSnapshot:{...source.bankSnapshot!,paymentReference:'RF00INVALID'}}));
 assert.throws(()=>bookingInvoicePaymentDetails({...source,bankSnapshot:{...source.bankSnapshot!,mode:'live'}}));
 assert.throws(()=>bookingInvoicePaymentDetails({...source,bankSnapshot:{...source.bankSnapshot!,bank:{...source.bankSnapshot!.bank,iban:env.KRAKEN_TEST_QR_IBAN}}}));
 for(const status of ['paid','void','refunded'] as const)assert.throws(()=>bookingInvoicePaymentDetails({...source,invoice:{...source.invoice,status}}),{code:'INVOICE_BANK_PAYMENT_NOT_AVAILABLE'});
 assert.throws(()=>bookingInvoicePaymentDetails({...source,invoice:{...source.invoice,paymentReviewCode:'TEST_REVIEW'}}),{code:'INVOICE_BANK_PAYMENT_NOT_AVAILABLE'});
});

test('structured address data is preserved without guessing and SVG text cannot become markup',()=>{
 const source=fixture();source.invoice.customer={...source.invoice.customer,name:'TEST A & <script>',street:'Testweg 4, zweite Etage',houseNumber:''};
 const details=bookingInvoicePaymentDetails(source,'en');
 assert.match(details.paymentPartSvg,/&amp; &lt;script&gt;/);assert.doesNotMatch(details.paymentPartSvg,/<script>/);
 assert.match(details.paymentPartSvg,/Testweg 4, zweite Etage/);
 assert.throws(()=>bookingInvoicePaymentDetails({...source,invoice:{...source.invoice,customer:{...source.invoice.customer,street:'A'.repeat(71)}}}),{code:'INVOICE_QR_INVALID_ADDRESS'});
});

test('new TEST PDFs contain the official vector payment part; historical snapshots without a bank cannot be retrofitted',async()=>{
 const source=fixture(),pdf=renderBookingInvoicePdf(source,'invoice','es');
 assert.match(pdf.toString('latin1'),/Payment part/);assert.match(pdf.toString('latin1'),/DO NOT USE FOR PAYMENT/);
 assert.match(pdf.toString('latin1'),/TEST Muster Krankenkasse/);assert.ok(pdf.length<768*1024);
 const archive=memory(),documents=createBookingInvoiceDocuments({archive});
 const old={...source,bankSnapshot:undefined},original=await documents.getOrCreate(old,'invoice');
 assert.doesNotMatch(original.bytes.toString('latin1'),/Payment part|Muster Krankenkasse/);
 await assert.rejects(()=>documents.getOrCreate(source,'invoice'),{code:'INVOICE_DOCUMENT_INTEGRITY_MISMATCH'});
 assert.deepEqual((await documents.getOrCreate(old,'invoice')).bytes,original.bytes);
 const first=await createBookingInvoiceDocuments({archive:memory()}).getOrCreate(source,'invoice');
 assert.ok(first.bytes.length>original.bytes.length);
});

test('canonical manual-payment receipts name the bank method and actual credit date, never Payrexx or a payable QR',async()=>{
 const source=fixture(),payment={id:'BANK-TEST-9003',amountCents:45000,method:'bank_transfer' as const,paidAt:'2026-11-30',source:'owner_manual' as const,note:'INTERNAL MUST NOT PRINT',recordedBy:'INTERNAL-UID'};
 const paid={...source,invoice:{...source.invoice,status:'paid' as const,payment,receiptReady:true,canCheckout:false}};
 const receipt=renderBookingInvoicePdf(paid,'receipt','es').toString('latin1');
 assert.match(receipt,/Pago confirmado manualmente/);assert.match(receipt,/30\/11\/2026/);assert.doesNotMatch(receipt,/Payrexx|Muster Krankenkasse|Payment part|INTERNAL/);
 assert.throws(()=>bookingInvoicePaymentDetails(paid),{code:'INVOICE_BANK_PAYMENT_NOT_AVAILABLE'});
 const docs=createBookingInvoiceDocuments({archive:memory()}),first=await docs.getOrCreate(paid,'receipt');
 const changedInternal={...paid,invoice:{...paid.invoice,payment:{...payment,note:'OTHER INTERNAL',recordedBy:'OTHER UID'}}};
 assert.deepEqual((await docs.getOrCreate(changedInternal,'receipt')).bytes,first.bytes);
 const issuedPaid={...paid,issuanceSnapshot:{status:'paid' as const,payment,refundedCents:0}};
 const invoice=await createBookingInvoiceDocuments({archive:memory()}).getOrCreate(issuedPaid,'invoice');
 assert.doesNotMatch(invoice.bytes.toString('latin1'),/Payment part|Muster Krankenkasse/);
});

test('new version-2 language copies freeze their QR eligibility at creation and never reconstruct a missing original after payment',async()=>{
 const source={...fixture(),brandingVersion:2 as const},documents=createBookingInvoiceDocuments({archive:memory()});
 const original=await documents.getOrCreate(source,'invoice');
 const openCopy=await documents.getForCommunication(source,'invoice','en');
 assert.match(openCopy.bytes.toString('latin1'),/Translated copy/);assert.match(openCopy.bytes.toString('latin1'),/Payment part/);
 assert.equal(openCopy.translationCopy?.paymentPart,true);
 const paid={...source,invoice:{...source.invoice,status:'paid' as const,canCheckout:false,paymentProof:{transactionId:'TEST-verified-only',amountCents:45000,verifiedAt:'2026-11-30T12:00:00Z'}}};
 assert.deepEqual((await documents.getForCommunication(paid,'invoice','en')).bytes,openCopy.bytes);
 assert.deepEqual((await documents.getForCommunication(paid,'invoice','es')).bytes,original.bytes);
 const newPaidCopy=await documents.getForCommunication(paid,'invoice','de');
 assert.equal(newPaidCopy.translationCopy?.paymentPart,false);assert.doesNotMatch(newPaidCopy.bytes.toString('latin1'),/Zahlteil|Payment part|Muster Krankenkasse/);
 const refunded={...paid,invoice:{...paid.invoice,status:'refunded' as const,refundedCents:45000,bookingRevision:99}};
 assert.deepEqual((await documents.getForCommunication(refunded,'invoice','de')).bytes,newPaidCopy.bytes);
 const missing=createBookingInvoiceDocuments({archive:memory()});
 await assert.rejects(()=>missing.getForCommunication(paid,'invoice','fr'),{code:'ORIGINAL_INVOICE_DOCUMENT_NOT_ARCHIVED'});
});

test('v2 TEST QR preserves NON blank reference and the exact mandatory message in all six languages',()=>{
 const source=nonFixture(),expected=officialNonData(source,nonMessage),payload=generateQRData(expected).split('\n');
 assert.equal(payload[10],'LT');assert.equal(payload[18],'0.00');assert.deepEqual(payload.slice(27),['NON','',nonMessage,'EPD']);
 // This catches the SDK's distinction: reference:'' would encode SCOR, not NON.
 assert.equal(generateQRData({...expected,reference:''}).split('\n')[27],'SCOR');
 for(const locale of locales){
  const details=bookingInvoicePaymentDetails(source,locale);
  assert.equal(details.test,true);assert.equal(details.qrAmountCents,0);assert.equal(details.paymentReferenceType,'NON');assert.equal(details.paymentReference,'');assert.equal(details.paymentMessage,nonMessage);
  assert.equal(details.validation.referenceChecksumValid,null);assert.equal(details.validation.sixPortalChecked,false);assert.equal(details.ownershipVerified,false);
  assert.ok(details.qrSvg.includes(officialSymbol(expected)),'The actual QR modules must match the official encoder for the exact NON data.');
  assert.match(details.qrSvg,/height="64mm"/);assert.match(details.qrSvg,/>TEST - NOT FOR PAYMENT<\/text>/);assert.match(details.paymentPartSvg,/DO NOT USE FOR PAYMENT/);assert.equal(details.slipLanguage,'EN');
  assert.equal(payload[29],nonMessage);assert.ok(!payload[29].includes(source.invoice.number));
 }
});

test('arbitrary NON routing messages stay exact in synthetic LIVE encoder data only, never in zero-amount TEST notifications',()=>{
 const message='  TEST ONLY - NOT FOR PAYMENT: Äé €  ',source=nonFixture(message,'live'),expected=officialNonData(source,message);
 for(const locale of locales){const details=bookingInvoicePaymentDetails(source,locale);assert.equal(details.test,false);assert.equal(details.qrAmountCents,45000);assert.equal(details.paymentMessage,message);assert.ok(details.qrSvg.includes(officialSymbol(expected)));assert.equal(generateQRData(expected).split('\n')[29],message);}
 assert.throws(()=>nonFixture(message),{code:'BANK_TEST_MESSAGE_REQUIRED'});
 const testSource=nonFixture(),snapshot=testSource.bankSnapshot!;if(snapshot.version!==2)throw Error('V2_TEST_FIXTURE_REQUIRED');
 assert.throws(()=>bookingInvoicePaymentDetails({...testSource,bankSnapshot:{...snapshot,paymentMessage:message}}),{code:'BANK_TEST_MESSAGE_REQUIRED'});
 for(const[language,notice]of Object.entries(bookingBankTestNotices)){const details=bookingInvoicePaymentDetails(nonFixture(notice),'es');assert.equal(details.paymentMessage,notice);assert.equal(details.slipLanguage,language);assert.equal(details.qrAmountCents,0);}
});

test('v1 SCOR QR serialization and language-specific notices remain unchanged',()=>{
 const source=fixture(),bank=source.bankSnapshot!.bank,customer=source.invoice.customer;
 const notices={de:'NICHT ZUR ZAHLUNG VERWENDEN',en:'DO NOT USE FOR PAYMENT',es:'DO NOT USE FOR PAYMENT',pt:'DO NOT USE FOR PAYMENT',it:'NON UTILIZZARE PER IL PAGAMENTO',fr:'NE PAS UTILISER POUR LE PAIEMENT'};
 for(const locale of locales){
  const details=bookingInvoicePaymentDetails(source,locale),expected:SwissQrData={currency:'CHF',amount:0,creditor:{name:bank.name,address:bank.street,buildingNumber:bank.houseNumber,zip:bank.postalCode,city:bank.city,country:bank.country,account:bank.iban},debtor:{name:customer.name,address:customer.street,buildingNumber:customer.houseNumber,zip:customer.postalCode,city:customer.city,country:customer.country},reference:source.bankSnapshot!.paymentReference,message:notices[locale]};
  const originalSvg='<svg xmlns="http://www.w3.org/2000/svg" width="56mm" height="56mm"><rect width="56mm" height="56mm" fill="white"/>'+officialSymbol(expected)+'</svg>';
  assert.equal(details.qrSvg,originalSvg);assert.equal(details.paymentReferenceType,'SCOR');assert.equal(details.validation.referenceChecksumValid,true);assert.equal('paymentMessage' in details,false);
 }
});

test('NON snapshots bind their invoice and immutable archived PDFs across all language copies',async()=>{
 const source={...nonFixture(),brandingVersion:2 as const},documents=createBookingInvoiceDocuments({archive:memory()});
 assert.throws(()=>bookingInvoicePaymentDetails({...source,invoice:{...source.invoice,number:'TEST-R-2026-9999'}}));
 const snapshot=source.bankSnapshot!;assert.equal(snapshot.version,2);if(snapshot.version!==2)throw Error('V2_TEST_FIXTURE_REQUIRED');
 assert.throws(()=>bookingInvoicePaymentDetails({...source,bankSnapshot:{...snapshot,invoiceNumber:'TEST-R-2026-9999'}}));
 assert.throws(()=>bookingInvoicePaymentDetails({...source,bankSnapshot:{...snapshot,paymentReference:'RF00INVALID'} as unknown as typeof snapshot}));
 const original=await documents.getOrCreate(source,'invoice');
 const separateTestNotice={de:'TEST - KEINE',en:'TEST - NO REAL',es:'PRUEBA - SIN',pt:'TESTE - SEM',it:'TEST - NESSUNA',fr:'TEST - AUCUNE'};
 for(const locale of locales){
  const document=await documents.getForCommunication(source,'invoice',locale),text=document.bytes.toString('latin1');
  assert.equal(document.locale,locale);assert.equal(document.test,true);assert.match(text,/DO NOT USE FOR PAYMENT/);assert.ok(text.includes(separateTestNotice[locale]));assert.match(text,/TEST LT CREDITOR/);assert.ok(document.bytes.length<768*1024);assert.equal(document.bytes.subarray(0,5).toString(),'%PDF-');
  assert.deepEqual((await documents.getForCommunication(source,'invoice',locale)).bytes,document.bytes);
 }
 const changed=nonFixture(bookingBankTestNotices.DE);
 await assert.rejects(()=>documents.getOrCreate({...changed,brandingVersion:2},'invoice'),{code:'INVOICE_DOCUMENT_INTEGRITY_MISMATCH'});
 assert.deepEqual((await documents.getOrCreate(source,'invoice')).bytes,original.bytes);
});
