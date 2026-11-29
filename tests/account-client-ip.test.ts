import test from 'node:test';
import assert from 'node:assert/strict';
import {accountClientIp} from '../server/account-client-ip.ts';
test('local callers cannot bypass the IP limit by supplying forwarding headers',()=>{
 const req={socket:{remoteAddress:'127.0.0.1'},get:()=> '203.0.113.10'};
 assert.equal(accountClientIp(req,{}),'127.0.0.1');assert.equal(accountClientIp(req,{VERCEL:'1'}),'203.0.113.10');
 assert.equal(accountClientIp({...req,get:()=> '203.0.113.10, 198.51.100.2'},{VERCEL:'1'}),'127.0.0.1');
 assert.equal(accountClientIp({...req,get:()=> '2001:db8::1'},{VERCEL:'1'}),'2001:db8::1');
});
