import test from 'node:test';
import assert from 'node:assert/strict';
import {runAccountMaintenance} from '../server/account-maintenance.ts';
test('cleanup runs both bounded queues even when one fails and never starts an authentication or financial action',async()=>{
 const calls:string[]=[],runtime={accountDeletion:{maintenance:async(limit:number)=>{assert.equal(limit,3);calls.push('accounts');throw Error('Temporarily unavailable');}},dashboard:{cleanupArchivedProperties:async(limit:number)=>{assert.equal(limit,3);calls.push('homes');}}};
 await assert.rejects(runAccountMaintenance(runtime),{code:'ACCOUNT_MAINTENANCE_INCOMPLETE'});assert.deepEqual(calls.sort(),['accounts','homes']);assert.deepEqual(await runAccountMaintenance({}),{processed:0});
});
