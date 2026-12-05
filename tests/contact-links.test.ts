import test from 'node:test';
import assert from 'node:assert/strict';
import {contactLinks} from '../src/dashboard/contact-links.ts';

const linked=(digits:string)=>({telHref:'tel:+'+digits,whatsappHref:'https://wa.me/'+digits});
test('Swiss national and explicit-country formats use the same full international destination',()=>{
 for(const phone of ['079 000 00 00','0790000000','079.000.00.00','(079) 000-00-00','+41 79 000 00 00','+41 (79) 000 00 00','0041 79 000 00 00','00 41 79 000 00 00','41 79 000 00 00','  +41\u00a079\u00a0000 00 00  '])assert.deepEqual(contactLinks(phone),linked('41790000000'),phone);
 assert.deepEqual(contactLinks('052 000 00 00'),linked('41520000000'));
});
test('explicit foreign international prefixes are retained without adding Swiss digits',()=>{
 for(const phone of ['+44 20 7946 0958','0044 20 7946 0958'])assert.deepEqual(contactLinks(phone),linked('442079460958'),phone);
 assert.deepEqual(contactLinks('+1 (202) 555-0123'),linked('12025550123'));
 assert.deepEqual(contactLinks('+39 06 1234 5678'),linked('390612345678'));
 assert.deepEqual(contactLinks('+12345678'),linked('12345678'));
 assert.deepEqual(contactLinks('+123456789012345'),linked('123456789012345'));
});
test('ambiguous local numbers remain callable and cannot become invented WhatsApp destinations',()=>{
 for(const [phone,digits]of[['123 45 67','1234567'],['020 7946 0958','02079460958'],['212-555-0123','2125550123'],['41 23 45 67','41234567'],['012 345 67 89','0123456789']])assert.deepEqual(contactLinks(phone),{telHref:'tel:'+digits,whatsappHref:null},phone);
});
test('malformed prefixes, nonphone text and overlong destinations expose no links',()=>{
 for(const phone of [null,undefined,42,{},'', '   ','+','++41 79 000 00 00','12+34567','+0041790000000','00041790000000','+41 0790000000','+41 79000','+41123456789','+1234567','+1234567890123456','1234567890123456','0000000','079','call +41790000000','tel:+41790000000','+41790000000?text=hello','+41790000000;ext=12','+4179<script>0000000','-41790000000','41790000000-','9'.repeat(129)])assert.deepEqual(contactLinks(phone),{telHref:null,whatsappHref:null},String(phone));
});
test('link generation does not change the saved number or reuse output state across calls',()=>{
 const snapshot={customer:{phone:'079 000 00 00'}},before=structuredClone(snapshot),first=contactLinks(snapshot.customer.phone);
 assert.deepEqual(snapshot,before);assert.deepEqual(first,linked('41790000000'));
 assert.notEqual(first,contactLinks(snapshot.customer.phone));
 assert.deepEqual(contactLinks(null),{telHref:null,whatsappHref:null});
});
