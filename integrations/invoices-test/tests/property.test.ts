import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validatePropertyLocality} from '../shared/property-validation.js';
const fixture=async(code:string)=>code==='8802'?['Kilchberg ZH']:[];
test('F3 postcode mismatch is rejected; canonical locality comes from shared lookup',async()=>{
 assert.equal((await validatePropertyLocality('8802','Zürich',fixture)).ok,false);
 assert.deepEqual(await validatePropertyLocality('8802',' Kilchberg ZH ',fixture),{ok:true,postalCode:'8802',city:'Kilchberg ZH'});
});
test('F3 lookup failure never silently accepts property address',async()=>{
 const result=await validatePropertyLocality('8802','Zürich',async()=>{throw new Error('offline');});
 assert.equal(result.ok,false);
 if(!result.ok)assert.equal(result.code,'lookup_unavailable');
});
