import test from 'node:test';
import assert from 'node:assert/strict';
import {assertErasable,retainedBooking,createAccountDataHandlers} from '../server/account-data.ts';
import crypto from 'node:crypto';
import {securityError,securityText} from '../src/auth/account-security-copy.ts';
import {saveGuestHandoff,consumeGuestHandoff} from '../src/auth/guest-handoff.ts';
import {renderAccountMail} from '../server/account-mail.ts';
import {defaultSelection,calculatePrice} from '../src/booking/pricing.ts';

test('guest convenience is bounded, consume-once and does not authorize a different booking',()=>{
 const value={bookingId:'own-booking',name:'TEST',email:'test@example.test',phone:'+41770000000'};
 saveGuestHandoff(value,1000);assert.equal(consumeGuestHandoff('other',1001),null);assert.equal(consumeGuestHandoff('own-booking',1002),null);
 saveGuestHandoff(value,1000);assert.deepEqual(consumeGuestHandoff('own-booking',1001),value);assert.equal(consumeGuestHandoff(),null);
 saveGuestHandoff(value,1000);assert.equal(consumeGuestHandoff(undefined,901000),null);
});
test('erasure cannot cancel outstanding obligations, unknown money or protected TEST orders',()=>{
 const closed={status:'completed',reference:'K-SAFE',payment:{status:'paid',amountPaidCents:10000,outstandingCents:0}};
 assert.doesNotThrow(()=>assertErasable([closed]));
 for(const r of [{...closed,status:'confirmed'},{...closed,payment:{...closed.payment,status:'reconciliation_required'}},{...closed,payment:{...closed.payment,outstandingCents:1}},{...closed,payment:{...closed.payment,refunds:[{status:'unknown'}]}}])assert.throws(()=>assertErasable([r]),{code:'OPEN_OBLIGATIONS'});
 for(const reference of ['K-2026-LHXMMLVI','K-2026-NGIO0LRN','K-2026-HUQBOZFK','K-2026-UFCZX0JD'])assert.throws(()=>assertErasable([{...closed,reference}]),{code:'PROTECTED_TEST_RECORD'});
});
test('retained invoice revokes public links and strips private preferences and notes without mutating source',()=>{
 const now=Date.parse('2026-11-29T12:00:00Z'),selection=defaultSelection('windows'),record={bookingId:'one',reference:'K-ONE',ownerUid:'customer-one',status:'completed',createdAt:now,selection,quote:calculatePrice(selection),customer:{name:'TEST',email:'test@example.test',phone:'+41770000000',address:'Teststrasse 1',postalCode:'8203',city:'Schaffhausen'},notes:'private instructions',dashboard:{internalNote:'staff-private',scopeSnapshot:{notes:'door code'}},checkout:{link:'https://private.invalid'},payment:{status:'paid',amountPaidCents:10000,paidAt:now,extraPayment:{link:'https://private.invalid',amountCents:1000,status:'paid'}}};
 const before=structuredClone(record),retained=retainedBooking(record,now,'erased:hash');assert.deepEqual(record,before);assert.equal(retained.tokenRevoked,true);assert.equal(retained.ownerUid,'erased:hash');assert.equal(retained.retention.until,'2037-01-01');assert.equal(retained.customer.phone,'');assert.equal(retained.dashboard,undefined);assert.equal(retained.checkout,undefined);assert.equal(retained.notes,'');assert.equal(retained.payment.extraPayment.link,undefined);assert.equal(retained.payment.amountPaidCents,10000);assert.equal(retainedBooking({...record,payment:{...record.payment,refunds:[{verifiedAt:Date.parse('2027-01-02T10:00:00Z')}] }},now,'erased:hash').retention.until,'2038-01-01');
});
test('six-language security messages escape data and reject links outside the application',()=>{
 for(const language of ['de','en','es','pt','it','fr']){const mail={kind:'password_reset' as const,email:'test@example.test',language,url:`https://kraken.example/login?lang=${language}#reset=one`,expiresAt:Date.parse('2026-11-29T12:00:00Z'),idempotencyKey:'one'};const result=renderAccountMail(mail,'https://kraken.example','kai@kraken.example');assert.match(result.html,new RegExp(`lang="${language}"`));assert.match(result.text,/09:00–19:00/);assert.match(result.html,/#reset=one/);assert.throws(()=>renderAccountMail({...mail,url:'https://attacker.invalid/login'},'https://kraken.example','kai@kraken.example'));}
});
test('confirmed identity erasure retries stay opt-in, bind their signed UID, and protect newly promoted owners',async()=>{
 const secret='local-test-erasure-worker-secret-at-least32',calls:string[]=[],saved:any[]=[];
 const row=(uid:string,forged=false)=>({id:forged?'forged':crypto.createHmac('sha256',secret).update(uid).digest('hex'),data:()=>({uid,status:'data_erased',requestedAt:1000}),ref:{set:async(v:any)=>saved.push({uid,...v})}});
 let rows=[row('test-subject'),row('foreign-user',true)];
 const options:any={env:{ACCOUNT_AUTH_SECRET:secret,ACCOUNT_SECURITY_ENABLED:'true',ACCOUNT_ERASURE_ENABLED:'true'},getRuntime:async()=>({db:{collection:()=>({where:()=>({limit:()=>({get:async()=>({docs:rows})})})})}}),getAuth:async()=>({getUser:async(uid:string)=>({customClaims:{admin:uid==='test-owner'}}),deleteUser:async(uid:string)=>calls.push(uid)}),guard:async()=>{},invalidate:async()=>{},validCapture:()=>true};
 const result=await createAccountDataHandlers(options).runDue();assert.deepEqual(calls,['test-subject']);assert.equal(result.completed,1);assert.equal(result.pending,1);assert.deepEqual(saved.map(v=>v.uid),['test-subject']);
 calls.length=0;rows=[row('test-owner')];assert.equal((await createAccountDataHandlers(options).runDue()).pending,1);assert.equal(calls.length,0);assert.deepEqual(await createAccountDataHandlers({...options,env:{...options.env,ACCOUNT_ERASURE_ENABLED:'false'}}).runDue(),{disabled:true});assert.equal(calls.length,0);
});


test('account erasure errors explain pending obligations and review in every customer language',()=>{for(const language of ['de','en','es','pt','it','fr']){assert.equal(securityError(language,{code:'OPEN_OBLIGATIONS'}),securityText(language,'deleteBlocked'));assert.equal(securityError(language,{code:'IDENTITY_DELETION_PENDING'}),securityText(language,'deleteReview'));assert.equal(securityError(language,{code:'ACCOUNT_ERASURE_DISABLED'}),securityText(language,'unavailable'));}});
