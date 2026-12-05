import test, {after} from 'node:test';
import {writeFile} from 'node:fs/promises';
import {createBookingInvoiceCash} from '../server/booking-invoice-cash.ts';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import { createBookingBankPayments } from '../server/booking-bank-payments.ts';
import { createBookingInvoicesService } from '../server/booking-invoices.ts';
import { createFirestoreBookingInvoiceStore, BOOKING_INVOICE_COLLECTIONS as IC } from '../server/booking-invoice-store.ts';
import { createBookingInvoiceDocuments, createFirestoreBookingInvoiceArchive } from '../server/booking-invoice-documents.ts';
import { createBookingInvoiceLifecycle } from '../server/booking-invoice-lifecycle.ts';
import { createDashboardStore, DASHBOARD_COLLECTIONS as C } from '../server/dashboard-store.ts';
import { createDashboardHandler } from '../server/dashboard.ts';
import type { DashboardActor } from '../server/dashboard-service.ts';
import { createBookingService } from '../server/booking.ts';
import { createFirestoreBookingStore } from '../server/booking-store.ts';
import { createConfirmedTestBookingFixture } from '../reference/invoices-test-review/booking-fixture.ts';
import { syntheticBookingBankConfiguration } from './helpers/booking-bank-fixture.ts';

const initial = Date.parse('2026-11-29T10:00:00.000Z'), clone = <T>(value: T): T => structuredClone(value);
const admin: DashboardActor = { uid: 'bankStaff', email: 'staff@example.test', name: 'Antonio TEST', verified: true, admin: true };
const customer: DashboardActor = { uid: 'bankCustomer', email: 'customer@example.test', name: 'TEST customer', verified: true, admin: false };
const key = '71be4b32-b315-40ed-9eef-59381b81b195', secondKey = '821073eb-3350-4e99-865d-fb5e40a79481';
function database() {
  const values = new Map<string, any>(); let tail = Promise.resolve(), active = false;
  const snap = (key: string) => ({ id: key.slice(key.indexOf('/') + 1), exists: values.has(key), data: () => clone(values.get(key)), ref: { key } });
  const query = (name: string, filters: any[] = [], bound = 10000): any => ({
    doc: (id: string) => ({ key: name + '/' + id, get: async () => snap(name + '/' + id) }),
    where: (key: string, op: string, value: any) => query(name, [...filters, [key, op, value]], bound), limit: (max: number) => query(name, filters, max),
    get: async () => ({ docs: [...values.keys()].filter(key => key.startsWith(name + '/')).map(snap).filter(row => filters.every(([key, op, value]) => {
      const actual = key.split('.').reduce((current, field) => current?.[field], row.data()); return op === 'in' ? value.includes(actual) : op === '<=' ? actual <= value : actual === value;
    })).slice(0, bound) }),
  });
  const db: any = { collection: (name: string) => query(name), runTransaction: (work: any) => {
    const pending = tail.then(async () => { active = true; const writes: any[] = []; try { const result = await work({
      get: async (ref: any) => ref.key ? snap(ref.key) : ref.get(),
      create: (ref: any, value: any) => writes.push(() => { assert.equal(values.has(ref.key), false); values.set(ref.key, clone(value)); }),
      set: (ref: any, value: any) => writes.push(() => values.set(ref.key, clone(value))),
      update: (ref: any, value: any) => writes.push(() => values.set(ref.key, { ...values.get(ref.key), ...clone(value) })),
    }); writes.forEach(write => write()); return result; } finally { active = false; } }); tail = pending.catch(() => {}); return pending;
  } };
  return { db, values, inTransaction: () => active };
}
async function fixture({ mode = 'test', bank = true, ready = true }: { mode?: 'live' | 'test'; bank?: boolean; ready?: boolean } = {}) {
  const data = database(), store = createDashboardStore(data.db), bookingStore = createFirestoreBookingStore(data.db), invoiceStore = createFirestoreBookingInvoiceStore(data.db);
  let now = initial; const emails: any[] = [];
  const core = createBookingService({ store: bookingStore, mode, tokenSecret: 'isolated-bank-tests-only-token-secret-32chars', origin: 'https://kraken.example',
    clock: () => now, emailCollectionEnabled: true, sendEmail: async (message: any) => { assert.equal(data.inTransaction(), false); emails.push(message); return { id: 'synthetic-email-id' }; } });
  const invoices = createBookingInvoicesService({ store: invoiceStore, bookingService: core, mode, clock: () => now, bankConfiguration: bank ? syntheticBookingBankConfiguration() : null });
  const documents = createBookingInvoiceDocuments({ archive: createFirestoreBookingInvoiceArchive(data.db), clock: () => now });
  const lifecycle = createBookingInvoiceLifecycle({ invoices, store: invoiceStore, documents }); core.setInvoiceIntegration(lifecycle);
  const made = await createConfirmedTestBookingFixture({ locale: 'es' });
  const record = { ...made.record, mode, ownerUid: customer.uid };
  data.values.set(C.bookings + '/' + record.bookingId, record);
  const invoice = await invoices.issue(admin, record.bookingId, record.revision);
  if (ready) { const pdf = await documents.getOrCreate(await invoices.getInternalDocumentSource(invoice.id), 'invoice');
    assert.equal(await invoices.markDocumentReady(invoice.id, invoice.test, pdf.documentId, pdf.sourceHash), true); }
  const bankPayments = createBookingBankPayments({ store, mode, bookingService: core, clock: () => now });
  const source = await invoices.getInternalDocumentSource(invoice.id);
  const input = { expectedRevision: record.revision, amountCents: invoice.totalCents, reference: source.bankSnapshot?.paymentReference || 'RF00INVALID',
    paidDate: '2026-11-29', bankReceiptConfirmed: true, note: 'Confirmed against synthetic bank statement' };
  const current = () => clone(data.values.get(C.bookings + '/' + record.bookingId));
  const set = (value: any) => data.values.set(C.bookings + '/' + record.bookingId, clone(value));
  return { ...data, store, bookingStore, core, invoices, documents, bankPayments, invoice, record, input, emails, current, set, setTime: (value: number) => { now = value; } };
}


