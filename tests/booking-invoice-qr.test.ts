import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseEnv} from 'node:util';
import {isSCORReferenceValid} from 'swissqrbill/utils';
import {bookingInvoicePaymentDetails,createBookingInvoiceDocuments,renderBookingInvoicePdf,type BookingInvoiceArchive,type BookingInvoiceDocument} from '../server/booking-invoice-documents.ts';
import {captureBookingInvoiceBankSnapshot} from '../server/booking-bank-config.ts';
import type {BookingInvoiceDocumentSource} from '../server/booking-invoices.ts';

// Only the package's PUBLIC SIX examples are used. No owner banking data.
const env=parseEnv(readFileSync(new URL('../integrations/invoices-test/.env.test.example',import.meta.url),'utf8'));
const locales=['de','en','es','pt','it','fr'] as const;
const translated=(value:string)=>Object.fromEntries(locales.map(locale=>[locale,value])) as Record<typeof locales[number],string>;
function fixture(mode:'live'|'test'='test'):BookingInvoiceDocumentSource{
 const number=(mode==='test'?'TEST-':'')+'R-2026-9003',address={name:'TEST Musterkunde',street:'Testweg',houseNumber:'4',postalCode:'8203',city:'Schaffhausen',country:'CH'};
 const bank={name:env.KRAKEN_BANK_HOLDER_NAME,street:env.KRAKEN_BANK_STREET,houseNumber:env.KRAKEN_BANK_HOUSE_NUMBER,postalCode:env.KRAKEN_BANK_POSTAL_CODE,
  city:env.KRAKEN_BANK_CITY,country:'CH' as const,iban:env.KRAKEN_BANK_IBAN};
 const bankSnapshot=captureBookingInvoiceBankSnapshot({version:1,[mode]:{source:mode==='test'?'test_fixture':'owner_supplied',bank}},mode,number);
 return{documentVersion:1,agreementHash:'d'.repeat(64),issuerSnapshot:{companyName:'Kraken TEST',owner:'TEST owner',address:'Testweg 4, 8203 Schaffhausen',uid:'CHE-TEST',email:'test@example.invalid',phone:'+41 00 000 00 00',updatedAt:'2026-11-30'},
  bankSnapshot,issuanceSnapshot:{status:'open',refundedCents:0},invoice:{id:number,number,bookingId:'TEST-ONLY-9003',customerId:'TEST-customer',locale:'es',customer:{...address},serviceAddress:{...address},
   serviceName:translated('TEST service'),serviceDate:'2026-12-04T09:00:00.000Z',issuedAt:'2026-11-29T10:00:00.000Z',dueAt:'2026-12-02T09:00:00.000Z',currency:'CHF',
   lines:[{description:translated('Fictional TEST service only'),quantity:1,unitCents:45000,totalCents:45000}],totalCents:45000,status:'open',refundedCents:0,test:mode==='test',bookingRevision:1,canCheckout:true}};
}
function memory():BookingInvoiceArchive{
 const rows=new Map<string,BookingInvoiceDocument>(),clone=(v:BookingInvoiceDocument)=>({...v,bytes:Buffer.from(v.bytes)});
 return{get:async(id,mode)=>rows.has(`${mode}:${id}`)?clone(rows.get(`${mode}:${id}`)!):null,putIfAbsent:async value=>{const key=`${value.test}:${value.id}`;if(!rows.has(key))rows.set(key,clone(value));return clone(rows.get(key)!);}};
}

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
