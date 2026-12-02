import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

registerHooks({load(url,context,next){return url.endsWith('.css')?{format:'module',source:'export {};',shortCircuit:true}:next(url,context);}});
const {ACCOUNT_LOCALES,loadAccountLocale,hasAccountLocale,getAccountCatalog,normalizeAccountLocale,accountPrivateMetadata}=await import('../components/account/account-locale.ts');
const {AccountLocaleBoundary}=await import('../components/account/AccountLocaleBoundary.tsx');
const {accountText}=await import('../components/account/copy.ts');
const {customerText,customerCopySources,customerError}=await import('../components/account/customerCopy.ts');
const {authCopy}=await import('../components/account/experience/auth.copy.ts');
const {onboardingCopy}=await import('../components/account/onboarding/onboarding.copy.ts');
const {invoicePanelText}=await import('../components/account/invoice-test-copy.ts');
const {invoiceAccountText}=await import('../components/account/invoice-account-copy.ts');
const {shellText}=await import('../components/account/dashboard-shell-copy.ts');
const {statusLabel}=await import('../components/account/ui.tsx');
const {SIGN_IN_HELP_COPY,signInHelpText}=await import('../src/auth/sign-in-help.ts');
const {EMAIL_ACTION_COPY,emailActionText}=await import('../src/auth/email-action-copy.ts');
const {onboardingPreferenceNotice}=await import('../src/dashboard/onboarding.ts');
const {getPageSeo}=await import('../src/seo/metadata.ts');
const fixture=JSON.parse(readFileSync(new URL('./fixtures/account-locale-copy-hashes.json',import.meta.url),'utf8'));
const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])):value;
const hash=value=>createHash('sha256').update(JSON.stringify(stable(value))).digest('hex');
const render=(language,child='CHILD CONTENT',fallback)=>renderToStaticMarkup(React.createElement(AccountLocaleBoundary,{language,fallback},child));

// Capture first-paint state before loading any catalogue. These fixtures do not call auth or business APIs.
const emptyFlags=ACCOUNT_LOCALES.map(hasAccountLocale);
const unloadedFrench=render('fr');
const nativeFallback=render('es',undefined,React.createElement('a',{href:'/es/dashboard'},'Mi Kraken'));
const pending=loadAccountLocale('es-CH'),samePending=loadAccountLocale(' ES ');
await pending;
const spanishFlags=Object.fromEntries(ACCOUNT_LOCALES.map(locale=>[locale,hasAccountLocale(locale)]));
const stillFrench=render('fr'),loadedSpanish=render('es');
await Promise.all(ACCOUNT_LOCALES.map(loadAccountLocale));

test('the first render waits for the selected language without rendering foreign copy or protected children',()=>{
 assert.deepEqual(emptyFlags,[false,false,false,false,false,false]);
 assert.match(unloadedFrench,/Chargement de la langue/);assert.match(unloadedFrench,/aria-busy="true"/);
 assert.doesNotMatch(unloadedFrench,/CHILD CONTENT|Sprache wird geladen|Loading language/);
 assert.equal(nativeFallback,'<a href="/es/dashboard">Mi Kraken</a>');
 assert.doesNotMatch(stillFrench,/CHILD CONTENT/);assert.equal(loadedSpanish,'CHILD CONTENT');
});

test('concurrent regional and exact requests share one selected import and do not load German or other languages',()=>{
 assert.equal(pending,samePending);assert.deepEqual(spanishFlags,{de:false,en:false,es:true,pt:false,it:false,fr:false});
 assert.equal(normalizeAccountLocale(' PT_br '),'pt');assert.equal(normalizeAccountLocale('unknown'),'de');
 assert.equal(normalizeAccountLocale(null),'de');assert.equal(getAccountCatalog('unknown'),getAccountCatalog('de'));
});

test('every split namespace is byte-for-byte equivalent in meaning to the original six dictionaries',()=>{
 for(const locale of ACCOUNT_LOCALES){
  const catalog=getAccountCatalog(locale);assert.equal(hash(catalog),fixture[locale].sha256,locale);
  for(const [namespace,snapshot]of Object.entries(fixture[locale].namespaces)){
   assert.equal(hash(catalog[namespace]),snapshot.sha256,`${locale}/${namespace}`);
   assert.equal(Object.keys(catalog[namespace]).length,snapshot.keys,`${locale}/${namespace} key count`);
  }
 }
});

