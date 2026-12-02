import type {DashboardData,Locale,OrderStatus,ServiceId} from './types.ts';

export const DASHBOARD_PREVIEW_KEY='kraken:dashboard-preview:v1';
export const DASHBOARD_PREVIEW_MAX_AGE=12*60*60*1000;
type StorageLike=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
export interface DashboardPreview {
 uid:string;savedAt:number;name:string;locale:Locale;
 homes:{id:string;name:string;city:string}[];
 nextService:null|{reference:string;service:ServiceId;requestedStart:string;confirmedStart:string|null;status:OrderStatus};
}
const locales=['de','en','es','pt','it','fr'],services=['windows','regular','deep','moveout','moving','construction'];
const states=['requested','date_proposed','confirmed','in_progress','completed','cancelled'];
const text=(v:unknown,max=200):v is string=>typeof v==='string'&&v.length<=max;
const object=(v:unknown):v is Record<string,unknown>=>Boolean(v&&typeof v==='object'&&!Array.isArray(v));
const keys=(v:Record<string,unknown>,allowed:string[])=>Object.keys(v).length===allowed.length&&Object.keys(v).every(k=>allowed.includes(k));
const date=(v:unknown):v is string=>text(v,50)&&Number.isFinite(Date.parse(v));
/** A display-only allowlist. Never a DashboardData, entitlement, payment state or mutation revision. */
export function dashboardPreview(data:DashboardData,now=Date.now()):DashboardPreview|null {
 if(data.session.role!=='customer'||!text(data.session.uid,128)||!data.session.uid)return null;
 const active=data.bookings.filter(b=>b.customerId===data.session.uid&&!['completed','cancelled'].includes(b.status));
 const future=active.filter(b=>Date.parse(b.confirmedStart||b.requestedStart)>=now).sort((a,b)=>Date.parse(a.confirmedStart||a.requestedStart)-Date.parse(b.confirmedStart||b.requestedStart));
 const next=future[0]||active.filter(b=>b.status==='requested'||b.status==='date_proposed').sort((a,b)=>Date.parse(b.requestedStart)-Date.parse(a.requestedStart))[0];
 return {uid:data.session.uid,savedAt:now,name:data.session.name.slice(0,160),locale:data.session.locale,
  homes:data.properties.filter(p=>p.ownerId===data.session.uid&&!p.archived).slice(0,6).map(p=>({id:p.id,name:p.name.slice(0,160),city:p.city.slice(0,160)})),
  nextService:next?{reference:next.reference,service:next.service,requestedStart:next.requestedStart,confirmedStart:next.confirmedStart,status:next.status}:null};
}
export function clearDashboardPreview(storage?:StorageLike|null):void {
 try{(storage===undefined?globalThis.sessionStorage:storage)?.removeItem(DASHBOARD_PREVIEW_KEY);}catch{/* Blocked storage never blocks sign-out. */}
}
export function readDashboardPreview(uid:string,storage?:StorageLike|null,now=Date.now()):DashboardPreview|null {
 if(!uid)return null;
 try{
  const selected=storage===undefined?globalThis.sessionStorage:storage,raw=selected?.getItem(DASHBOARD_PREVIEW_KEY);
  if(!raw)return null;
  if(raw.length>64000)throw Error('OVERSIZED_PREVIEW');
  const v:unknown=JSON.parse(raw);
  if(!object(v)||!keys(v,['uid','savedAt','name','locale','homes','nextService'])||v.uid!==uid||!text(v.name,160)||!locales.includes(v.locale as string)
   ||typeof v.savedAt!=='number'||!Number.isFinite(v.savedAt)||v.savedAt>now+60000||now-v.savedAt>DASHBOARD_PREVIEW_MAX_AGE
   ||!Array.isArray(v.homes)||v.homes.length>6)throw Error('INVALID_PREVIEW');
  for(const h of v.homes)if(!object(h)||!keys(h,['id','name','city'])||!text(h.id,128)||!text(h.name,160)||!text(h.city,160))throw Error('INVALID_HOME');
  if(v.nextService!==null){const b=v.nextService;if(!object(b)||!keys(b,['reference','service','requestedStart','confirmedStart','status'])||!text(b.reference,128)||!services.includes(b.service as string)
   ||!states.includes(b.status as string)||!date(b.requestedStart)||b.confirmedStart!==null&&!date(b.confirmedStart))throw Error('INVALID_SERVICE');}
  return v as unknown as DashboardPreview;
 }catch{clearDashboardPreview(storage);return null;}
}
export function writeDashboardPreview(data:DashboardData,storage?:StorageLike|null,now=Date.now()):void {
 try{const value=dashboardPreview(data,now);if(value)(storage===undefined?globalThis.sessionStorage:storage)?.setItem(DASHBOARD_PREVIEW_KEY,JSON.stringify(value));}catch{/* Read-only preview is optional. */}
}
