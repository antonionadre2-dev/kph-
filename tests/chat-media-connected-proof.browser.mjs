/**
 * Explicit TEST-only UI proof. Importing performs no IO and never starts Chrome.
 * Run only after the active account UI has been released by the coordinating agent.
 * All picker inputs are generated here; accepting an external image is deliberately unsupported.
 *
 * node --import tsx tests/chat-media-connected-proof.browser.mjs --check \
 *   --test-project kraken-chat-test --origin https://kpfm-chat-test-20261203.vercel.app \
 *   --env-file /Users/Projects/.codex/private/kraken-chat-test-20261203/preview.env \
 *   --credentials-file /Users/Projects/.codex/private/kraken-chat-test-20261203/test-users.json \
 *   --evidence-directory /ABSOLUTE/PATH/TO/OUTPUT
 *
 * To execute, replace --check with --run --ack-test-writes kraken-chat-test and set
 * KRAKEN_CONNECTED_MEDIA_PROOF=true. No mail/WhatsApp worker or provider-setting write occurs.
 */
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {lstat,realpath,readFile,writeFile,mkdir,mkdtemp,rm,chmod} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import dotenv from 'dotenv';
import {Jimp,JimpMime} from 'jimp';
import {startChrome} from './helpers/chrome-cdp.mjs';
import {acknowledgeNecessaryCookieNotice} from './chat-connected-cloud.browser.mjs';
import {validateConnectedTestDeployment} from '../scripts/chat-connected-test-preflight.mjs';
import {validateChatBootstrapLogins} from '../scripts/chat-test-bootstrap.ts';

export const CONNECTED_MEDIA_UI_SCOPE=Object.freeze({project:'kraken-chat-test',origin:'https://kpfm-chat-test-20261203.vercel.app',privateDirectory:'/Users/Projects/.codex/private/kraken-chat-test-20261203'});
const base='/api/kraken-dashboard/chat',scope=CONNECTED_MEDIA_UI_SCOPE;
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const fail=code=>{throw Object.assign(new Error(code),{code});};
const requireProof=(value,code)=>{if(!value)fail(code);};
const photoId=value=>typeof value==='string'&&/^[a-f0-9]{32}$/.test(value);
const safeCode=error=>/^MEDIA_UI_[A-Z_]+$/.test(error?.code||'')?error.code:'MEDIA_UI_FAILED';

