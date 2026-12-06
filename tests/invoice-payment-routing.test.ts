import test from 'node:test';
import assert from 'node:assert/strict';
import {parseInvoicePaymentPath,invoicePaymentPath,isInvoicePaymentLocator,invoicePaymentLoginReturn} from '../src/invoicing/payment-page-path.ts';
import {parsePath} from '../src/routing/router.ts';
import {getRouteDisposition} from '../src/routing/route-policy.ts';
import {publicHref} from '../src/routing/site-paths.ts';
import {getPageSeo} from '../src/seo/metadata.ts';
import {clientSeoState} from '../src/seo/client-state.ts';
import {isPrivateUrl,renderRobotsTxt} from '../src/seo/crawl-policy.ts';
import {needsAuthSession} from '../src/auth/access.ts';
import {getSitemapUrls} from '../scripts/generate-sitemap.mjs';
const locator='ab01'.repeat(100);

test('all six explicit-language invoice payment routes are private200 without redirecting or rewriting the locator',()=>{
 for(const locale of ['de','en','es','pt','it','fr']){
  const path=invoicePaymentPath(locale,locator);
  assert.equal(path,`/${locale}/zahlung/${locator}`);assert.deepEqual(parseInvoicePaymentPath(path),{language:locale,locator});
  assert.deepEqual(getRouteDisposition(path),{status:200});assert.equal(parsePath(path).page,'invoice-payment');assert.equal(needsAuthSession(path),true);
  assert.equal(publicHref(path,locale),path);assert.equal(isPrivateUrl(path),true);
  const server=getPageSeo(path+'?payment=success'),client=clientSeoState(path+'?payment=success');
  for(const meta of [server,client]){assert.equal(meta.indexable,false);assert.equal(meta.robots,'noindex, nofollow');assert.ok(!meta.canonical.includes(locator));}
  assert.equal(server.hreflangs.length,0);assert.equal(server.structuredData.length,0);
  assert.ok(renderRobotsTxt('https://krakenpfm.ch').includes(`Disallow: /${locale}/zahlung`));
 }
 assert.ok(getSitemapUrls().every((url:string)=>!url.includes('/zahlung')));
});

test('malformed encoded, uppercase and out-of-bound capabilities cannot enter a valid private payment route',()=>{
 assert.equal(isInvoicePaymentLocator('a1'.repeat(40)),true);assert.equal(isInvoicePaymentLocator('a1'.repeat(2048)),true);
 for(const invalid of ['a1'.repeat(39),'a1'.repeat(2049),'A1'.repeat(40),'a'.repeat(81),'a1'.repeat(39)+'zz'])assert.equal(isInvoicePaymentLocator(invalid),false);
 for(const path of ['/es/zahlung/'+locator.toUpperCase(),'/es/zahlung/'+locator+'%2fextra','/es/zahlung/'+locator+'/extra','/es/zahlung/short','/zahlung/'+locator]){
  assert.equal(parseInvoicePaymentPath(path),null);assert.equal(parsePath(path).page,'404');assert.equal(getRouteDisposition(path).status,404);assert.equal(getPageSeo(path).indexable,false);
 }
});

test('changing language preserves opaque capability and login return is restricted to that private route',()=>{
 const path=invoicePaymentPath('es',locator);
 assert.equal(publicHref(path+'?payment=failed','de'),'/de/zahlung/'+locator+'?payment=failed');
 assert.equal(invoicePaymentLoginReturn(path),path);
 for(const value of ['https://krakenpfm.ch'+path,'https://attacker.invalid'+path,'//attacker.invalid'+path,path+'?next=https://attacker.invalid',path+'#access=secret','/es/dashboard'])assert.equal(invoicePaymentLoginReturn(value),null);
});
