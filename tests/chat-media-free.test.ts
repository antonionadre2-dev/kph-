import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import sharp from 'sharp';
import {Jimp} from 'jimp';
import {readChatMediaConfig,CHAT_MEDIA_MAX_BYTES,CHAT_MEDIA_PREPARED_MAX_BYTES,signChatMediaToken,verifyChatMediaToken} from '../server/chat-media-config.ts';
import {createChatSupabaseStorage} from '../server/chat-media-supabase.ts';
import {createChatMediaIngestRoutes,sanitizeChatMediaImage,CHAT_MEDIA_INGEST_PATH} from '../server/chat-media-ingest.ts';

const sha=(value:Buffer|string)=>crypto.createHash('sha256').update(value).digest('hex');
const origin='https://kpfm-chat-test-20261203.vercel.app',secret='s'.repeat(48),uid='customer-test',id='a'.repeat(32),nonce='n'.repeat(32);
function config(){return readChatMediaConfig({VERCEL_ENV:'preview',KRAKEN_CHAT_MEDIA_ENABLED:'true',KRAKEN_CHAT_MEDIA_PROVIDER:'supabase',KRAKEN_CHAT_MEDIA_BUCKET:'kraken-chat-private-test',KRAKEN_CHAT_MEDIA_SECRET:secret,KRAKEN_CHAT_MEDIA_SUPABASE_URL:'https://abcdefghijklmnopqrst.supabase.co',KRAKEN_CHAT_MEDIA_SUPABASE_SECRET:'sb_secret_'+'k'.repeat(32)},{projectId:'kraken-chat-test',origin})!;}
function httpFixture(){
 const conf=config(),objects=new Map<string,{data:Buffer;metadata:any}>(),calls:{path:string;method:string}[]=[];let publicBucket=false;
 const fetcher:typeof fetch=async(input,options:RequestInit={})=>{
  const url=new URL(String(input)),headers=new Headers(options.headers);assert.equal(url.origin,conf.supabaseUrl);assert.equal(headers.get('apikey'),conf.supabaseSecret);assert.equal(headers.get('authorization'),null);assert.equal(options.redirect,'error');
  const path=decodeURIComponent(url.pathname.slice('/storage/v1/'.length)),method=options.method||'GET';calls.push({path,method});
  if(path==='bucket/'+conf.bucket)return Response.json({id:conf.bucket,public:publicBucket,file_size_limit:CHAT_MEDIA_PREPARED_MAX_BYTES,allowed_mime_types:['image/jpeg']});
  if(path.startsWith('object/info/'+conf.bucket+'/')){const key=path.slice(('object/info/'+conf.bucket+'/').length),row=objects.get(key);return row?Response.json({bucket_id:conf.bucket,name:key,size:row.data.length,content_type:'image/jpeg',metadata:row.metadata}):Response.json({error:'not_found'},{status:404});}
  if(path.startsWith('object/authenticated/'+conf.bucket+'/')){const row=objects.get(path.slice(('object/authenticated/'+conf.bucket+'/').length));return row?new Response(row.data,{headers:{'Content-Type':'image/jpeg','Content-Length':String(row.data.length)}}):new Response(null,{status:404});}
  if(method==='POST'&&path.startsWith('object/'+conf.bucket+'/')){const key=path.slice(('object/'+conf.bucket+'/').length);assert.equal(headers.get('x-upsert'),'false');assert.equal(headers.get('Content-Type'),'image/jpeg');if(objects.has(key))return Response.json({error:'Duplicate'},{status:409});objects.set(key,{data:Buffer.from(options.body as Uint8Array),metadata:JSON.parse(Buffer.from(headers.get('x-metadata')!,'base64').toString())});return Response.json({Key:conf.bucket+'/'+key});}
  if(method==='DELETE'&&path==='object/'+conf.bucket){const body=JSON.parse(options.body as string);for(const key of body.prefixes)objects.delete(key);return Response.json([]);}
  throw new Error('Unexpected fake route '+method+' '+path);
 };
 return{conf,objects,calls,storage:createChatSupabaseStorage(conf,fetcher),makePublic:()=>publicBucket=true};
}
async function jpeg(){return sharp({create:{width:40,height:20,channels:3,background:'#008f75'}}).jpeg().withExif({IFD0:{Artist:'PRIVATE TEST'},IFD3:{GPSLatitude:'47/1 42/1 0/1',GPSLatitudeRef:'N'}}).withXmp('<x:xmpmeta xmlns:x="adobe:ns:meta/">GPS TEST</x:xmpmeta>').withMetadata({orientation:6}).toBuffer();}

