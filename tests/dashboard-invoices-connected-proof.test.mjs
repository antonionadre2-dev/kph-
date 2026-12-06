import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseInvoiceProofArguments,assertInvoiceProofScope,assertInvoiceProofCapability,assertInvoiceProofRequest,assertInvoiceProofRecord,assertInvoiceProofInvoice,assertInvoiceProofOutbox,safeInvoiceProofFailure,INVOICE_PROOF_SCOPE as S} from '../scripts/dashboard-invoices-connected-proof.mjs';
import {BOOKING_TERMS_VERSION} from '../src/booking/terms.ts';

const args=['--run','--ack-test-writes',S.project,'--test-project',S.project,'--origin',S.origin,'--env-file',S.privateDirectory+'/preview.env','--credentials-file',S.privateDirectory+'/test-users.json'];
const booking={available:true,mode:'test',invoicesReady:true,paymentReady:false,emailReady:false,termsVersion:BOOKING_TERMS_VERSION};
const chat={enabled:true,environment:'connected-test',projectId:S.project,databaseId:'(default)',origin:S.origin};

test('import and TEST scope parsing cannot start a connected run or accept an implicit action',()=>{
 assert.equal(parseInvoiceProofArguments(args).run,true);
 assert.deepEqual(parseInvoiceProofArguments(args).languages,['es','de']);
 assert.deepEqual(parseInvoiceProofArguments([...args,'--languages','de,en,es,pt,it,fr']).languages,['de','en','es','pt','it','fr']);
 for(const changed of[
  args.filter((_,i)=>i!==0),
  args.filter((_,i)=>![1,2].includes(i)),
  args.map(x=>x===S.origin?'https://krakenpfm.ch':x),
  args.map(x=>x===S.project?'vivid-kite-477020-h6':x),
  args.map(x=>x===S.privateDirectory+'/preview.env'?'/tmp/preview.env':x),
  args.map(x=>x===S.privateDirectory+'/test-users.json'?'/tmp/test-users.json':x),
  [...args,'--run'],[...args,'--check'],[...args,'--languages','es,es'],[...args,'--languages','ES'],[...args,'--output-directory','/tmp/proof']
 ])assert.throws(()=>parseInvoiceProofArguments(changed));
 const check=args.filter((_,i)=>![0,1,2].includes(i));assert.equal(parseInvoiceProofArguments(['--check',...check]).check,true);
 assert.throws(()=>assertInvoiceProofScope({...parseInvoiceProofArguments(args),run:false}));
});
test('every financial write requires deployed TEST invoices, exact project/base and disabled payment/email',()=>{
 assert.doesNotThrow(()=>assertInvoiceProofCapability(booking,chat));
 for(const patch of[{available:false},{mode:'live'},{invoicesReady:false},{paymentReady:true},{emailReady:true},{paymentReady:undefined},{emailReady:undefined},{termsVersion:'old-terms'}])assert.throws(()=>assertInvoiceProofCapability({...booking,...patch},chat));
 for(const patch of[{enabled:false},{environment:'production'},{projectId:'vivid-kite-477020-h6'},{databaseId:'other'},{origin:'https://krakenpfm.ch'}])assert.throws(()=>assertInvoiceProofCapability(booking,{...chat,...patch}));
});
test('request allowlist excludes provider, maintenance, refunds, manual payments and unapproved hosts',()=>{
 for(const[method,p]of[['GET','/api/booking/config'],['GET','/api/kraken-dashboard/chat/config'],['POST','/api/kraken-dashboard/bookings'],['POST','/api/kraken-dashboard/invoices/issue'],['POST','/api/kraken-dashboard/admin/bookings/test-one/actions'],['GET','/api/kraken-dashboard/invoices/TEST-R-2026-0001/pdf']])assert.doesNotThrow(()=>assertInvoiceProofRequest(method,p));
 for(const[method,p]of[
  ['GET','https://krakenpfm.ch/api/booking/config'],['GET','https://other.vercel.app/api/booking/config'],
  ['POST','/api/booking/payrexx/webhook'],['POST','/api/kraken-dashboard/chat/email/maintenance'],['POST','/api/kraken-dashboard/chat/maintenance'],
  ['POST','/api/kraken-dashboard/invoices/TEST-R-2026-0001/manual-payment'],['POST','/api/kraken-dashboard/invoices/TEST-R-2026-0001/bank-payment'],
  ['GET','/api/kraken-dashboard/invoices/R-2026-0001/pdf'],['DELETE','/api/kraken-dashboard/invoices/TEST-R-2026-0001'],
  ['GET','/api/booking/config?redirect=production'],['GET','/api/booking/config#private'],['GET','https://name:password@kpfm-chat-test-20261203.vercel.app/api/booking/config']
 ])assert.throws(()=>assertInvoiceProofRequest(method,p));
});
test('failure reports use only closed codes/stages, excluding arbitrary exception data',()=>{
 const result=safeInvoiceProofFailure({code:'TOKEN=private',message:'password secret',stack:'private stack'},'unsafe-path');
 assert.deepEqual(result,{code:'INVOICE_PROOF_FAILED',stage:'configuration',secretValuesPrinted:false});
 assert.equal(safeInvoiceProofFailure({code:'INVOICE_PROOF_CAPABILITY_REQUIRED'},'capability').code,'INVOICE_PROOF_CAPABILITY_REQUIRED');
});
test('canonical record and invoice guards reject LIVE branches, another UID, changed price/language or payment facts',()=>{
 const runId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',notes='SYNTHETIC TEST invoice verification '+runId+'; not a real appointment.',created=[{bookingId:'created-only',locale:'es',propertyId:'home-this-run',scopeNotes:notes}];
 const record={bookingId:'created-only',mode:'test',ownerUid:'test-client',dashboard:{isTest:true,propertySnapshot:{id:'home-this-run'},scopeSnapshot:{notes}},languageSnapshot:{language:'es'},payment:{amountPaidCents:0}};
 assert.doesNotThrow(()=>assertInvoiceProofRecord(record,'created-only','test-client','es',runId,created));
 for(const patch of[{mode:'live'},{ownerUid:'foreign-client'},{bookingId:'other-booking'},{dashboard:{isTest:false}},{languageSnapshot:{language:'de'}},{payment:{amountPaidCents:1}},{checkout:{gatewayId:'unexpected'}},{dashboard:{...record.dashboard,propertySnapshot:{id:'foreign-home'}}},{dashboard:{...record.dashboard,scopeSnapshot:{notes:'another run'}}}])assert.throws(()=>assertInvoiceProofRecord({...record,...patch},'created-only','test-client','es',runId,created));
 assert.throws(()=>assertInvoiceProofRecord(record,'created-only','test-client','es',runId,[]));
 assert.throws(()=>assertInvoiceProofRecord(record,'created-only','test-client','es','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',created));
 const invoice={id:'TEST-R-2026-0001',number:'TEST-R-2026-0001',bookingId:'created-only',customerId:'test-client',test:true,locale:'es',totalCents:56000,refundedCents:0,status:'open',canCheckout:false};
 assert.doesNotThrow(()=>assertInvoiceProofInvoice(invoice,'created-only','test-client','es',56000));
 assert.doesNotThrow(()=>assertInvoiceProofInvoice({...invoice,canCheckout:true},'created-only','test-client','es',56000));
 for(const patch of[{test:false},{id:'R-2026-0001'},{number:'R-2026-0001'},{customerId:'foreign-client'},{bookingId:'other-booking'},{locale:'de'},{totalCents:55000},{refundedCents:1},{status:'paid'},{canCheckout:'false'},{paymentProof:{transactionId:'1'}},{payment:{method:'cash'}}])assert.throws(()=>assertInvoiceProofInvoice({...invoice,...patch},'created-only','test-client','es',56000));
});
test('outbox inventory requires bounded complete queued request and confirmation jobs of this booking',()=>{
 const rows=[{id:'request-one',bookingId:'new-booking',kind:'request',status:'queued'},{id:'confirm-one',bookingId:'new-booking',kind:'payment_ready',status:'queued'}];
 assert.doesNotThrow(()=>assertInvoiceProofOutbox(rows,'new-booking',true));
 assert.doesNotThrow(()=>assertInvoiceProofOutbox(rows.slice(0,1),'new-booking',false));
 for(const jobs of[[],rows.slice(0,1),rows.slice(1),rows.map(row=>({...row,bookingId:'foreign'})),rows.map(row=>({...row,status:'sent'})),rows.map(row=>({...row,providerId:'provider-send'})),Array.from({length:30},(_,i)=>({...rows[i%2],id:'job-'+i})),[rows[0],rows[0],rows[1]]])assert.throws(()=>assertInvoiceProofOutbox(jobs,'new-booking',true));
});
test('optional never-attempted cancelled reminder jobs are retained honestly, while required or attempted cancellations fail',()=>{
 const required=[{id:'request-one',bookingId:'new-booking',kind:'request',status:'queued'},{id:'confirm-one',bookingId:'new-booking',kind:'payment_ready',status:'queued'}];
 const cancelled=[{id:'reminder-one',bookingId:'new-booking',kind:'payment_reminder',status:'cancelled',cancelRequestedAt:123},{id:'prepare-one',bookingId:'new-booking',kind:'payment_reminder_prepare',status:'cancelled'}];
 assert.doesNotThrow(()=>assertInvoiceProofOutbox([...required,...cancelled],'new-booking',true));
 for(const patch of[{kind:'request'},{kind:'payment_ready'},{attempts:1},{providerId:'provider-id'},{sentAt:123},{sendAttempt:'attempt'},{leaseUntil:123}])assert.throws(()=>assertInvoiceProofOutbox([...required,{...cancelled[0],...patch}],'new-booking',true));
 assert.throws(()=>assertInvoiceProofOutbox([{...required[0],status:'cancelled'},required[1],...cancelled],'new-booking',true));
});
test('executor has no direct database writes, provider transports or cleanup mutations',async()=>{
 const source=await readFile(new URL('../scripts/dashboard-invoices-connected-proof.mjs',import.meta.url),'utf8');
 assert.doesNotMatch(source,/\.collection\([^\n]+\.(?:set|create|delete|update|add)\(/);
 assert.doesNotMatch(source,/runTransaction|createPayrexxAdapter|createResendEmailAdapter|RESEND_API_KEY\s*=/);
 assert.match(source,/queued TEST job cancelled; never delete or send/);
 assert.match(source,/await safeCapture\(\);const response=await site\(base\+suffix/);
 assert.match(source,/row\.mode==='test'/);
 assert.doesNotMatch(source,/pdf\.includes|localeVerified|street:'Seewadelstrasse'/);
 assert.match(source,/metadataLocale:locale/);
 assert.match(source,/street:'Testweg',number:'99'/);
 assert.ok(source.indexOf('INVOICE_PROOF_PROFILE_INCOMPLETE')<source.indexOf('for(const locale of options.languages)'));
});
