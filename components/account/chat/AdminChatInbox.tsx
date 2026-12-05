import {useEffect,useMemo,useRef,useState} from 'react';
import {ArrowLeft,ClipboardList,Home,Image,Mail,MessageCircle,Phone,Search,SquarePen,X} from 'lucide-react';
import {useTranslation} from '../../../i18n';
import {publicHref} from '../../../src/routing/site-paths';
import {chatLocale,chatText} from '../../../src/chat/copy';
import {inboxExactTime,inboxInitials,inboxPreview,inboxRelativeTime,inboxRows,inboxRecipients,type InboxLanguage} from '../../../src/chat/inbox-presentation';
import NewConversationPicker from './NewConversationPicker';
import {adminCopy,adminServices} from '../adminCopy';
import {ChatThread} from './ChatThread';
import {ChatUnreadBadge,useKrakenChat} from './ChatContext';
import ConversationPhotos from './ConversationPhotos';
import type {ChatPhotoReference} from '../../../src/chat/types';

const preferenceKey='kraken-chat-info-open:v1';
const panelId='kr-chat-customer-info';
const labels={
 es:{search:'Buscar',all:'Todas',unanswered:'Sin responder',information:'Información del cliente',close:'Cerrar información',exit:'Volver al panel',contact:'Contacto',bookings:'Encargos',homes:'Viviendas',photos:'Fotos compartidas',noBookings:'Sin encargos.',noHomes:'Sin viviendas guardadas.',noPhotos:'Sin fotos compartidas.',noResults:'No hay conversaciones con esta búsqueda.',unread:'mensajes sin leer',selectBooking:'Vincular el siguiente mensaje a este encargo',compose:'Nuevo mensaje',chooseCustomer:'Elegir cliente',composeHelp:'Seleccione un cliente para abrir la conversación.',openConversation:'Abrir conversación',cancel:'Cancelar',closeCompose:'Cerrar nuevo mensaje',noCustomers:'Todavía no hay clientes registrados disponibles.'},
 de:{search:'Suchen',all:'Alle',unanswered:'Ohne Antwort',information:'Kundeninformationen',close:'Informationen schliessen',exit:'Zurück zur Verwaltung',contact:'Kontakt',bookings:'Aufträge',homes:'Wohnungen',photos:'Geteilte Fotos',noBookings:'Keine Aufträge.',noHomes:'Keine gespeicherten Wohnungen.',noPhotos:'Noch keine geteilten Fotos.',noResults:'Keine passenden Gespräche.',unread:'ungelesene Nachrichten',selectBooking:'Die nächste Nachricht diesem Auftrag zuordnen',compose:'Neue Nachricht',chooseCustomer:'Kunde auswählen',composeHelp:'Wählen Sie einen Kunden, um das Gespräch zu öffnen.',openConversation:'Gespräch öffnen',cancel:'Abbrechen',closeCompose:'Neue Nachricht schliessen',noCustomers:'Noch keine passenden registrierten Kunden vorhanden.'},
} as const;

function savedInfoOpen(){try{return localStorage.getItem(preferenceKey)==='true';}catch{return false;}}

