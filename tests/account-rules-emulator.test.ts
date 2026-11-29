import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {initializeApp,deleteApp} from 'firebase/app';
import {getFirestore,connectFirestoreEmulator,doc,getDoc,setDoc,terminate,setLogLevel} from 'firebase/firestore';
const enabled=['true','demo-kraken-account-workflows'].includes(process.env.KRAKEN_ACCOUNT_EMULATOR_TEST||''),project='demo-kraken-account-workflows',host='127.0.0.1:8099';
test('emulator rules require a recent verified admin TOTP claim; account collections deny all browser SDKs',{skip:!enabled},async()=>{
 assert.equal(process.env.FIRESTORE_EMULATOR_HOST,host);assert.equal(process.env.GCLOUD_PROJECT,project);
 const rules=await readFile(new URL('../firestore.rules',import.meta.url),'utf8');
 const loaded=await fetch(`http://${host}/emulator/v1/projects/${project}:securityRules`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({rules:{files:[{content:rules}]}})});assert.equal(loaded.status,200,await loaded.text());
 const id='rules-account-'+crypto.randomUUID(),base=`http://${host}/v1/projects/${project}/databases/(default)/documents`,headers={Authorization:'Bearer owner','Content-Type':'application/json'};
 const seeded=await fetch(`${base}/contact_messages/${id}`,{method:'PATCH',headers,body:JSON.stringify({fields:{email:{stringValue:'test@example.test'},name:{stringValue:'TEST'}}})});assert.equal(seeded.status,200);
 const now=Math.floor(Date.now()/1000),valid={sub:'rules-test-admin',email:'admin@example.test',email_verified:true,admin:true,auth_time:now,firebase:{sign_in_provider:'password' as const,sign_in_second_factor:'totp'}};
 const cases=[{claims:valid,allowed:true},{claims:{...valid,admin:false},allowed:false},{claims:{...valid,admin:false,email:'kai@krakenpfm.ch'},allowed:false},{claims:{...valid,email_verified:false},allowed:false},{claims:{...valid,firebase:{sign_in_provider:'password' as const}},allowed:false},{claims:{...valid,auth_time:now-12*3600-2},allowed:false}];
 setLogLevel('silent');
 try{for(const item of cases){const app=initializeApp({projectId:project,apiKey:'demo-local-only'},crypto.randomUUID()),db=getFirestore(app);connectFirestoreEmulator(db,'127.0.0.1',8099,{mockUserToken:item.claims});try{const result=getDoc(doc(db,'contact_messages',id));if(item.allowed)assert.equal((await result).exists(),true);else await assert.rejects(result,(e:any)=>e.code==='permission-denied');for(const collection of ['kraken_account_security','kraken_account_auth_outbox','kraken_account_deletions','kraken_dashboard_profiles','kraken_bookings']){await assert.rejects(getDoc(doc(db,collection,id)),(e:any)=>e.code==='permission-denied');await assert.rejects(setDoc(doc(db,collection,id),{admin:true,ownerUid:valid.sub}),(e:any)=>e.code==='permission-denied');}}finally{await terminate(db);await deleteApp(app);}}}
 finally{await fetch(`${base}/contact_messages/${id}`,{method:'DELETE',headers});}
});
