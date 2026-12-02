import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Home, LayoutDashboard, ClipboardList, UserRound, CalendarDays, UsersRound, Wallet, Mail, Settings, Sparkles, PanelTop, Brush, Package, ArrowDownToLine, RotateCcw, X, Plus, Check, Clock3, Leaf, ShieldCheck, LogOut, Menu, Search, ChevronRight, CreditCard, Pencil, Trash2, Send, MapPin, BedDouble, Bath, Layers, AlertCircle, Bell, ArrowRight, LoaderCircle, HardHat } from 'lucide-react';
import KrakenServiceIcon, { serviceIconNames, type KrakenIconName } from '../KrakenServiceIcon';
import type { ServiceId, OrderStatus, PaymentStatus, RefundStatus } from '../../src/dashboard/types';
import { useTranslation } from '../../i18n';
import { companyLogoUrl } from '../../assets';
import { publicHref } from '../../src/routing/site-paths';
import { accountLocale, accountText } from './copy';
import {getAccountCatalog} from './account-locale';
export const icons = { home: Home, dashboard: LayoutDashboard, orders: ClipboardList, user: UserRound, calendar: CalendarDays, customers: UsersRound, cash: Wallet, mail: Mail, settings: Settings, sparkles: Sparkles, windows: PanelTop, regular: Brush, deep: Sparkles, moveout: Package, moving: Package, construction: HardHat, download: ArrowDownToLine, repeat: RotateCcw, close: X, plus: Plus, check: Check, clock: Clock3, leaf: Leaf, shield: ShieldCheck, logout: LogOut, menu: Menu, search: Search, right: ChevronRight, card: CreditCard, edit: Pencil, trash: Trash2, send: Send, pin: MapPin, bed: BedDouble, bath: Bath, layers: Layers, warning: AlertCircle, bell: Bell, arrow: ArrowRight, loading: LoaderCircle };
const serviceIcons: Partial<Record<keyof typeof icons, KrakenIconName>> = serviceIconNames;
export function Icon({name, size=20, ...rest}:{name:keyof typeof icons;size?:number;className?:string}) {
 const service = serviceIcons[name];
 if(service)return <KrakenServiceIcon name={service} size={size} {...rest}/>;
 const C=icons[name]; return <C size={size} strokeWidth={1.8} aria-hidden="true" {...rest}/>;
}
export const SERVICE_LABELS:Record<ServiceId,string>={windows:'Limpieza de ventanas',regular:'Limpieza regular',deep:'Limpieza profunda',moveout:'Limpieza de mudanza',moving:'Pequeña mudanza',construction:'Limpieza de fin de obra'};
export const ORDER_LABELS:Record<OrderStatus,string>={requested:'Esperando confirmación',date_proposed:'Nueva fecha propuesta',confirmed:'Servicio confirmado',in_progress:'En curso',completed:'Completado',cancelled:'Cancelado'};
export const PAYMENT_LABELS:Record<PaymentStatus,string>={not_requested:'Sin iniciar',awaiting_payment:'Pago pendiente',processing:'Verificando pago',paid:'Pago recibido',failed:'Pago no completado'};
export const REFUND_LABELS:Record<RefundStatus,string>={none:'Sin devolución',review:'Devolución por revisar',processing:'Devolución en proceso',partial:'Devuelto parcialmente',refunded:'Devolución completada',failed:'Devolución con incidencia'};
export function Badge({kind, value}:{kind:'order'|'payment'|'refund';value:string}) {
 const {language}=useTranslation();
 const label=statusLabel(kind,value,language);
 const tone=['completed','paid','refunded'].includes(value)?'success':['cancelled','failed'].includes(value)?'danger':['requested','awaiting_payment','date_proposed'].includes(value)?'warning':['review','partial','processing'].includes(value)?'violet':'neutral';
 return <span className={`badge ${tone}`}>{label || value}</span>;
}
export function Money({cents}:{cents:number|null}) { const {language}=useTranslation();return <>{cents===null?accountText(language,'review'):new Intl.NumberFormat(accountLocale(language)==='de'?'de-CH':accountLocale(language),{style:'currency',currency:'CHF'}).format(cents/100)}</>; }
export function dateLabel(iso:string|null,language='de') { return iso&&Number.isFinite(Date.parse(iso))?new Intl.DateTimeFormat(accountLocale(language),{timeZone:'Europe/Zurich',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(iso)):accountText(language,'unknown'); }
export function Modal({title,onClose,children,wide=false}:{title:string;onClose:()=>void;children:ReactNode;wide?:boolean}) {
 const {language}=useTranslation();const titleId=useId();
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{ const dialog=ref.current;const previous=document.activeElement as HTMLElement|null;dialog?.showModal();return()=>{dialog?.close();previous?.focus();}; },[]);
 return <dialog className={`modal ${wide?'modal-wide':''}`} ref={ref} aria-labelledby={titleId} onCancel={e=>{e.preventDefault();onClose();}} onClick={e=>{if(e.target===ref.current)onClose();}}><header><h2 id={titleId}>{title}</h2><button className="icon-button" type="button" onClick={onClose} aria-label={accountText(language,'close')}><Icon name="close"/></button></header>{children}</dialog>;
}
export function Empty({title,text,action}:{title:string;text:string;action?:ReactNode}) {return <section className="empty"><span className="icon-tile"><Icon name="layers" size={28}/></span><h3>{title}</h3><p>{text}</p>{action}</section>;}
export function ErrorText({error}:{error:string}) {return error?<p className="error-text" role="alert"><Icon name="warning"/>{error}</p>:null;}
export function FormField({label,children,hint}:{label:string;children:ReactNode;hint?:string;key?:string}) {return <label className="field"><span>{label}</span>{children}{hint&&<small>{hint}</small>}</label>;}
export const accountCompactLogoUrl='/account-experience/logo-kraken-azul-compact.webp';
export function Brand({light=false,href,compact=false}:{light?:boolean;href?:string;compact?:boolean}) {const {language}=useTranslation();return <a className={`brand ${light?'brand-light':''}`} href={href||publicHref('/dashboard',language)} aria-label={`Kraken Properties & Facilities Management – ${accountText(language,'home')}`}><span className="account-brand-logo"><img src={compact?accountCompactLogoUrl:companyLogoUrl} alt="Kraken" width="160" height="160"/></span><span className="account-brand-descriptor">Properties &amp;<br/>Facilities Management</span></a>;}

/** Status strings use the same selected-locale catalogue as the account view. */
export function statusLabel(kind:string,value:string,language:string){return getAccountCatalog(accountLocale(language)).status[`${kind}.${value}`]||accountText(language,'unknown');}
