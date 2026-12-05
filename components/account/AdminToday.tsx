import {useId,useState,type ReactNode} from 'react';
import type {Booking,DashboardData,Locale} from '../../src/dashboard/types';
import {serviceName} from '../../src/config/service-names.mjs';
import {Icon} from './ui';
import {AdminOrderStatus} from './AdminOrderStatus';
import {originalBookingCustomerName} from './AdminBookingSnapshot';
import {phase3Text,type Phase3Key} from './phase3-copy';
type Queue='unconfirmed'|'unpaid'|'unanswered'|'servicesTodayTomorrow';
export default function AdminToday({data,language,onOpenBooking,onOpenMessages,children}:{data:DashboardData;language:Locale;onOpenBooking:(booking:Booking)=>void;onOpenMessages:(conversationId?:string)=>void;children?:ReactNode}){
 const workday=data.adminWorkday,d=(key:Phase3Key)=>phase3Text(language,key),prefix=useId();
 const [visible,setVisible]=useState<Record<Queue,number>>({unconfirmed:5,unpaid:5,unanswered:5,servicesTodayTomorrow:5});
 const definitions=[{id:'unconfirmed' as const,label:'unconfirmed' as const,icon:'calendar' as const,empty:'emptyUnconfirmed' as const},{id:'unpaid' as const,label:'unpaid' as const,icon:'cash' as const,empty:'emptyUnpaid' as const},{id:'unanswered' as const,label:'unanswered' as const,icon:'mail' as const,empty:'emptyMessages' as const},{id:'servicesTodayTomorrow' as const,label:'services' as const,icon:'home' as const,empty:'emptyServices' as const}];
 const date=(value:string)=>Number.isFinite(Date.parse(value))?new Intl.DateTimeFormat(language,{timeZone:'Europe/Zurich',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(value)):d('unknown');
 function jump(id:Queue){const target=document.getElementById(prefix+'-'+id);target?.focus({preventScroll:true});target?.scrollIntoView({block:'start',behavior:'instant'});}
 return <div className="admin-today">
  <div className="admin-stats admin-workday-counters">{definitions.map(item=>{const count=workday?.counts[item.id];return <button key={item.id} type="button" className="card admin-stat" onClick={()=>jump(item.id)} aria-controls={prefix+'-'+item.id+'-section'}><span className="icon-tile"><Icon name={item.icon} size={27}/></span><span><span className="stat-label">{d(item.label)}</span><strong className={count===null||count===undefined?'admin-workday-unknown':''}>{count===null||count===undefined?d('unavailable'):count}</strong></span></button>;})}</div>
  {children}
  {!workday&&<p className="admin-callout" role="status">{d('workdayUnavailable')}</p>}
  <div className="admin-workday-queues">{definitions.map(item=>{const rows=workday?.queues[item.id],unavailable=rows===null||rows===undefined;const shown=rows?.slice(0,visible[item.id])||[];
   return <section className="card admin-workday-queue" key={item.id} id={prefix+'-'+item.id+'-section'} aria-labelledby={prefix+'-'+item.id}><header><h2 id={prefix+'-'+item.id} tabIndex={-1}>{d(item.label)}</h2>{workday?.counts[item.id]!==null&&workday?.counts[item.id]!==undefined&&<span className="admin-queue-count">{workday.counts[item.id]}</span>}</header>
    {unavailable?<p className="muted">{item.id==='unanswered'?d('messagesUnavailable'):d('workdayUnavailable')}</p>:shown.length?<ul>{shown.map((row,index)=>{
     if(item.id==='unanswered'&&typeof row!=='string')return <li key={row.conversationId}><button type="button" className="admin-workday-item" onClick={()=>onOpenMessages(row.conversationId)}><span><strong>{row.name||d('customerOne')}</strong><small className="admin-workday-message-preview">{row.lastText}</small><time dateTime={row.updatedAt}>{date(row.updatedAt)}</time></span><Icon name="right" size={18}/><span className="sr-only">{d('openMessages')}</span></button></li>;
     const booking=typeof row==='string'?data.bookings.find(value=>value.id===row):null;
     return booking?<li key={booking.id}><button type="button" className="admin-workday-item" onClick={()=>onOpenBooking(booking)}><span><strong>{booking.reference} · {originalBookingCustomerName(booking)||d('customerOne')}</strong><small>{serviceName(language,booking.service)} · {date(booking.confirmedStart||booking.proposedStart||booking.requestedStart)}</small><AdminOrderStatus booking={booking} language={language}/></span><Icon name="right" size={18}/><span className="sr-only">{d('openOrder')}</span></button></li>:<li key={'missing-'+index}><p className="muted">{d('unavailable')}</p></li>;
    })}</ul>:<p className="muted">{d(item.empty)}</p>}
    {!unavailable&&rows.length>visible[item.id]&&<button type="button" className="button secondary admin-queue-more" aria-label={d('more')+': '+d(item.label)} onClick={()=>setVisible(previous=>({...previous,[item.id]:previous[item.id]+5}))}>{d('more')}</button>}
    {item.id==='unanswered'&&unavailable&&<button type="button" className="button secondary" onClick={()=>onOpenMessages()}>{d('openMessages')}</button>}
   </section>;
  })}</div>
  {workday&&<p className="admin-workday-updated">{d('updated')}: {date(workday.generatedAt)} · {d('zurich')}</p>}
 </div>;
}