// A hard test boundary: even an accidental fetch from a service must stay local.
const nativeFetch=globalThis.fetch;
const externalRequests:string[]=[];
globalThis.fetch=((input:any,init?:any)=>{const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url);if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'){externalRequests.push('blocked');throw Error('EXTERNAL_NETWORK_FORBIDDEN');}return nativeFetch(input,init);}) as typeof fetch;
const completedTests:string[]=[];
const checks:Array<{id:string;passed:boolean;method?:string;status?:number}>=[];
const mark=(id:string,status?:number,method?:string)=>checks.push({id,passed:true,...(status===undefined?{}:{status}),...(method?{method}:{})});
after(async()=>{
 globalThis.fetch=nativeFetch;
 const evidence={format:'kraken-phase1-cash-http-test-v1',passed:completedTests.length===2&&externalRequests.length===0,completedTests,environment:'isolated-local-TEST',realProductionHandler:true,realPaymentAndInvoiceServices:true,firestore:'transactional in-memory adapter',auth:'revoked-token verification stub, no real identity',paymentProviderCalls:0,externalRequests:0,realEmailsSent:0,checks};
 if(process.env.KRAKEN_PHASE1_CASH_HTTP_QA)await writeFile(process.env.KRAKEN_PHASE1_CASH_HTTP_QA,JSON.stringify(evidence,null,2)+'\n');
 assert.deepEqual(externalRequests,[]);
});
async function start(){
 const f=await fixture({mode:'test'});let capture=true,rate=true,verifications=0;
 const invoiceCash=createBookingInvoiceCash({invoices:f.invoices,store:f.store,mode:'test',clock:()=>initial});
 const runtime={origin:'https://kraken.example',dashboard:{},invoices:f.invoices,invoiceDocuments:f.documents,bankPayments:f.bankPayments,invoiceCash,store:{consumeRate:async()=>rate}};
 const app=express();app.use(express.json());app.use(createDashboardHandler({getRuntime:async()=>runtime,getAuth:async()=>({verifyIdToken:async(token:string,revoked:boolean)=>{verifications++;assert.equal(revoked,true);const actor=token.startsWith('owner')?admin:customer;return{uid:actor.uid,email:actor.email,name:actor.name,email_verified:!token.startsWith('unverified'),admin:actor.admin};}}),validCapture:()=>capture,clock:()=>initial}));
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');const address=server.address();assert.ok(address&&typeof address!=='string');
 const base=`http://127.0.0.1:${address.port}/api/kraken-dashboard`;
 const headers=(role='owner')=>({Authorization:'Bearer '+role+'-synthetic-test-token-0001'});
 const get=(path:string,role='owner')=>fetch(base+path,{headers:headers(role)});
 const post=(input:any,role='owner',extra:any={})=>fetch(base+'/invoices/'+f.invoice.id+'/manual-payment',{method:'POST',headers:{...headers(role),Origin:runtime.origin,'Content-Type':'application/json','Idempotency-Key':key,'If-Match':`"${input.expectedRevision}"`,...extra},body:JSON.stringify(input)});
 const stop=async()=>{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));};
 return{...f,base,get,post,stop,setCapture:(v:boolean)=>capture=v,setRate:(v:boolean)=>rate=v,verifications:()=>verifications};
}

