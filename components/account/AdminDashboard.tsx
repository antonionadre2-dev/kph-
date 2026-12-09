import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { AdminAction, Booking, AdminCustomerGroup, Locale, PageProps, ThreadMessage } from '../../src/dashboard/types';
import type {ChatAdminQueue} from '../../src/chat/types';
import { effectiveTotal, refundableCents, ledgerSummary, GatewayError, TERMS_VERSION } from '../../src/dashboard/domain';
import { Badge, Empty, ErrorText, FormField, Icon, Modal, Money } from './ui';
import './admin.css';
import './admin-mobile.css';
import {Phone} from 'lucide-react';
import { useTranslation } from '../../i18n';
import { adminCopy, adminLanguage, adminServices, ADMIN_LOCALE_NAMES as LOCALE_NAMES, type AdminTranslator } from './adminCopy';
import ContactEnquiries from './ContactEnquiries';
import {ChatSettings} from './chat/ChatProvider';
import {ChatEntry,ChatUnreadBadge,useKrakenChat} from './chat/ChatContext';
import {AdminChatInbox} from './chat/AdminChatInbox';
import {chatText} from '../../src/chat/copy';
import {adminMessagesBooking,messagesShellText} from './messages-shell-copy';
import {auditActorName,isMailIncident,MAIL_ACTIVITY_LABELS} from './admin-presentation';
import AdminToday from './AdminToday';
import AdminCustomerDetail from './AdminCustomerDetail';
import {AdminOrderStatus} from './AdminOrderStatus';
import {phase3Text,phase3OrderCount} from './phase3-copy';
import AdminBookingSnapshot,{BookingContentIndicators,bookingDetailSnapshot,originalBookingCustomerName} from './AdminBookingSnapshot';
import {contactLinks} from '../../src/dashboard/contact-links';
import {availabilityBookingCopy} from './availability-booking-copy';
import AvailabilityAdmin from './AvailabilityAdmin';

type Filter = 'all' | 'requested' | 'payment' | 'refund' | 'mail' | 'archived' | 'expired';
type DialogAction = 'confirm' | 'propose_date' | 'cancel' | 'start' | 'complete' | 'request_refund' | 'retry_message' | 'resend_payment_link' | 'archive' | 'unarchive' | 'complete_fixed' | 'release_capacity';
type ActionDialog = { kind: DialogAction; booking: Booking; messageId?: string };