test('pure JS sanitizer applies orientation and emits two real JPEGs without EXIF, GPS or XMP',async()=>{
 const original=await jpeg(),before=await sharp(original).metadata();assert.ok(before.exif);assert.ok(before.xmp);
 const clean=await sanitizeChatMediaImage(original,'image/jpeg');assert.equal(clean.sourceFormat,'jpeg');
 for(const [name,max]of[['full',2000],['thumbnail',400]]as const){const meta=await sharp(clean[name].data).metadata();assert.equal(meta.format,'jpeg');assert.ok(meta.width!<=max&&meta.height!<=max);assert.equal(meta.exif,undefined);assert.equal(meta.xmp,undefined);assert.equal(meta.iptc,undefined);assert.equal(meta.icc,undefined);assert.equal(meta.width,20);assert.equal(meta.height,40);}
});
test('PNG transparency is flattened to white and oversized or forged formats fail before decoding',async()=>{
 const png=await sharp({create:{width:2,height:2,channels:4,background:{r:255,g:0,b:0,alpha:0}}}).png().toBuffer();
 const result=await sanitizeChatMediaImage(png,'image/png'),pixels=(await Jimp.read(result.full.data)).bitmap.data;assert.ok(pixels[0]>245&&pixels[1]>245&&pixels[2]>245);
 await assert.rejects(sanitizeChatMediaImage(png,'image/jpeg'),{code:'CHAT_MEDIA_FILE_INVALID'});
 await assert.rejects(sanitizeChatMediaImage(Buffer.from('<svg></svg>'),'image/jpeg'),{code:'CHAT_MEDIA_FILE_INVALID'});
 await assert.rejects(sanitizeChatMediaImage(Buffer.from([0xff,0xd8,0xff,0xff,0xff,0xff,0xff]),'image/jpeg'),{code:'CHAT_MEDIA_FILE_INVALID'});
 await assert.rejects(sanitizeChatMediaImage(Buffer.alloc(10*1024*1024+1),'image/jpeg'),{code:'CHAT_MEDIA_FILE_TOO_LARGE'});
 const huge=Buffer.from(png);huge.writeUInt32BE(100000,16);await assert.rejects(sanitizeChatMediaImage(huge,'image/png'),{code:'CHAT_MEDIA_FILE_INVALID'});
});
test('Supabase adapter uses only server apikey, checks private bucket and preserves immutable idempotent bytes',async()=>{
 const f=httpFixture(),data=(await sanitizeChatMediaImage(await jpeg(),'image/jpeg')).full.data,path=`chat/${uid}/${id}/full.jpg`;
 const written=await f.storage.putClean!(path,data,sha(data),nonce);assert.match(written.generation,/^[a-f0-9]{64}$/);assert.deepEqual(await f.storage.putClean!(path,data,sha(data),nonce),written);assert.equal(f.objects.size,1);
 assert.deepEqual(await f.storage.read(path,written.generation),data);
 const other=Buffer.from(data);other[other.length-1]^=1;await assert.rejects(f.storage.putClean!(path,other,sha(other),nonce),{code:'CHAT_MEDIA_UPLOAD_CONFLICT'});
 assert.equal(await f.storage.stat(path,'f'.repeat(64)),null);await f.storage.remove(path,'f'.repeat(64));assert.equal(f.objects.size,1);
 await f.storage.remove(path,written.generation);assert.equal(f.objects.size,0);await f.storage.remove(path,written.generation);
});
test('Supabase adapter refuses public buckets, cross-UID path traversal and modified content or metadata',async()=>{
 const f=httpFixture(),data=(await sanitizeChatMediaImage(await jpeg(),'image/jpeg')).full.data,path=`chat/${uid}/${id}/full.jpg`,written=await f.storage.putClean!(path,data,sha(data),nonce);
 f.objects.get(path)!.data[20]^=1;await assert.rejects(f.storage.read(path,written.generation),{code:'CHAT_MEDIA_OBJECT_INVALID'});
 f.objects.get(path)!.metadata.environment='production';await assert.rejects(f.storage.stat(path),{code:'CHAT_MEDIA_OBJECT_INVALID'});
 await assert.rejects(f.storage.stat('chat/../secret/full.jpg'),{code:'CHAT_MEDIA_PATH_INVALID'});
 f.makePublic();await assert.rejects(f.storage.stat(path),{code:'CHAT_MEDIA_PRIVATE_BUCKET_REQUIRED'});
});
test('Supabase property copy has an independent path revision and survives deletion of its source',async()=>{
 const f=httpFixture(),data=(await sanitizeChatMediaImage(await jpeg(),'image/jpeg')).full.data,source=`chat/${uid}/${id}/full.jpg`,target=`chat/${uid}/${'b'.repeat(32)}/full.jpg`,written=await f.storage.putClean!(source,data,sha(data),nonce),copy=await f.storage.copy(source,target,written.generation);
 assert.notEqual(copy.generation,written.generation);await f.storage.remove(source,written.generation);assert.deepEqual(await f.storage.read(target,copy.generation),data);
});