test('TEST cash summary, CSV and manual options enforce owner access, exact month validation and private response headers',async()=>{
 const f=await start();try{
  const paths=['/invoices/cash-summary?month=2026-11','/invoices/cash-export?month=2026-11','/invoices/'+f.invoice.id+'/manual-payment-options'];
  for(const path of paths){
   const anonymous=await fetch(f.base+path);assert.equal(anonymous.status,401);mark('anonymous-denied:'+path.split('?')[0],401);
   const customerResponse=await f.get(path,'customer');assert.equal(customerResponse.status,403);assert.equal((await customerResponse.json()).error.code,'FORBIDDEN');mark('customer-denied:'+path.split('?')[0],403);
   const response=await f.get(path);assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'private, no-store');assert.equal(response.headers.get('x-content-type-options'),'nosniff');
   if(path.includes('cash-summary')){const data=(await response.json()).data;assert.equal(data.mode,'test');assert.equal(data.month,'2026-11');assert.equal(data.basis,'issued_at');assert.deepEqual(data.invoiceIds,[f.invoice.id]);assert.equal(data.totals.pendingCents,f.invoice.totalCents);}
   else if(path.includes('cash-export')){assert.match(response.headers.get('content-type')||'',/^text\/csv/);const disposition=response.headers.get('content-disposition')||'';assert.match(disposition,/^attachment; filename="kraken-cash-(?:test|live)-2026-11\.csv"$/);assert.ok((await response.text()).includes(f.invoice.number));}
   else{const data=(await response.json()).data;assert.equal(data.invoiceId,f.invoice.id);assert.equal(data.expectedRevision,f.record.revision);assert.equal(data.amountCents,f.invoice.totalCents);assert.deepEqual(data.methods,['bank_transfer','cash','twint_direct']);}
   mark('owner-allowed:'+path.split('?')[0],200);
  }
  for(const endpoint of ['cash-summary','cash-export'])for(const query of ['month=2026-13','month=2026-00','month=2026-1','month=2026-11&month=2026-12','']){const response=await f.get('/invoices/'+endpoint+'?'+query);assert.equal(response.status,400);mark('invalid-month:'+endpoint,400);}
  assert.equal(f.current().revision,f.record.revision);assert.equal(f.emails.length,0);assert.ok(f.verifications()>0);assert.equal((await f.store.list(C.audit)).length,0);completedTests.push('GET permissions, month and CSV');
 }finally{await f.stop();}
});

