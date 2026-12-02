import test from 'node:test';
import assert from 'node:assert/strict';
import {necessaryCookieCopy,readCookieAcknowledgement,saveCookieAcknowledgement} from '../src/privacy/necessary-cookies';

test('essential-storage notice is localized in every supported language and defaults to German',()=>{
  const messages=new Set<string>();
  for(const locale of ['de','en','es','pt','it','fr']){
    const copy=necessaryCookieCopy(locale);
    assert.ok(copy.message&&copy.learnMore&&copy.acknowledge);
    assert.deepEqual(necessaryCookieCopy(locale+'-CH'),copy);
    messages.add(copy.message);
  }
  assert.equal(messages.size,6);
  assert.equal(necessaryCookieCopy('unsupported').message,'Diese Website verwendet nur technisch notwendige Cookies – keine Analyse, keine Werbung.');
});

test('acknowledgement persists only its own flag and retires the former tracking-category preference object',()=>{
  const values=new Map<string,string>([['kraken_cookie_consent','{"necessary":true,"analytics":true,"marketing":true}']]);
  const storage={getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>{values.set(key,value);},removeItem:(key:string)=>{values.delete(key);}};
  assert.equal(readCookieAcknowledgement(storage),false);
  assert.equal(values.has('kraken_cookie_consent'),false);
  saveCookieAcknowledgement(storage);
  assert.equal(readCookieAcknowledgement(storage),true);
  assert.deepEqual([...values],[['kraken_necessary_cookies_ack_v1','1']]);
});