test('all chosen catalogues contain the complete German key set, including nested screens and onboarding steps',()=>{
 function sameKeys(expected,actual,path){
  if(Array.isArray(expected)){assert.equal(actual.length,expected.length,path);expected.forEach((value,index)=>sameKeys(value,actual[index],path+'/'+index));}
  else if(expected&&typeof expected==='object'){assert.deepEqual(Object.keys(actual).sort(),Object.keys(expected).sort(),path);for(const key of Object.keys(expected))sameKeys(expected[key],actual[key],path+'/'+key);}
  else assert.equal(typeof actual,typeof expected,path);
 }
 for(const locale of ACCOUNT_LOCALES)sameKeys(getAccountCatalog('de'),getAccountCatalog(locale),locale);
});

test('existing public copy APIs resolve exactly to their selected namespace with unchanged service and error dispatch',()=>{
 for(const locale of ACCOUNT_LOCALES){
  const copy=getAccountCatalog(locale);
  for(const [key,value]of Object.entries(copy.account))assert.equal(accountText(locale,key),value,`${locale}/account/${key}`);
  for(const source of customerCopySources)assert.equal(customerText(locale,source),copy.customer[source],`${locale}/${source}`);
  assert.equal(authCopy[locale],copy.auth);assert.equal(onboardingCopy[locale],copy.onboarding);
  for(const [key,value]of Object.entries(copy.invoicePanel))assert.equal(invoicePanelText(locale,key),value);
  for(const [key,value]of Object.entries(copy.invoiceAccount))assert.equal(invoiceAccountText(locale,key),value);
  for(const [key,value]of Object.entries(copy.shell))assert.equal(shellText(locale,key),value);
  for(const [key,value]of Object.entries(copy.signInHelp))assert.equal(signInHelpText(locale,key),value);
  for(const [key,value]of Object.entries(copy.emailAction))assert.equal(emailActionText(locale,key),value);
  assert.equal(onboardingPreferenceNotice[locale],copy.onboardingNotice.syncError);
  for(const [key,value]of Object.entries(copy.status)){const [kind,status]=key.split('.');assert.equal(statusLabel(kind,status,locale),value);}
  assert.equal(customerError(new Error('PRIVATE UNKNOWN SERVER RESPONSE'),source=>customerText(locale,source)),customerText(locale,'No se ha podido completar la operación. Revisa los datos e inténtalo de nuevo.'));
 }
 assert.equal(customerText('es','Tienes {name}',{name:'Tu nombre'}),'Tiene Tu nombre');
 assert.equal(customerText('unsupported','Mis encargos'),customerText('de','Mis encargos'));
 assert.equal(invoicePanelText('es-CH','invoice'),invoicePanelText('de','invoice'));
 assert.equal(invoiceAccountText('es-CH','invoices'),invoiceAccountText('de','invoices'));
 assert.equal(statusLabel('unknown','unknown','es'),accountText('es','unknown'));
 for(const [namespace,rows]of [['signInHelp',SIGN_IN_HELP_COPY],['emailAction',EMAIL_ACTION_COPY]])for(const [key,values]of Object.entries(rows))assert.deepEqual(values,ACCOUNT_LOCALES.map(locale=>getAccountCatalog(locale)[namespace][key]));
});

test('private route head copy preserves the exact existing SEO title and description in each locale',()=>{
 for(const locale of ACCOUNT_LOCALES)for(const route of ['/login','/register','/dashboard']){
  const previous=getPageSeo(route,locale);assert.deepEqual(accountPrivateMetadata(locale,route),{title:previous.title,description:previous.description});
 }
});

test('the browser registry only imports literal per-language modules dynamically and wrapper types have no runtime data import',()=>{
 const source=readFileSync(new URL('../components/account/account-locale.ts',import.meta.url),'utf8');
 for(const locale of ACCOUNT_LOCALES)assert.ok(source.includes(`()=>import('./locales/${locale}.ts')`));
 assert.doesNotMatch(source,/^import\s+(?!type\b).*from\s+['"].*\/locales\//m);
 for(const file of ['copy.ts','customerCopy.ts','experience/auth.copy.ts','onboarding/onboarding.copy.ts','invoice-test-copy.ts','invoice-account-copy.ts','dashboard-shell-copy.ts','ui.tsx']){
  const wrapper=readFileSync(new URL('../components/account/'+file,import.meta.url),'utf8');
  assert.doesNotMatch(wrapper,/^import\s+(?!type\b).*from\s+['"].*\/locales\//m,file);
  assert.ok(wrapper.length<14000,file+' must not retain the six-column dictionaries');
 }
});
