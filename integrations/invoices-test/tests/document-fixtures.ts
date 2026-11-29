/** Fictitious document fixtures only. No preview state or production data. */
import type {Invoice, Locale} from '../shared/invoice';
export const TEST_CUSTOMER_ID = 'customer-test';
export const serviceName = {de:'Umzugsreinigung',es:'Limpieza de fin de alquiler',en:'End of tenancy cleaning',fr:'Nettoyage de fin de bail',it:'Pulizia di fine locazione',pt:'Limpeza de fim de arrendamento'};
export function testInvoice(locale:Locale='de'): Invoice {
 return {
 id:'invoice-test-42',number:'R-2026-0042',bookingId:'K-2026-0118',customerId:TEST_CUSTOMER_ID,locale,
 customer:{name:'Alex TEST',street:'Teststrasse',houseNumber:'12',postalCode:'8802',city:'Kilchberg',country:'CH'},
 serviceAddress:{name:'Alex TEST',street:'Teststrasse',houseNumber:'12',postalCode:'8802',city:'Kilchberg',country:'CH'},
 serviceName,serviceDate:'2026-12-04T09:00:00+01:00',issuedAt:'2026-11-29T10:00:00+01:00',dueAt:'2026-12-02T09:00:00+01:00',currency:'CHF',
 lines:[{description:{de:'Reinigung gemäss TEST-Auftragsbestätigung',es:'Limpieza según confirmación TEST',en:'Cleaning as per TEST order confirmation',fr:'Nettoyage selon la confirmation TEST',it:'Pulizia secondo la conferma TEST',pt:'Limpeza conforme a confirmação TEST'},quantity:1,unitCents:56000,totalCents:56000}],
 totalCents:56000,status:'open',refundedCents:0,test:true
 };
}
export function testInvoices(locale:Locale):Invoice[]{
 const a=testInvoice(locale);
 return [a,
 {...a,id:'invoice-test-41',number:'R-2026-0041',bookingId:'K-2026-0116',customerId:'other-test',customer:{...a.customer,name:'Robin TEST'},totalCents:24000,lines:[{...a.lines[0],unitCents:24000,totalCents:24000}],dueAt:'2026-11-25T09:00:00+01:00',status:'overdue'},
 {...a,id:'invoice-test-40',number:'R-2026-0040',bookingId:'K-2026-0114',totalCents:13200,lines:[{...a.lines[0],unitCents:13200,totalCents:13200}],dueAt:'2026-11-24T09:00:00+01:00',status:'paid',payment:{id:'payment-test-40',amountCents:13200,method:'twint',paidAt:'2026-11-23T11:20:00+01:00',source:'payrexx_signed'}},
 {...a,id:'invoice-test-39',number:'R-2026-0039',bookingId:'K-2026-0110',customerId:'third-test',customer:{...a.customer,name:'Kim TEST'},totalCents:45000,lines:[{...a.lines[0],unitCents:45000,totalCents:45000}],status:'paid',payment:{id:'payment-test-39',amountCents:45000,method:'bank_transfer',paidAt:'2026-11-22T14:00:00+01:00',source:'owner_manual',recordedBy:'owner-test',recordedAt:'2026-11-23T09:00:00+01:00',note:'TEST'}}];
}
export function scenarioInvoice(scenario:string, locale:Locale):Invoice {
 const a=testInvoice(locale);
 if(['paid','partially_refunded','refunded'].includes(scenario))return{...a,status:scenario as Invoice['status'],payment:{id:'payment-test-42',amountCents:a.totalCents,method:'twint',paidAt:'2026-11-29T12:30:00+01:00',source:'payrexx_signed'},refundedCents:scenario==='partially_refunded'?10000:scenario==='refunded'?a.totalCents:0};
 if(scenario==='overdue')return{...a,status:'overdue',dueAt:'2026-11-27T09:00:00+01:00'};
 if(scenario==='void')return{...a,status:'void',replacementInvoiceId:'invoice-test-43',voidReason:'TEST'};
 return a;
}