function zurichParts(value: string) {
  return Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(value)).map(p => [p.type, p.value]));
}
function inputDate(value: string) { if(!value||!Number.isFinite(Date.parse(value)))return '';const p = zurichParts(value); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`; }
function dateKey(value: string) { return inputDate(value).slice(0, 10); }
function zurichInputToIso(value: string, t: AdminTranslator) {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!match) throw new AdminValidationError(t("Introduce una fecha y una hora válidas."));
  const [, y, m, d, h, min] = match.map(Number);
  const utc = Date.UTC(y, m - 1, d, h, min);
  // Zurich uses UTC+1/UTC+2. Reject skipped or ambiguous DST hours explicitly.
  const candidates = [1, 2].map(offset => new Date(utc - offset * 3_600_000).toISOString()).filter(candidate => inputDate(candidate) === value);
  if (candidates.length !== 1) throw new AdminValidationError(t("Esta hora coincide con el cambio horario. Elige otra hora de Zúrich."));
  return candidates[0];
}
function parseMoney(value: string, t: AdminTranslator) {
  if (!/^\d{1,7}(?:[.,]\d{1,2})?$/.test(value.trim())) throw new AdminValidationError(t("Introduce un importe positivo con un máximo de dos decimales."));
  const [whole, fraction = ''] = value.trim().replace(',', '.').split('.');
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents) || cents <= 0) throw new AdminValidationError(t("El importe debe ser mayor que cero."));
  return cents;
}
class AdminValidationError extends Error {}
function errorMessage(error: unknown, t: AdminTranslator) { if(error instanceof AdminValidationError) return error.message; if(error instanceof GatewayError && ['REVISION_CONFLICT','BOOKING_CHANGED','REVISION_MISMATCH'].includes(error.code)) return t('El encargo ha cambiado. Cierra esta ventana, actualiza y revisa los datos antes de repetir.'); return t('No se ha podido completar la operación. Conserva los datos y vuelve a intentarlo.'); }
function customerName(_props: PageProps, booking: Booking, t: AdminTranslator) { return originalBookingCustomerName(booking) || t("Cliente"); }
function activeAppointment(booking: Booking) { return booking.status === 'date_proposed' ? booking.proposedStart || booking.confirmedStart || booking.requestedStart : booking.confirmedStart || booking.proposedStart || booking.requestedStart; }

export function agendaDayLabel(day:string,language:Locale){const label=new Intl.DateTimeFormat(language,{timeZone:'Europe/Zurich',weekday:'long',day:'numeric',month:'long',year:'numeric'}).format(new Date(day+'T12:00:00Z'));return label.charAt(0).toLocaleUpperCase(language)+label.slice(1);}

export default function AdminDashboard(props: PageProps) {
  const {language} = useTranslation();
  const chat=useKrakenChat();
  const locale = adminLanguage(language), t = adminCopy(locale), d=(key:Parameters<typeof phase3Text>[1])=>phase3Text(locale,key), SERVICE_LABELS = adminServices(t);
  const dateLabel = (value: string | null) => value && Number.isFinite(Date.parse(value)) ? new Intl.DateTimeFormat(locale, {timeZone:"Europe/Zurich",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}).format(new Date(value)) : t("Por confirmar");
  const DELIVERY_NAMES: Record<string, string> = { draft: t("Borrador"), queued: t("En cola"), sent: t("Enviado"), delivered: t("Entregado"), bounced: t("Rebotado"), unknown: t("Estado de envío por verificar"), failed: t("Incidencia de envío"), demo: t("Ejemplo TEST") };
  const TITLES: Record<string, string> = { today: t("Tu jornada de trabajo."), orders: t("Tus encargos, en orden."), agenda: t("Agenda de servicios"), customers: t("Tus clientes"), cash: t("Caja"), messages: t("Mensajes"), contacts:messagesShellText(language,'contacts'), settings: t("Ajustes del servicio") };
  const { data, gateway, tab, onTabChange, refresh, notify } = props;
  const [messageQueue,setMessageQueue]=useState<ChatAdminQueue|null>(null),[messageQueueError,setMessageQueueError]=useState(false),[messageQueueRetry,setMessageQueueRetry]=useState(0);
  const lastMessageQueue=useRef<string|null>(null),chatReady=chat?.admin===true&&chat.ready;
  const queueReader=chat?.client.adminQueue;
  const unansweredSignal=JSON.stringify(chat?.conversations.map(row=>[row.id,row.needsReply] as const).sort((a,b)=>a[0].localeCompare(b[0]))||[]);
  useEffect(()=>{
    // A return to Today refreshes previews even if the waiting customers did not change.
    if(tab!=='today'){lastMessageQueue.current=null;return;}
    if(data.session.role!=='admin'||!chatReady||!queueReader)return;
    const signature=JSON.stringify([data.session.uid,unansweredSignal,messageQueueRetry]);
    if(lastMessageQueue.current===signature)return;
    let active=true;
    // Read only canonical chat metadata; changes never reload financial records.
    const timer=setTimeout(()=>{void queueReader().then(value=>{if(active){lastMessageQueue.current=signature;setMessageQueue(value);setMessageQueueError(value.unanswered===null);}}).catch(()=>{if(active)setMessageQueueError(true);});},500);
    return()=>{active=false;clearTimeout(timer);};
  },[data.session.uid,data.session.role,tab,chatReady,unansweredSignal,messageQueueRetry,queueReader]);
  const todayData=data.adminWorkday&&(messageQueue||messageQueueError)?{...data,adminWorkday:{...data.adminWorkday,counts:{...data.adminWorkday.counts,unanswered:messageQueueError?null:messageQueue!.unanswered},queues:{...data.adminWorkday.queues,unanswered:messageQueueError?null:messageQueue!.queue}}}:data;
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [showTest,setShowTest]=useState(false);
  const [urgentVisible,setUrgentVisible]=useState(5);
  const [pendingConversationId,setPendingConversationId]=useState<string|null>(null);
  const [selectedId, setSelectedId] = useState(()=>{
    const linked=typeof window!=='undefined'?new URLSearchParams(window.location.search).get('bookingId'):null;
    return linked||data.bookings.find(b=>!b.isTest&&!b.adminPresentation?.archived&&b.status==='confirmed')?.id||data.bookings.find(b=>!b.isTest&&!b.adminPresentation?.archived)?.id||'';
  });
  const [action, setAction] = useState<ActionDialog | null>(null);
  const [clientId,setClientId]=useState<string|null>(null);
  const client=data.adminCustomers?.find(customer=>customer.id===clientId)||null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [messageText, setMessageText] = useState('');
  const [agendaDate, setAgendaDate] = useState('');
  const idempotency = useRef(new Map<string, string>());
  const selected = data.bookings.find(b => b.id === selectedId) || null;
  const selectedContact=contactLinks(selected?bookingDetailSnapshot(selected).customer.phone:null);
  const proposalPreview = selected?.status === 'date_proposed' && selected.requiresCustomerAcceptance;
  const showEmailPreview = Boolean(selected && selected.paidCents === 0 && (
    proposalPreview || (selected.status === 'confirmed' && selected.paymentStatus === 'awaiting_payment' && !selected.requiresCustomerAcceptance)
  ));
  const eligibleBookingIds=new Set(data.bookings.filter(booking=>!booking.isTest&&!booking.adminPresentation?.archived).map(booking=>booking.id));
  const failedMessages = data.messages.filter(m => eligibleBookingIds.has(m.bookingId)&&isMailIncident(m.delivery));
  const failedMailEvents=data.audit.filter(event=>eligibleBookingIds.has(event.bookingId)&&isMailIncident(event.delivery));
  const mailIncidentBookingIds=new Set(data.adminWorkday?.mailIncidentBookingIds||[]);
  const urgentAlerts=data.session.role==='admin'?(data.adminAlerts||[]).flatMap(alert=>{const booking=data.bookings.find(booking=>booking.id===alert.bookingId);return booking&&!booking.isTest&&!booking.adminPresentation?.archived?[{alert,booking}]:[];}):[];
  const waitingIds=new Set(data.adminWorkday?.queues.unconfirmed||[]),pendingIds=new Set(data.adminWorkday?.queues.unpaid||[]);
  const refunds = data.bookings.filter(b => eligibleBookingIds.has(b.id)&&['review', 'processing', 'failed'].includes(b.refundStatus));
  let money: ReturnType<typeof ledgerSummary> | null = null;
  try { money = ledgerSummary(data.bookings); } catch { /* Never replace inconsistent financial data with invented zero amounts. */ }
  const canWriteMessages = data.capabilities?.messages === true;
  const canRetryMessages = canWriteMessages && data.capabilities?.emailReplies === true;
  const canRefund = data.capabilities?.refunds === true;
  const selectedMessages = selected ? data.messages.filter(m => m.bookingId === selected.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt)) : [];
  useEffect(()=>{
    const openBooking=(event:Event)=>{
      const booking=adminMessagesBooking(data,(event as CustomEvent)?.detail?.bookingId);
      if(!booking)return;
      setSelectedId(booking.id);setError('');setMessageText('');onTabChange('orders');
    };
    window.addEventListener('kraken-chat-open-booking',openBooking);
    return()=>window.removeEventListener('kraken-chat-open-booking',openBooking);
  },[data.session.role,data.bookings,onTabChange]);

  useEffect(()=>{
    const readLinkedBooking=()=>{const linked=new URLSearchParams(window.location.search).get('bookingId');if(linked){setSelectedId(linked);setError('');setMessageText('');}};
    window.addEventListener('popstate',readLinkedBooking);
    return()=>window.removeEventListener('popstate',readLinkedBooking);
  },[]);

  useEffect(()=>{if(chat&&pendingConversationId){chat.open(pendingConversationId);setPendingConversationId(null);}},[chat,pendingConversationId]);

  const matches = (booking: Booking) => {
    const search = `${booking.reference} ${customerName(props, booking, t)} ${booking.propertySnapshot.city} ${SERVICE_LABELS[booking.service]}`.toLowerCase();
    return search.includes(query.trim().toLowerCase());
  };
  const availabilityCopy = availabilityBookingCopy(locale);
  const capacityReviews = data.bookings.filter(booking =>
    (showTest||!booking.isTest) && (booking.capacityNeedsRelease || booking.capacityExpiryReview));
  const filtered = data.bookings.filter(booking => (showTest||!booking.isTest) && (filter==='archived'?booking.adminPresentation?.archived===true:!booking.adminPresentation?.archived) && matches(booking) && (
    filter === 'all' ||
    (filter === 'requested' && waitingIds.has(booking.id)) ||
    (filter === 'payment' && pendingIds.has(booking.id)) ||
    (filter === 'refund' && refunds.some(b => b.id === booking.id)) ||
    (filter === 'mail' && mailIncidentBookingIds.has(booking.id)) ||
    (filter === 'archived' && booking.adminPresentation?.archived===true) ||
    (filter === 'expired' && booking.adminPresentation?.dateExpired===true)
  ));
  const agenda = useMemo(() => {
    const grouped = new Map<string, Booking[]>();
    [...data.bookings].filter(b => data.adminWorkday?.agendaBookingIds.includes(b.id)).sort((a, b) => activeAppointment(a).localeCompare(activeAppointment(b))).forEach(booking => {
      const appointment = activeAppointment(booking);
      if (!appointment || !Number.isFinite(Date.parse(appointment))) return;
      const key = dateKey(appointment);
      if (agendaDate && key !== agendaDate) return;
      grouped.set(key, [...(grouped.get(key) || []), booking]);
    });
    return [...grouped];
  }, [data.bookings,data.adminWorkday,agendaDate]);

  function keyFor(signature: string) {
    if (!idempotency.current.has(signature)) idempotency.current.set(signature, crypto.randomUUID());
    return idempotency.current.get(signature)!;
  }
  function selectBooking(booking: Booking) { setSelectedId(booking.id); setError(''); setMessageText(''); }
  function openAction(kind: DialogAction, booking: Booking, messageId?: string) {
    if (busy || booking.legacy&&!['archive','unarchive'].includes(kind) || kind==='complete_fixed'&&!booking.adminPresentation?.canComplete || (kind === 'request_refund' && (!canRefund || refundableCents(booking) === 0)) || (kind === 'retry_message' && !canRetryMessages)) return;
    if(kind==='resend_payment_link'&&!data.adminAlerts?.some(alert=>alert.bookingId===booking.id&&alert.canResendPaymentLink))return;
    setError(''); setAction({ kind, booking: structuredClone(booking), messageId });
  }
  async function submitAction(command: AdminAction) {
    if (!action || busy) return;
    const target = action.booking;
    const signature = JSON.stringify({ bookingId: target.id, revision: target.revision, command });
    setBusy(true); setError('');
    try {
      await gateway.adminAction(target.id, target.revision, command, keyFor(signature));
      setAction(null);
      notify(t("Operación registrada."));
      try { await refresh(); } catch { setError(t("La operación se registró, pero no se pudo actualizar la vista. Recarga antes de repetirla.")); }
    } catch (err) {
      setError(err instanceof GatewayError && err.code === 'AVAILABILITY_DAY_BLOCKED'
        ? availabilityCopy.dateUnavailable : errorMessage(err, t));
    }
    finally { setBusy(false); }
  }
  async function sendMessage(event: FormEvent) {
    event.preventDefault();
    if (!selected || selected.legacy || !canWriteMessages || busy || !messageText.trim()) return;
    const text = messageText.trim();
    const signature = JSON.stringify({ action: 'message', bookingId: selected.id, text });
    setBusy(true); setError('');
    try {
      await gateway.sendMessage(selected.id, text, keyFor(signature));
      setMessageText(''); idempotency.current.delete(signature);
      notify(t("Mensaje registrado. Consulta su estado de entrega."));
      try { await refresh(); } catch { setError(t("El mensaje se registró, pero la vista no se ha actualizado. Recarga antes de reenviarlo.")); }
    } catch (err) { setError(errorMessage(err, t)); }
    finally { setBusy(false); }
  }

  const showStats = tab === 'today';
  const showOrders = tab === 'orders';
  const showRail = ['orders', 'agenda', 'messages'].includes(tab)&&!(chat&&tab==='messages');
  const auditLabels: Record<string, string> = {archive:d('archive'),unarchive:d('restore'),complete_fixed:d('performed'),requested: t('Solicitud recibida'), confirm: t('Revisar y confirmar'), propose_date: t('Proponer otra fecha'), cancel: t('Cancelación registrada'), start: t('Servicio iniciado'), complete: t('Servicio finalizado'), request_refund: t('Devolución solicitada'), retry_message: t('Reenvío solicitado'), resend_payment_link:t('Reenvío del enlace de pago solicitado'),accept_proposal: t('Propuesta aceptada por el cliente'), message: t('Mensaje registrado'), checkout_requested: t('Preparación de pago solicitada') };

  const pageHeading=<header className="admin-page-heading">
      <div><p className="eyebrow">{t("KRAKEN · TU ESPACIO DE TRABAJO")}</p><h1>{TITLES[tab] || TITLES.today}</h1></div>
      <span className="admin-mode"><Icon name="shield" size={17}/>{t("Panel del propietario")}</span>
    </header>;
  if(chat&&tab==='messages')return <div className="admin-page admin-page-messages"><div className="admin-messages-card"><AdminChatInbox/></div></div>;
  return <div className="admin-page">
    {pageHeading}
    <ErrorText error={action ? '' : error}/>
    <div className={showRail ? 'admin-workspace' : 'admin-workspace single'}>
      <div className="admin-main">
        {showStats&&<AdminToday data={todayData} language={locale} onOpenBooking={booking=>{selectBooking(booking);onTabChange('orders');}} onOpenMessages={conversationId=>{if(conversationId){if(chat)chat.open(conversationId);else setPendingConversationId(conversationId);}onTabChange('messages');}}>
          {messageQueueError&&<div className="admin-callout" role="status"><p>{d('messagesUnavailable')}</p><button type="button" className="button secondary" onClick={()=>setMessageQueueRetry(value=>value+1)}>{chatText(locale,'retry')}</button></div>}
          {urgentAlerts.length>0&&<section className="admin-urgent-alerts" aria-label={t('Atención urgente')}>
          <header className="admin-urgent-overview"><h2>{t('Atención urgente')}</h2><span>{urgentAlerts.length}</span></header>
          {urgentAlerts.slice(0,urgentVisible).map(({alert,booking})=>{const contact=contactLinks(bookingDetailSnapshot(booking).customer.phone);return <article className="admin-urgent-alert" key={alert.id}>
            <div className="admin-urgent-heading"><Icon name="warning" size={22}/><h2>{alert.kind==='unpaid_service_48h'?t('Servicio en menos de 48 h sin pagar'):t('Solicitud sin confirmar con servicio en menos de 72 h')}</h2></div>
            <p><strong>{booking.reference}</strong> · {customerName(props,booking,t)}<br/>{SERVICE_LABELS[booking.service]} · {dateLabel(alert.appointmentStart)}</p>
            <div className="admin-urgent-actions">{contact.telHref&&<a className="button secondary" href={contact.telHref}>{t('Llamar')}</a>}{contact.whatsappHref&&<a className="button secondary" href={contact.whatsappHref} target="_blank" rel="noopener noreferrer">WhatsApp</a>}<button type="button" className="button secondary" onClick={()=>{selectBooking(booking);onTabChange('orders');}}>{t('Ver encargo')}</button>{alert.canResendPaymentLink&&<button type="button" className="button" disabled={busy} onClick={()=>openAction('resend_payment_link',booking)}>{t('Reenviar enlace de pago')}</button>}</div>
          </article>;})}
          {urgentAlerts.length>urgentVisible&&<button type="button" className="button secondary admin-queue-more" onClick={()=>setUrgentVisible(value=>value+5)}>{d('more')}</button>}
        </section>}
        </AdminToday>}

        {showOrders && <section className="admin-order-section" aria-labelledby="orders-heading">
          <div className="section-heading"><h2 id="orders-heading">{t("Todos los encargos")}</h2><span className="muted">{filtered.length}{' '}{t("resultados")}</span></div>
          <div className="admin-toolbar">
            <label className="search-field"><Icon name="search"/><input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder={t("Buscar referencia o cliente")} aria-label={t("Buscar referencia, cliente o ciudad")}/></label>
            <div className="filter-chips" role="group" aria-label={t("Filtrar encargos")}>
              {([['all', t("Todos")], ['requested', t("Por confirmar")], ['payment', t("Pago pendiente")], ['refund', t("Devoluciones")], ['mail',t('Correos con incidencia')], ['expired',d('expired')], ['archived',d('archived')]] as const).map(([value, label]) => <button className={filter === value ? 'active' : ''} key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}
            </div>
            <label className="admin-show-test"><input type="checkbox" checked={showTest} onChange={event=>setShowTest(event.target.checked)}/><span>{d('showTest')}</span></label>
          </div>
          {filtered.length ? <div className="card admin-table-wrap"><table className="admin-orders-table"><thead><tr><th>{t("Encargo")}</th><th>{t("Servicio")}</th><th>{t("Pago")}</th></tr></thead><tbody>
            {filtered.map(booking => <tr key={booking.id} className={selected?.id === booking.id ? 'selected' : ''}>
              <td><button className="admin-order-select" aria-pressed={selected?.id === booking.id} onClick={() => selectBooking(booking)}><span className="icon-tile"><Icon name={booking.service} size={25}/></span><span><strong>{booking.reference} · {SERVICE_LABELS[booking.service]}{booking.isTest && <span className="badge neutral">TEST</span>}</strong><small><Icon name="pin" size={15}/>{booking.propertySnapshot.city}<BookingContentIndicators booking={booking} language={locale}/></small></span></button></td>
              <td><AdminOrderStatus booking={booking} language={locale}/><small className="admin-date"><Icon name="calendar" size={14}/>{dateLabel(activeAppointment(booking))}</small></td>
              <td><Badge kind="payment" value={booking.paymentStatus}/>{booking.refundStatus !== 'none' && <Badge kind="refund" value={booking.refundStatus}/>}</td>
            </tr>)}
          </tbody></table></div> : <Empty title={t("No hay encargos con este filtro")} text={t("Prueba otra referencia, cliente o estado.")} action={<button className="button secondary" onClick={() => { setFilter('all'); setQuery(''); }}>{t("Ver todos")}</button>}/>}
        </section>}

        {tab === 'agenda' && <section aria-labelledby="agenda-heading">
          {data.session.role === 'admin' && data.capabilities?.availability === true && <AvailabilityAdmin key={data.session.uid} uid={data.session.uid} language={locale}/>}
          {capacityReviews.length>0&&<section className="card agenda-group" aria-label={availabilityCopy.review}>
            <h3>{availabilityCopy.review}</h3>
            {capacityReviews.map(booking=><div key={booking.id} className="stack">
              <p><strong>{booking.reference}</strong> · {booking.capacityNeedsRelease ? availabilityCopy.cancelled
                : booking.capacityExpiryReview==='wait_for_reminder' ? availabilityCopy.unpaid : availabilityCopy.pendingPayment}</p>
              <div className="admin-urgent-actions">
                <button type="button" className="button secondary" onClick={()=>{selectBooking(booking);onTabChange('orders');}}>{t('Ver encargo')}</button>
                {booking.capacityNeedsRelease&&<button type="button" className="button secondary" disabled={busy} onClick={()=>openAction('release_capacity',booking)}>{availabilityCopy.release}</button>}
              </div>
            </div>)}
          </section>}
          <div className="section-heading"><h2 id="agenda-heading">{t("Planifica con claridad")}</h2><span className="muted">{t("Hora de Zúrich")}</span></div>
          <div className="admin-toolbar"><FormField label={t("Día")}><input type="date" value={agendaDate} onInput={e => setAgendaDate(e.currentTarget.value)} onChange={e => setAgendaDate(e.target.value)}/></FormField><button className="button secondary" onClick={() => setAgendaDate('')}>{t("Todos los días")}</button></div>
          {agenda.length ? <div className="stack">{agenda.map(([day, bookings]) => <section className="card agenda-group" key={day}><h3>{agendaDayLabel(day,locale)}</h3>{bookings.map(booking => <button className={`agenda-item ${selected?.id === booking.id ? 'selected' : ''}`} key={booking.id} onClick={() => selectBooking(booking)}><span className="agenda-hour">{new Intl.DateTimeFormat(locale, { timeZone: 'Europe/Zurich', hour: '2-digit', minute: '2-digit' }).format(new Date(activeAppointment(booking)))}</span><span className="icon-tile"><Icon name={booking.service}/></span><span className="agenda-description"><strong>{SERVICE_LABELS[booking.service]}</strong><small>{booking.reference} · {booking.propertySnapshot.city}</small></span><AdminOrderStatus booking={booking} language={locale}/></button>)}</section>)}</div> : <Empty title={t("Sin servicios para este día")} text={t("Las solicitudes y propuestas aparecen con su estado; no se confirman al añadirlas a la agenda.")}/>}
        </section>}

        {tab === 'customers' && <section aria-labelledby="customers-heading">
          <div className="section-heading"><h2 id="customers-heading">{t("Una atención más personal")}</h2>{data.adminCustomers&&<span className="muted">{data.adminCustomers.length}{' '}{d(data.adminCustomers.length===1?'customerOne':'customerMany')}</span>}</div>
          <label className="search-field admin-client-search"><Icon name="search"/><input value={query} type="search" onChange={e=>setQuery(e.target.value)} placeholder={t("Buscar cliente o correo")} aria-label={t("Buscar cliente o correo")}/></label>
          {data.adminCustomers?<div className="admin-client-grid">{data.adminCustomers.filter(customer=>`${customer.name} ${customer.email}`.toLowerCase().includes(query.toLowerCase())).map(customer=><button type="button" className="card admin-client-card" key={customer.id} onClick={()=>setClientId(customer.id)}><span className="customer-avatar">{customer.name.split(' ').filter(Boolean).map(s=>s[0]).slice(0,2).join('')||'K'}</span><span><strong>{customer.name||customer.email||t('Cliente')}{customer.isTest&&<span className="badge neutral">TEST</span>}</strong><small>{customer.email}</small><small>{LOCALE_NAMES[customer.locale]} · {phase3OrderCount(locale,customer.bookingIds.length)}</small></span><Icon name="right"/></button>)}</div>:<p role="status" className="muted">{d('customersUnavailable')}</p>}
          {data.adminCustomers?.length===0&&<Empty title={t("Todavía no hay clientes")} text={t("Aparecerán cuando el backend vincule sus cuentas y solicitudes.")}/>}
        </section>}

        {tab === 'cash' && (money ? <section aria-labelledby="cash-heading">
          <div className="section-heading"><h2 id="cash-heading">{t("Importes verificados")}</h2><span className="muted">CHF</span></div>
          <p className="admin-callout"><Icon name="shield"/>{money.excludedTestCount}{' '}{t("encargos TEST excluidos. Un servicio confirmado no cuenta como cobrado.")}</p>
          <div className="admin-cash-stats">
            {[[t("Cobrado"), money.capturedCents], [t("Devuelto"), money.refundedCents], [t("Cobrado neto"), money.netCents], [t("Por cobrar"), money.pendingCents]].map(([label, value]) => <section className="card admin-cash-card" key={label}><span>{label}</span><strong><Money cents={Number(value)}/></strong></section>)}
          </div>
          <div className="admin-cash-notes"><span>{money.paidCount}{' '}{t("pagos recibidos")}</span><span>{money.refundReviewCount}{' '}{t("devoluciones por revisar")}</span><span>{money.refundProcessingCount}{' '}{t("devoluciones en proceso")}</span></div>
          {data.bookings.some(b => !b.isTest) ? <div className="card admin-table-wrap"><table className="admin-cash-table"><thead><tr><th>{t("Referencia")}</th><th>{t("Cobrado")}</th><th>{t("Devuelto")}</th><th>{t("Neto")}</th><th>{t("Estado")}</th></tr></thead><tbody>{data.bookings.filter(b => !b.isTest).map(booking => <tr key={booking.id}><td><button className="text-button" onClick={() => { selectBooking(booking); onTabChange('orders'); }}>{booking.reference}</button></td><td><Money cents={booking.paidCents}/></td><td><Money cents={booking.refundedCents}/></td><td><Money cents={booking.paidCents - booking.refundedCents}/></td><td><Badge kind="payment" value={booking.paymentStatus}/></td></tr>)}</tbody></table></div> : <Empty title={t("Tu caja real está vacía")} text={t("Los ejemplos permiten explorar el panel sin añadir ingresos ni devoluciones a la caja.")}/>}
          <p className="muted">{t("Los importes netos son cobros menos devoluciones; no incluyen costes ni representan beneficio.")}</p>
        </section> : <ErrorText error={t("Hay un registro financiero incoherente. Actualiza y revisa antes de mostrar la caja.")}/>)}

        {tab === 'contacts'&&data.session.role==='admin'&&<ContactEnquiries enquiries={data.contactEnquiries||[]} locale={locale}/>}
        {tab === 'messages' && <>{data.session.role === 'admin' && <ContactEnquiries enquiries={data.contactEnquiries || []} locale={locale}/>}<section aria-labelledby="messages-heading">
          <div className="section-heading"><h2 id="messages-heading">{t("Cada conversación, con su encargo")}</h2><span className="muted">{failedMessages.length}{' '}{t("incidencias")}</span></div>
          <div className="stack">{data.bookings.filter(booking => data.messages.some(message => message.bookingId === booking.id)).map(booking => {
            const messages = data.messages.filter(message => message.bookingId === booking.id);
            const last = messages[messages.length - 1];
            return <button className={`card admin-thread-card ${selected?.id === booking.id ? 'selected' : ''}`} key={booking.id} onClick={() => selectBooking(booking)}><span className="icon-tile"><Icon name="mail"/></span><span><strong>{booking.reference} · {customerName(props, booking, t)}</strong><small>{last.text}</small><small>{LOCALE_NAMES[booking.locale]} · {dateLabel(last.createdAt)}</small></span><span className={`badge ${messages.some(m => m.delivery === 'failed') ? 'danger' : 'neutral'}`}>{messages.some(m => m.delivery === 'failed') ? t("Revisar envío") : `${messages.length} ${t('mensajes')}`}</span></button>;
          })}</div>
          {!data.messages.length && <Empty title={t("No hay mensajes todavía")} text={t("Abre un encargo para empezar una conversación vinculada a su referencia.")}/>}
        </section></>}

        {tab === 'settings' && <section aria-labelledby="settings-heading" className="stack">
          <ChatSettings/><div className="section-heading"><h2 id="settings-heading">{t("Tu operativa, sin sorpresas")}</h2></div>
          <section className="card admin-settings-card"><span className="icon-tile"><Icon name="card"/></span><div><h3>{t("Pago íntegro después de confirmar")}</h3><p>{t("Kraken confirma la fecha y el precio. El cliente paga el 100 % antes del servicio. El pago se reconoce únicamente cuando el servidor verifica la transacción.")}</p></div></section>
          <section className="card admin-settings-card"><span className="icon-tile"><Icon name="shield"/></span><div><h3>{t("Condiciones")}{' '}{TERMS_VERSION}</h3><p>{t("Cada encargo conserva la vivienda, alcance, precio, idioma y condiciones aceptadas. Editar una vivienda no cambia los encargos anteriores.")}</p><p className="muted">{t("Los importes reembolsables se determinan según las condiciones vigentes y la transacción; este panel no añade penalizaciones.")}</p></div></section>
          <section className="card admin-settings-card"><span className="icon-tile"><Icon name="user"/></span><div><h3>{t("Cuenta del propietario")}</h3><dl className="admin-definition"><div><dt>{t("Nombre")}</dt><dd>{data.session.name}</dd></div><div><dt>{t("Correo")}</dt><dd>{data.session.email}</dd></div><div><dt>{t("Idioma")}</dt><dd>{LOCALE_NAMES[data.session.locale]}</dd></div><div><dt>{t("Entorno")}</dt><dd>{t("Servicios conectados por el proyecto")}</dd></div></dl></div></section>
          <p className="muted">{t("La configuración de Firebase, Payrexx y correo se mantiene en el proyecto existente. Las claves privadas no se administran desde este panel.")}</p>
        </section>}
      </div>

      {showRail && <aside className="admin-rail" aria-label={t("Detalle del encargo seleccionado")}>
        {selected ? <>
          <section className="card admin-detail-card">
            <header><span className="eyebrow">{t("ENCARGO SELECCIONADO")}</span><h2>{selected.reference}</h2>{selected.isTest && <span className="badge neutral">TEST</span>}<p>{SERVICE_LABELS[selected.service]}</p></header>
            {(selectedContact.telHref||selectedContact.whatsappHref)&&<div className="admin-detail-contact-shortcuts">{selectedContact.telHref&&<a className="button secondary" href={selectedContact.telHref}><Phone size={18} strokeWidth={1.8} aria-hidden="true"/>{t('Llamar')}</a>}{selectedContact.whatsappHref&&<a className="button secondary" href={selectedContact.whatsappHref} target="_blank" rel="noopener noreferrer">WhatsApp</a>}</div>}
            <div className="admin-detail-badges"><AdminOrderStatus booking={selected} language={locale}/><Badge kind="payment" value={selected.paymentStatus}/>{selected.refundStatus !== 'none' && <Badge kind="refund" value={selected.refundStatus}/>}</div>
            {selected.requiresCustomerAcceptance && <p className="admin-callout compact">{t("La nueva fecha o precio requiere aceptación del cliente antes del pago.")}</p>}
            {selected.legacy && <p className="admin-callout compact admin-legacy-note"><strong>{t("Encargo histórico · solo lectura")}</strong><br/>{t("Este encargo conserva sus condiciones y datos originales. Las acciones económicas no están disponibles; puede archivarlo sin borrar su historial.")}</p>}
            <div className="admin-archive-actions"><button type="button" className="button secondary" disabled={busy} onClick={()=>openAction(selected.adminPresentation?.archived?'unarchive':'archive',selected)}><Icon name="layers" size={17}/>{selected.adminPresentation?.archived?d('restore'):d('archive')}</button></div>
            {selected.handover&&<dl className="admin-definition">
              <div><dt>{availabilityCopy.handover}</dt><dd>{selected.handover.at?dateLabel(selected.handover.at):availabilityCopy.unknown}</dd></div>
              {selected.handover.endsAt&&selected.handover.at&&<>
                <div><dt>{availabilityCopy.finish}</dt><dd>{dateLabel(selected.handover.endsAt)}</dd></div>
                <div><dt>{availabilityCopy.buffer}</dt><dd>{new Intl.NumberFormat(locale,{style:'unit',unit:'hour',maximumFractionDigits:1}).format((Date.parse(selected.handover.at)-Date.parse(selected.handover.endsAt))/3600000)}</dd></div>
              </>}
            </dl>}
            {selected.residentParkingOnly&&<p className="admin-callout compact">{availabilityCopy.parking}</p>}
            {selected.includedScope&&<section lang={selected.includedScope.language}><h3>{availabilityCopy.scope}</h3>
              <ul>{selected.includedScope.items.map(item=><li key={item}>{item}</li>)}</ul><small>{selected.includedScope.standardWindow}</small>
            </section>}
            <AdminBookingSnapshot booking={selected} language={locale} media={chat?.client.media}/>
            {!selected.legacy && <div className="admin-detail-actions">
              {['requested', 'date_proposed'].includes(selected.status) && selected.paidCents === 0 && selected.paymentStatus !== 'processing' && <button className="button" onClick={() => openAction('confirm', selected)}>{t("Revisar y confirmar")}</button>}
              {!selected.handover && ['requested', 'date_proposed', 'confirmed'].includes(selected.status) && selected.paidCents === 0 && selected.paymentStatus !== 'processing' && <button className="button secondary" onClick={() => openAction('propose_date', selected)}>{t("Proponer otra fecha")}</button>}
              {selected.status === 'confirmed' && selected.paymentStatus === 'paid' && !selected.requiresCustomerAcceptance && selected.paidCents === effectiveTotal(selected) && selected.refundedCents === 0 && selected.refundStatus === 'none' && <button className="button" onClick={() => openAction('start', selected)}>{t("Iniciar servicio")}</button>}
              {!selected.adminPresentation?.canComplete&&selected.status === 'in_progress' && selected.paymentStatus === 'paid' && selected.paidCents === effectiveTotal(selected) && selected.refundedCents === 0 && selected.refundStatus === 'none' && <button className="button" onClick={() => openAction('complete', selected)}>{t("Registrar horas y finalizar")}</button>}
              {selected.adminPresentation?.canComplete&&<button type="button" className="button" disabled={busy} onClick={()=>openAction('complete_fixed',selected)}><Icon name="check" size={18}/>{d('performed')}</button>}
              {!['completed', 'cancelled'].includes(selected.status) && <div className="admin-danger-action"><button className="text-button danger-text" disabled={selected.paymentStatus === 'processing'} onClick={() => openAction('cancel', selected)}>{t("Cancelar encargo")}</button></div>}
            </div>}
            {showEmailPreview && <div className="admin-email-preview"><strong>{t("Vista previa ·")}{' '}{LOCALE_NAMES[selected.locale]}</strong><div><h3>{confirmationCopy(selected.locale, Boolean(proposalPreview))[0]}</h3><p>{confirmationCopy(selected.locale, Boolean(proposalPreview))[1]}</p></div><small>{t("Ejemplo del mensaje de")}{' '}{proposalPreview ? t("propuesta") : t("confirmación")}{t(". No acredita un envío.")}</small></div>}

          <section className="admin-audit" aria-label={t("Actividad del encargo")}><h3>{t("Actividad del encargo")}</h3><ol>{data.audit.filter(event => event.bookingId === selected.id).sort((a,b)=>a.createdAt.localeCompare(b.createdAt)).map(event => <li key={event.id}><strong>{event.mailType?t(MAIL_ACTIVITY_LABELS[event.mailType]||'Correo al cliente'):auditLabels[event.action] || t("Actividad registrada")}</strong><small>{dateLabel(event.createdAt)} · {auditActorName(event,data)||(event.actor==='customer'?t('Cliente'):'Kraken')}{event.isTest ? ' · TEST' : ''}</small>{event.delivery&&<span className={isMailIncident(event.delivery)?'danger-text':'muted'}>{DELIVERY_NAMES[event.delivery]||t('Estado de envío por verificar')}</span>}</li>)}</ol>{!data.audit.some(event => event.bookingId === selected.id) && <p className="muted">{t("Sin actividad registrada.")}</p>}</section>
          </section>
          {!selected.legacy && selected.paidCents > selected.refundedCents && <section className="card admin-refund-card"><span className="icon-tile"><Icon name="repeat" size={26}/></span><h3>{selected.refundStatus === 'processing' ? t("Devolución en proceso") : t("Revisar devolución")}</h3><p>{t("Importe autorizado según las condiciones:")}{' '}<strong><Money cents={selected.refundableAllowanceCents === null ? null : refundableCents(selected)}/></strong>.</p><p className="muted">{t("Revisa las condiciones y el importe antes de solicitarla.")}</p><button className="button secondary" disabled={!canRefund || refundableCents(selected) === 0 || selected.refundStatus === 'processing'} onClick={() => openAction('request_refund', selected)}>{selected.refundStatus === 'processing' ? t("Esperando confirmación") : t("Revisar devolución")}</button>{refundableCents(selected) === 0 && <p className="muted">{t("No hay un importe autorizado disponible para una nueva solicitud de devolución.")}</p>}{!canRefund && <p className="muted">{t("Devoluciones pendientes de configuración.")}</p>}</section>}
          {chat?<section className="card admin-messages-card"><ChatEntry conversationId={selected.customerId} bookingId={selected.id} onOpen={()=>onTabChange('messages')}/><h3><Icon name="mail"/>{t("Mensajes del encargo")}</h3><div className="admin-messages-list">{selectedMessages.length ? selectedMessages.map(message => <article className={`admin-message ${message.author}`} key={message.id}><header><strong>{message.author === 'admin' ? 'Kraken' : message.author === 'system' ? t("Sistema") : t("Cliente")}</strong><time dateTime={message.createdAt}>{dateLabel(message.createdAt)}</time></header><p>{message.text}</p><small className={isMailIncident(message.delivery) ? 'danger-text' : 'muted'}>{DELIVERY_NAMES[message.delivery] || t("Estado de envío por verificar")}</small></article>) : <p className="muted">{t("No hay mensajes todavía.")}</p>}</div></section>:<section className="card admin-messages-card"><h3><Icon name="mail"/>{t("Mensajes del encargo")}</h3><div className="admin-messages-list">{selectedMessages.length ? selectedMessages.map(message => <article className={`admin-message ${message.author}`} key={message.id}><header><strong>{message.author === 'admin' ? 'Kraken' : message.author === 'system' ? t("Sistema") : t("Cliente")}</strong><time dateTime={message.createdAt}>{dateLabel(message.createdAt)}</time></header><p>{message.text}</p><small className={isMailIncident(message.delivery) ? 'danger-text' : 'muted'}>{DELIVERY_NAMES[message.delivery] || t("Estado de envío por verificar")}</small>{message.delivery === 'failed' && !selected.legacy && <button className="text-button" disabled={busy || !canRetryMessages} onClick={() => openAction('retry_message', selected, message.id)}><Icon name="repeat" size={15}/>{t("Revisar reenvío")}</button>}</article>) : <p className="muted">{t("No hay mensajes todavía.")}</p>}</div>{!selected.legacy && <form onSubmit={sendMessage}><FormField label={t("Nuevo mensaje")}><textarea rows={3} maxLength={4000} disabled={busy || !canWriteMessages} value={messageText} onChange={event => setMessageText(event.target.value)} placeholder={t("Escribe sobre este encargo…")} required/></FormField><button className="button secondary" disabled={busy || !canWriteMessages || !messageText.trim()}><Icon name="send" size={17}/>{busy ? t("Guardando…") : t("Registrar mensaje")}</button>{!canWriteMessages && <p className="muted">{t("Mensajería pendiente de configuración. Los mensajes existentes siguen disponibles.")}</p>}{canWriteMessages && data.capabilities?.emailReplies !== true && <p className="muted">{t("Los mensajes se guardan en el panel; el envío por correo todavía no está disponible.")}</p>}</form>}</section>}

        </> : <Empty title={t("Selecciona un encargo")} text={t("Aquí encontrarás la fecha, pago y conversación correspondientes.")}/>}
      </aside>}
    </div>

    {action && <ActionModal action={action} busy={busy} error={error} onClose={() => { if (!busy) { setAction(null); setError(''); } }} onSubmit={submitAction}/>}
    {client&&<AdminCustomerDetail customer={client} data={data} gateway={gateway} language={locale} media={chat?.client.media} onClose={()=>setClientId(null)} onOpenBooking={booking=>{selectBooking(booking);setClientId(null);onTabChange('orders');}} refresh={refresh} notify={notify}/>}
  </div>;
}

function confirmationCopy(locale: Locale, proposal = false): [string, string] {
  if (proposal) {
    const proposals: Record<Locale, [string, string]> = {
      es: ['Revisa nuestra propuesta.', 'Acepta la nueva fecha o el importe antes de continuar al pago.'],
      de: ['Bitte prüfen Sie unseren Vorschlag.', 'Bestätigen Sie den neuen Termin oder Betrag, bevor Sie bezahlen.'],
      en: ['Please review our proposal.', 'Accept the new date or amount before proceeding to payment.'],
      fr: ['Veuillez vérifier notre proposition.', 'Acceptez la nouvelle date ou le montant avant de procéder au paiement.'],
      it: ['Controlla la nostra proposta.', 'Accetta la nuova data o l’importo prima di procedere al pagamento.'],
      pt: ['Reveja a nossa proposta.', 'Aceite a nova data ou o valor antes de avançar para o pagamento.']
    };
    return proposals[locale];
  }
  const translations: Record<Locale, [string, string]> = {
    es: ['Tu servicio está confirmado.', 'Por favor, completa el pago antes del servicio.'],
    de: ['Ihr Termin ist bestätigt.', 'Bitte bezahlen Sie vor dem Einsatz.'],
    en: ['Your service is confirmed.', 'Please complete payment before the service.'],
    fr: ['Votre prestation est confirmée.', 'Veuillez effectuer le paiement avant la prestation.'],
    it: ['Il servizio è confermato.', 'Completa il pagamento prima del servizio.'],
    pt: ['O seu serviço está confirmado.', 'Conclua o pagamento antes do serviço.']
  };
  return translations[locale];
}

function ActionModal({ action, busy, error, onClose, onSubmit }: { action: ActionDialog; busy: boolean; error: string; onClose(): void; onSubmit(command: AdminAction): Promise<void> }) {
  const {language} = useTranslation();
  const locale = adminLanguage(language), t = adminCopy(locale), d=(key:Parameters<typeof phase3Text>[1])=>phase3Text(locale,key), SERVICE_LABELS = adminServices(t);
  const { booking, kind } = action;
  const availability = availabilityBookingCopy(locale);
  const needsHandover = kind==='confirm'&&booking.handover?.mode==='flexible';
  const [handover,setHandover] = useState(inputDate(booking.handover?.at||null));
  const [date, setDate] = useState(inputDate(activeAppointment(booking)));
  const monthly = booking.billingMode === 'monthly';
  const [amount, setAmount] = useState(kind === 'request_refund' ? (refundableCents(booking) / 100).toFixed(2) : effectiveTotal(booking) === null || (monthly && !booking.billingPeriod) ? '' : (effectiveTotal(booking)! / 100).toFixed(2));
  const [periodStart, setPeriodStart] = useState(booking.billingPeriod?.start || '');
  const [periodEnd, setPeriodEnd] = useState(booking.billingPeriod?.end || '');
  const [visits, setVisits] = useState(booking.billingPeriod ? String(booking.billingPeriod.visits) : '');
  const [text, setText] = useState('');
  const [hours, setHours] = useState('');
  const [reviewed, setReviewed] = useState(false);
  const [localError, setLocalError] = useState('');
  const titles: Record<DialogAction, string> = {release_capacity:availability.release,archive:d('archive'),unarchive:d('restore'),complete_fixed:d('performed'),confirm: t("Revisar y confirmar"), propose_date: t("Proponer otra fecha"), cancel: t("Cancelar el encargo"), start: t("Iniciar el servicio"), complete: t("Registrar horas y finalizar"), request_refund: t("Revisar devolución"), retry_message: t("Revisar reenvío"),resend_payment_link:t('Reenviar enlace de pago') };
  async function submit(event: FormEvent) {
    event.preventDefault(); if (busy) return; setLocalError('');
    try {
      let command: AdminAction;
      switch (kind) {
        case 'confirm': {
          const confirmedStart = zurichInputToIso(date, t);
          let billingPeriod: {start: string; end: string; visits: number} | undefined;
          if (monthly) {
            const validDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value + 'T00:00:00Z')) && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
            const count = Number(visits), appointmentDay = date.slice(0, 10);
            if (!validDay(periodStart) || !validDay(periodEnd) || periodStart > periodEnd || periodStart.slice(0, 7) !== periodEnd.slice(0, 7) || appointmentDay < periodStart || appointmentDay > periodEnd || !/^\d{1,2}$/.test(visits) || !Number.isSafeInteger(count) || count < 1 || count > 31) throw new AdminValidationError(t('Introduce un periodo válido y un número entero de visitas entre 1 y 31.'));
            billingPeriod = {start: periodStart, end: periodEnd, visits: count};
          }
          const totalCents = parseMoney(amount, t);
          if (billingPeriod && totalCents % billingPeriod.visits !== 0) throw new AdminValidationError(t('El total debe repartirse en importes por visita con un máximo de dos decimales.'));
          const [handoverDate,handoverTime]=handover.split('T');
          if(needsHandover&&(!reviewed||!handoverDate||!handoverTime))throw new AdminValidationError(availability.agreement);
          command = { type: kind, confirmedStart, totalCents, ...(billingPeriod ? {billingPeriod} : {}),
            ...(needsHandover?{agreedHandover:{date:handoverDate,time:handoverTime,confirmed:true}}:{}) }; break;
        }
        case 'propose_date': if (!text.trim()) throw new AdminValidationError(t("Explica al cliente la propuesta.")); command = { type: kind, proposedStart: zurichInputToIso(date, t), message: text.trim() }; break;
        case 'cancel': if (!text.trim()) throw new AdminValidationError(t("Indica el motivo de la cancelación.")); command = { type: kind, reason: text.trim() }; break;
        case 'release_capacity':case 'archive':case 'unarchive':command={type:kind};break;
        case 'complete_fixed':if(!reviewed)throw new AdminValidationError(d('performedConfirmed'));command={type:kind,servicePerformedConfirmed:true,...(text.trim()?{note:text.trim()}:{})};break;
        case 'start': command = { type: kind }; break;
        case 'complete': { const value = Number(hours.replace(',', '.')); if (!Number.isFinite(value) || value <= 0 || value > 168 || !Number.isSafeInteger(value * 4)) throw new AdminValidationError(t("Introduce las horas reales en incrementos de 0,25, hasta 168 horas.")); command = { type: kind, actualHours: value, note: text.trim() }; break; }
        case 'request_refund': { const cents = parseMoney(amount, t); if (cents > refundableCents(booking)) throw new AdminValidationError(t("El importe supera lo autorizado según las condiciones.")); if (!reviewed || !text.trim()) throw new AdminValidationError(t("Revisa las condiciones e indica el motivo antes de continuar.")); command = { type: kind, amountCents: cents, reason: text.trim() }; break; }
        case 'retry_message': if (!action.messageId || !reviewed) throw new AdminValidationError(t("Revisa el estado antes de reenviar.")); command = { type: kind, messageId: action.messageId }; break;
        case 'resend_payment_link':if(!reviewed)throw new AdminValidationError(t('Confirme el reenvío antes de continuar.'));command={type:kind};break;
      }
      await onSubmit(command);
    } catch (err) { setLocalError(errorMessage(err, t)); }
  }
  const changed = kind === 'confirm' && !needsHandover && (booking.requiresCustomerAcceptance || date !== inputDate(booking.confirmedStart ?? booking.requestedStart) || (monthly && (periodStart !== booking.billingPeriod?.start || periodEnd !== booking.billingPeriod?.end || Number(visits) !== booking.billingPeriod?.visits)) || (amount && (() => { try { return parseMoney(amount, t) !== effectiveTotal(booking); } catch { return true; } })()));
  return <Modal title={`${titles[kind]} · ${booking.reference}`} onClose={onClose}>
    <form onSubmit={submit} className="stack admin-action-form">
      <p className="muted">{SERVICE_LABELS[booking.service]} · {booking.propertySnapshot.city}</p>
      {needsHandover&&<>
        <FormField label={availability.handover}><input type="datetime-local" value={handover} onChange={e=>setHandover(e.target.value)} required/></FormField>
        <label className="check-field"><input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)} required/><span>{availability.agreement}</span></label>
      </>}
      {kind==='release_capacity'&&<label className="check-field"><input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)} required/><span>{availability.releaseNote}</span></label>}
      {(kind === 'confirm' || kind === 'propose_date') && <FormField label={t("Fecha y hora de Zúrich")} hint={t("El cliente verá la fecha con su estado correcto.")}><input type="datetime-local" value={date} readOnly={kind==='confirm'&&booking.handover?.mode==='selected'} onInput={e => setDate(e.currentTarget.value)} onChange={e => setDate(e.target.value)} required/></FormField>}
      {kind === 'confirm' && monthly && <fieldset className="stack admin-billing-period"><legend>{t('Periodo de facturación mensual')}</legend><p className="muted">{t('Confirma el periodo y el número real de visitas; no se deducen de la frecuencia.')}</p><div className="form-grid"><FormField label={t('Inicio del periodo')}><input type="date" value={periodStart} onChange={e => setPeriodStart(e.target.value)} required/></FormField><FormField label={t('Fin del periodo')}><input type="date" value={periodEnd} min={periodStart || undefined} onChange={e => setPeriodEnd(e.target.value)} required/></FormField><FormField label={t('Visitas confirmadas')}><input type="number" min="1" max="31" step="1" value={visits} onChange={e => setVisits(e.target.value)} required/></FormField></div></fieldset>}
      {(kind === 'confirm' || kind === 'request_refund') && <FormField label={kind === 'confirm' ? monthly ? t('Precio total del periodo · CHF') : t("Precio total confirmado · CHF") : t("Importe a devolver · CHF")} hint={kind === 'confirm' && monthly ? t('El importe introducido corresponde al periodo completo.') : undefined}><input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} required/></FormField>}
      {kind === 'confirm' && <><p className="admin-callout compact">{changed ? t("La nueva fecha o el nuevo importe requerirá aceptación del cliente. No se abrirá el pago hasta esa aceptación.") : t("Confirmar el servicio habilita el pago íntegro. No marca el encargo como pagado.")}</p><div className="admin-email-preview"><strong>{t("Vista previa ·")}{' '}{LOCALE_NAMES[booking.locale]}</strong><div><h3>{confirmationCopy(booking.locale, Boolean(changed))[0]}</h3><p>{confirmationCopy(booking.locale, Boolean(changed))[1]}</p></div><small>{t("El backend utiliza el mensaje que corresponda al estado final.")}</small></div></>}
      {kind==='archive'&&<p className="admin-callout compact">{d('archiveDescription')}</p>}{kind==='unarchive'&&<p className="admin-callout compact">{d('restoreDescription')}</p>}
      {kind==='complete_fixed'&&<><p>{d('performedDescription')}</p>{monthly&&<p className="admin-callout compact">{d('monthlyConfirmation')} {booking.billingPeriod?.start}–{booking.billingPeriod?.end}</p>}<label className="check-field"><input type="checkbox" checked={reviewed} onChange={event=>setReviewed(event.target.checked)} required/><span>{d('performedConfirmed')}</span></label></>}
      {kind === 'complete' && <><FormField label={t("Horas reales del servicio")}><input inputMode="decimal" value={hours} onChange={e => setHours(e.target.value)} placeholder={t("Por ejemplo, 3,5")} required/></FormField><p className="muted">{t("Registrar horas no cambia por sí solo el precio ni devuelve dinero. Cualquier ajuste económico sigue el procedimiento existente.")}</p></>}
      {['propose_date', 'cancel', 'complete', 'complete_fixed', 'request_refund'].includes(kind) && <FormField label={kind === 'propose_date' ? t("Mensaje para el cliente") : ['complete','complete_fixed'].includes(kind) ? t("Nota del servicio") : t("Motivo")}><textarea rows={4} maxLength={2000} value={text} onChange={e => setText(e.target.value)} required={!['complete','complete_fixed'].includes(kind)}/></FormField>}
      {kind === 'cancel' && <p className="admin-callout compact">{t("Cancelar conserva el historial. Si existe un cobro, revisa la devolución por separado; cancelar no demuestra que el dinero haya sido devuelto.")}</p>}
      {kind === 'start' && <p>{t("Se registrará el inicio de este servicio confirmado y pagado.")}</p>}
      {kind === 'request_refund' && <><dl className="admin-definition"><div><dt>{t("Cobrado")}</dt><dd><Money cents={booking.paidCents}/></dd></div><div><dt>{t("Ya devuelto")}</dt><dd><Money cents={booking.refundedCents}/></dd></div><div><dt>{t("Máximo disponible")}</dt><dd><Money cents={refundableCents(booking)}/></dd></div></dl><label className="check-field"><input type="checkbox" checked={reviewed} onChange={e => setReviewed(e.target.checked)} required/><span>{t("He revisado la transacción, las condiciones aceptadas y el importe.")}</span></label><p className="admin-callout compact">{t("La solicitud quedará en proceso. Solo la confirmación del proveedor o la verificación del procedimiento manual puede marcar una devolución como completada.")}</p></>}
      {kind === 'retry_message' && <><p>{t("El mensaje figura con una incidencia. El reenvío se solicita al backend con la misma referencia de encargo.")}</p><label className="check-field"><input type="checkbox" checked={reviewed} onChange={e => setReviewed(e.target.checked)} required/><span>{t("He revisado el estado del envío para evitar un mensaje duplicado.")}</span></label></>}
      {kind==='resend_payment_link'&&<><p>{t('Se enviará al cliente el enlace de pago de este encargo. No cambia el importe ni registra un pago.')}</p><dl className="admin-definition"><div><dt>{t('Encargo')}</dt><dd>{booking.reference}</dd></div><div><dt>{t('Precio confirmado')}</dt><dd><Money cents={effectiveTotal(booking)}/></dd></div></dl><label className="check-field"><input type="checkbox" checked={reviewed} onChange={event=>setReviewed(event.target.checked)} required/><span>{t('He revisado el encargo y autorizo enviar el enlace al cliente.')}</span></label></>}
      <ErrorText error={localError || error}/>
      <div className="modal-actions"><button type="button" className="button secondary" disabled={busy} onClick={onClose}>{t("Volver")}</button><button className="button" disabled={busy}>{busy ? t("Guardando…") : kind === 'request_refund' ? t("Solicitar devolución") : kind === 'retry_message' ? t("Solicitar reenvío") : titles[kind]}</button></div>
    </form>
  </Modal>;
}
