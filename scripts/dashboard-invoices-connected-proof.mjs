/** Opt-in connected TEST invoice proof. Importing performs no IO or network work. */
import crypto from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFile,writeFile,lstat,realpath,mkdir} from 'node:fs/promises';
import dotenv from 'dotenv';
import {validateConnectedTestDeployment} from './chat-connected-test-preflight.mjs';
import {validateChatBootstrapAccount,validateChatBootstrapLogins,validateChatBootstrapUser,checkChatBootstrapLogins} from './chat-test-bootstrap.ts';
import {calculatePrice,defaultSelection} from '../src/booking/pricing.ts';
import {BOOKING_TERMS_VERSION} from '../src/booking/terms.ts';
import {validateAppointment} from '../server/booking.ts';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export const INVOICE_PROOF_SCOPE=Object.freeze({project:'kraken-chat-test',origin:'https://kpfm-chat-test-20261203.vercel.app',privateDirectory:'/Users/Projects/.codex/private/kraken-chat-test-20261203',outputDirectory:path.resolve(root,'../../dashboard-invoices-connected-2026-12-06')});
const base='/api/kraken-dashboard',locales=['de','en','es','pt','it','fr'];
const fail=code=>{throw Object.assign(new Error(code),{code});};
const need=(value,code)=>{if(!value)fail(code);};
const safeCodes=new Set(['INVOICE_PROOF_ARGUMENTS_REQUIRED','INVOICE_PROOF_SCOPE_REQUIRED','INVOICE_PROOF_PRIVATE_FILE_REQUIRED','INVOICE_PROOF_PRIVATE_DIRECTORY_REQUIRED','INVOICE_PROOF_INHERITED_CONFIG_FORBIDDEN','INVOICE_PROOF_CONFIG_REQUIRED','INVOICE_PROOF_IDENTITIES_REQUIRED','INVOICE_PROOF_CAPABILITY_REQUIRED','INVOICE_PROOF_REQUEST_FORBIDDEN','INVOICE_PROOF_HTTP_FAILED','INVOICE_PROOF_CAPTURE_REQUIRED','INVOICE_PROOF_PROFILE_INCOMPLETE','INVOICE_PROOF_OWNERSHIP_REQUIRED','INVOICE_PROOF_CATALOG_MISMATCH','INVOICE_PROOF_BOOKING_REQUIRED','INVOICE_PROOF_INVOICE_REQUIRED','INVOICE_PROOF_PDF_REQUIRED','INVOICE_PROOF_DENIAL_REQUIRED','INVOICE_PROOF_DUPLICATE_INVOICE','INVOICE_PROOF_OUTBOX_REQUIRED','INVOICE_PROOF_OUTPUT_REQUIRED']);
export function safeInvoiceProofFailure(error,stage='configuration'){return{code:safeCodes.has(error?.code)?error.code:'INVOICE_PROOF_FAILED',stage:['configuration','capability','authentication','profile','property','quote','request','confirm','invoice','pdf','negative-controls','inventory','complete'].includes(stage)?stage:'configuration',secretValuesPrinted:false};}
export function assertInvoiceProofScope(options){
 need(options&&Number(!!options.run)+Number(!!options.check)===1,'INVOICE_PROOF_ARGUMENTS_REQUIRED');
 need(options['test-project']===INVOICE_PROOF_SCOPE.project&&options.origin===INVOICE_PROOF_SCOPE.origin&&options['env-file']===INVOICE_PROOF_SCOPE.privateDirectory+'/preview.env'&&options['credentials-file']===INVOICE_PROOF_SCOPE.privateDirectory+'/test-users.json','INVOICE_PROOF_SCOPE_REQUIRED');
 need(!options.run||options['ack-test-writes']===INVOICE_PROOF_SCOPE.project,'INVOICE_PROOF_SCOPE_REQUIRED');
 need(Array.isArray(options.languages)&&options.languages.length>0&&options.languages.length<=6&&new Set(options.languages).size===options.languages.length&&options.languages.every(x=>locales.includes(x)),'INVOICE_PROOF_ARGUMENTS_REQUIRED');
 return options;
}
export function parseInvoiceProofArguments(argv){
 const options={languages:['es','de']},values=new Set(['--test-project','--origin','--env-file','--credentials-file','--ack-test-writes','--languages']),seen=new Set();
 for(let i=0;i<argv.length;i++){const flag=argv[i];need(!seen.has(flag),'INVOICE_PROOF_ARGUMENTS_REQUIRED');seen.add(flag);if(['--run','--check'].includes(flag))options[flag.slice(2)]=true;else if(values.has(flag)&&argv[i+1]&&!argv[i+1].startsWith('--')){const value=argv[++i];options[flag.slice(2)]=flag==='--languages'?value.split(','):value;}else fail('INVOICE_PROOF_ARGUMENTS_REQUIRED');}
 return assertInvoiceProofScope(options);
}
export function assertInvoiceProofCapability(booking,chat){
 need(booking?.available===true&&booking.mode==='test'&&booking.invoicesReady===true&&booking.paymentReady===false&&booking.emailReady===false&&booking.termsVersion===BOOKING_TERMS_VERSION,'INVOICE_PROOF_CAPABILITY_REQUIRED');
 need(chat?.enabled===true&&chat.environment==='connected-test'&&chat.projectId===INVOICE_PROOF_SCOPE.project&&chat.databaseId==='(default)'&&chat.origin===INVOICE_PROOF_SCOPE.origin,'INVOICE_PROOF_CAPABILITY_REQUIRED');
}
/** The only application paths this proof may call. Never maintenance/provider/manual-payment APIs. */
export function assertInvoiceProofRequest(method,target){
 const url=new URL(target,INVOICE_PROOF_SCOPE.origin);need(url.origin===INVOICE_PROOF_SCOPE.origin&&!url.username&&!url.password&&!url.search&&!url.hash,'INVOICE_PROOF_REQUEST_FORBIDDEN');
 const p=url.pathname,id='[-_A-Za-z0-9]{1,128}',invoice='TEST-R-20[0-9]{2}-[0-9]{4,9}';
 const get=method==='GET'&&(p==='/api/booking/config'||p===base+'/chat/config'||p===base+'/dashboard'||p===base+'/invoices'||new RegExp('^'+base+'/invoices/'+invoice+'(?:/(?:pdf|receipt|payment-details))?$').test(p));
 const post=method==='POST'&&([base+'/properties',base+'/quotes',base+'/bookings',base+'/invoices/issue'].includes(p)||new RegExp('^'+base+'/admin/bookings/'+id+'/actions$').test(p)||new RegExp('^'+base+'/bookings/'+id+'/checkout$').test(p));
 need(get||post,'INVOICE_PROOF_REQUEST_FORBIDDEN');return url;
}
async function privateText(filename){
 const parent=path.dirname(filename),dir=await lstat(parent),file=await lstat(filename);
 need(parent===INVOICE_PROOF_SCOPE.privateDirectory&&dir.isDirectory()&&!dir.isSymbolicLink()&&!(dir.mode&0o077)&&await realpath(parent)===parent,'INVOICE_PROOF_PRIVATE_DIRECTORY_REQUIRED');
 need(file.isFile()&&!file.isSymbolicLink()&&(file.mode&0o777)===0o600&&await realpath(filename)===filename,'INVOICE_PROOF_PRIVATE_FILE_REQUIRED');return readFile(filename,'utf8');
}
async function configuration(options){
 for(const key of['FIRESTORE_EMULATOR_HOST','FIREBASE_AUTH_EMULATOR_HOST','GOOGLE_APPLICATION_CREDENTIALS','BOOKING_USE_APPLICATION_DEFAULT','PAYREXX_API_SECRET','PAYREXX_INSTANCE','RESEND_API_KEY','RESEND_SCHEDULING_API_KEY'])need(!process.env[key],'INVOICE_PROOF_INHERITED_CONFIG_FORBIDDEN');
 try{
  const env=dotenv.parse(await privateText(options['env-file'])),deployment=validateConnectedTestDeployment(env),account=validateChatBootstrapAccount(JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON)),logins=validateChatBootstrapLogins(JSON.parse(await privateText(options['credentials-file'])));
  need(logins.accounts.owner?.uid&&logins.accounts.customer?.uid&&logins.accounts.owner.uid!==logins.accounts.customer.uid,'INVOICE_PROOF_IDENTITIES_REQUIRED');
  need(!env.BOOKING_BANK_DETAILS_JSON&&!env.PAYREXX_WEBHOOK_SECRET,'INVOICE_PROOF_CONFIG_REQUIRED');
  return{env,deployment,account,logins,web:deployment.browser.firebase};
 }catch(error){if(safeCodes.has(error?.code))throw error;fail('INVOICE_PROOF_CONFIG_REQUIRED');}
}
export function assertInvoiceProofInvoice(row,bookingId,uid,locale,totalCents){need(row?.test===true&&/^TEST-R-20\d{2}-\d{4,9}$/.test(row.id)&&row.number===row.id&&row.bookingId===bookingId&&row.customerId===uid&&row.locale===locale&&Number.isSafeInteger(totalCents)&&totalCents>0&&row.totalCents===totalCents&&row.refundedCents===0&&['open','overdue'].includes(row.status)&&typeof row.canCheckout==='boolean'&&!row.paymentProof&&!row.payment,'INVOICE_PROOF_INVOICE_REQUIRED');}
export function assertInvoiceProofRecord(row,bookingId,uid,locale,runId,records){
 const created=Array.isArray(records)?records.find(item=>item.bookingId===bookingId&&item.locale===locale):null;
 const notes='SYNTHETIC TEST invoice verification '+runId+'; not a real appointment.';
 need(/^[a-f0-9-]{36}$/.test(runId||'')&&created?.propertyId&&created.scopeNotes===notes&&row?.bookingId===bookingId&&row.mode==='test'&&row.ownerUid===uid&&row.dashboard?.isTest===true&&row.dashboard.propertySnapshot?.id===created.propertyId&&row.dashboard.scopeSnapshot?.notes===notes&&row.languageSnapshot?.language===locale&&row.payment?.amountPaidCents===0&&!row.checkout&&!row.payment?.transactionId,'INVOICE_PROOF_BOOKING_REQUIRED');
}
export function assertInvoiceProofOutbox(jobs,bookingId,confirmed){
 // Optional reminders may be terminally cancelled by the existing app when
 // checkout is unavailable. This is not a delivery and is not a queued job.
 const safe=row=>typeof row.id==='string'&&row.id.length>0&&row.bookingId===bookingId&&!row.providerId&&!row.sentAt&&!row.sendAttempt&&!row.providerAttemptedAt&&!row.sendingAt&&!row.leaseUntil&&!(Number(row.attempts||0)>0)&&(row.status==='queued'||row.status==='cancelled'&&['payment_reminder','payment_reminder_prepare'].includes(row.kind));
 need(Array.isArray(jobs)&&jobs.length>0&&jobs.length<30&&new Set(jobs.map(row=>row.id)).size===jobs.length&&jobs.every(safe)&&jobs.some(row=>row.kind==='request'&&row.status==='queued')&&(!confirmed||jobs.some(row=>row.kind==='payment_ready'&&row.status==='queued')),'INVOICE_PROOF_OUTBOX_REQUIRED');
}

