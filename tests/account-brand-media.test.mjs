import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import sharp from 'sharp';

registerHooks({load(url,context,next){return url.endsWith('.css')?{format:'module',source:'export {};',shortCircuit:true}:next(url,context);}});
const {loadAccountLocale}=await import('../components/account/account-locale.ts');
await loadAccountLocale('de');
const {Brand,accountCompactLogoUrl}=await import('../components/account/ui.tsx');
const {companyLogoUrl}=await import('../assets.ts');
const {I18nProvider}=await import('../i18n.ts');
const {default:DashboardShell}=await import('../components/account/DashboardShell.tsx');
const {default:DashboardSkeleton}=await import('../components/account/DashboardSkeleton.tsx');
const {AccountScene}=await import('../components/account/experience/AccountScene.tsx');
const {KrakenAuthActionView}=await import('../components/account/KrakenAuthActionPage.tsx');
const render=child=>renderToStaticMarkup(React.createElement(I18nProvider,{initialLanguage:'de'},child));

test('the 320px account logo preserves transparency and visual identity within a 15KB budget',async()=>{
 const original=readFileSync(new URL('../public/logo-kraken-azul.webp',import.meta.url));
 const compact=readFileSync(new URL('../public'+accountCompactLogoUrl,import.meta.url));
 const metadata=await sharp(compact).metadata();
 assert.equal(metadata.width,320);assert.equal(metadata.height,320);assert.equal(metadata.hasAlpha,true);
 assert.ok(compact.length<15000);assert.ok(compact.length<original.length/2);
 const expected=await sharp(original).resize({width:320,withoutEnlargement:true}).raw().toBuffer();
 const actual=await sharp(compact).raw().toBuffer();
 let squaredError=0,visibleWeight=0,alphaDifferences=0;
 for(let index=0;index<expected.length;index+=4){
  const alpha=expected[index+3]/255;
  alphaDifferences+=Number(actual[index+3]!==expected[index+3]);
  for(let channel=0;channel<3;channel++){
   squaredError+=((actual[index+channel]-expected[index+channel])*alpha)**2;
   visibleWeight+=alpha*alpha;
  }
 }
 assert.equal(alphaDifferences,0);
 const psnrVisibleDb=10*Math.log10(255**2/(squaredError/visibleWeight));
 assert.ok(psnrVisibleDb>38,`Visible-pixel PSNR: ${psnrVisibleDb.toFixed(2)} dB`);
});

test('Brand preserves its default owner output and only changes the resource when compact is explicit',()=>{
 const original=render(React.createElement(Brand));
 const compact=render(React.createElement(Brand,{compact:true}));
 assert.ok(original.includes(`src="${companyLogoUrl}"`));assert.ok(!original.includes(accountCompactLogoUrl));
 assert.ok(compact.includes(`src="${accountCompactLogoUrl}"`));assert.match(compact,/width="160" height="160"/);
 assert.equal(compact.replaceAll(accountCompactLogoUrl,companyLogoUrl),original);
});

test('only customer shells, their skeleton and the auth scenes/actions select the compact account resource',()=>{
 const session={uid:'fixture-account',role:'customer',name:'Fixture',email:'fixture@example.test',locale:'de'};
 const gateway=new Proxy({mode:'test'},{get(target,key){if(key in target)return target[key];return()=>{throw Error('Media rendering cannot invoke account or payment operations');};}});
 const shell=(role,admin)=>render(React.createElement(DashboardShell,{data:{session:{...session,role},customers:[],properties:[],bookings:[],messages:[],audit:[]},gateway,tab:admin?'cash':'invoices',admin,onNavigate(){},onSignOut:async()=>{},refresh:async()=>{},notify(){},invoiceSection:{label:'Rechnungen',content:React.createElement('p',null,'Fixture slot')}}));
 const customer=shell('customer',false);assert.ok(customer.includes(`src="${accountCompactLogoUrl}"`));
 for(const owner of [shell('admin',true),shell('admin',false)]){assert.ok(owner.includes(`src="${companyLogoUrl}"`));assert.ok(!owner.includes(accountCompactLogoUrl));}
 const skeleton=renderToStaticMarkup(React.createElement(DashboardSkeleton,{language:'de'}));assert.ok(skeleton.includes(`src="${accountCompactLogoUrl}"`));
 for(const kind of ['login','register','recovery','welcome'])assert.ok(render(React.createElement(AccountScene,{locale:'de',kind})).includes(`src="${accountCompactLogoUrl}"`));
 const action=render(React.createElement(KrakenAuthActionView,{ready:true,onSubmit(){throw Error('Rendering must not mutate an account');}}));
 assert.ok(action.includes(`src="${accountCompactLogoUrl}"`));
});
