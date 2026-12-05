/** Explicit local review only: real owner outbox and private photo hydration,
 * captured at the provider boundary. No credentials or outbound network. */
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {createPhase2ReviewRuntime} from '../tests/helpers/dashboard-phase2-review-runtime.ts';
import {createBookingService} from '../server/booking.ts';
import {createResendEmailAdapter} from '../server/booking-email.ts';
const output=process.argv[2];
if(!output||!path.isAbsolute(output))throw Error('ABSOLUTE_LOCAL_OUTPUT_REQUIRED');
const isolated=await createPhase2ReviewRuntime('http://127.0.0.1:4356');
const record=await isolated.mediaStore.get('kraken_bookings','phase2-test-unpaid');
const results:any[]=[];
await mkdir(output,{recursive:true});
for(const language of ['es','de'] as const){
 const captures:any[]=[];
 const send=createResendEmailAdapter('local-synthetic-not-a-provider-key',async(url,options)=>{
  if(url!=='https://api.resend.com/emails')throw Error('UNEXPECTED_TRANSPORT');
  const payload=JSON.parse(String(options?.body));if(payload.to.join(',')!=='owner@example.test')throw Error('LOCAL_OWNER_ONLY');
  captures.push(payload);return new Response(JSON.stringify({id:`00000000-0000-4000-8000-${language==='es'?'000000000001':'000000000002'}`}),{status:200});
 });
 const service=createBookingService({store:isolated.runtime.store,mode:'test',origin:'http://127.0.0.1:4356',tokenSecret:'local-phase2-owner-mail-review-only',sender:'review@example.test',clock:()=>Date.parse('2026-12-05T12:00:00Z'),sendEmail:send,urgentPaymentOwner:{recipient:'owner@example.test',allowedRecipients:['owner@example.test'],locale:language}});
 service.setOwnerRequestPhotoHydrator((record,ids)=>isolated.media.hydrateOwnerRequestThumbnails(record,ids));
 const job=service.newRequestOwnerJob(record)!;
 // Each language is a separately reviewed synthetic event, not a second send
 // of one commercial outbox item. Give the isolated store a clean lease state.
 const row=await isolated.runtime.store.getMail(job.id);
 if(row)await isolated.runtime.store.mutateMail(job.id,()=>job);else await isolated.runtime.store.addMail(job);
 await Promise.all([service.runDue({jobId:job.id,limit:1}),service.runDue({jobId:job.id,limit:1})]);
 await service.runDue({jobId:job.id,limit:1});
 if(captures.length!==1||captures[0].attachments?.length!==2)throw Error('OWNER_OUTBOX_REVIEW_FAILED');
 const mail=captures[0],prepared=await isolated.runtime.store.getMail(job.id);
 if(prepared.prepared.attachments||JSON.stringify(prepared.prepared).includes('data:image'))throw Error('BINARY_IN_DURABLE_OUTBOX');
 let preview=mail.html;
 for(const attachment of mail.attachments)preview=preview.replaceAll('cid:'+attachment.content_id,'data:image/jpeg;base64,'+attachment.content);
 preview=preview.replace('<body ',`<body data-local-test="true" `).replace(/(<body[^>]*>)/,'$1<div style="padding:14px;background:#fff0bb;font:16px Arial;color:#092d4f">TEST LOCAL · datos y fotografías sintéticos · no enviado a Resend ni a un cliente</div>');
 await writeFile(path.join(output,`owner-request-${language}.html`),preview);
 results.push({language,transportCapturedLocally:captures.length,photoAttachments:mail.attachments.length,attachmentBytes:mail.attachments.map((a:any)=>Buffer.from(a.content,'base64').length),outboxStatus:prepared.status,duplicateSends:0,binaryStoredInOutbox:false});
}
await writeFile(path.join(output,'owner-email-outbox-proof.json'),JSON.stringify({testOnly:true,externalProviderRequests:0,results},null,2));
console.log(JSON.stringify({testOnly:true,externalProviderRequests:0,results}));
