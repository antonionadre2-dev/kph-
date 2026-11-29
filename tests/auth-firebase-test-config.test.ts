import test from 'node:test';import assert from 'node:assert/strict';import {resolveAccountFirebaseConfiguration as resolve,accountSecurityTestMode}from'../src/auth/firebase-test-config.ts';
const production={projectId:'real-project'},testEnv={VITE_ACCOUNT_SECURITY_TEST_MODE:'true',VITE_FIREBASE_TEST_PROJECT_ID:'demo-kraken-account',VITE_FIREBASE_AUTH_EMULATOR_URL:'http://127.0.0.1:9099',VITE_FIREBASE_FIRESTORE_EMULATOR_HOST:'127.0.0.1:8099'};
test('explicit auth test mode uses demo identity, loopback emulators and never production config',()=>{const value=resolve(production,testEnv,'127.0.0.1');assert.equal(value.config.projectId,'demo-kraken-account');assert.equal(value.config.apiKey,'demo-local-only');assert.equal(value.authEmulator,'http://127.0.0.1:9099');assert.deepEqual(value.firestoreEmulator,{host:'127.0.0.1',port:8099});});
test('test mode fails closed for public hosts, real projects or missing/nonlocal emulators',()=>{assert.throws(()=>resolve(production,testEnv,'krakenpfm.ch'));for(const change of[{VITE_FIREBASE_TEST_PROJECT_ID:'real-project'},{VITE_FIREBASE_AUTH_EMULATOR_URL:undefined},{VITE_FIREBASE_AUTH_EMULATOR_URL:'https://real-project.firebaseapp.com'},{VITE_FIREBASE_FIRESTORE_EMULATOR_HOST:'firestore.googleapis.com:443'}])assert.throws(()=>resolve(production,{...testEnv,...change},'localhost'));});

const publicProduction={projectId:'kraken-production',authDomain:'kraken-production.firebaseapp.com',apiKey:'AIza'+'p'.repeat(35),appId:'1:987654:web:fedcba'};
const publicTest={projectId:'kraken-account-sandbox',authDomain:'kraken-account-sandbox.firebaseapp.com',apiKey:'AIza'+'t'.repeat(35),appId:'1:123456:web:abcdef',storageBucket:'kraken-account-sandbox.firebasestorage.app',messagingSenderId:'123456',firestoreDatabaseId:'(default)'};
const isolatedEnv={VITE_ACCOUNT_ISOLATED_TEST:'true',VITE_ACCOUNT_TEST_HOSTNAME:'kraken-account-review.vercel.app',VITE_FIREBASE_TEST_CLIENT_CONFIG:JSON.stringify(publicTest)};
test('real isolated TEST selects public config on the exact HTTPS preview without emulators',()=>{
 const value=resolve(publicProduction,isolatedEnv,isolatedEnv.VITE_ACCOUNT_TEST_HOSTNAME,'https:');
 assert.deepEqual(value.config,publicTest);assert.equal(value.authEmulator,null);assert.equal(value.firestoreEmulator,null);assert.equal(value.testMode,true);
 assert.equal(accountSecurityTestMode(isolatedEnv,isolatedEnv.VITE_ACCOUNT_TEST_HOSTNAME,publicProduction,'https:'),true);
 assert.equal(accountSecurityTestMode({},'krakenpfm.ch',publicProduction,'https:'),false);
 assert.equal(resolve(publicProduction,{},'krakenpfm.ch','https:').config,publicProduction);
 assert.equal(resolve(publicProduction,{...isolatedEnv,VITE_ACCOUNT_TEST_HOSTNAME:'localhost'},'localhost','http:').testMode,true);
});
test('real isolated TEST rejects production, missing config and any host or transport mismatch',()=>{
 for(const [env,host,protocol]of[
  [{...isolatedEnv,VITE_FIREBASE_TEST_CLIENT_CONFIG:undefined},isolatedEnv.VITE_ACCOUNT_TEST_HOSTNAME,'https:'],
  [{...isolatedEnv,VITE_ACCOUNT_TEST_HOSTNAME:undefined},isolatedEnv.VITE_ACCOUNT_TEST_HOSTNAME,'https:'],
  [isolatedEnv,'other-preview.vercel.app','https:'],[isolatedEnv,isolatedEnv.VITE_ACCOUNT_TEST_HOSTNAME,'http:'],
  [{...isolatedEnv,VITE_ACCOUNT_TEST_HOSTNAME:'krakenpfm.ch'},'krakenpfm.ch','https:'],
  [{...isolatedEnv,VITE_ACCOUNT_TEST_HOSTNAME:'www.krakenpfm.ch'},'www.krakenpfm.ch','https:'],
  [{...isolatedEnv,VITE_ACCOUNT_SECURITY_TEST_MODE:'true'},isolatedEnv.VITE_ACCOUNT_TEST_HOSTNAME,'https:'],
  [{...isolatedEnv,VITE_FIREBASE_AUTH_EMULATOR_URL:'http://127.0.0.1:9099'},isolatedEnv.VITE_ACCOUNT_TEST_HOSTNAME,'https:'],
 ]as const)assert.throws(()=>resolve(publicProduction,env,host,protocol));
 assert.throws(()=>accountSecurityTestMode(isolatedEnv,isolatedEnv.VITE_ACCOUNT_TEST_HOSTNAME));
});
test('real isolated TEST rejects production identity fragments, demo projects, secret keys and invalid public fields',()=>{
 for(const change of[
  {projectId:publicProduction.projectId},{authDomain:publicProduction.authDomain},{apiKey:publicProduction.apiKey},{appId:publicProduction.appId},
  {projectId:'demo-kraken-account'},{authDomain:'unrelated.firebaseapp.com'},{authDomain:'krakenpfm.ch'},
  {private_key:'not-a-public-config'},{client_email:'service-account-is-not-browser-config'},
  {apiKey:'invalid'},{appId:'invalid'},{storageBucket:'kraken-production.appspot.com'},{messagingSenderId:'not-a-number'},
 ])assert.throws(()=>resolve(publicProduction,{...isolatedEnv,VITE_FIREBASE_TEST_CLIENT_CONFIG:JSON.stringify({...publicTest,...change})},isolatedEnv.VITE_ACCOUNT_TEST_HOSTNAME,'https:'));
});
