import React, { useEffect, useRef, useState } from 'react';
import type { DashboardData, Gateway, PageProps } from '../../src/dashboard/types';
import { useTranslation } from '../../i18n';
import { publicHref } from '../../src/routing/site-paths';
import { Brand, Icon } from './ui';
import { accountLocale, accountText, type AccountKey } from './copy';
import CustomerDashboard from './CustomerDashboard';
import AdminDashboard from './AdminDashboard';
import './dashboard.css';

export const customerTabs=[['home','home','home'],['properties','properties','home'],['bookings','bookings','orders'],['account','account','user']] as const;
export const adminTabs=[['today','today','home'],['orders','orders','orders'],['agenda','agenda','calendar'],['customers','customers','customers'],['cash','cash','cash'],['messages','messages','mail'],['settings','settings','settings']] as const;
export function dashboardTab(search:string,admin:boolean,invoicesEnabled=false){const requested=new URLSearchParams(search).get('tab');if(!admin&&invoicesEnabled&&requested==='invoices')return'invoices';const tabs=admin?adminTabs:customerTabs;return tabs.find(item=>item[0]===requested)?.[0]||(admin?'today':'home');}
/** The owner can also use a personal area without mixing in other customers. */
export function personalDashboardData(data:DashboardData):DashboardData{
  const uid=data.session.uid,bookings=data.bookings.filter(booking=>booking.customerId===uid),ids=new Set(bookings.map(booking=>booking.id));
  const {contactEnquiries:_staffContactInbox,...personal}=data;
  return {...personal,properties:data.properties.filter(property=>property.ownerId===uid),bookings,customers:data.customers.filter(customer=>customer.id===uid),messages:data.messages.filter(message=>ids.has(message.bookingId)),audit:data.audit.filter(event=>ids.has(event.bookingId))};
}
export function AccountLanguageSelector(){const {language,setLanguage}=useTranslation();return <label className="account-language-label"><span className="sr-only">{accountText(language,'language')}</span><select className="account-language" aria-label={accountText(language,'language')} value={accountLocale(language)} onChange={event=>setLanguage(event.target.value as any)}>{['de','en','es','fr','it','pt'].map(locale=><option key={locale} value={locale}>{locale.toUpperCase()}</option>)}</select></label>;}
function CalendarMini(){
  const {language}=useTranslation(),t=(key:AccountKey)=>accountText(language,key);
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en',{timeZone:'Europe/Zurich',year:'numeric',month:'numeric',day:'numeric'}).formatToParts(new Date()).map(part=>[part.type,part.value]));
  const today={year:Number(parts.year),month:Number(parts.month)-1,day:Number(parts.day)};
  const [month,setMonth]=useState(()=>new Date(Date.UTC(today.year,today.month,1)));
  const year=month.getUTCFullYear(),number=month.getUTCMonth(),offset=(month.getUTCDay()+6)%7,count=new Date(Date.UTC(year,number+1,0)).getUTCDate();
  return <section className="mini-calendar"><h3>{t('agenda')}</h3><div className="calendar-month"><button className="icon-button" type="button" aria-label={t('previousMonth')} onClick={()=>setMonth(new Date(Date.UTC(year,number-1,1)))}><Icon name="right" className="rotate-180" size={18}/></button><span>{new Intl.DateTimeFormat(accountLocale(language),{month:'long',year:'numeric',timeZone:'UTC'}).format(month)}</span><button className="icon-button" type="button" aria-label={t('nextMonth')} onClick={()=>setMonth(new Date(Date.UTC(year,number+1,1)))}><Icon name="right" size={18}/></button></div><div className="calendar-grid">{Array.from({length:7},(_,index)=><span className="calendar-day-name" key={'name'+index}>{new Intl.DateTimeFormat(accountLocale(language),{weekday:'narrow',timeZone:'UTC'}).format(new Date(Date.UTC(2026,0,5+index)))}</span>)}{Array.from({length:offset},(_,index)=><span key={'blank'+index}/>)}{Array.from({length:count},(_,index)=><span key={index} className={year===today.year&&number===today.month&&index+1===today.day?'calendar-highlight':''}>{index+1}</span>)}</div></section>;
}
type ShellProps=Omit<PageProps,'onTabChange'> & {admin:boolean;onNavigate:(path:string)=>void;onSignOut:()=>Promise<void>;guide?:React.ReactNode;contentRef?:React.RefObject<HTMLElement|null>;invoiceSection?:{label:string;content:React.ReactNode}};
export default function DashboardShell({data,gateway,tab,admin,onNavigate,onSignOut,refresh,notify,guide,contentRef,invoiceSection}:ShellProps){
  const {language}=useTranslation(),t=(key:AccountKey)=>accountText(language,key),[mobileOpen,setMobileOpen]=useState(false),menuRef=useRef<HTMLButtonElement>(null);
  // The host supplies both authorized data and content. Without this explicit
  // integration the published dashboard keeps its existing sections unchanged.
  const tabs=admin?adminTabs:invoiceSection?[...customerTabs,['invoices','bookings','cash'] as const]:customerTabs;
  const changeTab=(value:string)=>{setMobileOpen(false);onNavigate(`${admin?'/admin':'/dashboard'}${value===(admin?'today':'home')?'':`?tab=${encodeURIComponent(value)}`}`);};
  useEffect(()=>{setMobileOpen(false);},[tab,admin]);
  useEffect(()=>{if(!mobileOpen)return;const close=(event:KeyboardEvent)=>{if(event.key==='Escape'){setMobileOpen(false);menuRef.current?.focus();}};window.addEventListener('keydown',close);return()=>window.removeEventListener('keydown',close);},[mobileOpen]);
  const initials=data.session.name.trim().split(/\s+/).map(value=>value[0]).slice(0,2).join('')||data.session.email[0]||'K';
  const profile=<div className="profile-chip"><span className="avatar" aria-hidden="true">{initials}</span><span><b>{data.session.name||data.session.email}</b><small>{t(admin?'owner':'customer')}</small></span></div>;
  const nav=(mobile=false)=>tabs.map(([id,label,icon])=><button key={id} type="button" className={tab===id?'active':''} aria-current={tab===id?'page':undefined} onClick={()=>changeTab(id)}><Icon name={icon}/><span>{id==='invoices'?invoiceSection!.label:t(label)}</span></button>);
  return <><a className="skip-link" href="#account-main">{t('skip')}</a><div className={admin?'admin-shell':'customer-shell'+(invoiceSection?' with-invoices':'')}>
    {admin?<aside className={`sidebar ${mobileOpen?'open':''}`} id="account-mobile-menu"><Brand href={publicHref('/admin',language)}/><nav aria-label={t('owner')}>{nav()}</nav><CalendarMini/><div className="sidebar-profile">{profile}<button className="icon-button" type="button" onClick={()=>void onSignOut()} aria-label={t('logout')}><Icon name="logout"/></button></div><AccountLanguageSelector/><a href={publicHref('/dashboard',language)} onClick={event=>{if(event.button===0&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey){event.preventDefault();onNavigate('/dashboard');}}}>{t('space')}</a></aside>:<header className="customer-header"><Brand light/><nav className="customer-desktop-nav" aria-label={t('space')}>{nav()}</nav><div className="header-profile"><AccountLanguageSelector/>{profile}<button className="icon-button" type="button" onClick={()=>void onSignOut()} aria-label={t('logout')}><Icon name="logout"/></button></div><button ref={menuRef} className="mobile-menu icon-button" type="button" aria-controls="account-mobile-menu" aria-expanded={mobileOpen} aria-label={t(mobileOpen?'close':'menu')} onClick={()=>setMobileOpen(!mobileOpen)}><Icon name={mobileOpen?'close':'menu'}/></button></header>}
    {admin&&<header className="admin-mobile-header"><Brand href={publicHref('/admin',language)}/><AccountLanguageSelector/><button ref={menuRef} type="button" className="icon-button" aria-controls="account-mobile-menu" aria-expanded={mobileOpen} aria-label={t(mobileOpen?'close':'menu')} onClick={()=>setMobileOpen(!mobileOpen)}><Icon name={mobileOpen?'close':'menu'}/></button></header>}
    {mobileOpen&&<button className="menu-backdrop" type="button" aria-label={t('close')} onClick={()=>{setMobileOpen(false);menuRef.current?.focus();}}/>}
    {!admin&&mobileOpen&&<nav id="account-mobile-menu" className="customer-mobile-menu" aria-label={t('menu')}>{nav(true)}<AccountLanguageSelector/>{data.session.role==='admin'&&<button type="button" onClick={()=>onNavigate('/admin')}><Icon name="shield"/>{t('owner')}</button>}<button type="button" onClick={()=>void onSignOut()}><Icon name="logout"/>{t('logout')}</button></nav>}
    {!admin&&guide&&<div className="customer-guide-bar">{guide}</div>}
    <main id="account-main" ref={contentRef} tabIndex={-1} className={admin?'admin-content':'customer-content'}>{invoiceSection&&(tab==='invoices'||admin&&tab==='cash')?invoiceSection.content:admin?<AdminDashboard data={data} gateway={gateway} tab={tab} onTabChange={changeTab} refresh={refresh} notify={notify}/>:<CustomerDashboard data={personalDashboardData(data)} gateway={gateway} tab={tab} onTabChange={changeTab} refresh={refresh} notify={notify}/>}</main>
    {!admin&&<nav className={'customer-bottom-nav'+(invoiceSection?' has-invoices':'')} aria-label={t('space')}>{nav()}</nav>}
  </div></>;
}
