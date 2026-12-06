import test from 'node:test';
import assert from 'node:assert/strict';
import { createPayrexxAdapter, type PayrexxInvoiceContext } from '../server/booking-payrexx.ts';

const config={instance:'kraken-isolated-test',secret:'synthetic-not-a-key',mode:'test' as const,origin:'https://kraken.example'};
const number='TEST-R-2026-0003';
const token='synthetic-capability-not-a-real-token';
const booking={bookingId:'test-booking',reference:'KTESTINVOICE3',language:'de',checkout:{gatewayId:42,reference:number},payment:{amountDueNowCents:99000}};
const context=(language='de'):PayrexxInvoiceContext=>({invoiceNumber:number,invoiceVersion:3,serviceLabel:'Umzugsreinigung',serviceDate:'17.12.2026',returnPath:`/${language}/zahlung/${token}`,customer:{forename:'Test',surname:'Customer',email:'customer@example.test'}});
const ok=(data:any)=>Response.json({status:'success',data:[data]});

test('TEST configuration cannot use Kraken’s known LIVE merchant instance',()=>{
 let network=0;
 for(const instance of ['krakenpfm','KrakenPFM'])assert.throws(()=>createPayrexxAdapter({...config,instance},async()=>{network++;throw Error();}),{code:'PAYMENT_MODE_CHANGED'});
 assert.equal(network,0);
});

test('invoice Gateway uses server invoice reference, version and customer contact in six languages',async()=>{
  for(const locale of ['de','en','es','pt','it','fr']){
    const calls:any[]=[];
    const adapter=createPayrexxAdapter(config,async(_url,options)=>{calls.push(JSON.parse(String(options?.body)));return ok({id:42,link:'https://kraken-isolated-test.payrexx.com/hosted-payment'});});
    await adapter.create(booking,'legacy-access-not-used',30,locale,context(locale));
    assert.equal(calls.length,1);
    const body=calls[0];
    assert.equal(body.referenceId,number);
    assert.equal(body.sku,`${number}:v3`);
    assert.equal(body.amount,99000);
    assert.equal(body.currency,'CHF');
    assert.equal(body.language,locale);
    assert.equal(body.purpose,`Rechnung ${number} · Umzugsreinigung · 17.12.2026`);
    assert.deepEqual(body.fields,{forename:{value:'Test'},surname:{value:'Customer'},email:{value:'customer@example.test'}});
    assert.equal(body.successRedirectUrl,`https://kraken.example/${locale}/zahlung/${token}?payment=success`);
    assert.equal(body.failedRedirectUrl,`https://kraken.example/${locale}/zahlung/${token}?payment=failed`);
    assert.equal(body.cancelRedirectUrl,`https://kraken.example/${locale}/zahlung/${token}?payment=cancelled`);
    assert.equal(JSON.stringify(body).includes('legacy-access-not-used'),false);
    assert.deepEqual(body.pm,['twint','visa','mastercard','post-finance-pay','apple-pay','google-pay','samsung-pay','american-express','klarna']);
    assert.equal(Object.hasOwn(body,'mode'),false);
  }
});

test('renewal inspection requires an explicit waiting Gateway with a complete empty attempt list',async()=>{
 const inspect=async(change:any={})=>createPayrexxAdapter(config,async()=>ok({id:42,referenceId:number,status:'waiting',invoices:[],...change})).inspectAttempt(booking);
 assert.equal((await inspect()).attemptState,'none');
 assert.equal((await inspect({status:'confirmed'})).attemptState,'active');
 assert.equal((await inspect({invoices:[{}]})).attemptState,'active');
 await assert.rejects(inspect({invoices:{}}),{code:'PAYMENT_PROVIDER_UNAVAILABLE'});
 await assert.rejects(inspect({referenceId:'another-invoice'}),{code:'PAYMENT_MISMATCH'});
});