export async function runInvoicesConnectedProof(options){
 assertInvoiceProofScope(options);const cfg=await configuration(options);
 if(options.check)return{testOnly:true,configurationValid:true,networkRequests:0,secretValuesPrinted:false};
 let app,db,tokens,stage='configuration';const runId=crypto.randomUUID();
 const evidence={format:'kraken-dashboard-real-invoice-proof-v1',runId,project:INVOICE_PROOF_SCOPE.project,origin:INVOICE_PROOF_SCOPE.origin,testOnly:true,startedAt:new Date().toISOString(),complete:false,checks:{},homes:[],records:[],outbox:[],limits:['Only the two approved identities are used; no third customer account is claimed.','Unpaid TEST invoices only. No settlement, receipt issuance, mail delivery or provider operation.'],secretValuesPrinted:false};
 const output=INVOICE_PROOF_SCOPE.outputDirectory,proofFile=path.join(output,'invoice-proof-'+runId+'.json');
 async function save(){await mkdir(output,{recursive:true});need((await realpath(output))===output&&!(await lstat(output)).isSymbolicLink(),'INVOICE_PROOF_OUTPUT_REQUIRED');await writeFile(proofFile,JSON.stringify(evidence,null,2)+'\n',{mode:0o600});}
 async function site(target,init={}){const method=init.method||'GET',url=assertInvoiceProofRequest(method,target);try{return await fetch(url,{...init,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(30000)});}catch{fail('INVOICE_PROOF_HTTP_FAILED');}}
 async function json(response){try{return await response.json();}catch{fail('INVOICE_PROOF_HTTP_FAILED');}}
 async function get(suffix,role){const response=await site(base+suffix,{headers:role?{Authorization:'Bearer '+tokens[role]}:{}}),body=await json(response);need(response.ok&&Object.hasOwn(body,'data'),'INVOICE_PROOF_HTTP_FAILED');return body.data;}
 // Every write rechecks both the deployed project capability and disabled transports.
 async function safeCapture(){const response=await site('/api/booking/config'),booking=await json(response),chatResponse=await site(base+'/chat/config'),chat=await json(chatResponse);need(response.ok&&chatResponse.ok,'INVOICE_PROOF_CAPABILITY_REQUIRED');assertInvoiceProofCapability(booking,chat.data);const cookies=response.headers.getSetCookie?.()||[response.headers.get('set-cookie')||''];const cookie=cookies.map(x=>x.split(';')[0]).find(x=>/^kraken_capture=[A-Za-z0-9_.-]+$/.test(x));need(cookie,'INVOICE_PROOF_CAPTURE_REQUIRED');return cookie;}
 async function post(suffix,role,input,key,revision,expectedError){const cookie=await safeCapture();const response=await site(base+suffix,{method:'POST',headers:{Authorization:'Bearer '+tokens[role],Origin:INVOICE_PROOF_SCOPE.origin,Cookie:cookie,'Content-Type':'application/json','Idempotency-Key':key,...(revision?{'If-Match':'"'+revision+'"'}:{})},body:JSON.stringify(input)}),body=await json(response);if(expectedError){need(response.status===expectedError.status&&body.error?.code===expectedError.code,'INVOICE_PROOF_DENIAL_REQUIRED');return;}need(response.ok&&Object.hasOwn(body,'data'),'INVOICE_PROOF_HTTP_FAILED');return body.data;}
 async function canonical(id,locale){need(evidence.records.some(record=>record.bookingId===id&&record.locale===locale),'INVOICE_PROOF_BOOKING_REQUIRED');const row=(await db.collection('kraken_bookings').doc(id).get()).data();assertInvoiceProofRecord(row,id,cfg.logins.accounts.customer.uid,locale,runId,evidence.records);return row;}
 async function inventory(){if(!db)return;evidence.outbox=[];for(const record of evidence.records){const snapshot=await db.collection('kraken_booking_outbox').where('bookingId','==',record.bookingId).limit(30).get(),jobs=snapshot.docs.map(doc=>doc.data());assertInvoiceProofOutbox(jobs,record.bookingId,record.confirmed===true);for(const row of jobs)evidence.outbox.push({id:row.id,bookingId:row.bookingId,kind:row.kind,status:row.status,cleanup:row.status==='queued'?'Owner may mark only this queued TEST job cancelled; never delete or send.':'Already terminally cancelled without delivery; preserve unchanged.'});}}
 try{
  stage='capability';await safeCapture();evidence.checks.deployedTestInvoicesWithPaymentsAndMailDisabled=true;
  stage='authentication';const {initializeApp,cert}=await import('firebase-admin/app'),{getAuth}=await import('firebase-admin/auth'),{getFirestore}=await import('firebase-admin/firestore');
  app=initializeApp({projectId:INVOICE_PROOF_SCOPE.project,credential:cert(cfg.account)},'invoice-proof-'+runId);db=getFirestore(app,'(default)');need(db.projectId===INVOICE_PROOF_SCOPE.project&&db.databaseId==='(default)','INVOICE_PROOF_SCOPE_REQUIRED');
  const auth=getAuth(app),users={};for(const role of['owner','customer']){users[role]=await auth.getUser(cfg.logins.accounts[role].uid);need(validateChatBootstrapUser(users[role],role).emailVerified,'INVOICE_PROOF_IDENTITIES_REQUIRED');}tokens=await checkChatBootstrapLogins({auth,users,logins:cfg.logins,web:cfg.web});evidence.checks.realPasswordSignInAndVerifiedTestUidBothAccounts=true;
  stage='profile';const customer=await get('/dashboard','customer'),owner=await get('/dashboard','owner'),uid=cfg.logins.accounts.customer.uid;need(customer.session?.uid===uid&&customer.session.role==='customer'&&owner.session?.uid===cfg.logins.accounts.owner.uid&&owner.session.role==='admin','INVOICE_PROOF_OWNERSHIP_REQUIRED');
  const profile=customer.customers.find(x=>x.id===uid);need(typeof profile?.name==='string'&&profile.name.trim().length>=2&&/^\+?[0-9 ()-]{7,40}$/.test(profile.phone||''),'INVOICE_PROOF_PROFILE_INCOMPLETE');
  need(customer.properties.every(x=>x.ownerId===uid)&&customer.bookings.every(x=>x.customerId===uid),'INVOICE_PROOF_OWNERSHIP_REQUIRED');evidence.checks.existingProfileUsedWithoutModification=true;
  const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Zurich',year:'numeric',month:'2-digit',day:'2-digit'}).format(Date.now()+14*86400000),requestedStart=new Date(validateAppointment(date,'10:00',Date.now())).toISOString();
  for(const locale of options.languages){
   stage='property';const home={name:'TEST INVOICE '+locale.toUpperCase()+' '+runId.slice(0,8),type:'apartment',street:'Testweg',number:'99',postalCode:'8203',city:'Schaffhausen',rooms:2.5,areaM2:65,bathrooms:1,floor:'1',elevator:true,fragranceFree:false,pets:false,notes:'SYNTHETIC TEST invoice verification '+runId+'; not a real appointment.',favoriteService:'moveout'};
   const property=await post('/properties','customer',{input:home},runId+':property:'+locale);need(property.ownerId===uid&&typeof property.id==='string','INVOICE_PROOF_OWNERSHIP_REQUIRED');evidence.homes.push({propertyId:property.id,locale,testLabel:home.name});await save();
   stage='quote';const selection={...defaultSelection('endOfTenancy'),propertyType:home.type,rooms:home.rooms,areaM2:home.areaM2,bathrooms:home.bathrooms},expected=calculatePrice(selection),scope={extras:[],notes:home.notes,selection},qinput={propertyId:property.id,service:'moveout',scope,locale};const quote=await post('/quotes','customer',qinput,runId+':quote:'+locale);need(expected.totalCents>0&&quote.price?.totalCents===expected.totalCents&&quote.price.pricingVersion===expected.pricingVersion&&!quote.requiresReview,'INVOICE_PROOF_CATALOG_MISMATCH');
   stage='request';const request=await post('/bookings','customer',{...qinput,quoteId:quote.id,requestedStart,termsVersion:BOOKING_TERMS_VERSION,acceptTerms:true,photoIds:[]},runId+':request:'+locale);need(request.isTest===true&&request.customerId===uid&&request.locale===locale&&request.price.totalCents===expected.totalCents,'INVOICE_PROOF_BOOKING_REQUIRED');
   const record={locale,propertyId:property.id,bookingId:request.id,scopeNotes:scope.notes,totalCents:expected.totalCents,requestedStart,test:true,confirmed:false};evidence.records.push(record);await save();let raw=await canonical(request.id,locale);
   stage='confirm';await post('/admin/bookings/'+request.id+'/actions','owner',{expectedRevision:raw.revision,action:{type:'confirm',confirmedStart:requestedStart,totalCents:expected.totalCents}},runId+':confirm:'+locale,raw.revision);raw=await canonical(request.id,locale);need(raw.status==='confirmed'&&raw.dashboard.requiresCustomerAcceptance===false&&raw.payment.totalDueCents===expected.totalCents,'INVOICE_PROOF_BOOKING_REQUIRED');record.confirmed=true;await save();
   stage='invoice';const invoice=await post('/invoices/issue','owner',{bookingId:request.id,expectedRevision:raw.revision},runId+':issue:'+locale,raw.revision);assertInvoiceProofInvoice(invoice,request.id,uid,locale,expected.totalCents);record.invoiceId=invoice.id;await save();
   const replay=await post('/invoices/issue','owner',{bookingId:request.id,expectedRevision:raw.revision},runId+':issue-repeat:'+locale,raw.revision);assertInvoiceProofInvoice(replay,request.id,uid,locale,expected.totalCents);need(replay.id===invoice.id,'INVOICE_PROOF_DUPLICATE_INVOICE');
   const clientInvoice=await get('/invoices/'+invoice.id,'customer');assertInvoiceProofInvoice(clientInvoice,request.id,uid,locale,expected.totalCents);
   const customerInvoices=await get('/invoices','customer'),ownerInvoices=await get('/invoices','owner');need(customerInvoices.every(x=>x.test===true&&x.customerId===uid&&/^TEST-R-/.test(x.id))&&ownerInvoices.every(x=>x.test===true&&/^TEST-R-/.test(x.id))&&customerInvoices.filter(x=>x.bookingId===request.id).length===1&&ownerInvoices.filter(x=>x.bookingId===request.id).length===1,'INVOICE_PROOF_OWNERSHIP_REQUIRED');
   stage='pdf';await safeCapture();const response=await site(base+'/invoices/'+invoice.id+'/pdf',{headers:{Authorization:'Bearer '+tokens.customer}});need(response.ok&&response.headers.get('content-type')?.startsWith('application/pdf')&&response.headers.get('cache-control')?.includes('no-store'),'INVOICE_PROOF_PDF_REQUIRED');const pdf=Buffer.from(await response.arrayBuffer());need(pdf.subarray(0,5).toString()==='%PDF-'&&pdf.length>1000&&pdf.length<=768*1024,'INVOICE_PROOF_PDF_REQUIRED');const filename=invoice.id+'-'+locale+'.pdf';await writeFile(path.join(output,filename),pdf,{mode:0o600});record.pdf={filename,bytes:pdf.length,sha256:crypto.createHash('sha256').update(pdf).digest('hex'),metadataLocale:locale,textLanguageReview:'pending extraction and review'};
   stage='negative-controls';for(const suffix of['','/pdf']){const denied=await site(base+'/invoices/'+invoice.id+suffix),body=await json(denied);need(denied.status===401&&body.error?.code==='SESSION_REQUIRED','INVOICE_PROOF_DENIAL_REQUIRED');}
   for(const[suffix,code]of[['/receipt','PAYMENT_RECEIPT_NOT_AVAILABLE'],['/payment-details','INVOICE_BANK_DETAILS_UNAVAILABLE']]){const denied=await site(base+'/invoices/'+invoice.id+suffix,{headers:{Authorization:'Bearer '+tokens.customer}}),body=await json(denied);need(denied.status===409&&body.error?.code===code,'INVOICE_PROOF_DENIAL_REQUIRED');}
   await post('/bookings/'+request.id+'/checkout','customer',{expectedRevision:raw.revision},runId+':blocked-checkout:'+locale,raw.revision,{status:503,code:'PAYMENT_UNAVAILABLE'});await canonical(request.id,locale);record.controls={anonymousDenied:true,unpaidReceiptDenied:true,bankDetailsUnavailable:true,checkoutDisabledWithoutGateway:true,issueReplaySameNumber:true};await save();
  }
  stage='inventory';await inventory();evidence.checks.outboxRetainedQueuedForBoundedCancellation=true;evidence.checks.noProviderConfigurationOrOperations=true;evidence.complete=true;evidence.finishedAt=new Date().toISOString();stage='complete';await save();return{testOnly:true,complete:true,languages:options.languages,invoiceCount:evidence.records.length,queuedOutboxCount:evidence.outbox.length,evidenceFile:proofFile,secretValuesPrinted:false};
 }catch(error){evidence.failure=safeInvoiceProofFailure(error,stage);try{if(db&&evidence.records.length&&!evidence.outbox.length)await inventory();}catch{evidence.inventoryIncomplete=true;}try{await save();}catch{}throw Object.assign(new Error(evidence.failure.code),{code:evidence.failure.code,stage:evidence.failure.stage});}
 finally{tokens=null;if(app){const{deleteApp}=await import('firebase-admin/app');await deleteApp(app);}}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 Promise.resolve().then(()=>runInvoicesConnectedProof(parseInvoiceProofArguments(process.argv.slice(2)))).then(value=>console.log(JSON.stringify(value))).catch(error=>{console.error(JSON.stringify(safeInvoiceProofFailure(error,error?.stage)));process.exitCode=1;});
}
