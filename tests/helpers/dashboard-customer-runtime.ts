import assert from 'node:assert/strict';
import {createDashboardStore,DASHBOARD_COLLECTIONS as C} from '../../server/dashboard-store.ts';
import {createDashboardService,type DashboardActor} from '../../server/dashboard-service.ts';
import {createFirestoreBookingStore} from '../../server/booking-store.ts';
import {createBookingService,validateAppointment} from '../../server/booking.ts';
import {createFirestoreBookingInvoiceStore} from '../../server/booking-invoice-store.ts';
import {createBookingInvoicesService} from '../../server/booking-invoices.ts';
import {createBookingInvoiceDocuments,createFirestoreBookingInvoiceArchive} from '../../server/booking-invoice-documents.ts';
import {createConfirmedTestBookingFixture} from '../../reference/invoices-test-review/booking-fixture.ts';
import {postcodeLocalityMatches} from '../../src/dashboard/locality.ts';
import {DashboardError} from '../../server/dashboard-domain.ts';

const clone=<T>(value:T):T=>structuredClone(value);
const field=(row:any,path:string)=>path.split('.').reduce((value,key)=>value?.[key],row);
function projection(row:any,fields?:string[]){
  if(row===undefined||!fields)return clone(row);
  const result:any={};
  for(const path of fields){const value=field(row,path);if(value===undefined)continue;const parts=path.split('.');let current=result;for(const key of parts.slice(0,-1))current=current[key]||=( {} );current[parts.at(-1)!]=clone(value);}
  return result;
}
/** Isolated memory database with real projections, equality/in filters and atomic
 * serialized transactions. Optional latency measures local scheduling, not a vendor. */
export function customerTestDatabase(latencyMs=0){
  const values=new Map<string,any>();let tail=Promise.resolve();
  const metrics={reads:[] as any[],active:0,peak:0,writes:0};
  async function read<T>(description:any,work:()=>T){metrics.reads.push(description);metrics.active++;metrics.peak=Math.max(metrics.peak,metrics.active);try{if(latencyMs)await new Promise(resolve=>setTimeout(resolve,latencyMs));return work();}finally{metrics.active--;}}
  const snap=(key:string,mask?:string[])=>({id:key.slice(key.lastIndexOf('/')+1),exists:values.has(key),data:()=>projection(values.get(key),mask),ref:{key}});
  const document=(key:string)=>({key,get:()=>read({kind:'document',key},()=>snap(key))});
  const getAll=(refs:any[])=>{const options=refs.at(-1)?.fieldMask?refs.pop():null;return read({kind:'getAll',count:refs.length,fields:options?.fieldMask},()=>refs.map(ref=>snap(ref.key,options?.fieldMask)));};
  const query=(name:string,filters:any[]=[],bound=10000,mask?:string[],order?:string,desc=false):any=>({
    doc:(id:string)=>document(name+'/'+id),
    where:(path:string,op:string,value:any)=>query(name,[...filters,[path,op,value]],bound,mask,order,desc),
    limit:(size:number)=>query(name,filters,size,mask,order,desc),
    select:(...fields:string[])=>query(name,filters,bound,fields,order,desc),
    orderBy:(path:string,direction='asc')=>query(name,filters,bound,mask,path,direction==='desc'),
    get:()=>read({kind:'query',collection:name,filters:clone(filters),fields:mask,bound},()=>{
      let rows=[...values.keys()].filter(key=>key.startsWith(name+'/')).map(key=>snap(key));
      rows=rows.filter(row=>filters.every(([path,op,value])=>{
        const actual=field(row.data(),path);
        if(op==='in')return value.includes(actual);
        if(op==='==')return actual===value;
        return op==='>='?actual>=value:actual<=value;
      }));
      if(order)rows.sort((a,b)=>{const x=field(a.data(),order),y=field(b.data(),order);return(typeof x==='number'&&typeof y==='number'?x-y:String(x).localeCompare(String(y)))*(desc?-1:1);});
      return{docs:rows.slice(0,bound).map(row=>snap(row.ref.key,mask)),empty:rows.length===0,size:Math.min(rows.length,bound)};
    }),
  });
  const db:any={collection:(name:string)=>query(name),getAll:(...refs:any[])=>getAll(refs),runTransaction:(work:any)=>{
    const result=tail.then(async()=>{
      const writes:Array<()=>void>=[];
      const value=await work({
        get:(ref:any)=>ref.key?read({kind:'transactionDocument',key:ref.key},()=>snap(ref.key)):ref.get(),
        getAll:(...refs:any[])=>getAll(refs),
        create:(ref:any,row:any)=>writes.push(()=>{assert.equal(values.has(ref.key),false,ref.key+' already exists');values.set(ref.key,clone(row));}),
        set:(ref:any,row:any)=>writes.push(()=>values.set(ref.key,clone(row))),
        update:(ref:any,patch:any)=>writes.push(()=>{assert.ok(values.has(ref.key));values.set(ref.key,{...values.get(ref.key),...clone(patch)});}),
      });
      writes.forEach(write=>write());metrics.writes+=writes.length;return value;
    });tail=result.catch(()=>{});return result;
  }};
  return{db,values,metrics,resetMetrics(){metrics.reads.length=0;metrics.peak=0;metrics.active=0;metrics.writes=0;}};
}

