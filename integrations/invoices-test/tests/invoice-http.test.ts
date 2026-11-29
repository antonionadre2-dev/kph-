import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createInvoiceApp } from '../server/app.js';
import { InvoiceError } from '../server/model.js';
import { firebaseActorVerifier } from '../server/auth.js';
import { booking, customer, otherCustomer, owner, fixture, webhook } from './invoice-fixtures.js';
import type { Actor } from '../shared/invoice.js';
import type { Request } from 'express';

test('HTTP reads, direct PDF, receipt and bank details share ownership checks; browser returns cannot mark paid', async () => {
  const context=fixture(); const invoice=await context.service.issueForConfirmedBooking(owner,booking());
  let pdfRenders=0; let receipts=0; let bankReads=0;
  // Explicit TEST identity adapter. This is not imported by a live entry point.
  const actors:Record<string,Actor>={a:customer,b:otherCustomer,owner,guest:{uid:'TEST-guest',role:'guest',invoiceIds:[invoice.id]}};
  const app=createInvoiceApp({service:context.service,
    verifyActor:async req=>{const identity=actors[req.header('X-Test-Actor') || ''];if(!identity)throw new InvoiceError('UNAUTHENTICATED',401);return identity;},
    authorizeMutation:async req=>{if(req.header('X-Test-Csrf')!=='TEST')throw new InvoiceError('CSRF_REJECTED',403);},
    loadConfirmedBooking:async()=>booking(),
    renderInvoicePdf:async()=>{pdfRenders++;return Buffer.from('%PDF-TEST');},
    renderReceiptPdf:async()=>{receipts++;return Buffer.from('%PDF-RECEIPT-TEST');},
    invoiceAccessUrl:async value=>`https://kraken-test.example.invalid/invoices/${value.id}`,
    paymentDetails:async()=>{bankReads++;return {test:true};},
  });
  const server=app.listen(0,'127.0.0.1');
  await new Promise<void>(resolve=>server.once('listening',resolve));
  const address=server.address(); assert.ok(address&&typeof address==='object');
  const origin=`http://127.0.0.1:${address.port}`;
  const request=(path:string,identity='a',init:RequestInit={})=>fetch(origin+path,{...init,headers:{'X-Test-Actor':identity,...init.headers}});
  try {
    for(const suffix of ['', '/pdf', '/receipt','/payment-details']) {
      const response=await request(`/api/invoices/${invoice.id}${suffix}`,'b');
      assert.equal(response.status,404,suffix); assert.equal((await response.json()).error,'INVOICE_NOT_FOUND');
    }
    assert.equal(pdfRenders,0);assert.equal(receipts,0);assert.equal(bankReads,0);
    assert.equal((await request(`/api/invoices/${invoice.id}/pdf`,'guest')).status,200);
    assert.equal(pdfRenders,1);
    assert.equal((await request(`/api/invoices/${invoice.id}/receipt`)).status,409);
    const redirectReturn=await request(`/api/invoices/${invoice.id}?status=paid&success=true&role=owner`);
    assert.equal((await redirectReturn.json()).status,'open');
    assert.equal((await request(`/api/invoices/${invoice.id}/mark-paid`,'a',{method:'POST',headers:{'X-Test-Csrf':'TEST'}})).status,404);
    assert.equal((await request('/api/admin/alerts','a')).status,403);
    assert.equal((await request('/api/invoices','b')).status,200);
    assert.equal((await (await request('/api/invoices','b')).json()).invoices.length,0);
    const notOwner=await request(`/api/admin/invoices/${invoice.id}/manual-payment`,'a',{method:'POST',headers:{'X-Test-Csrf':'TEST','content-type':'application/json','Idempotency-Key':'TEST-http-pay'},body:JSON.stringify({amountCents:45000,date:'2026-11-29',method:'bank_transfer',note:'TEST',role:'owner'})});
    assert.equal(notOwner.status,403);
    const noCsrf=await request(`/api/admin/invoices/${invoice.id}/manual-payment`,'owner',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
    assert.equal(noCsrf.status,403);
    const confirmation=await request('/api/admin/bookings/TEST-booking-1/confirm-invoice','owner',{method:'POST',headers:{'X-Test-Csrf':'TEST','content-type':'application/json'},body:JSON.stringify({totalCents:1,dueAt:'2099-01-01',status:'paid'})});
    assert.equal(confirmation.status,201);assert.equal((await confirmation.json()).totalCents,45000);
    await context.service.checkout(customer,invoice.id);
    const active=await context.service.get(customer,invoice.id);
    const raw=Buffer.from(JSON.stringify(webhook(active),null,2));
    const signature=createHmac('sha256',context.signingKey).update(raw).digest('hex');
    const webhookResponse=await fetch(`${origin}/api/payrexx/webhook`,{method:'POST',headers:{'content-type':'application/json','X-Webhook-Signature':signature},body:raw});
    assert.equal(webhookResponse.status,200); assert.equal((await webhookResponse.json()).code,'paid');
    assert.equal((await request(`/api/invoices/${invoice.id}/receipt`)).status,200);
    assert.equal(receipts,1);
    assert.equal((await request(`/api/invoices/${invoice.id}/payment-details`)).status,409);
    const duplicate=await fetch(`${origin}/api/payrexx/webhook`,{method:'POST',headers:{'content-type':'application/json','X-Webhook-Signature':signature},body:raw});
    assert.equal((await duplicate.json()).duplicate,true);
  } finally { await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve())); }
});
test('Firebase verifier checks revoked tokens and server owner resolver; untrusted role is ignored', async () => {
  let revoked:boolean|undefined;
  const verify=firebaseActorVerifier({auth:{verifyIdToken:async(token,check)=>{revoked=check;if(token!=='TEST-valid')throw new Error('invalid');return {uid:'TEST-customer'};}},isOwnerUid:async()=>false});
  const request={header:(name:string)=>name==='authorization'?'Bearer TEST-valid':name==='X-Role'?'owner':undefined} as Request;
  assert.deepEqual(await verify(request),{uid:'TEST-customer',role:'customer'});assert.equal(revoked,true);
  await assert.rejects(verify({header:()=>undefined} as unknown as Request),{code:'UNAUTHENTICATED'});
});
