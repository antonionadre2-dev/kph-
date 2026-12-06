import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcilePayrexxReference} from '../server/booking.ts';

test('a disabled payment-page flag cannot stop settlement of an already-issued invoice Gateway',async()=>{
 const calls:any[]=[];
 const runtime={invoices:{},invoicePayment:undefined,service:{reconcileInvoice:async(...args:any[])=>{calls.push(args);}}};
 const options={scheduleEmails:async()=>{throw Error('No email may be sent by dispatch');}} as any;
 await reconcilePayrexxReference(runtime,'TEST-R-2026-0003',options);
 assert.equal(calls.length,1);assert.equal(calls[0][0],'TEST-R-2026-0003');assert.equal(calls[0][1],options);
});

test('legacy and extra references keep their canonical reconciliation path while fictitious references are rejected',async()=>{
 const calls:any[]=[];
 const runtime={service:{reconcile:async(id:string)=>{calls.push(['main',id]);},reconcileExtra:async(id:string)=>{calls.push(['extra',id]);}}};
 const id='a'.repeat(24);
 await reconcilePayrexxReference(runtime,id+'-r3');await reconcilePayrexxReference(runtime,id+'-extra-r4');
 assert.deepEqual(calls,[['main',id],['extra',id]]);
 for(const value of [undefined,'transaction #1','TEST-R-2026-0003','javascript:invalid'])await assert.rejects(reconcilePayrexxReference(runtime,value),{code:'UNKNOWN_REFERENCE'});
 assert.equal(calls.length,2);
});
