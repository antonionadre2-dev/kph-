import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import postcss from 'postcss';

registerHooks({load(url,context,next){return url.endsWith('.css')?{format:'module',source:'export {};',shortCircuit:true}:next(url,context);}});
await import('./helpers/load-account-locales.mjs');
const {default:DashboardShell,dashboardTabDestination,customerNavigationTabs,dashboardTab}=await import('../components/account/DashboardShell.tsx');
const {default:DashboardSkeleton}=await import('../components/account/DashboardSkeleton.tsx');
const {shellText}=await import('../components/account/dashboard-shell-copy.ts');
const {I18nProvider}=await import('../i18n.ts');
const {localizedNavigationUrl}=await import('../src/locale.ts');
const locales=['de','en','es','pt','it','fr'];
const invoiceLabels={de:'Rechnungen',en:'Invoices',es:'Facturas',pt:'Faturas',it:'Fatture',fr:'Factures'};
const data={session:{uid:'local-customer',role:'customer',name:'Synthetic Customer',email:'customer@example.test',locale:'de'},customers:[],properties:[],bookings:[],messages:[],audit:[],capabilities:{allowedCheckoutOrigins:[],invoices:true}};
const gateway=new Proxy({mode:'test'},{get(target,key){if(key in target)return target[key];return()=>{throw Error('Rendering must not invoke account or payment operations');};}});
function render(tab='invoices',locale='de',admin=false,personalOwner=false){
 const current={...data,session:{...data.session,role:admin||personalOwner?'admin':'customer'}};
 const guide=React.createElement(React.Fragment,null,React.createElement('button',{className:'ko-replay',type:'button'},'LOCAL TOUR'),React.createElement('dialog',{className:'ko-dialog'}));
 return renderToStaticMarkup(React.createElement(I18nProvider,{initialLanguage:locale},React.createElement(DashboardShell,{data:current,gateway,tab,admin,onNavigate(){},onSignOut:async()=>{},refresh:async()=>{},notify(){},guide,invoiceSection:{label:invoiceLabels[locale],content:React.createElement('p',null,'LOCAL INVOICE SLOT')}})));
}

test('customer home and administrator Today replace the previous tab in every locale',()=>{
 for(const locale of locales){
  const prefix=locale==='de'?'':'/'+locale;
  for(const tab of ['bookings','invoices','properties','account']){
   const actual=localizedNavigationUrl(dashboardTabDestination('home',false),`https://krakenpfm.ch${prefix}/dashboard?tab=${tab}`,locale);
   assert.equal(actual,prefix+'/dashboard?tab=home');
   assert.equal(dashboardTab(new URL(actual,'https://krakenpfm.ch').search,false,true),'home');
  }
 }
 for(const locale of ['de','en','es','pt','it','fr']){
  const prefix=locale==='de'?'':'/'+locale;
  for(const tab of ['messages','orders','agenda','contacts']){
   const destination=localizedNavigationUrl(dashboardTabDestination('today',true),`https://krakenpfm.ch${prefix}/admin?tab=${tab}`,locale);
   const url=new URL(destination,'https://krakenpfm.ch');
   assert.equal(url.pathname,`${prefix}/admin`);
   assert.equal(url.searchParams.get('tab'),'today','Today must replace the previous admin tab');
   assert.equal(dashboardTab(url.search,true,false,true),'today');
  }
 }
 assert.equal(dashboardTabDestination('cash',true),'/admin?tab=cash');
 assert.deepEqual(customerNavigationTabs(true).map(([id])=>id),['home','properties','bookings','invoices','account']);
 assert.deepEqual(customerNavigationTabs(false).map(([id])=>id),['home','properties','bookings','account']);
});

test('both customer navigation bars have the required order and the mobile hamburger and extra guide row are absent',()=>{
 for(const locale of locales){
  const html=render('invoices',locale);
  assert.match(html,/customer-shell customer-area-shell with-invoices/);
  assert.doesNotMatch(html,/class="mobile-menu|class="customer-guide-bar|customer-mobile-menu/);
  for(const className of ['customer-desktop-nav','customer-bottom-nav has-invoices']){
   const nav=html.match(new RegExp('<nav class="'+className+'"[^>]*>([\\s\\S]*?)</nav>'))?.[1];
   assert.ok(nav,locale+':'+className);
   const labels=[...nav.matchAll(/<button[^>]*aria-label="([^"]+)"/g)].map(match=>match[1]);
   assert.equal(labels.length,5);
   assert.equal(labels[0],shellText(locale,'home'));
   assert.equal(labels[3],invoiceLabels[locale]);
   assert.equal((nav.match(/aria-current="page"/g)||[]).length,1);
  }
  const header=html.match(/<header class="customer-header">([\s\S]*?)<\/header>/)?.[1];
  assert.ok(header);assert.doesNotMatch(header,/<select|aria-controls=|logout/);
 }
});