export const CUSTOMER_TEST_CLOCK=Date.parse('2026-12-02T10:00:00.000Z');
export const CUSTOMER_TEST_TOKEN='isolated-customer-token-for-local-tests-only';
export const CUSTOMER_TEST_ACTOR:DashboardActor={uid:'customer-test-one',email:'customer-qa@example.test',name:'TEST Anna',verified:true,admin:false,locale:'de'};
export const CUSTOMER_TEST_ADMIN:DashboardActor={uid:'staff-test-one',email:'staff-qa@example.test',name:'TEST staff',verified:true,admin:true,locale:'de'};
export const CUSTOMER_TEST_HOME={id:'test-home-one',ownerId:CUSTOMER_TEST_ACTOR.uid,name:'TEST Wohnung',type:'apartment',street:'Testweg',number:'1',postalCode:'8203',city:'Schaffhausen',rooms:2.5,areaM2:65,bathrooms:1,floor:'1',elevator:true,fragranceFree:false,pets:false,notes:'Local TEST fixture only',favoriteService:'moveout',archived:false,revision:1};
export function customerTestGeocode(postalCode:string){
  const names:Record<string,string>={'8203':'Schaffhausen','8802':'Kilchberg (ZH)','8001':'Zürich'};
  return names[postalCode]?[{id:'test:'+postalCode,label:postalCode+' '+names[postalCode],kind:'postcode',coordinates:[8.65,47.69]}]:[];
}

/** No Firebase, Payrexx or email credentials/network are used. All identities,
 * contracts, invoice counters and providers below are confined to this process. */
