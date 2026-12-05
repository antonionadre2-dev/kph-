import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {Jimp,JimpMime} from 'jimp';
import {DashboardError,canonicalHash} from '../server/dashboard-domain.ts';
import {createChatMediaService,CHAT_MEDIA_COLLECTIONS as M,type ChatMediaStorage,type ChatMediaManifest} from '../server/chat-media-service.ts';
import {readChatMediaConfig} from '../server/chat-media-config.ts';
import {bookingPhotoRetentionDeadline,BOOKING_EMAIL_THUMBNAIL_MAX_BYTES} from '../server/booking-media-snapshots.ts';
import type {ChatStore,ChatTransaction} from '../server/chat-store.ts';
import type {DashboardActor} from '../server/dashboard-service.ts';

const a:DashboardActor={uid:'client-a',email:'a@example.test',name:'Client A',admin:false,verified:true,locale:'es'},b:DashboardActor={...a,uid:'client-b',email:'b@example.test'},owner:DashboardActor={...a,uid:'owner',admin:true};
const clone=<T>(v:T):T=>structuredClone(v),sha=(v:Buffer)=>crypto.createHash('sha256').update(v).digest('hex'),origin='https://kpfm-chat-test-20261203.vercel.app';
const config=()=>readChatMediaConfig({VERCEL_ENV:'preview',KRAKEN_CHAT_MEDIA_ENABLED:'true',KRAKEN_CHAT_MEDIA_PROVIDER:'supabase',KRAKEN_CHAT_MEDIA_BUCKET:'kraken-chat-private-test',KRAKEN_CHAT_MEDIA_SECRET:'s'.repeat(48),KRAKEN_CHAT_MEDIA_SUPABASE_URL:'https://abcdefghijklmnopqrst.supabase.co',KRAKEN_CHAT_MEDIA_SUPABASE_SECRET:'sb_secret_'+'k'.repeat(32)},{projectId:'kraken-chat-test',origin})!;
const full=await new Jimp({width:40,height:20,color:0x77bb99ff}).getBuffer(JimpMime.jpeg),thumb=await new Jimp({width:20,height:10,color:0x77bb99ff}).getBuffer(JimpMime.jpeg);
function fixture(count=1){
 let stamp=Date.parse('2026-12-05T12:00:00Z'),lock=Promise.resolve(),ordinal=0,reads=0;
 const rows=new Map<string,any>(),objects=new Map<string,{data:Buffer;generation:string}>();
 const get=(c:string,id:string)=>clone(rows.get(c+'/'+id)||null),seed=(c:string,id:string,v:any)=>rows.set(c+'/'+id,clone(v));
 const entries=(c:string)=>[...rows].filter(([key])=>key.startsWith(c+'/')&&!key.slice(c.length+1).includes('/')).map(([,v])=>clone(v));
 const store:ChatStore={get:async(c,id)=>get(c,id),conversations:async()=>[],messages:async()=>[],legacyMessages:async()=>[],propertyMedia:async(id)=>entries(M.media).filter(row=>row.propertyId===id),mediaCandidates:async(now,limit)=>entries(M.media).filter(row=>row.sweepAt<=now).sort((x,y)=>x.sweepAt-y.sweepAt).slice(0,limit),
  async transact(actor,operation,key,payload,work){let release!:()=>void;const previous=lock;lock=new Promise(resolve=>release=resolve);await previous;try{const operationKey='operations/'+canonicalHash({actor,operation,key}),old=rows.get(operationKey),fingerprint=canonicalHash(payload);if(old){if(old.fingerprint!==fingerprint)throw new DashboardError('IDEMPOTENCY_MISMATCH',409);return{replay:true,data:clone(old.data)};}
   const writes:{path:string;value:any;create?:boolean}[]=[];const tx:ChatTransaction={get:async(c,id)=>get(c,id),set:(c,id,value)=>writes.push({path:c+'/'+id,value:clone(value)}),create:(c,id,value)=>writes.push({path:c+'/'+id,value:clone(value),create:true})};const data=await work(tx);for(const w of writes){if(w.create)assert.ok(!rows.has(w.path));rows.set(w.path,w.value);}rows.set(operationKey,{fingerprint,data:clone(data)});return{replay:false,data:clone(data)};}finally{release();}}
 };
 const storage:ChatMediaStorage={stat:async(path,generation)=>{const o=objects.get(path);return o&&(!generation||o.generation===generation)?{bytes:o.data.length,mime:'image/jpeg',sha256:sha(o.data),generation:o.generation}:null;},read:async(path,generation)=>{reads++;const o=objects.get(path);if(!o||o.generation!==generation)throw new Error('missing');return Buffer.from(o.data);},remove:async(path,generation)=>{const o=objects.get(path);if(o&&(!generation||o.generation===generation))objects.delete(path);},copy:async(source,path,generation)=>{const old=objects.get(path);if(old)return{generation:old.generation};const o=objects.get(source);if(!o||o.generation!==generation)throw new Error('missing');const next={data:Buffer.from(o.data),generation:canonicalHash({ordinal:++ordinal})};objects.set(path,next);return{generation:next.generation};}};
 const property={id:'home-a',ownerId:a.uid,archived:false,isTest:true};seed('kraken_dashboard_properties',property.id,property);
 function source(n:number){const id=n.toString(16).padStart(32,'0'),object=(name:string,data:Buffer,width:number,height:number)=>{const path=`chat/${a.uid}/${id}/${name}.jpg`,generation=canonicalHash({ordinal:++ordinal});objects.set(path,{data:Buffer.from(data),generation});return{path,generation,width,height,bytes:data.length,mime:'image/jpeg' as const,sha256:sha(data)};};
  const row:ChatMediaManifest={id,ownerUid:a.uid,conversationId:a.uid,uploaderUid:a.uid,bookingId:null,propertyId:property.id,state:'attached',nonce:'n'.repeat(32),createdAt:stamp,reservationUntil:stamp+900000,quotaMonth:'2026-12',isTest:true,retentionUntil:null,sweepAt:stamp+600000,full:object('full',full,40,20),thumbnail:object('thumb',thumb,20,10)};seed(M.media,id,row);return row;
 }
 const sources=Array.from({length:count},(_,i)=>source(i+1));
 const media=createChatMediaService({store,storage,config:config(),clock:()=>stamp});
 const record:any={bookingId:'booking-a',ownerUid:a.uid,mode:'test',createdAt:stamp,status:'awaiting_confirmation'};
 const snapshot=(r=record,actor=a,propertyId=property.id)=>media.snapshotBookingPhotos({record:r,actor,propertyId});
 const persist=(photos:any[],r=record)=>{const booking={...r,intakeSnapshot:{version:1,photos}};seed('kraken_bookings',r.bookingId,booking);return booking;};
 return{rows,objects,store,storage,media,record,property,sources,source,snapshot,persist,get,seed,entries,readCount:()=>reads,advance:(ms:number)=>stamp+=ms,time:()=>stamp};
}
async function downloaded(f:ReturnType<typeof fixture>,id:string,actor=a){const capability=await f.media.access(actor,id);return f.media.content(id,new URL(capability.src,origin).searchParams.get('token'));}

