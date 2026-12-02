import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

registerHooks({load(url,context,next){return url.endsWith('.css')?{format:'module',source:'export {};',shortCircuit:true}:next(url,context);}});
const {default:AccountEntryLink}=await import('../components/account/AccountEntryLink.tsx');
const {ACCOUNT_LOCALES,loadAccountLocale,hasAccountLocale}=await import('../components/account/account-locale.ts');
const render=language=>renderToStaticMarkup(React.createElement(AccountEntryLink,{language}));
const freshBrowser=Object.fromEntries(ACCOUNT_LOCALES.map(locale=>[locale,render(locale)]));
assert.ok(ACCOUNT_LOCALES.every(locale=>!hasAccountLocale(locale)));
await Promise.all(ACCOUNT_LOCALES.map(loadAccountLocale));

test('preloaded server and fresh-browser account entries have identical first-render markup in six languages',()=>{
  for(const locale of ACCOUNT_LOCALES){
    const server=render(locale);
    assert.equal(server,freshBrowser[locale],locale+' must not choose a different element when the locale is already loaded');
    assert.match(server,/^<a class="kr-account-entry"/);
    assert.doesNotMatch(server,/kr-account-entry-menu|ka-account-trigger|data-account-state/);
  }
});

test('a neutral plain entry leads guests to sign in rather than duplicating their protected dashboard link',()=>{
  for(const locale of ACCOUNT_LOCALES){
    const html=renderToStaticMarkup(React.createElement(AccountEntryLink,{language:locale,plain:true}));
    assert.match(html,new RegExp('href="'+(locale==='de'?'':'/'+locale)+'/login"'));
    assert.doesNotMatch(html,/href="[^\"]*\/dashboard/);
  }
});