export async function createCustomerDashboardTestRuntime({latencyMs=0,origin='http://127.0.0.1:4326',locale='de'}:{latencyMs?:number;origin?:string;locale?:'de'|'es'|'en'|'fr'|'it'|'pt'}={}){
  const data=customerTestDatabase(latencyMs),store=createDashboardStore(data.db),bookingStore=createFirestoreBookingStore(data.db);
  const clock=()=>CUSTOMER_TEST_CLOCK,actor={...CUSTOMER_TEST_ACTOR,locale},authCalls={verify:0,fresh:0};
  const auth={verifyIdToken:async(token:string,revoked:boolean)=>{authCalls.verify++;if(token!==CUSTOMER_TEST_TOKEN||revoked!==true)throw Object.assign(Error('TEST invalid token'),{code:'auth/invalid-id-token'});return{uid:actor.uid,email:actor.email,email_verified:actor.verified,name:actor.name};},getUser:async(uid:string)=>{authCalls.fresh++;if(uid!==actor.uid)throw Object.assign(Error('TEST user missing'),{code:'auth/user-not-found'});return{uid:actor.uid,email:actor.email,emailVerified:actor.verified,disabled:false};}};
  const providers={checkout:0,refund:0,email:0};
  const core=createBookingService({store:bookingStore,mode:'test',origin,clock,tokenSecret:'isolated-dashboard-fixture-only-not-production-credential',
    payment:{create:async()=>{providers.checkout++;throw Error('No payment permitted by this read-only TEST fixture');},refund:async()=>{providers.refund++;throw Error('No refund permitted by this TEST fixture');}} as any,
    sendEmail:async()=>{providers.email++;return{id:'test-memory-email'};}});
  const validatePropertyLocality=async(postalCode:string,city:string)=>{const candidates=customerTestGeocode(postalCode);if(!candidates.length)throw new DashboardError('POSTCODE_LOCALITY_UNAVAILABLE',503,{postalCode:'POSTCODE_LOCALITY_UNAVAILABLE'});if(!postcodeLocalityMatches(postalCode,city,candidates))throw new DashboardError('POSTCODE_LOCALITY_MISMATCH',400,{postalCode:'POSTCODE_LOCALITY_MISMATCH',city:'POSTCODE_LOCALITY_MISMATCH'});};
  const dashboard=createDashboardService({store,bookingService:core,bookingStore,origin,mode:'test',paymentReady:false,emailReady:false,emailReplies:false,allowedCheckoutOrigins:[],validateAppointment,validatePropertyLocality,clock,invoicesEnabled:true});
  data.values.set(C.profiles+'/'+actor.uid,{id:actor.uid,name:actor.name,email:actor.email,phone:'+41770000000',locale,onboarding:{version:1,eligible:false,status:'completed'},revision:1});
  data.values.set(C.properties+'/'+CUSTOMER_TEST_HOME.id,clone(CUSTOMER_TEST_HOME));
  const made=await createConfirmedTestBookingFixture({locale,now:CUSTOMER_TEST_CLOCK,requestedDate:'2026-12-17'});
  const price={totalCents:made.record.quote.totalCents,currency:'CHF',pricingVersion:made.record.quote.pricingVersion};
  const future={...made.record,bookingId:'test-future-one',reference:'K-TEST-FUTURE',ownerUid:actor.uid,customer:{...made.record.customer,name:actor.name,email:actor.email},dashboard:{version:1,locale,service:'moveout',propertySnapshot:clone(CUSTOMER_TEST_HOME),scopeSnapshot:{extras:[],notes:'TEST confirmed service',selection:clone(made.record.selection)},price,confirmedPrice:price,requestedStart:'2026-12-17T09:00:00.000Z',requiresCustomerAcceptance:false,isTest:true}};
  const past={...made.requested,bookingId:'test-past-one',reference:'K-TEST-PAST',ownerUid:actor.uid,createdAt:Date.parse('2026-11-28T10:00:00Z'),customer:{...made.requested.customer,name:actor.name,email:actor.email},scheduling:{status:'requested',date:'2026-11-30',time:'10:00',timeZone:'Europe/Zurich'},dashboard:{...clone(future.dashboard),requestedStart:'2026-11-30T09:00:00.000Z',confirmedPrice:null}};
  const guest={...made.requested,bookingId:'test-guest-one',reference:'K-TEST-GUEST',customer:{...made.requested.customer,name:actor.name,email:actor.email}};delete(guest as any).ownerUid;
  for(const record of [future,past,guest])data.values.set(C.bookings+'/'+record.bookingId,clone(record));
  const invoices=createBookingInvoicesService({store:createFirestoreBookingInvoiceStore(data.db),bookingService:core,mode:'test',clock});
  const invoiceDocuments=createBookingInvoiceDocuments({archive:createFirestoreBookingInvoiceArchive(data.db),clock});
  const invoice=await invoices.issue(CUSTOMER_TEST_ADMIN,future.bookingId,future.revision);
  data.resetMetrics();
  const runtime={origin,store:bookingStore,dashboard,invoices,invoiceDocuments};
  return{...data,runtime,auth,authCalls,actor,token:CUSTOMER_TEST_TOKEN,clock,store,bookingStore,core,dashboard,invoices,invoiceDocuments,invoice,providers,records:{future,past,guest},validatePropertyLocality};
}