test('new request freezes all home photos into independent protected copies without URL/path data',async()=>{
 const f=fixture(2),photos=await f.snapshot();assert.equal(photos.length,2);assert.equal(f.objects.size,8);
 assert.ok(photos.every(p=>!f.sources.some(s=>s.id===p.id)));assert.deepEqual(Object.keys(photos[0]).sort(),['height','id','width']);
 await assert.rejects(f.media.access(a,photos[0].id),{code:'NOT_FOUND'});f.persist(photos);
 assert.deepEqual((await downloaded(f,photos[0].id)).data,full);assert.deepEqual((await downloaded(f,photos[1].id,owner)).data,full);
 await assert.rejects(f.media.access(b,photos[0].id),{code:'NOT_FOUND'});assert.equal(JSON.stringify(photos).includes('token='),false);
});
test('another customer, unverified actor, another owner and mode mismatch cannot freeze private photos',async()=>{
 const f=fixture();await assert.rejects(f.snapshot({...f.record,ownerUid:b.uid},b),{code:'NOT_FOUND'});
 await assert.rejects(f.snapshot(f.record,b),{code:'NOT_FOUND'});await assert.rejects(f.snapshot(f.record,{...a,verified:false}),{code:'SESSION_REQUIRED'});
 for(const record of[{...f.record,mode:'live'},{...f.record,mode:'live',isTest:true}])await assert.rejects(f.snapshot(record),{code:'NOT_FOUND'});
 f.seed('kraken_bookings',f.record.bookingId,{...f.record,ownerUid:b.uid});await assert.rejects(f.snapshot(),{code:'NOT_FOUND'});assert.equal(f.objects.size,2);
});
test('snapshot plan is idempotent and never imports home photos added after the first attempt',async()=>{
 const f=fixture(),photos=await f.snapshot(),before=f.objects.size;f.source(2);const repeated=await f.snapshot({...f.record,createdAt:f.time()+5000});assert.deepEqual(repeated,photos);assert.equal(f.objects.size,before+2);
 assert.equal(f.entries(M.media).filter(x=>x.purpose==='booking_snapshot').length,1);
});
test('home edits, source cancellation and archive cannot erase a committed booking copy or its retry',async()=>{
 const f=fixture(),photos=await f.snapshot(),booking=f.persist(photos);await f.media.cancel(a,'delete-property-source',f.sources[0].id);
 f.seed('kraken_dashboard_properties',f.property.id,{...f.property,archived:true,notes:'different'});
 assert.deepEqual(await f.snapshot(),photos);assert.deepEqual((await downloaded(f,photos[0].id)).data,full);assert.equal(f.objects.size,2);
 const hydrated=await f.media.hydrateOwnerRequestThumbnails(booking,photos.map(x=>x.id));assert.deepEqual(hydrated[0].content,thumb);
});
test('ordinary uploader and staff cancellation and property save cannot delete or reuse historical snapshots',async()=>{
 const f=fixture(),photos=await f.snapshot();f.persist(photos);
 for(const actor of[a,owner])await assert.rejects(f.media.cancel(actor,'delete-booking-'+actor.uid,photos[0].id),{code:'BOOKING_PHOTO_IMMUTABLE'});
 await assert.rejects(f.media.saveProperty(owner,'resave-historical-photo',photos[0].id,{propertyId:f.property.id}),{code:'BOOKING_PHOTO_IMMUTABLE'});assert.equal(f.objects.size,4);
});
test('an existing five-minute capability stops working if booking ownership, mode or exact snapshot reference changes',async()=>{
 const f=fixture(),photos=await f.snapshot(),record=f.persist(photos),url=new URL((await f.media.access(a,photos[0].id)).src,origin);
 for(const changed of[{...record,ownerUid:b.uid},{...record,mode:'live'},{...record,intakeSnapshot:{version:1,photos:[]}}]){f.seed('kraken_bookings',record.bookingId,changed);await assert.rejects(f.media.content(photos[0].id,url.searchParams.get('token')),{code:'NOT_FOUND'});}
});
test('home photo selection is capped at twelve and rejects an archived or cross-mode property',async()=>{
 const f=fixture(13);await assert.rejects(f.snapshot(),{code:'BOOKING_PHOTO_LIMIT'});assert.equal(f.objects.size,26);
 for(const changes of[{archived:true},{isTest:false}]){const g=fixture();g.seed('kraken_dashboard_properties',g.property.id,{...g.property,...changes});await assert.rejects(g.snapshot(),{code:'NOT_FOUND'});}
});
test('an empty home freezes an empty selection, even if photos are added later',async()=>{
 const f=fixture(0);assert.deepEqual(await f.snapshot(),[]);f.source(1);assert.deepEqual(await f.snapshot(),[]);
});
test('partial failed copying retries deterministically without erasing source objects',async()=>{
 const f=fixture(),copy=f.storage.copy;let fail=true;
 f.storage.copy=async(...args)=>{if(args[1].endsWith('/thumb.jpg')&&fail){fail=false;throw new Error('temporary');}return copy(...args);};
 await assert.rejects(f.snapshot());assert.equal(f.objects.size,3);const photos=await f.snapshot();f.persist(photos);assert.equal(f.objects.size,4);assert.deepEqual((await downloaded(f,photos[0].id)).data,full);
});
test('source deletion between copy and attachment fails closed and maintenance removes only the partial snapshot prefix',async()=>{
 const f=fixture(),copy=f.storage.copy;
 f.storage.copy=async(...args)=>{const result=await copy(...args);if(args[1].endsWith('/thumb.jpg'))f.seed(M.media,f.sources[0].id,{...f.sources[0],nonce:'changed'});return result;};
 await assert.rejects(f.snapshot(),{code:'NOT_FOUND'});assert.equal(f.objects.size,4);f.advance(900001);await f.media.maintenance();assert.equal(f.objects.size,2);assert.equal(f.get(M.media,f.sources[0].id).state,'attached');
});
test('uncommitted attached copies are orphan-cleaned after their lease; a committed snapshot survives home archival cleanup',async()=>{
 const f=fixture(),photos=await f.snapshot();f.advance(900001);await f.media.maintenance();assert.equal(f.get(M.media,photos[0].id).state,'deleted');assert.equal(f.objects.size,2);
 const g=fixture(),kept=await g.snapshot();g.persist(kept);g.seed('kraken_dashboard_properties',g.property.id,{...g.property,archived:true});g.advance(900001);await g.media.maintenance();assert.equal(g.get(M.media,kept[0].id).state,'attached');assert.equal(g.objects.size,2);assert.deepEqual((await downloaded(g,kept[0].id)).data,full);
});
test('retention is three calendar months after known service or completion, otherwise creation; copies do not live forever',async()=>{
 const fallback=Date.parse('2026-11-30T12:00:00Z');assert.equal(new Date(bookingPhotoRetentionDeadline({},fallback)).toISOString(),'2027-02-28T12:00:00.000Z');
 const f=fixture();f.record.scheduling={date:'2027-02-05',time:'10:00',timeZone:'Europe/Zurich'};const photos=await f.snapshot(),booking=f.persist(photos);f.advance(100*86400000);await f.media.maintenance();assert.equal(f.get(M.media,photos[0].id).state,'attached');
 f.seed('kraken_bookings',booking.bookingId,{...booking,status:'completed',dashboardExecution:{completedAt:Date.parse('2027-03-01T12:00:00Z')}});f.advance(60*86400000);await f.media.maintenance();assert.equal(f.get(M.media,photos[0].id).state,'attached');f.advance(30*86400000);await f.media.maintenance();assert.equal(f.get(M.media,photos[0].id).state,'deleted');
 const g=fixture(),undated=await g.snapshot();g.persist(undated);g.advance(100*86400000);await assert.rejects(g.media.access(a,undated[0].id),{code:'NOT_FOUND'});await g.media.maintenance();assert.equal(g.get(M.media,undated[0].id).state,'deleted');
});
test('owner email reads only bounded clean thumbnails with fixed CID filenames and no stored signed URLs',async()=>{
 const f=fixture(12),photos=await f.snapshot(),record=f.persist(photos),files=await f.media.hydrateOwnerRequestThumbnails(record,photos.map(p=>p.id));
 assert.equal(files.length,12);assert.equal(f.readCount(),12);assert.ok(files.every((file,i)=>file.filename===`kraken-${photos[i].id}.jpg`&&file.contentId===`kraken-booking-${photos[i].id}`&&file.content.equals(thumb)));
 assert.ok(f.entries(M.media).filter(x=>x.purpose==='booking_snapshot').every(row=>!JSON.stringify(row).includes('token=')));
});
test('email hydration rejects cross-booking references, forged identity, mode mismatch and duplicate IDs without reading objects',async()=>{
 const f=fixture(),photos=await f.snapshot(),record=f.persist(photos),id=photos[0].id;
 for(const [r,ids]of[[{...record,ownerUid:b.uid},[id]],[{...record,mode:'live'},[id]],[record,[f.sources[0].id]],[record,[id,id]],[record,['../private']]] as const)await assert.rejects(f.media.hydrateOwnerRequestThumbnails(r,Array.from(ids)),{code:'NOT_FOUND'});
 assert.equal(f.readCount(),0);
});
test('email hydration refuses oversized or incorrectly bounded thumbnail metadata before downloading it',async()=>{
 for(const change of[{bytes:BOOKING_EMAIL_THUMBNAIL_MAX_BYTES+1},{width:401}]){const f=fixture(),photos=await f.snapshot(),record=f.persist(photos),row=f.get(M.media,photos[0].id);f.seed(M.media,row.id,{...row,thumbnail:{...row.thumbnail,...change}});await assert.rejects(f.media.hydrateOwnerRequestThumbnails(record,[row.id]));assert.equal(f.readCount(),0);}
});
test('tampered thumbnail bytes or embedded EXIF are never forwarded to the owner email',async()=>{
 for(const exif of[false,true]){const f=fixture(),photos=await f.snapshot(),record=f.persist(photos),row=f.get(M.media,photos[0].id),object=f.objects.get(row.thumbnail.path)!;
  object.data=exif?Buffer.concat([thumb.subarray(0,2),Buffer.from([0xff,0xe1,0,8]),Buffer.from('Exif00'),thumb.subarray(2)]):Buffer.from('not a JPEG');
  f.seed(M.media,row.id,{...row,thumbnail:{...row.thumbnail,bytes:object.data.length,sha256:sha(object.data)}});await assert.rejects(f.media.hydrateOwnerRequestThumbnails(record,[row.id]),{code:'BOOKING_PHOTO_INVALID'});
 }
});
test('concurrent snapshot retries attach a single immutable set, and empty public emails never need storage',async()=>{
 const f=fixture(2),[first,second]=await Promise.all([f.snapshot(),f.snapshot()]);assert.deepEqual(first,second);assert.equal(f.objects.size,8);assert.equal(f.entries(M.media).filter(row=>row.purpose==='booking_snapshot').length,2);
 assert.deepEqual(await f.media.hydrateOwnerRequestThumbnails({bookingId:'public-guest'},[]),[]);assert.equal(f.readCount(),0);
});

