import {assertPhotoAccountActive} from './property-media-cleanup.ts';
import crypto from 'node:crypto';
import {validChatRuntimeMode} from './chat-production-config.ts';
import express from 'express';
import type {Request,RequestHandler} from 'express';
import {Jimp,JimpMime} from 'jimp';
import {DashboardError} from './dashboard-domain.ts';
import {assertChatMediaConfig,CHAT_MEDIA_MAX_BYTES,CHAT_MEDIA_PREPARED_MAX_BYTES,signChatMediaToken,verifyChatMediaToken,type ChatMediaConfig,type ChatMediaObject,type ChatMediaReceiptClaims,type ChatMediaUploadClaims} from './chat-media-config.ts';
import type {ChatMediaManifest,ChatMediaStorage} from './chat-media-service.ts';
import type {ChatStore} from './chat-store.ts';
import {isStaffIdentity} from '../src/auth/access.ts';

export const CHAT_MEDIA_INGEST_PATH='/api/kraken-dashboard/chat/media/upload';
const hex=/^[a-f0-9]{64}$/;
const sha=(bytes:Buffer)=>crypto.createHash('sha256').update(bytes).digest('hex');
/** Read dimensions before allocating a decoded bitmap; the browser already resized to 2000px. */
function dimensions(data:Buffer):{width:number;height:number;format:'jpeg'|'png'}{
 if(data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))){if(data.length<24||data.toString('ascii',12,16)!=='IHDR')throw new DashboardError('CHAT_MEDIA_FILE_INVALID',415);return{width:data.readUInt32BE(16),height:data.readUInt32BE(20),format:'png'};}
 if(data[0]!==0xff||data[1]!==0xd8)throw new DashboardError('CHAT_MEDIA_FILE_INVALID',415);
 let at=2;while(at+3<data.length){if(data[at++]!==0xff)throw new DashboardError('CHAT_MEDIA_FILE_INVALID',415);while(at<data.length&&data[at]===0xff)at++;if(at+2>=data.length)break;const marker=data[at++];if(marker===0xd9||marker===0xda)break;if(marker===0x01||marker>=0xd0&&marker<=0xd7)continue;const length=data.readUInt16BE(at);if(length<2||at+length>data.length)throw new DashboardError('CHAT_MEDIA_FILE_INVALID',415);if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)){if(length<8)break;return{height:data.readUInt16BE(at+3),width:data.readUInt16BE(at+5),format:'jpeg'};}at+=length;}
 throw new DashboardError('CHAT_MEDIA_FILE_INVALID',415);
}
export async function sanitizeChatMediaImage(data:Buffer,contentType:string){
 if(!Buffer.isBuffer(data)||!data.length||data.length>CHAT_MEDIA_MAX_BYTES)throw new DashboardError('CHAT_MEDIA_FILE_TOO_LARGE',413);
 const header=dimensions(data);if(!header.width||!header.height||header.width>2000||header.height>2000||header.width*header.height>4000000||contentType!==(header.format==='jpeg'?'image/jpeg':'image/png'))throw new DashboardError('CHAT_MEDIA_FILE_INVALID',415);
 try{
  const decoded=await Jimp.read(data);if(decoded.bitmap.width>2000||decoded.bitmap.height>2000||decoded.bitmap.width*decoded.bitmap.height>4000000||decoded.bitmap.data.length!==decoded.bitmap.width*decoded.bitmap.height*4)throw new Error();
  // Rebuild a fresh opaque bitmap. Jimp's JPEG encoder receives pixels only,
  // never EXIF/GPS/XMP, original filenames, comments or ICC data.
  const pixels=Buffer.from(decoded.bitmap.data);for(let at=0;at<pixels.length;at+=4){const alpha=pixels[at+3]/255;for(let channel=0;channel<3;channel++)pixels[at+channel]=Math.round(pixels[at+channel]*alpha+255*(1-alpha));pixels[at+3]=255;}
  // Jimp 1.6.1 fromBitmap(Buffer) uses the backing pool without byteOffset;
  // its direct constructor preserves the exact buffer and cannot expose pool bytes.
  const clean=new Jimp({data:pixels,width:decoded.bitmap.width,height:decoded.bitmap.height});
  async function encode(image:typeof clean){for(const quality of[85,75,60]){const bytes=await image.getBuffer(JimpMime.jpeg,{quality});if(bytes.length<=CHAT_MEDIA_PREPARED_MAX_BYTES)return{data:bytes,width:image.bitmap.width,height:image.bitmap.height};}throw new Error();}
  const thumbnail=clean.clone();if(Math.max(thumbnail.bitmap.width,thumbnail.bitmap.height)>400)thumbnail.resize(thumbnail.bitmap.width>=thumbnail.bitmap.height?{w:400}:{h:400});
  return{sourceFormat:header.format,full:await encode(clean),thumbnail:await encode(thumbnail)};
 }catch(error){if(error instanceof DashboardError)throw error;throw new DashboardError('CHAT_MEDIA_FILE_INVALID',415);}
}
function validManifest(row:any,claims:ChatMediaUploadClaims,now:number,isTest:boolean){return!!row&&row.isTest===isTest&&['reserved','ready','attached'].includes(row.state)&&row.reservationUntil>now&&row.id===claims.mediaId&&['ownerUid','conversationId','uploaderUid','nonce'].every(key=>row[key]===claims[key as keyof ChatMediaUploadClaims]);}
export function createChatMediaIngestRoutes({getRuntime,getAuth,validCapture,clock=Date.now}:{
 getRuntime:()=>Promise<{mode:string;origin:string;config?:unknown;mediaConfig?:ChatMediaConfig|null;mediaStorage?:ChatMediaStorage|null;mediaStore?:Pick<ChatStore,'get'>|null}>;
 getAuth:()=>Promise<any>;validCapture:(request:Request,runtime:any)=>boolean;clock?:()=>number;
}):RequestHandler {
 const raw=express.raw({type:()=>true,limit:CHAT_MEDIA_MAX_BYTES});
 return async(req,res,next)=>{
  if(req.path!==CHAT_MEDIA_INGEST_PATH)return next();res.set({'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'});
  try{
   if(req.method!=='POST')throw new DashboardError('METHOD_NOT_ALLOWED',405);
   const runtime=await getRuntime(),config=runtime.mediaConfig,storage=runtime.mediaStorage,store=runtime.mediaStore;
   if(!validChatRuntimeMode(runtime)||!config||!storage?.putClean||!store)throw new DashboardError('CHAT_MEDIA_NOT_CONFIGURED',503);assertChatMediaConfig(config);
   if(req.get('Origin')!==config.origin||runtime.origin!==config.origin||!validCapture(req,runtime))throw new DashboardError('CSRF_REQUIRED',403);
   const bearer=/^Bearer ([A-Za-z0-9_.-]{20,8192})$/.exec(req.get('Authorization')||'')?.[1];if(!bearer)throw new DashboardError('SESSION_REQUIRED',401);
   let identity:any;try{identity=await(await getAuth()).verifyIdToken(bearer,true);}catch{throw new DashboardError('SESSION_REQUIRED',401);}
   if(!identity||identity.email_verified!==true||typeof identity.uid!=='string'||typeof identity.email!=='string')throw new DashboardError('SESSION_REQUIRED',401);
   const claims=verifyChatMediaToken(req.get('X-Kraken-Upload-Ticket'),'upload',config.secret,clock()) as ChatMediaUploadClaims;
   const keys=['v','purpose','projectId','bucket','aud','origin','mediaId','ownerUid','conversationId','uploaderUid','nonce','objectPrefix','iat','exp','maxBytes'];
   if(Object.keys(claims).sort().join(',')!==keys.sort().join(',')||claims.projectId!==config.projectId||claims.bucket!==config.bucket||claims.aud!==config.origin||claims.origin!==config.origin||claims.uploaderUid!==identity.uid||claims.ownerUid!==claims.conversationId||!/^[A-Za-z0-9_-]{1,128}$/.test(claims.ownerUid)||!/^[a-f0-9]{32}$/.test(claims.mediaId)||!/^[A-Za-z0-9_-]{32}$/.test(claims.nonce)||claims.objectPrefix!==`chat/${claims.ownerUid}/${claims.mediaId}`||claims.maxBytes!==CHAT_MEDIA_PREPARED_MAX_BYTES)throw new DashboardError('CHAT_MEDIA_TOKEN_INVALID',403);
   if(claims.ownerUid!==identity.uid&&!isStaffIdentity({email:identity.email,emailVerified:true,admin:identity.admin}))throw new DashboardError('NOT_FOUND',404);
   await assertPhotoAccountActive(store,identity.uid);await assertPhotoAccountActive(store,claims.ownerUid);
   const manifest=()=>store.get('kraken_chat_media',claims.mediaId) as Promise<ChatMediaManifest|null>;
   if(!validManifest(await manifest(),claims,clock(),config.isTest))throw new DashboardError('CHAT_MEDIA_RESERVATION_EXPIRED',409);
   const type=req.get('Content-Type')?.split(';')[0];if(!['image/jpeg','image/png'].includes(type||''))throw new DashboardError('CHAT_MEDIA_FILE_INVALID',415);
   await new Promise<void>((resolve,reject)=>raw(req,res,error=>error?reject(error):resolve()));
   if(!Buffer.isBuffer(req.body)||req.body.length>CHAT_MEDIA_MAX_BYTES)throw new DashboardError('CHAT_MEDIA_FILE_TOO_LARGE',413);
   const clean=await sanitizeChatMediaImage(req.body,type!);await assertPhotoAccountActive(store,identity.uid);await assertPhotoAccountActive(store,claims.ownerUid);if(!validManifest(await manifest(),claims,clock(),config.isTest))throw new DashboardError('CHAT_MEDIA_RESERVATION_EXPIRED',409);
   const objects:{}&Record<string,ChatMediaObject>={};
   for(const [name,filename]of[['full','full.jpg'],['thumbnail','thumb.jpg']] as const){const image=clean[name],path=claims.objectPrefix+'/'+filename,digest=sha(image.data),written=await storage.putClean(path,image.data,digest,claims.nonce);if(!hex.test(written.generation))throw new DashboardError('CHAT_MEDIA_OBJECT_INVALID',503);objects[name]={path,generation:written.generation,bytes:image.data.length,width:image.width,height:image.height,sha256:digest,mime:'image/jpeg'};}
   const current=await manifest(),matchesFinalized=!!current&&['ready','attached'].includes(current.state)&&(['full','thumbnail']as const).every(name=>current[name]?.generation===objects[name].generation&&current[name]?.sha256===objects[name].sha256);
   if(!validManifest(current,claims,clock(),config.isTest)||current?.state!=='reserved'&&!matchesFinalized){
    // Exact matching finalized generations belong to another successful retry;
    // delete only after the manifest is tombstoned, never a durable sibling.
    if(!current||current.state==='deleted')await Promise.all(Object.values(objects).map(value=>storage.remove(value.path,value.generation)));
    throw new DashboardError('CHAT_MEDIA_RESERVATION_EXPIRED',409);
   }
   const stamp=clock(),receipt:ChatMediaReceiptClaims={v:1,purpose:'receipt',projectId:config.projectId,bucket:config.bucket,mediaId:claims.mediaId,ownerUid:claims.ownerUid,conversationId:claims.conversationId,uploaderUid:claims.uploaderUid,nonce:claims.nonce,iat:stamp,exp:stamp+300000,sourceBytes:req.body.length,sourceFormat:clean.sourceFormat,full:objects.full,thumbnail:objects.thumbnail};
   return res.json({data:{receipt:signChatMediaToken(receipt,'receipt',config.secret)}});
  }catch(error:any){const large=error?.type==='entity.too.large',known=error instanceof DashboardError;return res.status(large?413:known?error.status:503).json({error:{code:large?'CHAT_MEDIA_FILE_TOO_LARGE':known?error.code:'CHAT_MEDIA_INGEST_UNAVAILABLE',message:'Private photo upload could not be completed.',fields:{}}});}
 };
}
