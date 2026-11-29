import test from 'node:test';
import assert from 'node:assert/strict';
import {registerInAccountProject} from '../src/auth/account-auth-client.ts';
test('unconfigured previews and mismatched projects cannot create a Firebase identity',async()=>{
 let creates=0;const create=async()=>{creates++;return{uid:'local-test'};},ready={enabled:true,emailLink:false,passwordReset:false,csrf:'synthetic-proof',projectId:'demo-kraken-account'};
 for(const config of [{...ready,enabled:false},{...ready,csrf:undefined},{...ready,projectId:undefined},{...ready,projectId:'production-project'}])await assert.rejects(registerInAccountProject(config,'demo-kraken-account',create),{code:'ACCOUNT_SECURITY_NOT_CONFIGURED'});
 assert.equal(creates,0);assert.deepEqual(await registerInAccountProject(ready,'demo-kraken-account',create),{uid:'local-test'});assert.equal(creates,1);
});