test('explicit request photo IDs freeze only that subset, including zero, with canonical labels and idempotency protection',async()=>{
 const f=fixture(3);f.seed(M.media,f.sources[1].id,{...f.sources[1],label:'bathroom'});
 const selected=await f.media.snapshotBookingPhotos({record:f.record,actor:a,propertyId:f.property.id,photoIds:[f.sources[1].id]});assert.equal(selected.length,1);assert.equal(selected[0].label,'bathroom');assert.equal(f.get(M.media,selected[0].id).sourceMediaId,f.sources[1].id);
 await assert.rejects(f.media.snapshotBookingPhotos({record:f.record,actor:a,propertyId:f.property.id,photoIds:[f.sources[0].id]}),{code:'IDEMPOTENCY_MISMATCH'});
 f.persist(selected);f.seed(M.media,f.sources[1].id,{...f.sources[1],label:'kitchen'});assert.equal((await f.media.snapshotBookingPhotos({record:f.record,actor:a,propertyId:f.property.id,photoIds:[f.sources[1].id]}))[0].label,'bathroom');
 const none=fixture(3);assert.deepEqual(await none.media.snapshotBookingPhotos({record:none.record,actor:a,propertyId:none.property.id,photoIds:[]}),[]);assert.equal(none.objects.size,6);
 const foreign=fixture(1);await assert.rejects(foreign.media.snapshotBookingPhotos({record:foreign.record,actor:a,propertyId:foreign.property.id,photoIds:['f'.repeat(32)]}),{code:'NOT_FOUND'});await assert.rejects(foreign.media.snapshotBookingPhotos({record:foreign.record,actor:a,propertyId:foreign.property.id,photoIds:[foreign.sources[0].id,foreign.sources[0].id]}),{code:'BOOKING_PHOTO_LIMIT'});
});
