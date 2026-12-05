import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import ts from 'typescript';

registerHooks({load(url,context,next){return url.endsWith('.css')?{format:'module',source:'export {};',shortCircuit:true}:next(url,context);}});
await import('./helpers/load-account-locales.mjs');
const {I18nProvider}=await import('../i18n.ts');
const {ChatProvider}=await import('../components/account/chat/ChatProvider.tsx');
const {default:DashboardShell,dashboardTab,personalDashboardData}=await import('../components/account/DashboardShell.tsx');
const {default:AdminDashboard}=await import('../components/account/AdminDashboard.tsx');
const {messagesShellText,personalOwnerMessagesEnabled,adminMessagesBooking}=await import('../components/account/messages-shell-copy.ts');

const snapshot={session:{uid:'local-owner',role:'admin',name:'TEST Owner',email:'owner@example.test',locale:'es'},customers:[],properties:[],bookings:[],messages:[],audit:[],contactEnquiries:[],capabilities:{allowedCheckoutOrigins:[],messages:true,emailReplies:true,payments:false,refunds:false}};
const gateway=new Proxy({mode:'test'},{get(target,key){return key in target?target[key]:()=>{throw Error('Rendering must never invoke a booking or payment operation');};}});
const client=new Proxy({},{get(){return()=>{throw Error('SSR must never load, subscribe or mutate the chat');};}});
function render(element,{connected=false,data=snapshot,language='es'}={}){
 const child=connected?React.createElement(ChatProvider,{data,client,admin:true},element):element;
 return renderToStaticMarkup(React.createElement(I18nProvider,{initialLanguage:language},child));
}
function shell(tab,extra={}){return React.createElement(DashboardShell,{data:snapshot,gateway,tab,admin:true,onNavigate(){},onSignOut:async()=>{},refresh:async()=>{},notify(){},...extra});}

test('owner personal route offers the staff inbox without treating its authenticated identity as a customer',()=>{
 assert.equal(personalOwnerMessagesEnabled(false,'admin',true),true);
 assert.equal(personalOwnerMessagesEnabled(true,'admin',true),false);
 assert.equal(personalOwnerMessagesEnabled(false,'customer',true),false);
 for(const role of ['admin','customer'])assert.equal(personalOwnerMessagesEnabled(false,role,false),false);
 for(const language of ['de','en','es','pt','it','fr']){
  const html=render(shell('home',{admin:false,ownerMessagesEntry:true}),{language});
  assert.ok(html.includes(messagesShellText(language,'ownerMessages')));
  assert.match(html,/owner-personal-messages/);
  assert.match(html,/href="(?:\/(?:en|es|pt|it|fr))?\/admin\?tab=messages"/);
  assert.doesNotMatch(html,/kr-chat-dialog|kr-chat-launcher|kr-chat-error/);
 }
 assert.equal(messagesShellText('unknown','ownerMessages'),messagesShellText('de','ownerMessages'));
});

