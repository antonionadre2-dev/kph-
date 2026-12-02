import test from 'node:test';
import assert from 'node:assert/strict';
import {DASHBOARD_PREVIEW_KEY,DASHBOARD_PREVIEW_MAX_AGE,clearDashboardPreview,dashboardPreview,readDashboardPreview,writeDashboardPreview} from '../src/dashboard/preview-cache.ts';
import {clearInvoiceCache,INVOICE_CACHE_MS,loadInvoiceCache,peekInvoiceCache,setInvoiceCacheContext} from '../src/invoicing/session-cache.ts';
import type {DashboardData} from '../src/dashboard/types.ts';
import type {BookingInvoice} from '../src/invoicing/types.ts';

const now=Date.parse('2026-12-02T10:00:00Z');
const record=():DashboardData=>({session:{uid:'customer-a',role:'customer',name:'Synthetic customer',email:'private@example.test',locale:'es'},customers:[],audit:[],messages:[],
 properties:[{id:'home-a',ownerId:'customer-a',name:'Synthetic home',city:'Schaffhausen',rooms:2.5,areaM2:65,archived:false} as any,{id:'foreign',ownerId:'other',name:'Foreign home',city:'Elsewhere'} as any],
 bookings:[{id:'b-past',customerId:'customer-a',reference:'OLD',service:'regular',requestedStart:'2026-11-30T09:00:00Z',confirmedStart:null,status:'requested',price:{totalCents:9900},paidCents:9900} as any,
 {id:'b-future',customerId:'customer-a',reference:'NEXT',service:'windows',requestedStart:'2026-12-17T09:00:00Z',confirmedStart:null,status:'requested',price:{totalCents:12345},paymentStatus:'paid'} as any]});
function store(){const values=new Map<string,string>();return{values,getItem:(k:string)=>values.get(k)||null,setItem:(k:string,v:string)=>values.set(k,v),removeItem:(k:string)=>values.delete(k)};}

test('tab preview is an explicit display-only allowlist and picks the actual future service',()=>{
 const data=record(),storage=store();writeDashboardPreview(data,storage,now);
 const raw=storage.getItem(DASHBOARD_PREVIEW_KEY)!;
 for(const excluded of ['private@example.test','9900','12345','paidCents','paymentStatus','price','capabilities','Foreign home','invoice','token','"rooms"','"areaM2"'])assert.ok(!raw.includes(excluded),excluded);
 const view=readDashboardPreview('customer-a',storage,now)!;
 assert.equal(view.nextService?.reference,'NEXT');assert.equal(view.homes.length,1);assert.equal(view.locale,'es');
 assert.equal(dashboardPreview({...data,session:{...data.session,role:'admin'}},now),null);
});
test('another identity, expired, future-dated or money-bearing tab storage is discarded',()=>{
 for(const change of [(v:any)=>({...v,uid:'other'}),(v:any)=>({...v,savedAt:now-DASHBOARD_PREVIEW_MAX_AGE-1}),(v:any)=>({...v,savedAt:now+60001}),(v:any)=>({...v,payment:{paid:true}}),(v:any)=>({...v,homes:[{...v.homes[0],card:'private'}]})]){
  const storage=store(),v=dashboardPreview(record(),now);storage.setItem(DASHBOARD_PREVIEW_KEY,JSON.stringify(change(v)));
  assert.equal(readDashboardPreview('customer-a',storage,now),null);assert.equal(storage.getItem(DASHBOARD_PREVIEW_KEY),null);
 }
});
test('sign-out clears only the preview and blocked storage cannot prevent the clear operation',()=>{
 const storage=store();storage.setItem('unrelated','keep');writeDashboardPreview(record(),storage,now);clearDashboardPreview(storage);
 assert.equal(storage.getItem(DASHBOARD_PREVIEW_KEY),null);assert.equal(storage.getItem('unrelated'),'keep');
 const blocked={getItem(){throw Error('blocked');},setItem(){throw Error('blocked');},removeItem(){throw Error('blocked');}};
 assert.doesNotThrow(()=>clearDashboardPreview(blocked));assert.equal(readDashboardPreview('customer-a',blocked,now),null);assert.doesNotThrow(()=>writeDashboardPreview(record(),blocked,now));
});
test('invoice prefetch and a mounted view share one fetch for sixty seconds and forced refresh bypasses it',async()=>{
 clearInvoiceCache();let clock=now,calls=0;const currentUid=()=> 'customer-a',invoice={id:'invoice-a',customerId:'customer-a',totalCents:12000} as BookingInvoice;
 const options={uid:'customer-a',currentUid,now:()=>clock,load:async()=>{calls++;return[invoice];}};
 const [first,second]=await Promise.all([loadInvoiceCache(options),loadInvoiceCache(options)]);assert.equal(calls,1);first[0].totalCents=1;assert.equal(second[0].totalCents,12000);
 clock+=INVOICE_CACHE_MS-1;await loadInvoiceCache(options);assert.equal(calls,1);
 clock++;await loadInvoiceCache(options);assert.equal(calls,2);
 await loadInvoiceCache({...options,force:true});assert.equal(calls,3);clearInvoiceCache();
});
test('invoice identity changes or sign-out cannot publish a late prefetch and booking revisions invalidate old rows',async()=>{
 clearInvoiceCache();let uid='customer-a',resolve!:(rows:BookingInvoice[])=>void;
 const loading=loadInvoiceCache({uid,currentUid:()=>uid,load:()=>new Promise(r=>resolve=r)});uid='customer-b';resolve([]);
 await assert.rejects(loading,{code:'SESSION_CHANGED'});assert.throws(()=>peekInvoiceCache('customer-a',()=>uid),{code:'SESSION_CHANGED'});
 uid='customer-a';const waiting=loadInvoiceCache({uid,currentUid:()=>uid,load:()=>new Promise(r=>resolve=r)});clearInvoiceCache();resolve([]);await assert.rejects(waiting,{code:'INVOICE_CHANGED'});
 setInvoiceCacheContext(uid,'booking-a:1');await loadInvoiceCache({uid,currentUid:()=>uid,load:async()=>[],now:()=>now});assert.deepEqual(peekInvoiceCache(uid,()=>uid,now),[]);
 setInvoiceCacheContext(uid,'booking-a:2');assert.equal(peekInvoiceCache(uid,()=>uid,now),null);clearInvoiceCache();
});
test('invoice epoch invalidation between the inner resolution and either outer continuation discards both results',async()=>{
 clearInvoiceCache();let resolve!:(rows:BookingInvoice[])=>void;
 const source=new Promise<BookingInvoice[]>(r=>resolve=r),options={uid:'customer-a',currentUid:()=> 'customer-a',load:()=>source};
 const first=loadInvoiceCache(options),second=loadInvoiceCache(options);
 void source.then(()=>clearInvoiceCache());resolve([{id:'old',customerId:'customer-a'} as BookingInvoice]);
 await assert.rejects(first,{code:'INVOICE_CHANGED'});await assert.rejects(second,{code:'INVOICE_CHANGED'});
 assert.equal(peekInvoiceCache('customer-a',()=> 'customer-a'),null);
});
