import crypto from 'node:crypto';
import type {RequestHandler} from 'express';
import {AccountAuthError} from './account-auth.ts';
import {isTestBooking,refundableAllowance} from './dashboard-domain.ts';

const protectedTests=new Set(['K-2026-LHXMMLVI','K-2026-NGIO0LRN','K-2026-HUQBOZFK','K-2026-UFCZX0JD']);
const clean=(value:any)=>JSON.parse(JSON.stringify(value));
const safeId=/^[A-Za-z0-9_-]{1,128}$/;
const locales=['de','en','es','pt','it','fr'];
const errors:Record<string,string[]>={
 de:['Bitte melden Sie sich erneut an.','Die Löschung ist noch nicht freigeschaltet.','Bitte geben Sie zur Bestätigung Ihre E-Mail-Adresse ein.','Vor dem Löschen müssen offene Aufträge und Zahlungen abgeschlossen werden.','Die Daten konnten nicht vollständig gelöscht werden. Bitte wenden Sie sich an Kraken.'],
 es:['Inicie sesión de nuevo.','La eliminación aún no está habilitada.','Escriba su correo para confirmar.','Antes de eliminar la cuenta deben resolverse los encargos y pagos pendientes.','No se pudieron eliminar todos los datos. Contacte con Kraken.'],
 en:['Please sign in again.','Account deletion is not enabled yet.','Enter your email address to confirm.','Open bookings and payments must be resolved before deleting the account.','Some data could not be deleted. Please contact Kraken.'],
 pt:['Inicie sessão novamente.','A eliminação da conta ainda não está ativa.','Introduza o seu e-mail para confirmar.','Os serviços e pagamentos pendentes devem ser resolvidos antes de eliminar a conta.','Não foi possível eliminar todos os dados. Contacte o Kraken.'],
 it:['Acceda nuovamente.','L’eliminazione dell’account non è ancora attiva.','Inserisca la sua e-mail per confermare.','Gli incarichi e i pagamenti aperti devono essere risolti prima di eliminare l’account.','Non è stato possibile eliminare tutti i dati. Contatti Kraken.'],
 fr:['Veuillez vous reconnecter.','La suppression du compte n’est pas encore activée.','Saisissez votre e-mail pour confirmer.','Les prestations et paiements en cours doivent être réglés avant de supprimer le compte.','Certaines données n’ont pas pu être supprimées. Contactez Kraken.']
};
/** Financial snapshots alone are retained for ten years from the fiscal year end (CO 958f). */
export function retainedBooking(record:any,now:number,pseudonym:string){
 const dates=[record.createdAt,record.payment?.paidAt,record.payment?.extraPayment?.paidAt,...(record.payment?.manualPayments||[]).map((v:any)=>v.paidAt),...(record.payment?.refunds||[]).map((v:any)=>v.verifiedAt)].map(v=>typeof v==='number'?v:typeof v==='string'?Date.parse(v):NaN).filter(Number.isFinite);
 const year=Number(new Intl.DateTimeFormat('en',{year:'numeric',timeZone:'Europe/Zurich'}).format(Math.max(...dates)));
 const invoiceCustomer=Object.fromEntries(['name','email','address','postalCode','city'].filter(k=>typeof record.customer?.[k]==='string').map(k=>[k,record.customer[k]]));
 const payment=Object.fromEntries(['model','billingMode','status','totalDueCents','amountDueNowCents','amountPaidCents','refundedCents','outstandingCents','paidAt','transactionId','manualPayments','refunds','extraPayment','billingPeriod'].filter(k=>record.payment?.[k]!==undefined).map(k=>[k,structuredClone(record.payment[k])]));
 if(payment.extraPayment){delete payment.extraPayment.link;delete payment.extraPayment.attempt;}
 const selection=structuredClone(record.selection||{});delete selection.details;
 const financialQuote=(q:any)=>q?{...q,lines:(q.lines||[]).map((line:any)=>({...line,label:String(line.labelKey||line.id)}))}:q;
 const workSettlement=record.workSettlement?Object.fromEntries(['actualHours','billedHours','minimumHours','finalTotalCents','extraDueCents','refundDueCents','settledAt'].filter(k=>record.workSettlement[k]!==undefined).map(k=>[k,record.workSettlement[k]])):undefined;
 return clean(Object.assign(Object.fromEntries(['bookingId','reference','mode','createdAt','status','language','languageSnapshot','termsVersion','termsAcceptedAt','termsAcceptance','selection','quote','quoteRevision','scheduling','confirmedAt','cancelledAt','workSettlement','originalQuote'].filter(k=>record[k]!==undefined).map(k=>[k,record[k]])),{ownerUid:pseudonym,selection,quote:financialQuote(record.quote),...(record.originalQuote?{originalQuote:financialQuote(record.originalQuote)}:{}),...(workSettlement?{workSettlement}:{}),customer:{...invoiceCustomer,phone:''},payment,notes:'',scopeNotes:'',email:{},tokenRevoked:true,accountErasedAt:now,retention:{basis:'CO 958f',until:`${year+11}-01-01`,financialOnly:true},revision:(record.revision||0)+1}));
}
export function assertErasable(bookings:any[]){
 for(const r of bookings){
  if(refundableAllowance(r)>0||['queued','processing','unknown','failed'].includes(r.dashboard?.refundRequest?.status))throw new AccountAuthError('OPEN_OBLIGATIONS',409);
  if(protectedTests.has(r.reference))throw new AccountAuthError('PROTECTED_TEST_RECORD',409);
  if(!['completed','cancelled','expired'].includes(r.status)||['pending','creating','unknown','reconciliation_required','disputed','chargeback'].includes(r.payment?.status)||(r.payment?.outstandingCents||0)>0||(r.payment?.refunds||[]).some((v:any)=>!['verified','failed','cancelled'].includes(v.status)))throw new AccountAuthError('OPEN_OBLIGATIONS',409);
 }
}
export function createAccountDataHandlers({getRuntime,getAuth,guard,invalidate,validCapture,env=process.env,clock=Date.now}:{getRuntime:()=>Promise<any>;getAuth:()=>Promise<any>;guard:(req:any,claims:any,options:any)=>Promise<any>;invalidate:(uid:string,options?:any)=>Promise<any>;validCapture:(req:any,runtime:any)=>boolean;env?:NodeJS.ProcessEnv;clock?:()=>number}) {
 const base='/api/kraken-dashboard/account/';
 const middleware:RequestHandler=async(req,res,next)=>{
  if(!req.path.startsWith(base))return next();
  res.set({'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'});
  const language=locales.includes(String(req.get('X-Kraken-Language')))?String(req.get('X-Kraken-Language')):'de',t=errors[language];
  try{
   const token=/^Bearer ([A-Za-z0-9_.-]{20,8192})$/.exec(req.get('Authorization')||'')?.[1];if(!token)throw new AccountAuthError('SESSION_REQUIRED',401);
   const runtime=await getRuntime(),auth=await getAuth(),claims=await auth.verifyIdToken(token,true);
   if(!claims.email_verified||!safeId.test(claims.uid)||typeof claims.email!=='string')throw new AccountAuthError('SESSION_REQUIRED',401);
   await guard(req,claims,{recent:true});
   if(!runtime.db||!runtime.dashboard)throw new AccountAuthError('ACCOUNT_DATA_UNAVAILABLE',503);
   const db=runtime.db,email=claims.email.trim().toLowerCase(),actor={uid:claims.uid,email,name:claims.name||email,verified:true,admin:false,locale:language};
   if(req.path===base+'export'&&req.method==='GET'){
    const data=await runtime.dashboard.load(actor);
    const legacy=await Promise.all(['maintenance_requests','job_applications'].map(async name=>({name,rows:(await db.collection(name).where('userId','==',claims.uid).limit(501).get()).docs.map((d:any)=>{const value=d.data(),allowed=name==='maintenance_requests'?['id','client','email','phone','address','service','date','status','priority','amount','mediaUrls','mediaNames','createdAt','updatedAt']:['id','name','phone','position','region','permit','startDate','pensum','certificates','languages','message','cvName','cvData','cvUrl','cvType','status','createdAt','updatedAt'];return Object.fromEntries(allowed.filter(k=>value[k]!==undefined).map(k=>[k,value[k]]));})})));
    if(legacy.some(v=>v.rows.length>500))throw new AccountAuthError('DATASET_LIMIT_REACHED',503);
    const pick=(r:any,keys:string[])=>Object.fromEntries(keys.filter(k=>r[k]!==undefined).map(k=>[k,r[k]]));
    const contactRows=(await db.collection('contact_messages').limit(501).get()).docs;if(contactRows.length>500)throw new AccountAuthError('DATASET_LIMIT_REACHED',503);
    const contacts=contactRows.map((d:any)=>d.data()).filter((r:any)=>typeof r.email==='string'&&r.email.trim().toLowerCase()===email&&(!r.ownerUid||r.ownerUid===claims.uid)).map((r:any)=>pick(r,['id','reference','name','email','phone','channel','service','postalCode','message','language','status','createdAt']));
    const recoveryRows=(await db.collection('kraken_recovery_drafts').where('email','==',email).limit(501).get()).docs;if(recoveryRows.length>500)throw new AccountAuthError('DATASET_LIMIT_REACHED',503);
    const savedQuotes=recoveryRows.map((d:any)=>pick(d.data(),['id','email','language','selection','quote','createdAt','expiresAt','status','reminderConsent','consentVersion','consentedAt']));
    const body=JSON.stringify({format:'kraken-account-export-v1',contacts,savedQuotes,exportedAt:new Date(clock()).toISOString(),profile:data.customers.find((c:any)=>c.id===claims.uid)||null,properties:data.properties,bookings:data.bookings,messages:data.messages,...Object.fromEntries(legacy.map(v=>[v.name,v.rows]))},null,2);
    res.set({'Content-Type':'application/json; charset=utf-8','Content-Disposition':'attachment; filename="Kraken-account-data.json"'});return res.send(body);
   }
   if(req.path!==base+'delete'||req.method!=='POST')throw new AccountAuthError('METHOD_NOT_ALLOWED',405);
   if(env.ACCOUNT_ERASURE_ENABLED!=='true')throw new AccountAuthError('ACCOUNT_ERASURE_DISABLED',503);
   if(req.get('Origin')!==runtime.origin||!validCapture(req,runtime)||!req.is('application/json'))throw new AccountAuthError('CSRF_REQUIRED',403);
   if(!req.body||Object.keys(req.body).some(k=>k!=='confirmation')||req.body.confirmation?.trim().toLowerCase()!==email)throw new AccountAuthError('DELETE_CONFIRMATION_REQUIRED');
   if(claims.admin===true||(await auth.getUser(claims.uid)).customClaims?.admin===true)throw new AccountAuthError('OWNER_DELETION_REQUIRES_REVIEW',409);
   const key=crypto.createHmac('sha256',env.ACCOUNT_AUTH_SECRET||'').update(claims.uid).digest('hex'),ref=db.collection('kraken_account_deletions').doc(key),now=clock();
   // Lock and erase in one transaction. Financial/unknown work blocks the operation, never auto-cancels.
   const retained=await db.runTransaction(async(tx:any)=>{
    const queries=[['kraken_bookings','ownerUid'],['kraken_dashboard_properties','ownerId'],['kraken_dashboard_quotes','ownerUid'],['kraken_dashboard_messages','ownerUid'],['kraken_dashboard_operations','ownerUid'],['kraken_dashboard_effects','ownerUid'],['kraken_dashboard_audit','ownerUid'],['kraken_account_security','uid'],['kraken_dashboard_customer_notes','customerId'],['maintenance_requests','userId'],['job_applications','userId']];
    const groups=await Promise.all(queries.map(async([name,field])=>({name,docs:(await tx.get(db.collection(name).where(field,'==',claims.uid).limit(351))).docs})));
    const ancillary=await Promise.all([['kraken_account_auth_outbox','email'],['kraken_recovery_drafts','email']].map(async([name,field])=>({name,docs:(await tx.get(db.collection(name).where(field,'==',email).limit(351))).docs})));
    if(groups.find(g=>g.name==='maintenance_requests')!.docs.some((d:any)=>!['Draft','Completed','Cancelled'].includes(d.data().status)))throw new AccountAuthError('OPEN_OBLIGATIONS',409);
    const contacts=(await tx.get(db.collection('contact_messages').limit(351))).docs;if(contacts.length>350)throw new AccountAuthError('ERASURE_REVIEW_REQUIRED',409);
    ancillary.push({name:'contact_messages',docs:contacts.filter((d:any)=>{const r=d.data();return typeof r.email==='string'&&r.email.trim().toLowerCase()===email&&(!r.ownerUid||r.ownerUid===claims.uid);})});
    if(groups.filter(g=>['maintenance_requests','job_applications'].includes(g.name)).some(g=>g.docs.some((d:any)=>{const r=d.data();return r.cvUrl||(Array.isArray(r.mediaUrls)&&r.mediaUrls.length);})))throw new AccountAuthError('ERASURE_REVIEW_REQUIRED',409);
    const bookingMail=await Promise.all(groups.find(v=>v.name==='kraken_bookings')!.docs.map(async(d:any)=>({name:'kraken_booking_outbox',docs:(await tx.get(db.collection('kraken_booking_outbox').where('bookingId','==',d.id).limit(351))).docs})));
    const contactMail=await Promise.all(ancillary.find(v=>v.name==='contact_messages')!.docs.map(async(d:any)=>({name:'kraken_contact_outbox',docs:(await tx.get(db.collection('kraken_contact_outbox').where('recordId','==',d.id).limit(351))).docs})));
    const guestId='guest:'+crypto.createHash('sha256').update(JSON.stringify(email)).digest('hex').slice(0,24);
    const guestNotes={name:'kraken_dashboard_customer_notes',docs:(await tx.get(db.collection('kraken_dashboard_customer_notes').where('customerId','==',guestId).limit(351))).docs};
    const recoveryJobs=await Promise.all(ancillary.find(v=>v.name==='kraken_recovery_drafts')!.docs.flatMap((d:any)=>[['kraken_recovery_outbox','draft_id'],['kraken_recovery_idempotency','draftId']].map(async([name,field])=>({name,docs:(await tx.get(db.collection(name).where(field,'==',d.id).limit(351))).docs}))));
    const pointers=await Promise.all([...groups.find(v=>v.name==='kraken_bookings')!.docs.map((d:any)=>['kraken_booking_idempotency','id',d.id]),...ancillary.find(v=>v.name==='contact_messages')!.docs.map((d:any)=>['kraken_contact_idempotency','id',d.id])].map(async([name,field,value])=>({name,docs:(await tx.get(db.collection(name).where(field,'==',value).limit(351))).docs})));
    groups.push(...ancillary,...bookingMail,...contactMail,guestNotes,...recoveryJobs,...pointers);
    const profile=db.collection('kraken_dashboard_profiles').doc(claims.uid);await tx.get(profile);const old=(await tx.get(ref)).data();
    if(old?.status==='data_erased')return old.retainedFinancialRecords;
    const bookings=groups.find(v=>v.name==='kraken_bookings')!.docs;assertErasable(bookings.map((d:any)=>d.data()));
    if(groups.some(g=>g.docs.length>350)||groups.reduce((n,g)=>n+g.docs.length,0)>350)throw new AccountAuthError('ERASURE_REVIEW_REQUIRED',409);
    if(groups.filter(g=>['kraken_booking_outbox','kraken_recovery_outbox','kraken_contact_outbox','kraken_account_auth_outbox','kraken_dashboard_effects'].includes(g.name)).some(g=>g.docs.some((d:any)=>['processing','sending','scheduled','scheduling','schedule_unknown','cancelling','cancel_unknown','delivery_unknown','unknown'].includes(d.data().status))))throw new AccountAuthError('ERASURE_REVIEW_REQUIRED',409);
    let financial=0;const seen=new Set<string>();
    for(const group of groups)for(const doc of group.docs){if(seen.has(doc.ref.path))continue;seen.add(doc.ref.path);const r=doc.data();if(group.name==='kraken_bookings'&&!isTestBooking(r)&&(r.payment?.amountPaidCents||0)>0){tx.set(doc.ref,retainedBooking(r,now,`erased:${key}`));financial++;}else tx.delete(doc.ref);}
    tx.delete(profile);tx.set(ref,{uid:claims.uid,status:'data_erased',requestedAt:now,retainedFinancialRecords:financial});return financial;
   });
   await invalidate(claims.uid,{deleting:true});
   // Provider failure stays visible and retryable by operations; do not report a false completion.
   try{await auth.deleteUser(claims.uid);}catch(error:any){if(error?.code!=='auth/user-not-found')throw new AccountAuthError('IDENTITY_DELETION_PENDING',503);}
   await ref.set({status:'deleted',completedAt:clock()},{merge:true});
   return res.json({data:{deleted:true,retainedFinancialRecords:retained}});
  }catch(error:any){const credentialError=['auth/argument-error','auth/invalid-argument','auth/invalid-id-token','auth/id-token-expired','auth/id-token-revoked','auth/user-disabled','auth/user-not-found'].includes(error?.code);const known=error instanceof AccountAuthError||credentialError,code=credentialError?'SESSION_REQUIRED':known?error.code:'ACCOUNT_DATA_UNAVAILABLE',index=code==='ACCOUNT_ERASURE_DISABLED'?1:code==='DELETE_CONFIRMATION_REQUIRED'?2:['OPEN_OBLIGATIONS','PROTECTED_TEST_RECORD','OWNER_DELETION_REQUIRES_REVIEW'].includes(code)?3:code==='SESSION_REQUIRED'||code==='REAUTH_REQUIRED'?0:4;return res.status(credentialError?401:known?error.status:503).json({error:{code,message:t[index]}});}
 };
 /** A confirmed erasure survives an interrupted identity-provider request. Deletes are idempotent. */
 async function runDue(){
  if(env.ACCOUNT_ERASURE_ENABLED!=='true'||env.ACCOUNT_SECURITY_ENABLED!=='true'||(env.ACCOUNT_AUTH_SECRET||'').length<32)return{disabled:true};
  const runtime=await getRuntime();if(!runtime.db)return{disabled:true};const auth=await getAuth();
  const rows=(await runtime.db.collection('kraken_account_deletions').where('status','==','data_erased').limit(2).get()).docs;
  let completed=0,pending=0;
  for(const row of rows){const data=row.data(),expected=typeof data.uid==='string'?crypto.createHmac('sha256',env.ACCOUNT_AUTH_SECRET!).update(data.uid).digest('hex'):'';
   if(!safeId.test(data.uid||'')||row.id!==expected||!Number.isFinite(data.requestedAt)){pending++;continue;}
   try{let identity:any;try{identity=await auth.getUser(data.uid);}catch(error:any){if(error?.code!=='auth/user-not-found')throw error;}if(identity?.customClaims?.admin===true){pending++;continue;}await invalidate(data.uid,{deleting:true});try{await auth.deleteUser(data.uid);}catch(error:any){if(error?.code!=='auth/user-not-found')throw error;}await row.ref.set({status:'deleted',completedAt:clock()},{merge:true});completed++;}catch{pending++;}
  }
  return{completed,pending};
 }
 return{middleware,runDue};
}
