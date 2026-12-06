import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
registerHooks({load(url,context,next){return url.endsWith('.css')?{format:'module',source:'export {};',shortCircuit:true}:next(url,context);}});
const {default:PaymentBrands}=await import('../components/PaymentBrands.tsx');
const render=policy=>renderToStaticMarkup(React.createElement(PaymentBrands,{policy}));
test('only runtime-offered public brand artwork appears and dimensions are stable',()=>{
 const paymentBrands=['twint','visa','mastercard','post-finance-pay','apple-pay','google-pay','klarna','american-express','invoice'].map(id=>({id,label:id}));
 const ready={onlineCheckoutOffered:true,paymentReady:true,paymentBrands};
 const html=render(ready);assert.equal((html.match(/<img /g)||[]).length,6);assert.doesNotMatch(html,/klarna|american-express|invoice\.svg/);assert.equal((html.match(/width="60" height="40"/g)||[]).length,6);
 for(const policy of [undefined,{...ready,paymentReady:false},{...ready,onlineCheckoutOffered:false},{...ready,paymentBrands:[]},{...ready,paymentBrands:'bad'},{...ready,paymentBrands:[null,{}, {id:'invoice'}]}])assert.equal(render(policy),'');
});