/** The only persisted value is a layout boolean; customer information stays in the session. */
export function AdminChatInbox(){
 const chat=useKrakenChat(),{language}=useTranslation(),locale:InboxLanguage=chatLocale(language)==='de'?'de':'es',copy=labels[locale];
 const [query,setQuery]=useState(''),[filter,setFilter]=useState<'all'|'unanswered'>('all'),[now,setNow]=useState(Date.now),[infoOpen,setInfoOpen]=useState(savedInfoOpen),[composeOpen,setComposeOpen]=useState(false);
 const [mobile,setMobile]=useState(()=>typeof window!=='undefined'&&window.matchMedia('(max-width:767px)').matches);
 const root=useRef<HTMLElement>(null),closeInfoButton=useRef<HTMLButtonElement>(null),composeButton=useRef<HTMLButtonElement>(null);
 const selected=chat?.selected,opened=Boolean(chat?.opened&&selected),admin=chat?.admin===true;
 const conversations=chat?.conversations||[];
 const recipients=useMemo(()=>chat?inboxRecipients(chat.data.customers,chat.data.session.uid,chat.client.isTest!==false):[],[chat?.data.customers,chat?.data.session.uid,chat?.client]);
 const rows=useMemo(()=>{const contacts=new Map(chat?.data.customers.map(customer=>[customer.id,customer.email])||[]);return inboxRows(conversations.map(row=>({...row,email:contacts.get(row.id)||''})),query,filter==='unanswered');},[conversations,chat?.data.customers,query,filter]);
 const unanswered=conversations.filter(row=>row.needsReply).length;
 const customer=chat?.data.customers.find(row=>row.id===selected),conversation=conversations.find(row=>row.id===selected);
 const homes=chat?.data.properties.filter(row=>row.ownerId===selected&&!row.archived)||[];
 const bookings=chat?.data.bookings.filter(row=>row.customerId===selected)||[];
 const services=adminServices(adminCopy(locale));
 useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),60000);return()=>clearInterval(timer);},[]);
 useEffect(()=>{const media=window.matchMedia('(max-width:767px)'),change=()=>setMobile(media.matches);media.addEventListener('change',change);return()=>media.removeEventListener('change',change);},[]);
 useEffect(()=>{if(admin)try{localStorage.setItem(preferenceKey,String(infoOpen));}catch{}},[infoOpen,admin]);
 function closeInfo(){setInfoOpen(false);requestAnimationFrame(()=>root.current?.querySelector<HTMLButtonElement>('.kr-chat-info-toggle')?.focus());}
 useEffect(()=>{
  if(!admin||!opened||!infoOpen)return;
  closeInfoButton.current?.focus();
  const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!event.defaultPrevented&&!document.querySelector('dialog[open]')){event.preventDefault();closeInfo();}};
  window.addEventListener('keydown',escape);return()=>window.removeEventListener('keydown',escape);
 },[admin,opened,infoOpen,selected]);
 useEffect(()=>{
  const thread=root.current?.querySelector<HTMLElement>('.kr-chat-thread');if(!thread)return;
  const previous=thread.inert;thread.inert=Boolean(mobile&&infoOpen&&opened);
  return()=>{thread.inert=previous;};
 },[mobile,infoOpen,opened,selected]);
 if(!chat||!chat.admin)return null;
 const toggleInfo=()=>infoOpen?closeInfo():setInfoOpen(true);
 return <section ref={root} className={'kr-chat-inbox'+(opened?' has-selection':'')+(opened&&infoOpen?' info-open':'')} aria-label={chatText(locale,'messages')}>
  <aside className="kr-chat-inbox-list" aria-label={chatText(locale,'messages')}>
   <header className="kr-chat-inbox-heading">
    <div className="kr-chat-inbox-title"><a className="kr-chat-icon kr-chat-inbox-exit" href={publicHref('/admin',locale)} aria-label={copy.exit} title={copy.exit}><ArrowLeft size={21}/></a><h1>{chatText(locale,'messages')}</h1><ChatUnreadBadge/><button ref={composeButton} type="button" className="kr-chat-icon kr-chat-new-conversation" aria-label={copy.compose} title={copy.compose} aria-haspopup="dialog" aria-controls="kr-chat-new-conversation" onClick={()=>setComposeOpen(true)}><SquarePen size={21}/></button></div>
    <label className="kr-chat-search"><Search size={18} aria-hidden="true"/><input type="search" value={query} onChange={event=>setQuery(event.target.value)} placeholder={copy.search} aria-label={copy.search}/></label>
    <div className="kr-chat-filters" role="group" aria-label={chatText(locale,'messages')}><button type="button" aria-pressed={filter==='all'} onClick={()=>setFilter('all')}>{copy.all}</button><button type="button" aria-pressed={filter==='unanswered'} onClick={()=>setFilter('unanswered')}>{copy.unanswered}{unanswered>0&&<span className="kr-chat-filter-count">{unanswered}</span>}</button></div>
   </header>
   <div className="kr-chat-inbox-rows">
    {!chat.ready?<p className="kr-chat-inbox-empty" role="status">{chatText(locale,'loading')}</p>:!rows.length?<p className="kr-chat-inbox-empty">{query?copy.noResults:chatText(locale,'noConversations')}</p>:rows.map(row=>{
     const latest=chat.messages.filter(message=>message.conversationId===row.id).at(-1),preview=inboxPreview(row,locale,latest),relative=inboxRelativeTime(row.updatedAt,locale,now),exact=inboxExactTime(row.updatedAt,locale);
     return <button key={row.id} type="button" data-conversation-id={row.id} className={'kr-chat-inbox-row'+(row.id===selected?' active':'')+(row.unreadAdmin>0?' is-unread':'')} aria-pressed={row.id===selected&&opened} onClick={()=>chat.open(row.id)}>
      <span className="kr-chat-avatar" aria-hidden="true">{inboxInitials(row.name)}</span>
      <span className="kr-chat-row-copy"><span className="kr-chat-row-name"><strong>{row.name}</strong>{row.isTest&&<span className="kr-chat-test-tag">TEST</span>}</span><span className="kr-chat-row-bottom"><span className="kr-chat-row-preview">{preview||chatText(locale,'ready')}</span><time dateTime={row.updatedAt} title={exact}>{relative}</time></span></span>
      {row.unreadAdmin>0&&<span className="kr-chat-unread-dot" role="img" aria-label={`${row.unreadAdmin} ${copy.unread}`}/>}
     </button>;
    })}
   </div>
  </aside>
  <div className="kr-chat-inbox-detail">
   {opened?<><ChatThread key={selected||''} embedded onClose={chat.close} onInfo={toggleInfo} informationOpen={infoOpen}/>{infoOpen&&<>
    <button className="kr-chat-info-scrim" type="button" onClick={closeInfo} aria-label={copy.close}/>
    <aside className="kr-chat-customer-rail" id={panelId} aria-label={copy.information} role={mobile?'dialog':undefined} aria-modal={mobile?true:undefined} onKeyDown={event=>{
     if(event.key!=='Tab'||!mobile)return;
     const container=event.currentTarget as HTMLElement;
     const controls=Array.from(container.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex="0"]')).filter(node=>node.getClientRects().length);
     const first=controls[0],last=controls.at(-1);if(!first)return;
     if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
    }}>
     <header className="kr-chat-info-heading"><h2>{copy.information}</h2><button ref={closeInfoButton} className="kr-chat-icon" type="button" aria-label={copy.close} title={copy.close} onClick={closeInfo}><X size={21}/></button></header>
     <div className="kr-chat-info-identity"><span className="kr-chat-avatar" aria-hidden="true">{inboxInitials(customer?.name||conversation?.name||'Kraken')}</span><strong>{customer?.name||conversation?.name}</strong>{conversation?.isTest&&<span className="kr-chat-test-tag">TEST</span>}</div>
     {(customer?.email||customer?.phone)&&<section className="kr-chat-info-section"><h3>{copy.contact}</h3>{customer.email&&<a href={'mailto:'+encodeURIComponent(customer.email)}><Mail size={17} aria-hidden="true"/>{customer.email}</a>}{customer.phone&&<a href={'tel:'+customer.phone.replace(/[^+\d]/g,'')}><Phone size={17} aria-hidden="true"/>{customer.phone}</a>}</section>}
     <section className="kr-chat-info-section"><h3><ClipboardList size={17} aria-hidden="true"/>{copy.bookings}</h3>{bookings.length?bookings.map(booking=><button type="button" key={booking.id} className={'kr-chat-info-booking'+(chat.bookingId===booking.id?' active':'')} aria-pressed={chat.bookingId===booking.id} title={copy.selectBooking} onClick={()=>chat.setBooking(booking.id)}><strong>{booking.reference}</strong><span>{services[booking.service]}</span><small>{inboxExactTime(booking.confirmedStart||booking.proposedStart||booking.requestedStart,locale)}</small></button>):<p>{copy.noBookings}</p>}</section>
     <section className="kr-chat-info-section"><h3><Home size={17} aria-hidden="true"/>{copy.homes}</h3>{homes.length?homes.map(home=><div className="kr-chat-info-home" key={home.id}><strong>{home.name}</strong><p>{home.street} {home.number}<br/>{home.postalCode} {home.city}</p></div>):<p>{copy.noHomes}</p>}</section>
     <section className="kr-chat-info-section"><h3><Image size={17} aria-hidden="true"/>{copy.photos}</h3><ConversationPhotos key={selected||''} conversationId={selected||''} media={chat.client.media} language={language} homes={homes} fallback={Array.from(new Map<string,ChatPhotoReference>(chat.messages.flatMap(message=>message.photos||[]).map(photo=>[photo.id,photo] as const)).values())}/></section>
    </aside>
   </>}</>:<div className="kr-chat-empty"><MessageCircle size={38} aria-hidden="true"/><p>{chatText(locale,'select')}</p></div>}
  </div>
  {composeOpen&&<NewConversationPicker fallback={recipients} client={chat.client} locale={locale} onCancel={()=>setComposeOpen(false)} restoreFocus={()=>composeButton.current?.focus()} onChoose={uid=>{setComposeOpen(false);chat.open(uid);requestAnimationFrame(()=>root.current?.querySelector<HTMLTextAreaElement>('.kr-chat-compose-row textarea')?.focus());}}/>}
 </section>;
}
