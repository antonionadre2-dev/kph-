import test from 'node:test';
import assert from 'node:assert/strict';
import {createBookingInvoiceCash,cashCsvCell,checkedCashMonth} from '../server/booking-invoice-cash.ts';
import {checkedCashSummary,createBookingInvoiceClient} from '../src/invoicing/client.ts';
const owner={uid:'TEST-owner',name:'Antonio',email:'owner@example.test',verified:true,admin:true};
const invoice=(id:string,status='open',extra:any={})=>({id,number:id,bookingId:id+'-booking',customerId:'customer',customer:{name:'=2+2'},issuedAt:'2026-12-01T10:00:00Z',dueAt:'2026-12-02T10:00:00Z',totalCents:10000,refundedCents:0,status,test:false,...extra}) as any;
function fixture(mode='live'){
 const rows=[invoice('R-2026-0001','paid',{payment:{amountCents:10000,method:'cash',paidAt:'2026-12-03',recordedBy:'Antonio'}}),invoice('R-2026-0002','overdue'),invoice('R-2026-0003','partially_refunded',{paymentProof:{amountCents:10000,verifiedAt:'2026-12-03T12:00:00Z'},refundedCents:4000}),invoice('R-2026-0004','paid',{test:true,payment:{amountCents:10000}}),invoice('R-2026-0005','open',{issuedAt:'2026-11-30T23:30:00Z'}),invoice('R-2026-0006','open'),invoice('R-2026-0007','open',{paymentReviewCode:'UNRESOLVED'}),invoice('R-2026-0008','void')];
 const records=new Map<string,any>(rows.map(row=>[row.bookingId,{bookingId:row.bookingId,mode,customer:{name:row.number==='R-2026-0006'?'TEST Synthetic':'Customer',email:'customer@example.test'}}]));
 const service=createBookingInvoiceCash({mode,invoices:{list:async()=>rows},store:{get:async(_collection,id)=>records.get(id)},clock:()=>Date.parse('2026-12-05T10:00:00Z')});return{service,rows,records};
}
test('monthly server totals use Zurich invoice issuance, exclude TEST/review and keep overdue within pending',async()=>{
 const f=fixture(),summary=await f.service.summary(owner,{month:'2026-12'});
 assert.deepEqual(summary.totals,{receivedCents:16000,pendingCents:20000,overdueCents:10000,refundedCents:4000});assert.equal(summary.basis,'issued_at');assert.equal(summary.excludedReview,1);assert.equal(summary.excludedTest,2);
 assert.ok(summary.invoiceIds.includes('R-2026-0005'),'UTC previous month is December in Zurich');assert.equal(checkedCashSummary(summary,'2026-12'),summary);
 await assert.rejects(f.service.summary({...owner,admin:false},{month:'2026-12'}),{code:'FORBIDDEN'});
 for(const month of ['2026-13','2026-00','2026-1','../2026-12','2026-12&role=owner'])assert.throws(()=>checkedCashMonth(month),{code:'INVALID_CASH_MONTH'});
 f.records.get('R-2026-0001-booking').mode='test';await assert.rejects(f.service.summary(owner,{month:'2026-12'}),{code:'INVALID_CASH_DATA'});
});
test('CSV is server generated, formula escaped and contains the same monthly cohort and net totals',async()=>{
 const {service}=fixture(),value=await service.export(owner,{month:'2026-12'});assert.match(value.filename,/^kraken-cash-live-2026-12.csv$/);assert.match(value.csvHash,/^[a-f0-9]{64}$/);assert.ok(value.content.startsWith('\uFEFF'));assert.ok(value.content.includes('"\'=2+2"'));assert.ok(!value.content.includes('R-2026-0004'));assert.ok(!value.content.includes('R-2026-0006'));assert.ok(value.content.includes('"160.00","40.00"'));assert.ok(value.content.includes('"Antonio"'));
 for(const cell of ['=SUM(A1)',' +1','-2','@A1','\t=2','\r=3'])assert.ok(cashCsvCell(cell).startsWith('"\''));assert.equal(cashCsvCell('a"b'),'"a""b"');
});

test('CSV uses a verified Payrexx method and keeps the historical unknown fallback',async()=>{
 const f=fixture(),row=f.rows.find(value=>value.number==='R-2026-0003')!;
 assert.ok((await f.service.export(owner,{month:'2026-12'})).content.includes('"payrexx"'));
 row.paymentProof.method='twint';
 const value=await f.service.export(owner,{month:'2026-12'});
 assert.ok(value.content.includes('"twint"'));assert.ok(!value.content.includes('"payrexx"'));
});
test('operational TEST identity cannot enter live cash after contact changes; archiving preserves real money',async()=>{
 const f=fixture();
 const paid=f.records.get('R-2026-0001-booking');
 Object.assign(paid,{dashboardAdmin:{archivedAt:'2026-12-04T10:00:00Z',archivedBy:'owner'}});
 let summary=await f.service.summary(owner,{month:'2026-12'});
 assert.equal(summary.totals.receivedCents,16000,'archive is a workspace preference, not a reversal');
 paid.customer.name='  test Synthetic';
 summary=await f.service.summary(owner,{month:'2026-12'});
 assert.equal(summary.totals.receivedCents,6000);assert.ok(!summary.invoiceIds.includes('R-2026-0001'));
 paid.customer.name='Updated contact';
 paid.intakeSnapshot={customer:{name:'TEST original requester',email:'original@example.test'}};
 assert.equal((await f.service.summary(owner,{month:'2026-12'})).totals.receivedCents,6000,'original TEST evidence survives a later profile edit');
 delete paid.intakeSnapshot;paid.customer.email=' TEST@EXAMPLE.COM ';
 assert.equal((await f.service.summary(owner,{month:'2026-12'})).totals.receivedCents,6000);
 const csv=await f.service.export(owner,{month:'2026-12'});
 assert.ok(!csv.content.includes('R-2026-0001'),'export uses the same server cohort');
 assert.equal(paid.mode,'live');assert.equal(f.rows[0].test,false,'classification does not rewrite financial records');
});
test('cash transport requests only authenticated server summary and CSV, rejecting forged totals and MIME',async()=>{
 const f=fixture(),summary=await f.service.summary(owner,{month:'2026-12'}),calls:any[]=[];
 const client=createBookingInvoiceClient({uid:owner.uid,identity:()=>({uid:owner.uid,getIdToken:async()=>'TEST-TOKEN'}),origin:'https://kraken.example',fetcher:async(url,init)=>{calls.push([String(url),init]);return String(url).includes('cash-export')?new Response('invoice,amount\r\n',{headers:{'content-type':'text/csv; charset=utf-8'}}):Response.json({data:summary});}});
 assert.deepEqual((await client.cashSummary('2026-12')).totals,summary.totals);assert.equal((await client.cashExport('2026-12')).type,'text/csv;charset=utf-8');assert.equal(calls.length,2);assert.ok(calls.every(([,options])=>options.method==='GET'&&options.headers.Authorization==='Bearer TEST-TOKEN'&&options.cache==='no-store'));
 assert.throws(()=>checkedCashSummary({...summary,totals:{...summary.totals,receivedCents:-1}},'2026-12'),{code:'INVALID_CASH_DATA'});assert.throws(()=>checkedCashSummary({...summary,month:'2026-11'},'2026-12'),{code:'INVALID_CASH_DATA'});
});