test('invalid invoice context is rejected before any provider request',async()=>{
  let requests=0;
  const adapter=createPayrexxAdapter(config,async()=>{requests++;throw new Error('Must not call the provider');});
  const invalids:any[]=[
    {invoiceNumber:'TEST-R-2026-0004'},{invoiceNumber:'K-2026-INTERNAL'},{invoiceVersion:0},{invoiceVersion:1.5},
    {serviceLabel:''},{serviceLabel:'Clean\nInjected'},{serviceDate:'2026-12-17'},
    {returnPath:'https://attacker.invalid/de/zahlung/'+token},{returnPath:'//attacker.invalid/de/zahlung/'+token},
    {returnPath:'https://user:pass@kraken.example/de/zahlung/'+token},
    {returnPath:'/de/zahlung/'+token+'?redirect=https://attacker.invalid'},
    {returnPath:'/de/zahlung/'+token+'#access=unexpected'},
    {returnPath:'/de/zahlung/short'},{returnPath:'/de/zahlung/'+token+'%2Fextra'},
    {returnPath:'/es/zahlung/'+token},{returnPath:'/de/dashboard'},
    {customer:{email:'customer@example.test\nBcc:other@example.test'}},{customer:{email:'invalid'}},
    {customer:{forename:'Test\rInjected'}},{customer:{surname:' '}}
  ];
  for(const change of invalids)await assert.rejects(adapter.create(booking,'unused',30,'de',{...context(),...change}),error=>['INVALID_INVOICE_CONTEXT','INVALID_INVOICE_RETURN'].includes((error as any).code),JSON.stringify(change));
  assert.equal(requests,0);
});

test('invoice context cannot cross provider mode through its invoice number or stored booking mode',async()=>{
  let requests=0;
  for(const mode of ['test','live'] as const){
    const adapter=createPayrexxAdapter({...config,mode},async()=>{requests++;throw new Error('Must not call the provider');});
    const matchingNumber=mode==='test'?number:'R-2026-0003',otherNumber=mode==='test'?'R-2026-0003':number;
    await assert.rejects(adapter.create({...booking,checkout:{...booking.checkout,reference:otherNumber}},'unused',30,'de',{...context(),invoiceNumber:otherNumber}),{code:'INVALID_INVOICE_CONTEXT'});
    await assert.rejects(adapter.create({...booking,mode:mode==='test'?'live':'test',checkout:{...booking.checkout,reference:matchingNumber}},'unused',30,'de',{...context(),invoiceNumber:matchingNumber}),{code:'INVALID_INVOICE_CONTEXT'});
  }
  assert.equal(requests,0);
});

function verificationFixture(payment:any={},transactionChange:any={},invoiceChange:any={}){
  const transaction={id:9,referenceId:number,amount:99000,status:'confirmed',mode:'TEST',instance:{name:config.instance},payment,...transactionChange};
  const adapter=createPayrexxAdapter(config,async()=>ok({id:42,invoices:[{referenceId:number,currency:'CHF',transactions:[transaction],...invoiceChange}]}));
  return adapter;
}

test('only the authenticated and fully checked transaction supplies the payment method',async()=>{
  for(const method of ['twint','visa','mastercard','american-express','post-finance-pay','apple-pay','google-pay','samsung-pay','klarna']){
    const result=await verificationFixture({brand:method,wallet:null,cardNumber:'411111xxxxxx1111',cardLast4:'1111',cardholderName:'Never return card fields'}).verify(booking);
    assert.deepEqual(result,{status:'test_paid',transactionId:'9',paymentMethod:method});
  }
  for(const method of ['apple-pay','google-pay','samsung-pay'])assert.equal((await verificationFixture({brand:'visa',wallet:method}).verify(booking)).paymentMethod,method);
  for(const payment of [{},{brand:null},{brand:'invented-brand'},{brand:'invoice'},{brand:'pay-by-bank'},{brand:'visa',wallet:'unrecognized-wallet'},{brand:'twint',wallet:'visa'},{brand:'visa',wallet:{id:'apple-pay'}}])assert.deepEqual(await verificationFixture(payment).verify(booking),{status:'test_paid',transactionId:'9'});
});

test('a known payment brand never overrides reference, amount, currency, mode, instance or transaction ID validation',async()=>{
  for(const change of [{amount:1},{mode:'LIVE'},{instance:{name:'other-instance'}},{id:0},{id:'9'}])await assert.rejects(verificationFixture({brand:'twint'},change).verify(booking),{code:'PAYMENT_MISMATCH'});
  await assert.rejects(verificationFixture({brand:'twint'},{},{currency:'EUR'}).verify(booking),{code:'PAYMENT_MISMATCH'});
  assert.deepEqual(await verificationFixture({brand:'twint'},{referenceId:'other-invoice'}).verify(booking),{status:'pending',transactionId:null});
});