export function parseConnectedMediaUiArguments(argv,env=process.env){
 const options={},parameters=new Set(['--test-project','--origin','--env-file','--credentials-file','--evidence-directory','--ack-test-writes']);
 for(let at=0;at<argv.length;at++){
  const flag=argv[at],key=flag.slice(2);requireProof(!Object.hasOwn(options,key),'MEDIA_UI_ARGUMENTS_REQUIRED');
  if(['--check','--run'].includes(flag))options[key]=true;
  else if(parameters.has(flag)&&argv[at+1]&&!argv[at+1].startsWith('--'))options[key]=argv[++at];
  else fail('MEDIA_UI_ARGUMENTS_REQUIRED');
 }
 requireProof(Number(!!options.check)+Number(!!options.run)===1&&options['test-project']===scope.project&&options.origin===scope.origin,'MEDIA_UI_SCOPE_REQUIRED');
 requireProof(options['env-file']===path.join(scope.privateDirectory,'preview.env')&&options['credentials-file']===path.join(scope.privateDirectory,'test-users.json')&&path.isAbsolute(options['evidence-directory']||''),'MEDIA_UI_PRIVATE_INPUTS_REQUIRED');
 if(options.run)requireProof(env.KRAKEN_CONNECTED_MEDIA_PROOF==='true'&&options['ack-test-writes']===scope.project,'MEDIA_UI_EXPLICIT_OPT_IN_REQUIRED');
 return options;
}
async function privateText(filename){
 const directory=path.dirname(filename),parent=await lstat(directory),file=await lstat(filename);
 requireProof(directory===scope.privateDirectory&&parent.isDirectory()&&!parent.isSymbolicLink()&&!(parent.mode&0o077)&&await realpath(directory)===directory,'MEDIA_UI_PRIVATE_DIRECTORY_REQUIRED');
 requireProof(file.isFile()&&!file.isSymbolicLink()&&(file.mode&0o777)===0o600&&await realpath(filename)===filename,'MEDIA_UI_PRIVATE_FILE_REQUIRED');
 return readFile(filename,'utf8');
}
async function configuration(options){
 for(const key of ['FIRESTORE_EMULATOR_HOST','FIREBASE_AUTH_EMULATOR_HOST','GOOGLE_APPLICATION_CREDENTIALS','BOOKING_USE_APPLICATION_DEFAULT'])requireProof(!process.env[key],'MEDIA_UI_INHERITED_CONFIG_FORBIDDEN');
 const env=dotenv.parse(await privateText(options['env-file'])),deployment=validateConnectedTestDeployment(env),logins=validateChatBootstrapLogins(JSON.parse(await privateText(options['credentials-file'])));
 requireProof(deployment.server.projectId===scope.project&&deployment.server.origin===scope.origin&&logins.projectId===scope.project,'MEDIA_UI_SCOPE_REQUIRED');
 requireProof(logins.accounts.owner?.uid&&logins.accounts.customer?.uid&&logins.accounts.owner.uid!==logins.accounts.customer.uid,'MEDIA_UI_UID_ALLOWLIST_REQUIRED');
 // This explicitly supplied, private TEST login file is the UID allowlist. Both real
 // password responses and token claims must match it before selecting any image.
 return {accounts:logins.accounts};
}
export function jpegMetadataFlags(data){
 requireProof(Buffer.isBuffer(data)&&data.length>4&&data[0]===255&&data[1]===216,'MEDIA_UI_JPEG_REQUIRED');
 const flags={exif:false,xmp:false};let at=2;
 while(at+3<data.length){requireProof(data[at++]===255,'MEDIA_UI_JPEG_REQUIRED');while(data[at]===255)at++;const marker=data[at++];if(marker===0xda||marker===0xd9)break;if(marker===1||marker>=0xd0&&marker<=0xd7)continue;const length=data.readUInt16BE(at);requireProof(length>=2&&at+length<=data.length,'MEDIA_UI_JPEG_REQUIRED');const payload=data.subarray(at+2,at+length);if(marker===0xe1){flags.exif||=payload.subarray(0,6).equals(Buffer.from('Exif\0\0'));flags.xmp||=payload.includes(Buffer.from('http://ns.adobe.com/xap/1.0/'));}at+=length;}
 return {...flags,gpsPossible:flags.exif};
}
function syntheticMetadata(jpeg){
 const tiff=Buffer.alloc(142);tiff.write('II');tiff.writeUInt16LE(42,2);tiff.writeUInt32LE(8,4);tiff.writeUInt16LE(2,8);
 const entry=(at,tag,type,count,value)=>{tiff.writeUInt16LE(tag,at);tiff.writeUInt16LE(type,at+2);tiff.writeUInt32LE(count,at+4);tiff.writeUInt32LE(value,at+8);};
 entry(10,0x0112,3,1,1);entry(22,0x8825,4,1,38);tiff.writeUInt16LE(4,38);entry(40,1,2,2,0x4e);entry(52,2,5,3,94);entry(64,3,2,2,0x45);entry(76,4,5,3,118);
 for(const [offset,values] of [[94,[47,42,0]],[118,[8,38,0]]])values.forEach((value,index)=>{tiff.writeUInt32LE(value,offset+index*8);tiff.writeUInt32LE(1,offset+index*8+4);});
 const segment=payload=>{const head=Buffer.alloc(4);head[0]=255;head[1]=225;head.writeUInt16BE(payload.length+2,2);return Buffer.concat([head,payload]);};
 return Buffer.concat([jpeg.subarray(0,2),segment(Buffer.concat([Buffer.from('Exif\0\0'),tiff])),segment(Buffer.from('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta xmlns:x="adobe:ns:meta/">SYNTHETIC GPS TEST ONLY</x:xmpmeta>')),jpeg.subarray(2)]);
}
async function checkerboard(width,height,variant){
 const data=Buffer.alloc(width*height*4);for(let y=0;y<height;y++)for(let x=0;x<width;x++){const at=(y*width+x)*4,on=(Math.floor(x/48)+Math.floor(y/48)+variant)%2;data[at]=on?161:3;data[at+1]=on?244:34;data[at+2]=variant?on?122:84:on?205:62;data[at+3]=255;}
 return new Jimp({data,width,height}).getBuffer(JimpMime.jpeg,{quality:88});
}
/** Generates the HEIC locally; no download and no caller-selected image can enter this proof. */
export async function createSyntheticMediaPickerFixtures(){
 const directory=await mkdtemp(path.join(os.tmpdir(),'kraken-connected-media-proof-'));await chmod(directory,0o700);
 try{
  const files=[];for(const [index,width,height] of [[0,2600,1800],[1,800,600]]){const data=syntheticMetadata(await checkerboard(width,height,index)),file=path.join(directory,'synthetic-'+(index+1)+'.jpg');await writeFile(file,data,{mode:0o600});files.push({file,format:'jpeg',bytes:data.length,sha256:hash(data)});}
  const seed=path.join(directory,'synthetic-heic-seed.jpg'),target=path.join(directory,'synthetic-3.heic');await writeFile(seed,await checkerboard(640,480,2),{mode:0o600});
  const encoded=spawnSync('/usr/bin/sips',['-s','format','heic',seed,'--out',target],{encoding:'utf8',timeout:30000,maxBuffer:65536});
  requireProof(!encoded.error&&encoded.status===0,'MEDIA_UI_SYNTHETIC_HEIC_ENCODER_REQUIRED');await chmod(target,0o600);await rm(seed);
  const heic=await readFile(target);requireProof(heic.length>32&&heic.subarray(4,8).toString()==='ftyp'&&/heic|heix|hevc|hevx|mif1|msf1/.test(heic.subarray(8,80).toString('ascii'))&&!/avif|avis/.test(heic.subarray(8,80).toString('ascii')),'MEDIA_UI_REAL_HEIC_REQUIRED');
  files.push({file:target,format:'heic',bytes:heic.length,sha256:hash(heic)});requireProof(files.every(row=>row.bytes>0&&row.bytes<=10*1024*1024),'MEDIA_UI_FIXTURE_BOUNDS_REQUIRED');return{directory,files};
 }catch(error){await rm(directory,{recursive:true,force:true});throw error;}
}
async function click(browser,selector){
 await browser.send('Page.bringToFront');const point=await browser.evaluate(`(()=>{const button=document.querySelector(${JSON.stringify(selector)});if(!button||button.disabled)return null;button.scrollIntoView({behavior:'instant',block:'center',inline:'center'});const r=button.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,top=document.elementFromPoint(x,y);return{x,y,hit:top===button||button.contains(top),visible:r.width>0&&r.height>0&&x>=0&&x<innerWidth&&y>=0&&y<innerHeight};})()`);
 requireProof(point?.hit&&point.visible,'MEDIA_UI_CONTROL_UNAVAILABLE');for(const type of ['mouseMoved','mousePressed','mouseReleased'])await browser.send('Input.dispatchMouseEvent',{type,x:point.x,y:point.y,...(type==='mouseMoved'?{}:{button:'left',buttons:type==='mousePressed'?1:0,clickCount:1})});
}
async function visibleCustomerChatOpener(browser){
 const selectors=['.customer-bottom-nav [data-kraken-tour="nav-chat"]','.kr-chat-launcher','.customer-desktop-nav [data-kraken-tour="nav-chat"]'];
 const selector=await browser.evaluate(`(${JSON.stringify(selectors)}).find(selector=>{const node=document.querySelector(selector);if(!node||node.disabled)return false;const rect=node.getBoundingClientRect(),style=getComputedStyle(node);return rect.width>0&&rect.height>0&&style.display!=='none'&&style.visibility!=='hidden'&&!node.closest('[hidden],[inert]');})`);
 requireProof(selector,'MEDIA_UI_CONTROL_UNAVAILABLE');return selector;
}
async function until(check,timeout=30000){const deadline=Date.now()+timeout;do{if(await check())return;await pause(50);}while(Date.now()<deadline);fail('MEDIA_UI_OBSERVATION_TIMEOUT');}
function expectIdentity(identity,account){
 requireProof(identity?.uid===account.uid&&identity.email?.toLowerCase()===account.email&&typeof identity.token==='string','MEDIA_UI_UID_ALLOWLIST_REQUIRED');
 let claims;try{claims=JSON.parse(Buffer.from(identity.token.split('.')[1],'base64url').toString());}catch{fail('MEDIA_UI_TOKEN_SCOPE_REQUIRED');}
 requireProof(claims.aud===scope.project&&claims.iss==='https://securetoken.google.com/'+scope.project&&claims.sub===account.uid&&claims.user_id===account.uid&&claims.email===account.email&&claims.email_verified===true,'MEDIA_UI_TOKEN_SCOPE_REQUIRED');
}
async function login(browser,role,account,{landing='chat',locale=role==='owner'?'es':'de'}={}){
 requireProof(['owner','customer'].includes(role)&&['chat','home'].includes(landing)&&['de','en','es','pt','it','fr'].includes(locale),'MEDIA_UI_LOGIN_SCOPE_REQUIRED');
 let identity;const requests=new Set(),pending=new Set();await browser.send('Network.enable',{maxPostDataSize:4*1024*1024});
 browser.on('Network.responseReceived',event=>{if(event.response?.url?.startsWith('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?'))requests.add(event.requestId);});
 browser.on('Network.loadingFinished',event=>{if(!requests.delete(event.requestId))return;const task=browser.send('Network.getResponseBody',{requestId:event.requestId}).then(value=>{const row=JSON.parse(value.base64Encoded?Buffer.from(value.body,'base64').toString():value.body);identity={uid:row.localId,email:row.email,token:row.idToken};}).catch(()=>{}).finally(()=>pending.delete(task));pending.add(task);});
 const entry=landing==='chat'?(role==='owner'?'/es/admin?tab=messages':'/de/dashboard?chat=1'):(locale==='de'?'':'/'+locale)+(role==='owner'?'/admin?tab=today':'/dashboard?tab=home');
 await browser.send('Page.navigate',{url:scope.origin+entry});await browser.waitFor('Boolean(document.querySelector("form.ka-form input[name=email]")&&!document.querySelector("form.ka-form button[type=submit]")?.disabled)',30000);await acknowledgeNecessaryCookieNotice(browser);
 for(const [name,value] of [['email',account.email],['password',account.password]]){await click(browser,'form.ka-form input[name='+name+']');await browser.send('Input.insertText',{text:value});}
 const ready=landing==='chat'?(role==='owner'?'.kr-chat-inbox':'.kr-chat-launcher'):(role==='owner'?'.admin-shell':'.customer-area-shell');
 await click(browser,'form.ka-form button[type=submit]');await browser.waitFor('Boolean(document.querySelector('+JSON.stringify(ready)+'))',45000);await Promise.allSettled([...pending]);expectIdentity(identity,account);return identity;
}

