import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { DashboardData, Gateway, PageProps } from '../../src/dashboard/types';
import { useTranslation } from '../../i18n';
import { publicHref } from '../../src/routing/site-paths';
import { Brand, Icon } from './ui';
import { accountLocale, accountText, type AccountKey } from './copy';
import CustomerDashboard from './CustomerDashboard';
import {ChatUnreadBadge} from './chat/ChatContext';
import {useKrakenChat} from './chat/ChatContext';
import {Inbox} from 'lucide-react';
import { shellText,customerNavText } from './dashboard-shell-copy';
import {messagesShellText} from './messages-shell-copy';
import {chatText} from '../../src/chat/copy';
import MinimalAccountFooter from './MinimalAccountFooter';
import './dashboard.css';
import './dashboard-shell-updates.css';
import './chat-shell.css';
import './mobile-shell.css';

// Owner-only views and their copy never enter the customer route's initial graph.
const AdminDashboard=lazy(()=>import('./AdminDashboard'));

export const customerTabs=[['home','home','home'],['properties','properties','home'],['bookings','bookings','orders'],['account','account','user']] as const;
export const adminTabs=[['today','today','home'],['orders','orders','orders'],['agenda','agenda','calendar'],['customers','customers','customers'],['cash','cash','cash'],['messages','messages','mail'],['settings','settings','settings']] as const;
/** An explicit home tab replaces an inherited query instead of preserving it. */
export function dashboardTabDestination(value:string,admin:boolean){return `${admin?'/admin':'/dashboard'}?tab=${encodeURIComponent(value)}`;}
export function customerNavigationTabs(invoicesEnabled=false,chatEnabled=false){return [customerTabs[0],customerTabs[1],customerTabs[2],...(invoicesEnabled?[['invoices','bookings','cash'] as const]:[]),...(chatEnabled?[['chat','messages','mail'] as const]:[]),customerTabs[3]];}
export function dashboardTab(search:string,admin:boolean,invoicesEnabled=false,connectedMessages=false){const requested=new URLSearchParams(search).get('tab');if(admin&&connectedMessages&&requested==='contacts')return'contacts';if(!admin&&invoicesEnabled&&requested==='invoices')return'invoices';const tabs=admin?adminTabs:customerTabs;return tabs.find(item=>item[0]===requested)?.[0]||(admin?'today':'home');}
/** The owner can also use a personal area without mixing in other customers. */
export function personalDashboardData(data:DashboardData):DashboardData{
  const uid=data.session.uid,bookings=data.bookings.filter(booking=>booking.customerId===uid).map(({adminPresentation:_staffPresentation,...booking})=>booking),ids=new Set(bookings.map(booking=>booking.id));
  const {contactEnquiries:_staffContactInbox,adminAlerts:_staffAlerts,adminWorkday:_staffWorkday,adminCustomers:_staffCustomers,...personal}=data;
  return {...personal,properties:data.properties.filter(property=>property.ownerId===uid),bookings,customers:data.customers.filter(customer=>customer.id===uid),messages:data.messages.filter(message=>ids.has(message.bookingId)),audit:data.audit.filter(event=>ids.has(event.bookingId)&&!['archive','unarchive'].includes(event.action))};
}
export function AccountLanguageSelector({displayLabel=false}:{displayLabel?:boolean}={}){const {language,setLanguage}=useTranslation(),label=displayLabel?shellText(language,'displayLanguage'):accountText(language,'language');return <label className={'account-language-label'+(displayLabel?' customer-display-language':'')}><span className={displayLabel?'':'sr-only'}>{label}</span><select className="account-language" aria-label={label} value={accountLocale(language)} onChange={event=>setLanguage(event.target.value as any)}>{['de','en','es','fr','it','pt'].map(locale=><option key={locale} value={locale}>{locale.toUpperCase()}</option>)}</select></label>;}
function CalendarMini(){
  const {language}=useTranslation(),t=(key:AccountKey)=>accountText(language,key);
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en',{timeZone:'Europe/Zurich',year:'numeric',month:'numeric',day:'numeric'}).formatToParts(new Date()).map(part=>[part.type,part.value]));
  const today={year:Number(parts.year),month:Number(parts.month)-1,day:Number(parts.day)};
  const [month,setMonth]=useState(()=>new Date(Date.UTC(today.year,today.month,1)));
  const year=month.getUTCFullYear(),number=month.getUTCMonth(),offset=(month.getUTCDay()+6)%7,count=new Date(Date.UTC(year,number+1,0)).getUTCDate();
  return <section className="mini-calendar"><h3>{t('agenda')}</h3><div className="calendar-month"><button className="icon-button" type="button" aria-label={t('previousMonth')} onClick={()=>setMonth(new Date(Date.UTC(year,number-1,1)))}><Icon name="right" className="rotate-180" size={18}/></button><span>{new Intl.DateTimeFormat(accountLocale(language),{month:'long',year:'numeric',timeZone:'UTC'}).format(month)}</span><button className="icon-button" type="button" aria-label={t('nextMonth')} onClick={()=>setMonth(new Date(Date.UTC(year,number+1,1)))}><Icon name="right" size={18}/></button></div><div className="calendar-grid">{Array.from({length:7},(_,index)=><span className="calendar-day-name" key={'name'+index}>{new Intl.DateTimeFormat(accountLocale(language),{weekday:'narrow',timeZone:'UTC'}).format(new Date(Date.UTC(2026,0,5+index)))}</span>)}{Array.from({length:offset},(_,index)=><span key={'blank'+index}/>)}{Array.from({length:count},(_,index)=><span key={index} className={year===today.year&&number===today.month&&index+1===today.day?'calendar-highlight':''}>{index+1}</span>)}</div></section>;
}
type ShellProps=Omit<PageProps,'onTabChange'> & {admin:boolean;connectedMessages?:boolean;ownerMessagesEntry?:boolean;onNavigate:(path:string)=>void;onSignOut:()=>Promise<void>;guide?:React.ReactNode;contentRef?:React.RefObject<HTMLElement|null>;invoiceSection?:{label:string;content:React.ReactNode}};
export default function DashboardShell({data,gateway,tab,admin,connectedMessages,ownerMessagesEntry=false,onNavigate,onSignOut,refresh,notify,guide,contentRef,invoiceSection}:ShellProps){
  const {language}=useTranslation(),t=(key:AccountKey)=>accountText(language,key),[mobileOpen,setMobileOpen]=useState(false),menuRef=useRef<HTMLButtonElement>(null),workspaceRef=useRef<HTMLDivElement>(null),sidebarRef=useRef<HTMLElement>(null);
  const chat=useKrakenChat(),hasMessages=connectedMessages??Boolean(chat);
  const closeMobileMenu=()=>{setMobileOpen(false);menuRef.current?.focus({preventScroll:true});};
  const customerUi=!admin&&data.session.role==='customer';
  const messagesWorkspace=admin&&data.session.role==='admin'&&tab==='messages'&&chat?.admin===true;
  useEffect(()=>{
    if(!messagesWorkspace)return;
    const shell=workspaceRef.current,viewport=window.visualViewport,touch=window.matchMedia('(pointer:coarse)');
    const resize=()=>{if(!shell)return;const constrained=touch.matches&&Boolean(viewport)&&(viewport!.offsetTop>0||viewport!.height<innerHeight-80);shell.dataset.viewportConstrained=String(constrained);if(constrained){shell.style.setProperty('--kr-owner-chat-height',Math.round(viewport!.height)+'px');shell.style.setProperty('--kr-owner-chat-top',Math.round(viewport!.offsetTop)+'px');}else{shell.style.removeProperty('--kr-owner-chat-height');shell.style.removeProperty('--kr-owner-chat-top');}};
    document.body.classList.add('kraken-messages-workspace');resize();viewport?.addEventListener('resize',resize);viewport?.addEventListener('scroll',resize);window.addEventListener('resize',resize);window.addEventListener('orientationchange',resize);touch.addEventListener('change',resize);
    return()=>{document.body.classList.remove('kraken-messages-workspace');viewport?.removeEventListener('resize',resize);viewport?.removeEventListener('scroll',resize);window.removeEventListener('resize',resize);window.removeEventListener('orientationchange',resize);touch.removeEventListener('change',resize);if(shell){delete shell.dataset.viewportConstrained;shell.style.removeProperty('--kr-owner-chat-height');shell.style.removeProperty('--kr-owner-chat-top');}};
  },[messagesWorkspace]);
  useEffect(()=>{if(!ownerMessagesEntry)return;const existed=document.body.classList.contains('kraken-live-chat-active');document.body.classList.add('kraken-live-chat-active');return()=>{if(!existed)document.body.classList.remove('kraken-live-chat-active');};},[ownerMessagesEntry]);
  // The host supplies both authorized data and content. Without this explicit
  // integration the published dashboard keeps its existing sections unchanged.
  const tabs=admin?hasMessages?[...adminTabs.slice(0,6),['contacts','messages','mail'] as const,...adminTabs.slice(6)]:adminTabs:customerUi?customerNavigationTabs(Boolean(invoiceSection),hasMessages):invoiceSection?[...customerTabs,['invoices','bookings','cash'] as const]:customerTabs;
  const changeTab=(value:string)=>{setMobileOpen(false);onNavigate(dashboardTabDestination(value,admin));};
  useEffect(()=>{setMobileOpen(false);},[tab,admin]);
  useEffect(()=>{
    if(!mobileOpen)return;
    const drawer:HTMLElement|null=admin?sidebarRef.current:null,previousOverflow=document.body.style.overflow;
    const controls=()=>drawer?Array.from(drawer.querySelectorAll<HTMLElement>('a[href],button:not(:disabled),select:not(:disabled),[tabindex="0"]')).filter(node=>node.getClientRects().length>0):[];
    if(drawer)document.body.style.overflow='hidden';
    const frame=requestAnimationFrame(()=>{if(drawer&&!document.querySelector('dialog[open]'))(drawer.querySelector<HTMLElement>('nav button[aria-current="page"]')||controls()[0])?.focus();});
    const close=(event:KeyboardEvent)=>{
      // A native confirmation owns focus and Escape while it is above the drawer.
      if(document.querySelector('dialog[open]'))return;
      if(event.key==='Escape'){event.preventDefault();closeMobileMenu();return;}
      if(event.key!=='Tab'||!drawer)return;
      const items=controls(),first=items[0],last=items.at(-1);if(!first||!last)return;
      if(event.shiftKey&&(document.activeElement===first||!drawer.contains(document.activeElement))){event.preventDefault();last.focus();}
      else if(!event.shiftKey&&(document.activeElement===last||!drawer.contains(document.activeElement))){event.preventDefault();first.focus();}
    };
    window.addEventListener('keydown',close);
    return()=>{cancelAnimationFrame(frame);window.removeEventListener('keydown',close);if(drawer)document.body.style.overflow=previousOverflow;requestAnimationFrame(()=>{if(!document.querySelector('dialog[open]'))menuRef.current?.focus({preventScroll:true});});};
  },[mobileOpen,admin]);
  useEffect(()=>{if(!admin)return;const media=window.matchMedia('(max-width:900px)'),resize=()=>{if(!media.matches)setMobileOpen(false);};media.addEventListener('change',resize);return()=>media.removeEventListener('change',resize);},[admin]);
  const initials=data.session.name.trim().split(/\s+/).map(value=>value[0]).slice(0,2).join('')||data.session.email[0]||'K';
  const profile=<div className="profile-chip"><span className="avatar" aria-hidden="true">{initials}</span><span><b>{data.session.name||data.session.email}</b><small>{t(admin||ownerMessagesEntry?'owner':'customer')}</small></span></div>;
  const tourNavIds:Record<string,string>={home:'new-request',properties:'homes',bookings:'orders',invoices:'invoices',chat:'chat',account:'account'};
  const nav=()=>tabs.map(([id,label,icon])=>{const name=id==='contacts'?messagesShellText(language,'contacts'):id==='chat'?chatText(language,'title'):id==='invoices'?invoiceSection!.label:customerUi&&id==='home'?shellText(language,'home'):t(label);return <button key={id} type="button" data-kraken-tour={customerUi?'nav-'+tourNavIds[id]:undefined} className={tab===id?'active':''} aria-current={tab===id?'page':undefined} aria-label={messagesWorkspace||customerUi?name:undefined} title={messagesWorkspace?name:undefined} aria-haspopup={id==='chat'?'dialog':undefined} aria-controls={id==='chat'?'kraken-customer-chat':undefined} disabled={id==='chat'&&!chat} onClick={()=>id==='chat'?chat?.open():changeTab(id)}>{id==='contacts'?<Inbox size={20} strokeWidth={1.8} aria-hidden="true"/>:<Icon name={icon}/>}<span className={customerUi?'customer-nav-full':undefined}>{name}</span>{customerUi&&<span className="customer-nav-short">{customerNavText(language,id)||name}</span>}{(id==='messages'||id==='chat')&&<ChatUnreadBadge/>}</button>;});
  return <><a className="skip-link" href="#account-main">{t('skip')}</a><div ref={workspaceRef} style={customerUi?{'--customer-nav-count':tabs.length} as React.CSSProperties:undefined} className={admin?'admin-shell'+(messagesWorkspace?' is-messages-workspace':''):'customer-shell'+(customerUi?' customer-area-shell':'')+(invoiceSection?' with-invoices':'')}>
    {admin?<aside ref={sidebarRef} className={`sidebar ${mobileOpen?'open':''}`} id="account-mobile-menu" role={mobileOpen?'dialog':undefined} aria-modal={mobileOpen?true:undefined} aria-label={mobileOpen?t('owner'):undefined}><div className="sidebar-mobile-heading"><span>{t('owner')}</span><button className="icon-button" type="button" aria-label={t('close')} onClick={closeMobileMenu}><Icon name="close"/></button></div><Brand href={publicHref('/admin',language)} compact={messagesWorkspace}/><nav aria-label={t('owner')}>{nav()}</nav>{!messagesWorkspace&&<CalendarMini/>}<div className="sidebar-profile">{profile}<button className="icon-button" type="button" onClick={()=>void onSignOut()} aria-label={t('logout')} title={messagesWorkspace?t('logout'):undefined}><Icon name="logout"/></button></div><AccountLanguageSelector/><a className={messagesWorkspace?'messages-personal-link':undefined} title={messagesWorkspace?t('space'):undefined} aria-label={messagesWorkspace?t('space'):undefined} href={publicHref('/dashboard',language)} onClick={event=>{if(event.button===0&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey){event.preventDefault();onNavigate('/dashboard');}}}>{messagesWorkspace?<Icon name="user"/>:t('space')}</a></aside>:<header className="customer-header"><Brand light compact={customerUi}/><nav className="customer-desktop-nav" aria-label={t('space')}>{nav()}</nav><div className="header-profile">{!customerUi&&<AccountLanguageSelector/>}{profile}{!customerUi&&<button className="icon-button" type="button" onClick={()=>void onSignOut()} aria-label={t('logout')}><Icon name="logout"/></button>}</div>{!customerUi&&<button ref={menuRef} className="mobile-menu icon-button" type="button" aria-controls="account-mobile-menu" aria-expanded={mobileOpen} aria-label={t(mobileOpen?'close':'menu')} onClick={()=>setMobileOpen(!mobileOpen)}><Icon name={mobileOpen?'close':'menu'}/></button>}</header>}
    {admin&&!messagesWorkspace&&<header className="admin-mobile-header"><Brand href={publicHref('/admin',language)}/><AccountLanguageSelector/><button ref={menuRef} type="button" className="icon-button" aria-controls="account-mobile-menu" aria-expanded={mobileOpen} aria-label={t(mobileOpen?'close':'menu')} onClick={()=>setMobileOpen(!mobileOpen)}><Icon name={mobileOpen?'close':'menu'}/></button></header>}
    {mobileOpen&&<button className="menu-backdrop" type="button" aria-label={t('close')} onClick={closeMobileMenu}/>}
    {!admin&&mobileOpen&&<nav id="account-mobile-menu" className="customer-mobile-menu" aria-label={t('menu')}>{nav()}<AccountLanguageSelector/>{data.session.role==='admin'&&<button type="button" onClick={()=>onNavigate('/admin')}><Icon name="shield"/>{t('owner')}</button>}<button type="button" onClick={()=>void onSignOut()}><Icon name="logout"/>{t('logout')}</button></nav>}
    {!admin&&!customerUi&&guide&&<div className="customer-guide-bar">{guide}</div>}
    <main id="account-main" ref={contentRef} tabIndex={-1} inert={admin&&mobileOpen?true:undefined} className={admin?'admin-content':'customer-content'}>
      {ownerMessagesEntry&&<div className="owner-personal-messages"><a href={publicHref('/admin?tab=messages',language)} onClick={event=>{if(event.button===0&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey){event.preventDefault();onNavigate('/admin?tab=messages');}}}><Icon name="mail"/>{messagesShellText(language,'ownerMessages')}</a></div>}
      {customerUi&&<div className={'customer-account-tools'+(tab==='account'?' is-account':'')} role={tab==='account'?'region':undefined} aria-label={tab==='account'?shellText(language,'preferences'):undefined}>
        <div className="customer-account-tool-actions">{tab==='account'&&<><h2>{shellText(language,'preferences')}</h2><AccountLanguageSelector displayLabel/><button className="button secondary" type="button" onClick={()=>void onSignOut()}><Icon name="logout"/>{t('logout')}</button></>}</div>
        {guide&&<div className="customer-guide-slot">{guide}</div>}
      </div>}
      {invoiceSection&&(tab==='invoices'||admin&&tab==='cash')?invoiceSection.content:admin?<Suspense fallback={<p role="status">{t('loading')}</p>}><AdminDashboard data={data} gateway={gateway} tab={tab} onTabChange={changeTab} refresh={refresh} notify={notify}/></Suspense>:<CustomerDashboard data={personalDashboardData(data)} gateway={gateway} tab={tab} onTabChange={changeTab} refresh={refresh} notify={notify}/>}
    </main>
    {(admin||customerUi)&&!messagesWorkspace&&<div className="account-mobile-legal"><MinimalAccountFooter/></div>}
    {!admin&&<nav className={'customer-bottom-nav'+(invoiceSection?' has-invoices':'')} data-kraken-tour-nav={customerUi?'':undefined} aria-label={t('space')}>{nav()}</nav>}
  </div></>;
}