test('compact mobile legal footer belongs only to the customer layout and owner panel, preserving the legacy personal owner area',()=>{
 for(const locale of locales){
  for(const admin of [false,true])assert.equal((render('home',locale,admin).match(/class="account-mobile-legal"/g)||[]).length,1);
  const personal=render('home',locale,false,true);
  assert.match(personal,/class="customer-shell with-invoices"/);
  assert.doesNotMatch(personal,/account-mobile-legal/);
 }
});

test('customer preferences hold display language, logout and replay while the guide remains mounted on other tabs',()=>{
 for(const locale of locales){
  const account=render('account',locale),other=render('invoices',locale);
  assert.match(account,/customer-account-tools is-account/);
  assert.ok(account.includes(shellText(locale,'displayLanguage')));
  assert.match(account,/class="customer-guide-slot"/);
  assert.match(account,/LOCAL TOUR/);
  assert.match(other,/class="customer-account-tools"/);
  assert.match(other,/LOCAL TOUR/);
  assert.doesNotMatch(other,/customer-display-language/);
 }
 assert.equal(shellText('unsupported','home'),'Startseite');
});

test('administrator shell keeps its sidebar, menu order and original language controls',()=>{
 const html=render('cash','de',true);
 assert.match(html,/class="admin-shell"/);
 assert.doesNotMatch(html,/customer-area-shell|customer-account-tools|customer-display-language/);
 assert.match(html,/class="admin-mobile-header"/);
 assert.match(html,/class="account-language"/);
 const nav=html.match(/<aside[^>]*>[\s\S]*?<nav[^>]*>([\s\S]*?)<\/nav>/)?.[1];
 assert.ok(nav);
 const labels=[...nav.matchAll(/<button[^>]*>[\s\S]*?<span>([^<]+)<\/span><\/button>/g)].map(match=>match[1]);
 assert.deepEqual(labels,['Heute','Aufträge','Agenda','Kunden','Kasse','Nachrichten','Einstellungen']);
});

test('loading previews have matching customer geometry and expose no payment, mutation or fake login controls',()=>{
 const preview={uid:'local-customer',savedAt:1,name:'<Local Customer>',locale:'es',homes:[{id:'local-home',name:'Local test home',city:'Schaffhausen',rooms:2.5,areaM2:65}],nextService:{reference:'NOT-A-PUBLIC-CONTROL',service:'moveout',requestedStart:'2026-12-17T10:00:00+01:00',confirmedStart:null,status:'requested'}};
 for(const locale of locales){
  const html=renderToStaticMarkup(React.createElement(DashboardSkeleton,{language:locale,preview}));
  assert.match(html,/aria-busy="true"/);assert.match(html,/data-dashboard-preview="cached"/);
  assert.match(html,/&lt;Local Customer&gt;/);assert.match(html,/Local test home/);
  assert.ok(html.includes(shellText(locale,'updating')));
  assert.match(html,/customer-skeleton-next/);assert.match(html,/customer-skeleton-homes/);
  assert.doesNotMatch(html,/<button|<input|<select|<form|NOT-A-PUBLIC-CONTROL|CHF|Payrexx|IBAN|paymentStatus|PricingVersion/);
 }
 const empty=renderToStaticMarkup(React.createElement(DashboardSkeleton,{language:'de'}));
 assert.match(empty,/data-dashboard-preview="empty"/);assert.doesNotMatch(empty,/Local test home|&lt;Local Customer&gt;/);
});

test('responsive overrides are scoped to the customer shell and reserve safe-area navigation and short-screen geometry',()=>{
 const source=readFileSync(new URL('../components/account/dashboard-shell-updates.css',import.meta.url),'utf8');
 postcss.parse(source).walkRules(rule=>{for(const selector of rule.selectors)assert.ok(selector.trim().startsWith('.kr-account .customer-area-shell'),selector);});
 assert.match(source,/env\(safe-area-inset-bottom,0px\)/);
 assert.match(source,/@media\(max-height:500px\)/);
 assert.match(source,/--customer-nav-height:88px/);
 assert.match(source,/min-height:44px/);
 assert.match(source,/customer-account-tools:not\(\.is-account\) \.ko-replay\{display:none\}/);
 assert.doesNotMatch(source,/\.ko-dialog\{display:none/);
});