test('Messages preserves named navigation in its compact workspace while other sections keep their full layout',()=>{
 for(const language of ['de','en','es','pt','it','fr']){
  const names=[];
  for(const tab of ['today','orders','agenda','customers','cash','messages','contacts','settings']){
   const html=render(shell(tab,{connectedMessages:true}),{connected:true,language});
   assert.match(html,/class="sidebar /);assert.match(html,/sidebar-profile/);assert.match(html,/class="admin-content"/);
   if(tab==='messages'){
    assert.match(html,/class="admin-shell is-messages-workspace"/);assert.doesNotMatch(html,/mini-calendar|admin-mobile-header/);
    assert.match(html,/messages-personal-link/);assert.match(html,/title="/);assert.match(html,/aria-label="/);
   }else{
    assert.match(html,/class="admin-shell"/);assert.match(html,/mini-calendar/);assert.match(html,/admin-mobile-header/);assert.doesNotMatch(html,/is-messages-workspace/);
   }
   assert.ok(html.includes(messagesShellText(language,'contacts')));
   const sidebar=html.slice(html.indexOf('<aside class="sidebar '),html.indexOf('</aside>'));
   const navigation=sidebar.slice(sidebar.indexOf('<nav'),sidebar.indexOf('</nav>'));
   names.push([...navigation.matchAll(/<button[^>]*><(?:svg|span)[\s\S]*?<span>([^<]+)<\/span>/g)].map(row=>row[1]));
  }
  assert.ok(names[0].length>=8);
  names.forEach(name=>assert.deepEqual(name,names[0]));
 }
 const initializing=render(shell('today',{connectedMessages:true}));
 assert.match(initializing,/Consultas de Contacto/,'navigation remains stable before chat finishes connecting');
 assert.doesNotMatch(render(shell('today',{connectedMessages:false})),/Consultas de Contacto/);
});

test('connected Messages has one inbox heading without the large page heading and keeps form enquiries separate',()=>{
 const props={data:snapshot,gateway,tab:'messages',onTabChange(){},refresh:async()=>{},notify(){}};
 const direct=render(React.createElement(AdminDashboard,props),{connected:true});
 assert.match(direct,/admin-page admin-page-messages/);assert.match(direct,/kr-chat-inbox/);
 assert.doesNotMatch(direct,/admin-page-heading/);assert.match(direct,/admin-messages-card/);assert.doesNotMatch(direct,/admin-contact-enquiries/);
 assert.equal((direct.match(/<h1\b/g)||[]).length,1,'The inbox supplies the only Messages heading');
 const contact=render(React.createElement(AdminDashboard,{...props,tab:'contacts'}),{connected:true});
 assert.match(contact,/admin-contact-enquiries/);assert.match(contact,/Consultas de Contacto/);assert.doesNotMatch(contact,/kr-chat-inbox/);
 const deniedData={...snapshot,session:{...snapshot.session,role:'customer'},contactEnquiries:[{id:'private-form',message:'STAFF SECRET'}]};
 const denied=render(React.createElement(AdminDashboard,{...props,data:deniedData,tab:'contacts'}),{data:deniedData});
 assert.doesNotMatch(denied,/admin-contact-enquiries|STAFF SECRET/);
 assert.equal(dashboardTab('?tab=contacts',true,false,true),'contacts');
 assert.equal(dashboardTab('?tab=contacts',true,false,false),'today');
 assert.equal(dashboardTab('?tab=contacts',false,false,true),'home');
});

test('owner personal projection still excludes other customers and the staff contact inbox',()=>{
 const data={...snapshot,bookings:[{id:'own-order',customerId:snapshot.session.uid,adminPresentation:{archived:true}},{id:'other-order',customerId:'another-client'}],customers:[{id:snapshot.session.uid},{id:'another-client'}],properties:[{id:'own-home',ownerId:snapshot.session.uid},{id:'other-home',ownerId:'another-client'}],messages:[{id:'own-message',bookingId:'own-order'},{id:'other-message',bookingId:'other-order'}],audit:[{bookingId:'own-order'},{bookingId:'other-order'}],contactEnquiries:[{id:'staff-form'}],adminWorkday:{queues:{unanswered:[{lastText:'Private staff queue'}]}},adminCustomers:[{id:'staff-group',internalNote:{text:'STAFF ONLY NOTE'}}]};
 const personal=personalDashboardData(data);
 assert.deepEqual(personal.bookings.map(row=>row.id),['own-order']);assert.deepEqual(personal.properties.map(row=>row.id),['own-home']);assert.deepEqual(personal.customers.map(row=>row.id),[snapshot.session.uid]);assert.deepEqual(personal.messages.map(row=>row.id),['own-message']);assert.equal(personal.audit.length,1);assert.equal(Object.hasOwn(personal,'contactEnquiries'),false);
 assert.equal(data.bookings.length,2);assert.equal(data.contactEnquiries.length,1);
 assert.equal(Object.hasOwn(personal,'adminWorkday'),false);assert.equal(Object.hasOwn(personal,'adminCustomers'),false);assert.equal(Object.hasOwn(personal.bookings[0],'adminPresentation'),false);
 assert.equal(data.adminCustomers[0].internalNote.text,'STAFF ONLY NOTE');assert.equal(data.bookings[0].adminPresentation.archived,true);
});

test('the actual booking event bridge selects only staff-authorized snapshot bookings and removes its listener',()=>{
 const source=ts.createSourceFile('AdminDashboard.tsx',readFileSync(new URL('../components/account/AdminDashboard.tsx',import.meta.url),'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const effects=[];
 function visit(node){if(ts.isCallExpression(node)&&node.expression.getText(source)==='useEffect'&&node.arguments[0]?.getText(source).includes("'kraken-chat-open-booking'"))effects.push(node.arguments[0]);ts.forEachChild(node,visit);}
 visit(source);assert.equal(effects.length,1);
 const javascript=ts.transpileModule('const install='+effects[0].getText(source)+';', {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 const listeners=new Map(),calls=[],data={...snapshot,bookings:[{id:'allowed-booking'}]};
 const window={addEventListener:(name,handler)=>listeners.set(name,handler),removeEventListener:(name,handler)=>{assert.equal(listeners.get(name),handler);listeners.delete(name);}};
 const install=runInNewContext(javascript+';install',{window,data,adminMessagesBooking,setSelectedId:id=>calls.push(['select',id]),setError:()=>{},setMessageText:()=>{},onTabChange:tab=>calls.push(['tab',tab])});
 const cleanup=install(),handle=listeners.get('kraken-chat-open-booking');assert.equal(typeof handle,'function');
 handle({detail:{bookingId:'unlisted-booking'}});handle({detail:{bookingId:42}});handle({detail:{}});assert.equal(calls.length,0);
 handle({detail:{bookingId:'allowed-booking'}});assert.deepEqual(calls,[['select','allowed-booking'],['tab','orders']]);
 data.session={...snapshot.session,role:'customer'};handle({detail:{bookingId:'allowed-booking'}});assert.equal(calls.length,2);
 cleanup();assert.equal(listeners.size,0);
});