async function routeFixture(){
 const f=httpFixture(),stamp=Date.now(),row:any={id,ownerUid:uid,conversationId:uid,uploaderUid:uid,nonce,isTest:true,state:'reserved',reservationUntil:stamp+900000};let authCalls=0,capture=true;
 const claims={v:1,purpose:'upload',projectId:f.conf.projectId,bucket:f.conf.bucket,aud:origin,origin,mediaId:id,ownerUid:uid,conversationId:uid,uploaderUid:uid,nonce,objectPrefix:`chat/${uid}/${id}`,iat:stamp,exp:stamp+300000,maxBytes:CHAT_MEDIA_PREPARED_MAX_BYTES};
 const handler=createChatMediaIngestRoutes({getRuntime:async()=>({mode:'test',origin,mediaConfig:f.conf,mediaStorage:f.storage,mediaStore:{get:async()=>row}}),getAuth:async()=>({verifyIdToken:async(_token:string,revoked:boolean)=>{assert.equal(revoked,true);authCalls++;return{uid,email:'customer@example.test',email_verified:true};}}),validCapture:()=>capture,clock:()=>stamp});
 const app=express();app.use(handler);const server=await new Promise<ReturnType<typeof app.listen>>(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));}),address=server.address() as any;
 const headers={Origin:origin,Authorization:'Bearer '+'t'.repeat(30),'X-Kraken-Upload-Ticket':signChatMediaToken(claims,'upload',secret),'Content-Type':'image/jpeg'};
 return{...f,row,headers,stamp,claims,getAuthCalls:()=>authCalls,disableCapture:()=>capture=false,post:(data:Buffer,overrides:Record<string,string>={})=>fetch(`http://127.0.0.1:${address.port}`+CHAT_MEDIA_INGEST_PATH,{method:'POST',headers:{...headers,...overrides},body:data}),close:()=>new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()))};
}
test('same-origin ingest checks fresh Firebase identity, Origin, capture and ticket before any write',async()=>{
 const f=await routeFixture();try{
  for(const headers of[{Authorization:''},{Origin:'https://evil.example'},{'X-Kraken-Upload-Ticket':'forged'}]){const response=await f.post(await jpeg(),headers);assert.ok([401,403].includes(response.status));assert.equal(f.objects.size,0);}
  f.disableCapture();assert.equal((await f.post(await jpeg())).status,403);assert.equal(f.objects.size,0);
 }finally{await f.close();}
});
test('same-origin ingest stores only reencoded JPEGs and returns a receipt bound to actual prepared bytes',async()=>{
 const f=await routeFixture();try{
  const original=await jpeg(),response=await f.post(original);assert.equal(response.status,200);assert.equal(f.getAuthCalls(),1);const envelope:any=await response.json(),receipt=verifyChatMediaToken(envelope.data.receipt,'receipt',secret,f.stamp);assert.equal(receipt.sourceBytes,original.length);assert.equal(receipt.sourceFormat,'jpeg');assert.equal(f.objects.size,2);
  for(const object of f.objects.values()){const meta=await sharp(object.data).metadata();assert.equal(meta.exif,undefined);assert.equal(meta.xmp,undefined);assert.notDeepEqual(object.data,original);}
 }finally{await f.close();}
});
test('cancellation during ingest removes the late objects while a finalized sibling keeps matching objects',async()=>{
 for(const state of['deleted','ready']as const){const f=await routeFixture();try{
  let count=0;const original=f.storage.putClean!;f.storage.putClean=async(path,data,hash,nonce)=>{const result=await original(path,data,hash,nonce);const name=path.endsWith('/thumb.jpg')?'thumbnail':'full';f.row[name]={generation:result.generation,sha256:hash};if(++count===2)f.row.state=state;return result;};
  const response=await f.post(await jpeg());assert.equal(response.status,state==='deleted'?409:200);assert.equal(f.objects.size,state==='deleted'?0:2);
 }finally{await f.close();}}
});

test('server accepts a valid input above the prepared size but strips padding and keeps clean output bounded',async()=>{const original=await jpeg();const padded=Buffer.concat([original,Buffer.alloc(CHAT_MEDIA_PREPARED_MAX_BYTES)]);const cleaned=await sanitizeChatMediaImage(padded,'image/jpeg');assert.ok(cleaned.full.data.length<CHAT_MEDIA_PREPARED_MAX_BYTES);assert.ok(cleaned.thumbnail.width<=400);assert.equal((await sharp(cleaned.full.data).metadata()).exif,undefined);});