// Shared only by opt-in connected TEST proofs. These helpers retain the private
// file, fixed origin and actual Firebase response/UID checks above.
export {configuration as loadConnectedTestUiAccounts,privateText as readConnectedTestPrivateText,login as loginConnectedTestAccount};
function requestBytes(request){
 const entries=request.postDataEntries;requireProof(Array.isArray(entries)&&entries.length>0&&entries.every(row=>typeof row.bytes==='string'),'MEDIA_UI_BINARY_REQUEST_AUDIT_UNAVAILABLE');return Buffer.concat(entries.map(row=>Buffer.from(row.bytes,'base64')));
}
function observe(browser,role,state){
 const pending=new Set(),requests=new Map();const work=fn=>{const task=Promise.resolve().then(fn).catch(error=>{state.failure||=safeCode(error);}).finally(()=>pending.delete(task));pending.add(task);};
 browser.on('Network.requestWillBeSent',event=>{try{
  const url=new URL(event.request.url);if(url.origin!==scope.origin)return;const pathname=url.pathname,method=event.request.method;
  let kind;if(method==='POST'&&pathname===base+'/media/reservations')kind='reserve';else if(method==='POST'&&pathname===base+'/media/upload')kind='upload';else if(method==='POST'&&new RegExp('^'+base+'/media/[a-f0-9]{32}/finalize$').test(pathname))kind='finalize';else if(method==='POST'&&pathname===base+'/messages')kind='message';else if(method==='POST'&&pathname===base+'/read')kind='read';else if(method==='DELETE'&&new RegExp('^'+base+'/media/[a-f0-9]{32}$').test(pathname))kind='delete';if(!kind)return;
  const body=['reserve','message','read'].includes(kind)?JSON.parse(event.request.postData||'null'):null;
  if(['reserve','message','read'].includes(kind))requireProof(body?.conversationId===state.customerUid,'MEDIA_UI_CONVERSATION_SCOPE_REQUIRED');
  if(kind==='reserve'){requireProof(role==='customer'&&body.files?.length===1,'MEDIA_UI_RESERVATION_SCOPE_REQUIRED');const file=body.files[0],expected=state.fixtures[state.reserveRequests++],validTypes=expected?.format==='heic'?['image/heic','image/heif']:['image/jpeg'];requireProof(expected&&file.bytes===expected.bytes&&validTypes.includes(file.type),'MEDIA_UI_ORIGINAL_RESERVATION_REQUIRED');}
  if(kind==='message')requireProof(role==='customer'&&body.text===''&&body.photoIds?.length===3&&body.photoIds.every(id=>state.ids.has(id)),'MEDIA_UI_PHOTO_ONLY_MESSAGE_REQUIRED');
  if(kind==='read')requireProof(Number.isSafeInteger(body.sequence)&&body.sequence>=0,'MEDIA_UI_READ_SEQUENCE_REQUIRED');
  requests.set(event.requestId,{kind,role,id:pathname.split('/')[5],...(kind==='read'?{readSequence:body.sequence}:{})});
 }catch(error){state.failure||=safeCode(error);}});
 browser.on('Network.responseReceived',event=>{const record=requests.get(event.requestId);if(record)record.status=event.response.status;try{const url=new URL(event.response.url),match=url.pathname.match(/\/media\/([a-f0-9]{32})\/content$/);if(url.origin===scope.origin&&match&&state.ids.has(match[1])&&event.response.status===200)state.contentResponses[role]++;}catch{}});
 browser.on('Network.loadingFinished',event=>{const record=requests.get(event.requestId);if(!record)return;requests.delete(event.requestId);work(async()=>{
  requireProof(record.status>=200&&record.status<300,'MEDIA_UI_REQUEST_FAILED');if(record.kind==='delete'){requireProof(state.ids.has(record.id),'MEDIA_UI_DELETE_SCOPE_REQUIRED');state.deleted.add(record.id);return;}
  const response=await browser.send('Network.getResponseBody',{requestId:event.requestId}),body=JSON.parse(response.base64Encoded?Buffer.from(response.body,'base64').toString():response.body),data=body.data;
  if(record.kind==='read'){
   const cursor=data?.[role==='owner'?'adminReadSequence':'customerReadSequence'];requireProof(record.status===200&&data?.id===state.customerUid&&data.ownerUid===state.customerUid&&data.isTest===true&&Number.isSafeInteger(cursor)&&cursor>=record.readSequence,'MEDIA_UI_CONFIRMED_READ_REQUIRED');
   // Require both the ordinary UI request's sequence and the committed response
   // cursor to cover the generated message; an older successful read is insufficient.
   state.readConfirmed[role]=Math.max(state.readConfirmed[role],Math.min(record.readSequence,cursor));state.readResponses[role]++;state.readRoles.add(role);
  }
  else if(record.kind==='reserve'){requireProof(data?.length===1&&photoId(data[0]?.id)&&data[0].url===scope.origin+base+'/media/upload','MEDIA_UI_RESERVATION_REQUIRED');state.ids.add(data[0].id);state.reservations.push(data[0].id);}
  else if(record.kind==='upload'){requireProof(typeof data?.receipt==='string','MEDIA_UI_UPLOAD_RECEIPT_REQUIRED');state.uploadResponses++;}
  else if(record.kind==='finalize'){requireProof(data?.id===record.id&&state.ids.has(data.id)&&data.width>0&&data.height>0&&Math.max(data.width,data.height)<=2000,'MEDIA_UI_FINALIZE_REQUIRED');state.finalized.add(data.id);}
  else if(record.kind==='message'){requireProof(data?.isTest===true&&data.author==='customer'&&data.text===''&&data.conversationId===state.customerUid&&Number.isSafeInteger(data.sequence)&&data.sequence>0&&data.photos?.length===3&&data.photos.every(row=>state.ids.has(row.id)),'MEDIA_UI_PERSISTED_MESSAGE_REQUIRED');state.messageId=data.id;state.messageSequence=data.sequence;}
 });});
 // Interception observes the real Blob passed to XHR; it never replaces the body.
 browser.on('Fetch.requestPaused',event=>{work(async()=>{let allowed=false;try{
  const url=new URL(event.request.url),upload=url.origin===scope.origin&&url.pathname===base+'/media/upload';
  if(!upload){
   const firebase=url.protocol==='https:'&&['firestore.googleapis.com','securetoken.googleapis.com','identitytoolkit.googleapis.com','firebaseinstallations.googleapis.com'].includes(url.hostname);
   const local=url.origin===scope.origin||url.protocol==='data:';
   if(!local&&!firebase){state.blockedExternalRequests++;fail('MEDIA_UI_UNEXPECTED_EXTERNAL_REQUEST');}
   allowed=true;return;
  }
  requireProof(event.request.method==='POST','MEDIA_UI_UPLOAD_ORIGIN_REQUIRED');
  const type=Object.entries(event.request.headers||{}).find(([key])=>key.toLowerCase()==='content-type')?.[1];requireProof(type==='image/jpeg','MEDIA_UI_UPLOAD_MIME_REQUIRED');
  const data=requestBytes(event.request);requireProof(data.length>0&&data.length<=3.5*1024*1024&&!state.fixtures.some(row=>row.sha256===hash(data)),'MEDIA_UI_PREPARED_UPLOAD_REQUIRED');
  const flags=jpegMetadataFlags(data);requireProof(!flags.exif&&!flags.xmp&&!flags.gpsPossible,'MEDIA_UI_ORIGINAL_METADATA_ON_WIRE');const image=await Jimp.read(data);requireProof(image.bitmap.width>0&&image.bitmap.height>0&&Math.max(image.bitmap.width,image.bitmap.height)<=2000,'MEDIA_UI_UPLOAD_DIMENSIONS_REQUIRED');
  state.uploads.push({bytes:data.length,width:image.bitmap.width,height:image.bitmap.height,type:'image/jpeg',exif:false,gps:false,xmp:false,equalsAnyOriginal:false,sameOrigin:true});allowed=true;
 }finally{await browser.send(allowed?'Fetch.continueRequest':'Fetch.failRequest',{requestId:event.requestId,...(allowed?{}:{errorReason:'BlockedByClient'})});}});});
 return{async drain(){while(pending.size)await Promise.allSettled([...pending]);if(state.failure)fail(state.failure);}};
}
async function picker(browser,files){
 let chooser;browser.on('Page.fileChooserOpened',event=>{chooser=event;});await browser.send('Page.setInterceptFileChooserDialog',{enabled:true});
 // The customer's camera and gallery are direct controls. Opening the camera
 // is a single-file capture, whereas this generated three-file test uses gallery.
 requireProof(await browser.evaluate('document.querySelector("#kr-chat-input")?.value===""&&!document.querySelector(".kr-chat-send")'),'MEDIA_UI_GENUINE_PICKER_REQUIRED');
 await click(browser,'.kr-chat-compose-row>button:last-child');await until(()=>Boolean(chooser));requireProof(chooser.mode==='selectMultiple'&&Number.isInteger(chooser.backendNodeId),'MEDIA_UI_GENUINE_PICKER_REQUIRED');
 await browser.send('DOM.setFileInputFiles',{backendNodeId:chooser.backendNodeId,files:files.map(row=>row.file)});await browser.send('Page.setInterceptFileChooserDialog',{enabled:false});
}
const article=id=>'article.kr-chat-message[data-message-id='+JSON.stringify(id)+']';
async function gallery(browser,state,{screenshot}={}){
 const selector=article(state.messageId);await browser.waitFor(`(()=>{const row=document.querySelector(${JSON.stringify(selector)});return row&&row.querySelectorAll('.kr-chat-photo-tile').length===3&&[...row.querySelectorAll('.kr-chat-photo-tile img')].every(image=>image.complete&&image.naturalWidth>0);})()`,45000);
 requireProof(await browser.evaluate(`!document.querySelector(${JSON.stringify(selector)})?.querySelector('.kr-chat-bubble>p')`),'MEDIA_UI_VISIBLE_PHOTO_ONLY_REQUIRED');await click(browser,selector+' .kr-chat-photo-tile');await browser.waitFor('Boolean(document.querySelector("dialog.kr-chat-photo-gallery[open] .kr-chat-photo-stage img")?.complete&&document.querySelector("dialog.kr-chat-photo-gallery[open] .kr-chat-photo-stage img")?.naturalWidth>0)');
 for(let index=0;index<3;index++){
  const matches=await browser.evaluate(`(()=>{const dialog=document.querySelector('dialog.kr-chat-photo-gallery[open]'),image=dialog?.querySelector('.kr-chat-photo-stage img'),url=image?new URL(image.currentSrc):null;return Boolean(image?.complete&&image.naturalWidth>0&&url?.origin===${JSON.stringify(scope.origin)}&&${JSON.stringify([...state.ids])}.some(id=>url.pathname===${JSON.stringify(base+'/media/')}+id+'/content')&&dialog?.querySelector('header>span')?.textContent.trim()===${JSON.stringify((index+1)+' / 3')});})()`);requireProof(matches,'MEDIA_UI_GALLERY_IMAGE_REQUIRED');
  if(index===0&&screenshot){const rect=await browser.evaluate("(()=>{const r=document.querySelector('dialog.kr-chat-photo-gallery[open] .kr-chat-photo-stage').getBoundingClientRect();return{x:Math.max(0,r.left),y:Math.max(0,r.top),width:Math.min(r.width,innerWidth-r.left),height:Math.min(r.height,innerHeight-r.top),scale:1};})()");requireProof(rect.width>0&&rect.height>0,'MEDIA_UI_SYNTHETIC_CAPTURE_REQUIRED');const capture=await browser.send('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false,clip:rect});await writeFile(screenshot,Buffer.from(capture.data,'base64'),{mode:0o600});}
  if(index<2){await click(browser,'dialog.kr-chat-photo-gallery[open] .gallery-next');await browser.waitFor(`document.querySelector('dialog.kr-chat-photo-gallery[open] header>span')?.textContent.trim()===${JSON.stringify((index+2)+' / 3')}`);await browser.waitFor('Boolean(document.querySelector("dialog.kr-chat-photo-gallery[open] .kr-chat-photo-stage img")?.complete&&document.querySelector("dialog.kr-chat-photo-gallery[open] .kr-chat-photo-stage img")?.naturalWidth>0)');}
 }
 await click(browser,'dialog.kr-chat-photo-gallery[open] header>button');await browser.waitFor('!document.querySelector("dialog.kr-chat-photo-gallery[open]")');
}
async function deleteGeneratedPhotosInUi(browser,state){
 const selector=article(state.messageId);for(let left=3;left>0;left--){await click(browser,selector+' .kr-chat-photo-tile');await browser.waitFor('Boolean(document.querySelector("dialog.kr-chat-photo-gallery[open] .kr-chat-delete-photo"))');await click(browser,'dialog.kr-chat-photo-gallery[open] .kr-chat-delete-photo');await browser.waitFor('Boolean(document.querySelector("dialog.kr-chat-delete-confirm[open] button[type=submit]"))');await click(browser,'dialog.kr-chat-delete-confirm[open] button[type=submit]');await browser.waitFor(`!document.querySelector('dialog.kr-chat-photo-gallery[open]')&&document.querySelector(${JSON.stringify(selector)})?.querySelectorAll('.kr-chat-photo-tile').length===${left-1}`,30000);}
}
async function observeUiReadCoverage(browser,role,state,audit){
 await browser.send('Page.bringToFront');await click(browser,'#kr-chat-input');
 // Normal focus and scrolling invoke ChatThread's visible-message read handler.
 // No client method, token, cursor, or in-page function is replaced or invoked.
 await browser.evaluate("(()=>{document.querySelector('.kr-chat-end')?.scrollIntoView({behavior:'instant',block:'end',inline:'nearest'});return true;})()");
 await until(async()=>{await audit.drain();return state.readConfirmed[role]>=state.messageSequence;},30000);
}
async function cleanupByApi(browser,identity,state){
 const remaining=[...state.ids].filter(id=>!state.deleted.has(id));for(const id of remaining){requireProof(photoId(id)&&state.ids.has(id),'MEDIA_UI_DELETE_SCOPE_REQUIRED');const status=await browser.evaluate(`(async()=>{await fetch('/api/booking/config',{credentials:'same-origin',cache:'no-store',redirect:'error'});const response=await fetch(${JSON.stringify(base+'/media/'+id)},{method:'DELETE',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Authorization:${JSON.stringify('Bearer '+identity.token)},'Content-Type':'application/json','Idempotency-Key':${JSON.stringify('media-ui-cleanup-'+crypto.randomUUID())}},body:'{}'});return response.status;})()`);requireProof(status>=200&&status<300,'MEDIA_UI_CLEANUP_FAILED');state.deleted.add(id);}
 return remaining.length;
}
export async function runConnectedMediaUiProof(options){
 const {accounts}=await configuration(options);if(options.check)return{testOnly:true,configurationValid:true,browserStarted:false,networkRequests:0,privateValuesPrinted:false,syntheticHeicMethod:'local-sips-encode'};
 const report={format:'kraken-connected-media-ui-proof-v1',testOnly:true,syntheticInputsOnly:true,physicalDevice:false,startedAt:new Date().toISOString(),completed:false,checks:{},cleanup:{},privateValuesPrinted:false};
 let stage='test-capability',customer,owner,customerIdentity,fixtures,customerAudit,ownerAudit;
 const state={customerUid:accounts.customer.uid,fixtures:[],ids:new Set(),reservations:[],reserveRequests:0,finalized:new Set(),deleted:new Set(),uploads:[],uploadResponses:0,readRoles:new Set(),readConfirmed:{customer:0,owner:0},readResponses:{customer:0,owner:0},contentResponses:{customer:0,owner:0},blockedExternalRequests:0,failure:null};
 try{
  const capability=await fetch(scope.origin+base+'/config',{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)}),body=await capability.json();requireProof(capability.ok&&body.data?.enabled===true&&body.data.environment==='connected-test'&&body.data.projectId===scope.project&&body.data.databaseId==='(default)'&&body.data.origin===scope.origin,'MEDIA_UI_DEPLOYMENT_REQUIRED');
  stage='synthetic-fixtures';fixtures=await createSyntheticMediaPickerFixtures();state.fixtures=fixtures.files;report.inputs=fixtures.files.map(({format,bytes})=>({format,bytes}));report.checks.syntheticExifGpsXmpChallenge=true;report.checks.realHeicGeneratedLocally=true;
  stage='owner-login';owner=await startChrome({lowMemory:true});await owner.send('Emulation.setFocusEmulationEnabled',{enabled:true});await owner.viewport(1280,900);await login(owner,'owner',accounts.owner);ownerAudit=observe(owner,'owner',state);
  stage='customer-login';customer=await startChrome({lowMemory:true});await customer.send('Emulation.setFocusEmulationEnabled',{enabled:true});await customer.viewport(390,844);customerIdentity=await login(customer,'customer',accounts.customer);customerAudit=observe(customer,'customer',state);report.checks.realPasswordLoginAndUidProjectAllowlist=true;
  const media=await customer.evaluate(`(async()=>{const response=await fetch(${JSON.stringify(base+'/media/config')},{credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Authorization:${JSON.stringify('Bearer '+customerIdentity.token)}}});const body=await response.json();return{status:response.status,enabled:body.data?.enabled,maxBytes:body.data?.maxBytes,maxFiles:body.data?.maxFiles};})()`);requireProof(media.status===200&&media.enabled===true&&media.maxBytes===10485760&&media.maxFiles===8,'MEDIA_UI_MEDIA_CAPABILITY_REQUIRED');
  stage='open-chats';if(!await customer.evaluate('Boolean(document.querySelector("#kr-chat-input"))'))await click(customer,await visibleCustomerChatOpener(customer));await customer.waitFor('Boolean(document.querySelector("#kr-chat-input")&&!document.querySelector("input[type=file][multiple]")?.disabled)');
  // Existing TEST conversations may coexist. Select only the private UID allowlist's
  // customer row, requiring exactly one matching element and its visible TEST tag.
  const ownerRow='.kr-chat-inbox-row[data-conversation-id='+JSON.stringify(state.customerUid)+']';
  await owner.waitFor(`document.querySelectorAll(${JSON.stringify(ownerRow)}).length===1&&Boolean(document.querySelector(${JSON.stringify(ownerRow)})?.querySelector('.kr-chat-test-tag'))`,30000);await click(owner,ownerRow);await owner.waitFor('Boolean(document.querySelector("#kr-chat-input"))');
  // After real login, constrain every request while originals are in the picker.
  // The only external hosts permitted are the existing Firebase transports.
  await customer.send('Fetch.enable',{patterns:[{urlPattern:'*',requestStage:'Request'}]});
  stage='real-picker-and-upload';await picker(customer,fixtures.files);await until(async()=>{await customerAudit.drain();return state.finalized.size===3;},180000);await customer.waitFor('document.querySelectorAll(".kr-chat-draft-photo.ready").length===3&&!document.querySelector(".kr-chat-draft-photo.failed")');
  requireProof(state.reservations.length===3&&state.uploads.length===3&&state.uploadResponses===3&&state.blockedExternalRequests===0,'MEDIA_UI_COMPLETE_PIPELINE_REQUIRED');report.uploads=state.uploads;report.checks.realPickerReservePrepareSameOriginUploadFinalize=true;report.checks.preparedBytesHaveNoOriginalExifGpsXmp=true;report.checks.originalsNeverSentAsUpload=true;report.checks.noUnexpectedExternalRequests=true;
  stage='photo-only-send';requireProof(await customer.evaluate('document.querySelector("#kr-chat-input")?.value===""&&!document.querySelector(".kr-chat-send")?.disabled'),'MEDIA_UI_PHOTO_ONLY_SEND_REQUIRED');await click(customer,'.kr-chat-send');await until(async()=>{await customerAudit.drain();return Boolean(state.messageId);},45000);report.checks.realPhotoOnlyMessageAcceptedByTestServer=true;
  stage='customer-gallery';await mkdir(options['evidence-directory'],{recursive:true});await gallery(customer,state,{screenshot:path.join(options['evidence-directory'],'synthetic-media-gallery.png')});report.checks.customerGalleryAllThreeRealPhotos=true;report.checks.screenshotContainsSyntheticGalleryStageOnly=true;
  stage='owner-gallery';await gallery(owner,state);report.checks.ownerReceivesPhotoOnlyMessageAndGallery=true;
  await customerAudit.drain();await ownerAudit.drain();report.contentResponses={...state.contentResponses};requireProof(state.contentResponses.customer>=3&&state.contentResponses.owner>=3,'MEDIA_UI_REAL_CONTENT_REQUIRED');
  stage='new-message-read-coverage';await observeUiReadCoverage(customer,'customer',state,customerAudit);await observeUiReadCoverage(owner,'owner',state,ownerAudit);requireProof(state.readConfirmed.customer>=state.messageSequence&&state.readConfirmed.owner>=state.messageSequence,'MEDIA_UI_NEW_MESSAGE_READ_COVERAGE_REQUIRED');report.checks.bothConfirmedUiReadCursorsCoverNewMessage=true;
  stage='delete-via-confirmation';await deleteGeneratedPhotosInUi(customer,state);await customerAudit.drain();requireProof(state.deleted.size===3,'MEDIA_UI_UI_DELETE_NOT_OBSERVED');report.checks.confirmedUiDeletionRemovesOwnThreePhotos=true;report.cleanup.uiDeletedPhotos=3;report.completed=true;
 }catch(error){report.failure={stage,code:safeCode(error)};}
 finally{
  // Only this run's allowlisted reservations may be deleted. This fallback is
  // reported separately and cannot count as a successful UI-delete proof.
  if(customer&&customerIdentity&&state.ids.size>state.deleted.size)try{report.cleanup.apiFallbackDeletedPhotos=await cleanupByApi(customer,customerIdentity,state);}catch{report.cleanup.apiFallbackFailed=true;}
  report.cleanup.reservedPhotos=state.ids.size;report.cleanup.deletedPhotos=state.deleted.size;report.cleanup.observedReadRoles=[...state.readRoles].sort();report.cleanup.confirmedReadResponses={...state.readResponses};report.cleanup.readCursorsCoverGeneratedMessage={customer:Boolean(state.messageSequence&&state.readConfirmed.customer>=state.messageSequence),owner:Boolean(state.messageSequence&&state.readConfirmed.owner>=state.messageSequence)};report.cleanup.notificationWorkersInvoked=false;report.cleanup.preferencesChanged=false;report.blockedExternalRequests=state.blockedExternalRequests;
  await Promise.allSettled([customer,owner].filter(Boolean).map(browser=>browser.close()));report.cleanup.browsersClosed=true;if(fixtures){await rm(fixtures.directory,{recursive:true,force:true});report.cleanup.syntheticFixtureDirectoryRemoved=true;}
  report.finishedAt=new Date().toISOString();await mkdir(options['evidence-directory'],{recursive:true});await writeFile(path.join(options['evidence-directory'],'connected-media-ui-results.json'),JSON.stringify(report,null,2)+'\n',{mode:0o600});
 }
 return report;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 // CDP/Chrome cleanup and evidence writes have already completed before this
 // bounded exit. Unrelated library handles must not leave a finished proof alive.
 const finish=code=>{process.exitCode=code;setTimeout(()=>process.exit(code),1500).unref();};
 try{const result=await runConnectedMediaUiProof(parseConnectedMediaUiArguments(process.argv.slice(2)));console.log(JSON.stringify(result));finish(!result.completed&&!result.configurationValid?1:0);}
 catch(error){console.error(JSON.stringify({testOnly:true,completed:false,code:safeCode(error),privateValuesPrinted:false}));finish(1);}
}