test('TEST manual cash and direct TWINT route use real atomic state with CSRF, exact amount, CAS, idempotence and safe actor name',async()=>{
 for(const method of ['cash','twint_direct']){
  const f=await start();try{
   const input={expectedRevision:f.record.revision,amountCents:f.invoice.totalCents,paidDate:'2026-11-29',method,receiptConfirmed:true,note:'TEST local receipt checked'};
   const reject=async(payload:any,role:string,extra:any,status:number,code:string,id:string)=>{const response=await f.post(payload,role,extra);assert.equal(response.status,status,id);assert.equal((await response.json()).error.code,code,id);assert.equal(f.current().revision,f.record.revision,id);assert.equal(f.current().payment.amountPaidCents,0,id);mark(id,status,method);};
   await reject(input,'customer',{},403,'FORBIDDEN','non-owner');
   await reject(input,'unverified',{},403,'EMAIL_VERIFICATION_REQUIRED','unverified');
   await reject(input,'owner',{Origin:'https://foreign.example'},403,'CSRF_REQUIRED','foreign-origin');
   f.setCapture(false);await reject(input,'owner',{},403,'CSRF_REQUIRED','missing-capture');f.setCapture(true);
   await reject(input,'owner',{'If-Match':'"999"'},412,'REVISION_CONFLICT','header-CAS');
   await reject({...input,expectedRevision:f.record.revision+1},'owner',{},409,'REVISION_CONFLICT','state-CAS');
   await reject(input,'owner',{'Idempotency-Key':'not-a-uuid'},400,'INVALID_IDEMPOTENCY_KEY','UUID-required');
   await reject({...input,amountCents:1},'owner',{},409,'INVOICE_BANK_PAYMENT_MISMATCH','amount-one-cent');
   await reject({...input,receiptConfirmed:false},'owner',{},400,'BANK_RECEIPT_CONFIRMATION_REQUIRED','explicit-confirmation');
   await reject({...input,paidDate:'2026-02-30'},'owner',{},400,'INVALID_BANK_PAYMENT_DATE','invalid-date');
   f.setRate(false);await reject(input,'owner',{},429,'TOO_MANY_REQUESTS','rate-limit');f.setRate(true);
   assert.equal((await f.store.list(C.audit)).length,0);assert.equal(f.emails.length,0);
   const original=(await f.documents.getOrCreate(await f.invoices.getInternalDocumentSource(f.invoice.id),'invoice')).bytes;
   const first=await f.post(input);assert.equal(first.status,200);const shown=(await first.json()).data;
   assert.equal(shown.test,true);assert.equal(shown.status,'paid');assert.equal(shown.payment.method,method);assert.equal(shown.payment.amountCents,f.invoice.totalCents);assert.equal(shown.payment.recordedBy,admin.name);assert.equal(shown.receiptReady,true);assert.equal(JSON.stringify(shown).includes(admin.uid),false);assert.equal(JSON.stringify(shown).includes(input.note),false);assert.equal(f.current().revision,f.record.revision+1);assert.equal(f.current().payment.status,'test_paid');assert.equal(f.current().checkout,undefined);assert.equal(f.current().payment.transactionId,undefined);mark('exact-receipt-recorded',200,method);
   const replay=await f.post(input);assert.equal(replay.status,200);assert.equal(f.current().revision,f.record.revision+1);assert.equal(f.emails.length,1,'only a local mail stub was called once');
   const audit=await f.store.list(C.audit);assert.equal(audit.length,1);assert.equal(audit[0].actorName,admin.name);assert.equal(audit[0].method,method);assert.equal((await f.store.list(C.mail)).filter(row=>row.kind==='receipt').length,1);mark('idempotent-replay',200,method);
   const mismatch=await f.post({...input,note:'different TEST evidence'});assert.equal(mismatch.status,409);assert.equal((await mismatch.json()).error.code,'IDEMPOTENCY_MISMATCH');mark('idempotent-payload-mismatch',409,method);
   const second=await f.post({...input,expectedRevision:f.current().revision},'owner',{'Idempotency-Key':secondKey});assert.equal(second.status,409);assert.equal(f.current().revision,f.record.revision+1);mark('second-receipt-rejected',409,method);
   assert.deepEqual((await f.documents.getOrCreate(await f.invoices.getInternalDocumentSource(f.invoice.id),'invoice')).bytes,original);
   const receipt=await f.get('/invoices/'+f.invoice.id+'/receipt','customer');assert.equal(receipt.status,200);assert.match(receipt.headers.get('content-type')||'',/^application\/pdf/);assert.equal(Buffer.from(await receipt.arrayBuffer()).subarray(0,5).toString(),'%PDF-');mark('customer-receipt-PDF',200,method);
   const summary=(await(await f.get('/invoices/cash-summary?month=2026-11')).json()).data;assert.equal(summary.totals.receivedCents,f.invoice.totalCents);assert.equal(summary.totals.pendingCents,0);assert.equal(summary.totals.refundedCents,0);
   const csv=await f.get('/invoices/cash-export?month=2026-11');assert.equal(csv.status,200);assert.match(csv.headers.get('content-disposition')||'',/kraken-cash-test-2026-11\.csv/);const text=await csv.text();assert.ok(text.includes('"'+method+'"'));assert.ok(text.includes('"'+admin.name+'"'));assert.ok(!text.includes(admin.uid));assert.ok(!text.includes(input.note));mark('settled-summary-and-export',200,method);
  }finally{await f.stop();}
 }
 completedTests.push('POST cash/TWINT atomic safety and receipts');
});
