import {auth} from '../../src/auth/firebase-client';
import {createInvoicePaymentClient} from '../../src/invoicing/payment-page-client';
import {bookingCanOpenPaymentPage} from '../../src/invoicing/payment-page-actions';
import {paymentPageText} from '../../src/invoicing/payment-page-copy';
import PaymentBrands from '../PaymentBrands';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { Booking, BookingRequest, Locale, PageProps, Property, PropertyInput, Quote, Scope, ServiceId } from '../../src/dashboard/types';
import { canPay, GatewayError, validateProperty } from '../../src/dashboard/domain';
import { Empty, ErrorText, FormField, Icon, Money, dateLabel } from './ui';
import Modal from './CustomerModal';
import { customerBookingDate as bookingDate, customerBookingState, pastUnconfirmedBooking, nextCustomerBooking, scopeHasQuantities, customerDateBoundary as swissToday, customerRequestedDate as requestedDate, customerPricePreview, customerSelection, customerDeliveryLabel } from './customerLogic';
import { postcodeLocalityMatches } from '../../src/dashboard/locality';
import { BUSINESS_HOURS } from '../../src/config/business-hours.mjs';
import './customer.css';
import './customer-mobile.css';
import { useTranslation } from '../../i18n';
import { publicHref } from '../../src/routing/site-paths';
import { BOOKING_TERMS_VERSION } from '../../src/booking/terms';
import { getRegularMinimumHours, PRICING_LIMITS, pricingConfig, type BookingSelection, type WindowSelection, type EndOfTenancySelection } from '../../src/booking/pricing';
import { customerText, customerServiceLabels, customerExtraLabel, customerError, type CustomerTranslator } from './customerCopy';
import { myKrakenName } from '../../src/account/brand';
import { clearRegistrationDraft, readRegistrationDraft } from '../../src/account/registration-draft';
import {ChatEntry,useKrakenChat} from './chat/ChatContext';
import {chatLocale} from '../../src/chat/copy';
import {phase4Text} from './phase4-copy';
import CustomerCancellation from './CustomerCancellation';
import CustomerAccountSettings from './CustomerAccountSettings';
import CustomerBookingProgress,{customerProgressState} from './CustomerBookingProgress';
import {setDashboardUnsaved} from '../../src/dashboard/unsaved';
import {readCustomerRequestDraft,saveCustomerRequestDraft,clearCustomerRequestDraft,type CustomerRequestDraftSeed} from '../../src/dashboard/request-draft';
import {PrivateChatPhotos} from './chat/PrivateChatPhotos';
import PropertyPhotos from './PropertyPhotos';
import type {ChatPhotoReference} from '../../src/chat/types';
import { onlineCheckoutOffered } from '../../src/config/payment-methods';
import { availabilityBookingCopy } from './availability-booking-copy';
const SERVICES: ServiceId[] = ['windows', 'regular', 'deep', 'moveout', 'construction', 'moving'];
const EMPTY_SCOPE: Scope = { extras: [], notes: '' };
function errorMessage(error: unknown, t: CustomerTranslator): string { return customerError(error, t); }
function actionKey(keys: Map<string, string>, payload: unknown): string {
    const fingerprint = JSON.stringify(payload);
    let key = keys.get(fingerprint);
    if (!key) {
        key = crypto.randomUUID();
        keys.set(fingerprint, key);
    }
    return key;
}
function address(property: Property | PropertyInput): string {
    return [[property.street, property.number].filter(Boolean).join(' '), [property.postalCode, property.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
}
function cloneScope(scope: Scope): Scope {
    return { extras: [...scope.extras], notes: scope.notes, ...(scope.selection ? { selection: structuredClone(scope.selection) } : {}) };
}
function scopedSelection(scope: Scope, property?: Property): Scope {
    const copy = cloneScope(scope);
    if (copy.selection?.service === 'regular') {
        copy.selection.oven = copy.extras.includes('oven');
        copy.selection.fridge = copy.extras.includes('fridge');
    }
    if (copy.selection?.service === 'endOfTenancy' && property) {
        Object.assign(copy.selection, { propertyType: property.type, rooms: property.rooms, areaM2: property.areaM2, bathrooms: property.bathrooms });
    }
    if (copy.selection?.service === 'construction' && property) copy.selection.areaM2 = property.areaM2;
    return copy;
}
function editableProperty(property?: Property): PropertyInput {
    return property ? {
        name: property.name, type: property.type, street: property.street, number: property.number,
        postalCode: property.postalCode, city: property.city, rooms: property.rooms, areaM2: property.areaM2,
        bathrooms: property.bathrooms, floor: property.floor, elevator: property.elevator,
        fragranceFree: property.fragranceFree, pets: property.pets, notes: property.notes,
        favoriteService: property.favoriteService,
    } : {
        name: '', type: 'apartment', street: '', number: '', postalCode: '', city: '',
        rooms: 0, areaM2: 0, bathrooms: 0, floor: '', elevator: false,
        fragranceFree: false, pets: false, notes: '', favoriteService: 'windows',
    };
}
function CustomerStatus({booking}:{booking:Booking}) {
    const {language}=useTranslation();
    const state=customerBookingState(booking);
    const tone=['Pagado','Completado','Reembolsado'].includes(state)?'success':['Cancelado','Fecha solicitada vencida'].includes(state)?'warning':'neutral';
    return <span className={`badge ${tone}`}>{customerText(language,state)}</span>;
}
function CustomerPrice({cents}:{cents:number|null}) {
    const {language}=useTranslation();
    return cents===null?<span className="customer-price-pending">{customerText(language,'Kraken confirmará el precio')}</span>:<Money cents={cents}/>;
}
type WizardSeed=CustomerRequestDraftSeed;
type CustomerDialog = {
    kind: 'property';
    property?: Property;
    initial?: PropertyInput;
    repeat?: Booking;
    requestSeed?: WizardSeed;
} | {
    kind: 'archive';
    property: Property;
} | {
    kind: 'wizard';
    seed: WizardSeed;
} | {
    kind: 'booking';
    id: string;
    fallback: Booking;
} | {
    kind: 'repeat';
    booking: Booking;
} | null;
export default function CustomerDashboard({ data, gateway, tab, onTabChange, refresh, notify }: PageProps) {
    const { language } = useTranslation();
    const t: CustomerTranslator = (source, params) => customerText(language, source, params);
    const SERVICE_LABELS = customerServiceLabels(language);
    const quoteUrl = publicHref('/offerte', language);
    const customer = data.customers.find(person => person.id === data.session.uid);
    const customerId = customer?.id ?? data.session.uid;
    const properties = data.properties.filter(property => property.ownerId === customerId);
    const activeProperties = properties.filter(property => !property.archived);
    const bookings = data.bookings.filter(booking => booking.customerId === customerId);
    const upcoming = nextCustomerBooking(bookings);
    const expiredRequests = bookings.filter(booking=>pastUnconfirmedBooking(booking));
    const lastCompleted = [...bookings].filter(booking => booking.status === 'completed')
        .sort((a, b) => new Date(b.confirmedStart ?? b.requestedStart).getTime() - new Date(a.confirmedStart ?? a.requestedStart).getTime())[0];
    const [dialog, setDialog] = useState<CustomerDialog>(null);
    const [pageError, setPageError] = useState('');
    const [paymentBusy,setPaymentBusy]=useState<string|null>(null);
    async function openInvoicePayment(booking:Booking){
      if(paymentBusy||!bookingCanOpenPaymentPage(booking,data.capabilities))return;
      setPaymentBusy(booking.id);setPageError('');
      try{
        const uid=data.session.uid;
        if(auth.currentUser?.uid!==uid)throw new GatewayError('SESSION_REQUIRED','SESSION_REQUIRED',401);
        const path=await createInvoicePaymentClient({origin:window.location.origin,identity:()=>auth.currentUser}).link({bookingId:booking.id,language:chatLocale(language)});
        if(auth.currentUser?.uid!==uid)throw new GatewayError('SESSION_REQUIRED','SESSION_REQUIRED',401);
        window.location.assign(path);
      }catch(issue){setPageError(errorMessage(issue,t));}
      finally{setPaymentBusy(null);}
    }
    const [requestDraft,setRequestDraft]=useState<WizardSeed|null>(null);
    useEffect(()=>{setRequestDraft(readCustomerRequestDraft(data.session.uid,activeProperties.map(property=>property.id)));},[data.session.uid,activeProperties.map(property=>property.id).join('|')]);
    const [bookingFilter, setBookingFilter] = useState<'all' | 'active' | 'completed' | 'cancelled'>('all');
    const [archiveBusy, setArchiveBusy] = useState(false);
    const [archiveError, setArchiveError] = useState('');
    const keys = useRef(new Map<string, string>());
    // A draft only prefills an editable form. It never imports an order or creates a home on mount.
    useEffect(() => {
        const draft = readRegistrationDraft();
        if (!draft) return;
        clearRegistrationDraft();
        if (draft.email !== data.session.email.toLowerCase()) return;
        setDialog({ kind: 'property', initial: draft.property });
    }, [data.session.uid]);
    async function refreshAfterMutation() {
        try {
            await refresh();
            setPageError('');
        }
        catch {
            setPageError(t("El cambio se ha guardado, pero no se ha podido actualizar esta vista. Recarga los datos antes de hacer otro cambio."));
        }
    }
    function startRequest(property?: Property) {
        if (!customer?.phone || customer.phone.replace(/\D/g, '').length < 7) { notify(t('Añade un teléfono de contacto válido en Mi cuenta antes de solicitar un servicio.')); onTabChange('account'); return; }
        if (!activeProperties.length) {
            setDialog({ kind: 'property', requestSeed: {} });
            return;
        }
        const chosen=property??(activeProperties.length===1?activeProperties[0]:undefined);
        const saved=!property?readCustomerRequestDraft(data.session.uid,activeProperties.map(item=>item.id)):null;
        setDialog({kind:'wizard',seed:saved||{propertyId:chosen?.id,service:chosen?.favoriteService}});
    }
    function openBooking(booking: Booking) { setDialog({ kind: 'booking', id: booking.id, fallback: booking }); }
    useEffect(() => {
        const openFromChat = (event: Event) => {
            const id = (event as CustomEvent<{bookingId?:unknown}>).detail?.bookingId;
            if (typeof id !== 'string') return;
            const booking = data.bookings.find(row => row.id === id && row.customerId === data.session.uid);
            if (booking) openBooking(booking);
        };
        window.addEventListener('kraken-chat-open-booking', openFromChat);
        return () => window.removeEventListener('kraken-chat-open-booking', openFromChat);
    }, [data.bookings, data.session.uid]);
    async function archiveProperty() {
        if (dialog?.kind !== 'archive' || archiveBusy)
            return;
        setArchiveBusy(true);
        setArchiveError('');
        try {
            await gateway.archiveProperty(dialog.property.id, dialog.property.revision);
            setDialog(null);
            notify(t("Vivienda archivada. El historial se conserva."));
            await refreshAfterMutation();
        }
        catch (error) {
            setArchiveError(errorMessage(error, t));
        }
        finally {
            setArchiveBusy(false);
        }
    }
    const visibleBookings = [...bookings].filter(booking => bookingFilter === 'all'
        || (bookingFilter === 'active' ? !['completed', 'cancelled'].includes(booking.status) : booking.status === bookingFilter))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const propertyCard = (property: Property) => <article className="card customer-property" key={property.id}>
    <div className="customer-property-image"><img src="/dashboard-approved/property.svg" alt=""/></div>
    <div className="customer-property-content">
      <h3>{property.name}</h3><p>{property.city} · {property.type === 'apartment' ? t("Apartamento") : t("Casa")}</p>
      {property.snapshotIncomplete ? <p className="customer-property-facts">{t('Características pendientes de completar.')}</p> : <p className="customer-property-facts"><span><Icon name="bed" size={17}/>{property.rooms.toLocaleString(language)}{" " + t("habitaciones")}</span><span><Icon name="layers" size={17}/>{property.areaM2} m²</span><span><Icon name="bath" size={17}/>{property.bathrooms} {property.bathrooms === 1 ? t("ba\u00F1o") : t("ba\u00F1os")}</span></p>}
      <div className="customer-property-tags"><span><Icon name={property.favoriteService} size={15}/>{SERVICE_LABELS[property.favoriteService]}</span>{property.fragranceFree && <span><Icon name="leaf" size={15}/>{t("Sin perfumes")}</span>}{property.pets && <span>{t("Con mascotas")}</span>}</div>
      {tab==='properties'&&<PropertyPhotos propertyId={property.id} language={language}/>}
      <div className="customer-property-actions"><button className="button" onClick={() => startRequest(property)}><Icon name="home" size={18}/>{t("Usar esta vivienda")}</button><button className="button secondary" onClick={() => setDialog({ kind: 'property', property })}><Icon name="edit" size={17}/>{t("Editar")}</button>{tab === 'properties' && <button className="icon-button" aria-label={t('Archivar {name}', { name: property.name })} onClick={() => { setArchiveError(''); setDialog({ kind: 'archive', property }); }}><Icon name="trash" size={18}/></button>}</div>
    </div>
  </article>;
    return <main className={'customer-page'+(tab==='home'?' customer-home-page'+(requestDraft||expiredRequests.length||pageError?' customer-home-has-notice':''):'')}>
    <ErrorText error={pageError}/>
    {pageError && <button className="button secondary" onClick={() => { void refresh().then(() => setPageError('')).catch(error => setPageError(errorMessage(error, t))); }}>{t("Actualizar datos")}</button>}

    {tab === 'home' && <>
      <section className="customer-hero" data-kraken-tour="overview">
        <div><p className="customer-eyebrow">{t("Hola,") + " "}{customer?.name ?? data.session.name}</p><h1>{t("Tu hogar, ya preparado.")}</h1><p>{t("Tus datos guardados. Tu pr\u00F3xima solicitud, m\u00E1s f\u00E1cil.")}</p><button className="button" data-kraken-tour="new-request" onClick={() => startRequest()}><Icon name="plus"/>{t("Solicitar un servicio")}</button></div>
        <div className="customer-hero-art" aria-hidden="true"><span className="customer-mint-wave"/><img src="/dashboard-approved/kai-compact.webp" alt="" width="320" height="320" decoding="async"/></div>
      </section>
      {requestDraft&&<p className="customer-request-draft"><span>{phase4Text(language,'draftAvailable')}</span><button type="button" className="button secondary" onClick={()=>setDialog({kind:'wizard',seed:requestDraft})}>{phase4Text(language,'resumeDraft')}</button></p>}
      <div className="customer-overview-grid">
        <section className="card customer-next-service"><div className="section-heading"><span className="icon-tile mint"><Icon name="calendar"/></span><h2>{t("Pr\u00F3ximo servicio")}</h2></div>
          {upcoming ? <div className="customer-next-body"><span className="customer-service-illustration"><Icon name={upcoming.service} size={47}/></span><div><h3>{SERVICE_LABELS[upcoming.service]}</h3><p>{upcoming.propertySnapshot.name} · {upcoming.propertySnapshot.city}</p><p className="customer-icon-line"><Icon name="calendar" size={17}/>{t(bookingDate(upcoming).label)}: {dateLabel(bookingDate(upcoming).start, language)}</p><CustomerStatus booking={upcoming}/><p className="muted customer-small">{upcoming.status === 'requested' ? t("Kraken revisar\u00E1 el alcance y confirmar\u00E1 la fecha.") : upcoming.requiresCustomerAcceptance ? t("Tienes una propuesta pendiente de aceptar.") : t("Consulta el estado y todos los detalles de tu solicitud.")}</p></div><button className="customer-text-link" onClick={() => openBooking(upcoming)}>{t("Ver solicitud") + " "}<Icon name="right" size={18}/></button>{bookingCanOpenPaymentPage(upcoming,data.capabilities)&&<div className="customer-next-payment">{upcoming.paymentDueAt&&<p className="muted">{paymentPageText(chatLocale(language),"due")} {dateLabel(upcoming.paymentDueAt,language)}</p>}<button type="button" className="button" disabled={Boolean(paymentBusy)} onClick={()=>void openInvoicePayment(upcoming)}><Icon name="card"/>{paymentPageText(chatLocale(language),"pay")}</button></div>}</div>
                : <div className="customer-next-empty"><p>{t("A\u00FAn no tienes servicios pendientes.")}</p><button className="button secondary" onClick={() => startRequest()}>{t("Preparar mi primera solicitud") + " "}<Icon name="arrow" size={17}/></button></div>}
        </section>
        <section className="card customer-steps-card"><h3><Icon name="layers"/>{t("Vivienda \u2192 Servicio \u2192 Fecha \u2192 Revisar")}</h3><p>{t("El precio se consulta de nuevo antes de solicitar.")}</p><div className="customer-steps-art" aria-hidden="true">{(['home', 'sparkles', 'calendar', 'check'] as const).map((name, index) => <span key={name}><i><Icon name={name} size={29}/></i>{index < 3 && <Icon name="arrow" size={17}/>}</span>)}</div></section>
      </div>
      {expiredRequests.map(booking=><section className="customer-expired-request" key={booking.id}><div><strong>{t('Fecha solicitada vencida')}</strong><p>{SERVICE_LABELS[booking.service]} · {dateLabel(booking.requestedStart,language)}</p></div><button className="button secondary" onClick={()=>openBooking(booking)}>{t('Elegir una nueva fecha')}</button></section>)}
      <section className="customer-section"><div className="section-heading"><span className="icon-tile mint"><Icon name="home"/></span><h2>{t("Mis viviendas")}</h2>{activeProperties.length > 1 && <button className="customer-text-link" onClick={() => onTabChange('properties')}>{t("Ver todas") + " "}<Icon name="right" size={17}/></button>}</div><div className="customer-homes-grid">{activeProperties.slice(0, 1).map(propertyCard)}<button className="customer-add-property" onClick={() => setDialog({ kind: 'property' })}><span><Icon name="plus" size={32}/></span><strong>{t("A\u00F1adir vivienda")}</strong><small>{t("Guarda los datos una vez.")}</small></button></div></section>
      {lastCompleted && <section className="card customer-last-service"><h2><span className="icon-tile mint"><Icon name="sparkles"/></span>{t("Tu \u00FAltimo servicio")}</h2><div><strong>{SERVICE_LABELS[lastCompleted.service]}</strong><span className="muted">{dateLabel(lastCompleted.confirmedStart ?? lastCompleted.requestedStart, language)}</span></div><button className="button" onClick={() => setDialog({ kind: 'repeat', booking: lastCompleted })}><Icon name="repeat"/>{t("Pedir de nuevo")}</button></section>}
      <p className="customer-guest-note">{t("Este espacio guarda tus viviendas y solicitudes. Tambi\u00E9n puedes") + " "}<a href={quoteUrl}>{t("solicitar un servicio sin crear una cuenta")}</a>.</p>
    </>}

    {tab === 'properties' && <>
      <header className="customer-page-heading" data-kraken-tour="homes"><div><p className="customer-eyebrow">{myKrakenName(language)}</p><h1>{t("Mis viviendas")}</h1><p>{t("Detalles guardados para preparar el siguiente servicio.")}</p></div><button className="button" onClick={() => setDialog({ kind: 'property' })}><Icon name="plus"/>{t("A\u00F1adir vivienda")}</button></header>
      <p className="customer-history-note"><Icon name="shield" size={19}/>{t("Los cambios en una vivienda se aplican a nuevas solicitudes. Cada encargo anterior conserva sus datos originales.")}</p>
      {activeProperties.length ? <div className="customer-properties-list">{activeProperties.map(propertyCard)}</div> : <Empty title={t("Tu primera vivienda, en un momento")} text={t("A\u00F1ade su direcci\u00F3n y las caracter\u00EDsticas que nos ayudar\u00E1n a preparar el trabajo.")} action={<button className="button" onClick={() => setDialog({ kind: 'property' })}><Icon name="plus"/>{t("A\u00F1adir vivienda")}</button>}/>}
      {properties.some(property => property.archived) && <details className="card customer-archived"><summary>{t("Viviendas archivadas (")}{properties.filter(property => property.archived).length})</summary><p className="muted">{t("Se conservan como referencia. Puedes crear una nueva vivienda con estos datos.")}</p>{properties.filter(property => property.archived).map(property => <div className="customer-archive-row" key={property.id}><div><strong>{property.name}</strong><p>{address(property)}</p></div><button className="button secondary" onClick={() => setDialog({ kind: 'property', initial: { ...editableProperty(property), name: t('{name} · copia', { name: property.name }) } })}>{t("Crear copia")}</button></div>)}</details>}
    </>}

    {tab === 'bookings' && <>
      <header className="customer-page-heading" data-kraken-tour="orders"><div><p className="customer-eyebrow">{t("Cada detalle, en su sitio")}</p><h1>{t("Mis encargos")}</h1><p>{t("Solicitudes, citas, mensajes y pagos.")}</p></div><button className="button" onClick={() => startRequest()}><Icon name="plus"/>{t("Solicitar servicio")}</button></header>
      <ChatEntry/><div className="customer-filter-row" aria-label={t("Filtrar encargos")}>{([['all', t("Todos")], ['active', t("En curso")], ['completed', t("Completados")], ['cancelled', t("Cancelados")]] as const).map(([value, label]) => <button key={value} className={`customer-filter ${bookingFilter === value ? 'selected' : ''}`} aria-pressed={bookingFilter === value} onClick={() => setBookingFilter(value)}>{label}</button>)}</div>
      {visibleBookings.length ? <div className="customer-booking-list">{visibleBookings.map(booking => <article className="card customer-booking-row" key={booking.id}><span className="icon-tile"><Icon name={booking.service} size={27}/></span><div className="customer-booking-summary"><span className="customer-reference">{booking.reference}{booking.isTest ? ' · TEST' : ''}</span><h2>{SERVICE_LABELS[booking.service]}</h2><p>{booking.propertySnapshot.name} · {booking.propertySnapshot.city}</p><p className="customer-small">{t(bookingDate(booking).label)}: {dateLabel(bookingDate(booking).start, language)}{" " + t("\u00B7 hora de Z\u00FArich")}</p><div className="customer-status-group"><CustomerStatus booking={booking}/></div></div><div className="customer-booking-price"><strong><CustomerPrice cents={(booking.confirmedPrice ?? booking.price).totalCents}/></strong><button className="button secondary" onClick={() => openBooking(booking)}>{t("Ver detalles") + " "}<Icon name="right" size={17}/></button><ChatEntry bookingId={booking.id}/><button className="customer-text-link" onClick={() => setDialog({ kind: 'repeat', booking })}><Icon name="repeat" size={16}/>{t("Pedir de nuevo")}</button></div></article>)}</div> : <Empty title={t("No hay encargos en esta vista")} text={t("Cuando solicites un servicio, encontrar\u00E1s aqu\u00ED su estado y los siguientes pasos.")} action={<button className="button" onClick={() => startRequest()}>{t("Solicitar servicio")}</button>}/>}
    </>}

    {tab === 'account' && <>
      <header className="customer-page-heading" data-kraken-tour="account"><div><p className="customer-eyebrow">{t("Tu informaci\u00F3n")}</p><h1>{t("Mi cuenta")}</h1><p>{t("Mant\u00E9n tus datos de contacto al d\u00EDa.")}</p></div></header>
      <CustomerAccountSettings customer={customer ?? {id:data.session.uid,name:data.session.name,email:data.session.email,phone:'',locale:data.session.locale,isTest:false}} data={data} gateway={gateway} refresh={refreshAfterMutation} notify={notify}/>
      <section className="card customer-account-help"><h2>{t("\u00BFNecesito una cuenta para pedir un servicio?")}</h2><p>{t("Este panel utiliza una cuenta para guardar viviendas e historial. La") + " "}<a href={quoteUrl}>{t("calculadora p\u00FAblica")}</a>{" " + t("permite continuar como invitado.")}</p><p className="muted">{t("Cambiar el idioma preferido guarda tu elecci\u00F3n para las comunicaciones. La interfaz conserva el idioma elegido en la web.")}</p></section>
    </>}

    {dialog?.kind === 'property' && <PropertyEditor ownerUid={data.session.uid} property={dialog.property} initial={dialog.initial} continuing={Boolean(dialog.repeat)} requesting={Boolean(dialog.requestSeed)} gateway={gateway} onClose={() => setDialog(null)} onSaved={async (property) => {
                const repeat = dialog.repeat;
                const requestSeed = dialog.requestSeed;
                notify(t("Vivienda guardada."));
                await refreshAfterMutation();
                setDialog(repeat ? { kind: 'wizard', seed: { propertyId: property.id, service: repeat.service, scope: cloneScope(repeat.scopeSnapshot) } }
                    : requestSeed ? { kind: 'wizard', seed: { ...requestSeed, propertyId: property.id,photoIds:undefined, service: requestSeed.service ?? property.favoriteService } } : null);
            }}/>}
    {dialog?.kind === 'archive' && <Modal title={t('Archivar {name}', { name: dialog.property.name })} onClose={() => { if (!archiveBusy)
        setDialog(null); }}><div className="stack"><p>{t("Esta vivienda dejar\u00E1 de estar disponible para nuevas solicitudes. Los encargos, mensajes y pagos anteriores se conservar\u00E1n.")}</p><ErrorText error={archiveError}/><div className="customer-dialog-actions"><button className="button secondary" disabled={archiveBusy} onClick={() => setDialog(null)}>{t("Conservar vivienda")}</button><button className="button" disabled={archiveBusy} onClick={() => { void archiveProperty(); }}>{archiveBusy ? <Icon name="loading"/> : <Icon name="trash"/>}{t("Archivar vivienda")}</button></div></div></Modal>}
    {dialog?.kind === 'wizard' && <BookingWizard ownerUid={data.session.uid} properties={activeProperties} seed={dialog.seed} gateway={gateway} locale={customer?.locale ?? data.session.locale} keys={keys.current} onClose={() => {setRequestDraft(readCustomerRequestDraft(data.session.uid,activeProperties.map(property=>property.id)));setDialog(null);}} onCreated={async (booking) => { clearCustomerRequestDraft(data.session.uid);setRequestDraft(null);notify(t("Solicitud recibida. La fecha a\u00FAn requiere confirmaci\u00F3n.")); await refreshAfterMutation(); setDialog({ kind: 'booking', id: booking.id, fallback: booking }); }} onAddProperty={seed => setDialog({ kind: 'property', requestSeed: seed })}/>}
    {dialog?.kind === 'repeat' && <RepeatService booking={dialog.booking} properties={activeProperties} onClose={() => setDialog(null)} onUseCurrent={property => setDialog({ kind: 'wizard', seed: { propertyId: property.id, service: dialog.booking.service, scope: cloneScope(dialog.booking.scopeSnapshot) } })} onUseSnapshot={() => setDialog({ kind: 'property', initial: { ...editableProperty(dialog.booking.propertySnapshot), name: t('{name} · copia', { name: dialog.booking.propertySnapshot.name }) }, repeat: dialog.booking })}/>}
    {dialog?.kind === 'booking' && <BookingDetail booking={bookings.find(booking => booking.id === dialog.id) ?? dialog.fallback} messages={data.messages.filter(message => message.bookingId === dialog.id)} capabilities={data.capabilities} gateway={gateway} keys={keys.current} onClose={() => setDialog(null)} onRefresh={refreshAfterMutation} onInvoices={()=>{setDialog(null);onTabChange('invoices');}} onRepeat={booking => setDialog({ kind: 'repeat', booking })}/>}
  </main>;
}
function PropertyEditor({ownerUid, property, initial, continuing, requesting, gateway, onClose, onSaved }: {
    ownerUid:string;
    property?: Property;
    initial?: PropertyInput;
    continuing: boolean;
    requesting: boolean;
    gateway: PageProps['gateway'];
    onClose(): void;
    onSaved(property: Property): Promise<void>;
}) {
    const { language } = useTranslation();
    const t: CustomerTranslator = (source, params) => customerText(language, source, params);
    const SERVICE_LABELS = customerServiceLabels(language);
    const [form, setForm] = useState<PropertyInput>(() => initial ?? editableProperty(property));
    const initialForm=useRef(JSON.stringify(initial??editableProperty(property)));
    useEffect(()=>{setDashboardUnsaved(ownerUid,'property-editor',JSON.stringify(form)!==initialForm.current);return()=>setDashboardUnsaved(ownerUid,'property-editor',false);},[ownerUid,JSON.stringify(form)]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [localityError,setLocalityError]=useState('');
    const localityErrorId=useId(),postalRef=useRef<HTMLInputElement>(null),localityRequest=useRef<AbortController|null>(null);
    useEffect(()=>()=>{localityRequest.current?.abort();},[]);
    const update = <K extends keyof PropertyInput>(key: K, value: PropertyInput[K]) => {setForm(current => ({ ...current, [key]: value }));if(key==='postalCode'||key==='city')setLocalityError('');};
    async function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (busy)
            return;
        const fieldErrors = validateProperty(form);
        if (Object.keys(fieldErrors).length) {
            setError(t('Revisa los campos de la vivienda indicados.'));
            return;
        }
        setBusy(true);
        setError('');
        try {
            const controller=new AbortController();localityRequest.current=controller;
            const timeout=window.setTimeout(()=>controller.abort(),10000);
            try {
                const response=await fetch('/api/contact/geocode',{method:'POST',credentials:'same-origin',referrerPolicy:'strict-origin',signal:controller.signal,headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({query:form.postalCode,language})});
                if(!response.ok||!response.headers.get('content-type')?.includes('application/json'))throw new GatewayError('POSTCODE_LOCALITY_UNAVAILABLE','',503);
                const found=await response.json();
                if(!Array.isArray(found.candidates)||!found.candidates.length)throw new GatewayError('POSTCODE_LOCALITY_UNAVAILABLE','',503);
                if(!postcodeLocalityMatches(form.postalCode,form.city,found.candidates)){
                    setLocalityError(t('El código postal y la localidad no coinciden.'));requestAnimationFrame(()=>postalRef.current?.focus());return;
                }
            } catch(issue){if(issue instanceof GatewayError)throw issue;throw new GatewayError('POSTCODE_LOCALITY_UNAVAILABLE','',503);}
            finally {window.clearTimeout(timeout);if(localityRequest.current===controller)localityRequest.current=null;}
            const saved = await gateway.saveProperty(form, property?.id, property?.revision);
            setDashboardUnsaved(ownerUid,'property-editor',false);
            await onSaved(saved);
        }
        catch (issue) {
            setError(errorMessage(issue, t));
        }
        finally {
            setBusy(false);
        }
    }
    return <Modal title={property ? t("Editar vivienda") : continuing ? t("Preparar una copia de la vivienda") : t("A\u00F1adir vivienda")} onClose={() => { if (!busy)
        onClose(); }} wide><form onSubmit={event => { void save(event); }} className="stack">
    <p className="muted">{continuing ? t("Revisa los datos hist\u00F3ricos. Al guardar se crear\u00E1 una vivienda nueva y podr\u00E1s preparar el servicio con un precio y una fecha nuevos.") : t("Estos datos ayudar\u00E1n a preparar tus pr\u00F3ximas solicitudes.")}{" " + t("Los encargos anteriores conservar\u00E1n su informaci\u00F3n original.")}</p>
    <fieldset disabled={busy} className="customer-fieldset"><div className="form-grid">
      <FormField label={t("Nombre de la vivienda")}><input autoFocus required minLength={2} maxLength={80} value={form.name} onChange={event => update('name', event.target.value)} placeholder={t("Mi casa")} autoComplete="off"/></FormField>
      <FormField label={t("Tipo")}><select value={form.type} onChange={event => update('type', event.target.value as PropertyInput['type'])}><option value="apartment">{t("Apartamento")}</option><option value="house">{t("Casa")}</option></select></FormField>
      <FormField label={t("Calle")}><input required minLength={2} maxLength={160} value={form.street} onChange={event => update('street', event.target.value)} autoComplete="address-line1"/></FormField>
      <FormField label={t("N\u00FAmero")}><input required maxLength={20} value={form.number} onChange={event => update('number', event.target.value)}/></FormField>
      <FormField label={t("C\u00F3digo postal")}><input ref={postalRef} aria-invalid={!!localityError||undefined} aria-describedby={localityError?localityErrorId:undefined} required inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={form.postalCode} onChange={event => update('postalCode', event.target.value)} autoComplete="postal-code"/></FormField>
      <FormField label={t("Localidad")}><input aria-invalid={!!localityError||undefined} aria-describedby={localityError?localityErrorId:undefined} required minLength={2} maxLength={100} value={form.city} onChange={event => update('city', event.target.value)} autoComplete="address-level2"/></FormField>
      <FormField label={t("Habitaciones")}><input required type="number" min="0.5" max="50" step="0.5" value={form.rooms || ''} onChange={event => update('rooms', Number(event.target.value))}/></FormField>
      <FormField label={t("Superficie (m\u00B2)")}><input required type="number" min="0.01" max="10000" step="any" value={form.areaM2 || ''} onChange={event => update('areaM2', Number(event.target.value))}/></FormField>
      <FormField label={t("Ba\u00F1os")}><input required type="number" min="0" max="50" step="1" value={form.bathrooms} onChange={event => update('bathrooms', Number(event.target.value))}/></FormField>
      <FormField label={t("Planta")}><input maxLength={30} value={form.floor} onChange={event => update('floor', event.target.value)} placeholder={t("Baja, 1.\u00AA, 2.\u00AA\u2026")}/></FormField>
      <FormField label={t("Servicio habitual")}><select value={form.favoriteService} onChange={event => update('favoriteService', event.target.value as ServiceId)}>{SERVICES.map(service => <option key={service} value={service}>{SERVICE_LABELS[service]}</option>)}</select></FormField>
    </div>{localityError&&<p className="customer-postcode-error" id={localityErrorId} role="alert">{localityError}</p>}<div className="customer-check-options"><label><input type="checkbox" checked={form.elevator} onChange={event => update('elevator', event.target.checked)}/>{t("Hay ascensor")}</label><label><input type="checkbox" checked={form.fragranceFree} onChange={event => update('fragranceFree', event.target.checked)}/>{t("Prefiero productos sin perfume")}</label><label><input type="checkbox" checked={form.pets} onChange={event => update('pets', event.target.checked)}/>{t("Hay mascotas")}</label></div>
    <FormField label={t("Indicaciones de acceso o preferencias")} hint={t("No guardes contrase\u00F1as ni c\u00F3digos de acceso aqu\u00ED.")}><textarea rows={3} maxLength={2000} value={form.notes} onChange={event => update('notes', event.target.value)}/></FormField></fieldset>
    <ErrorText error={error}/><div className="customer-dialog-actions"><button className="button secondary" type="button" disabled={busy} onClick={onClose}>{t("Cancelar")}</button><button className="button" disabled={busy}>{busy && <Icon name="loading"/>}{busy ? t("Guardando\u2026") : continuing ? t("Guardar copia y continuar") : requesting ? t("Guardar y continuar") : t("Guardar vivienda")}</button></div>
  </form></Modal>;
}
export function BookingWizard({ownerUid,properties, seed, gateway, locale, keys, onClose, onCreated, onAddProperty }: {
    ownerUid:string;
    properties: Property[];
    seed: WizardSeed;
    gateway: PageProps['gateway'];
    locale: Locale;
    keys: Map<string, string>;
    onClose(): void;
    onCreated(booking: Booking): Promise<void>;
    onAddProperty(seed: WizardSeed): void;
}) {
    const { language } = useTranslation();
    const t: CustomerTranslator = (source, params) => customerText(language, source, params);
    const SERVICE_LABELS = customerServiceLabels(language),chat=useKrakenChat(),d=(key:Parameters<typeof phase4Text>[1])=>phase4Text(language,key);
    const [step, setStep] = useState(seed.propertyId || properties.length === 1 ? 1 : 0);
    const requestLocale = seed.locale??locale;
    const [propertyId, setPropertyId] = useState(seed.propertyId ?? properties[0]?.id ?? '');
    const [service, setService] = useState<ServiceId>(seed.service ?? properties.find(property => property.id === propertyId)?.favoriteService ?? 'windows');
    const [scope, setScope] = useState<Scope>(() => seed.scope ? cloneScope(seed.scope) : { ...EMPTY_SCOPE, extras: [], selection:customerSelection(service,properties.find(item=>item.id===propertyId)) });
    const [photoIds,setPhotoIds]=useState<string[]|undefined>(seed.photoIds);
    const [photoRefs,setPhotoRefs]=useState<ChatPhotoReference[]>([]);
    const [discardOpen,setDiscardOpen]=useState(false);
    const discardRef=useRef<HTMLDialogElement>(null),keepEditingRef=useRef<HTMLButtonElement>(null);
    const [date, setDate] = useState(seed.date ?? '');
    const [time, setTime] = useState(seed.time ?? '10:00');
    const [quoteState, setQuoteState] = useState<{
        quote: Quote;
        fingerprint: string;
    } | null>(null);
    const [accepted, setAccepted] = useState(false);
    const [busy, setBusy] = useState<'quote' | 'request' | null>(null);
    const [error, setError] = useState('');
    const [now, setNow] = useState(Date.now());
    const [uncertainAttempt, setUncertainAttempt] = useState<{
        input: BookingRequest;
        key: string;
    } | null>(null);
    const requestSerial = useRef(0);
    const stepTitle = useRef<HTMLHeadingElement>(null);
    const property = properties.find(item => item.id === propertyId);
    const fullScope = scopedSelection(scope, property);
    const fingerprint = JSON.stringify({ propertyId, propertyRevision: property?.revision, service, scope: fullScope, locale: requestLocale });
    const currentFingerprint = useRef(fingerprint);
    currentFingerprint.current = fingerprint;
    const quote = quoteState?.fingerprint === fingerprint ? quoteState.quote : null;
    const estimate = customerPricePreview(service, fullScope, property);
    const expired = !quote || !Number.isFinite(Date.parse(quote.expiresAt)) || Date.parse(quote.expiresAt) <= now;
    const revisionChanged = Boolean(quote && property && quote.propertyRevision !== property.revision);
    const locked = Boolean(busy || uncertainAttempt);
    const extras = ['regular', 'deep'].includes(service) ? ['oven', 'fridge'] : []; // Other scope needs measured quantities and server review.
    const extraChoices = [...new Set([...extras, ...scope.extras])];
    const termsUrl = publicHref('/terms', language);
    const draft={propertyId,service,scope:cloneScope(fullScope),date,time,locale:requestLocale,...(photoIds!==undefined?{photoIds}: {})};
    const initialDraft=useRef(JSON.stringify(draft));
    const draftDirty=Boolean(seed.scope||seed.date||step>1||JSON.stringify(draft)!==initialDraft.current);
    useEffect(()=>{setDashboardUnsaved(ownerUid,'booking-request',draftDirty);if(draftDirty)saveCustomerRequestDraft(ownerUid,draft);return()=>setDashboardUnsaved(ownerUid,'booking-request',false);},[ownerUid,draftDirty,propertyId,service,JSON.stringify(fullScope),date,time,requestLocale,photoIds?.join('|')]);
    useEffect(()=>{if(!discardOpen)return;const dialog=discardRef.current,previous=document.activeElement as HTMLElement|null;dialog?.showModal();keepEditingRef.current?.focus();return()=>{dialog?.close();previous?.isConnected&&previous.focus({preventScroll:true});};},[discardOpen]);
    function requestClose(){if(busy)return;if(uncertainAttempt){onClose();return;}if(draftDirty){setDiscardOpen(true);return;}onClose();}
    function discard(){clearCustomerRequestDraft(ownerUid);setDashboardUnsaved(ownerUid,'booking-request',false);setDiscardOpen(false);onClose();}
    function photoChange(photos:ChatPhotoReference[]){setPhotoRefs(photos);setPhotoIds(previous=>previous===undefined?photos.map(photo=>photo.id):previous.filter(id=>photos.some(photo=>photo.id===id)));}
    useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 15000); return () => window.clearInterval(timer); }, []);
    useEffect(() => { setAccepted(false); }, [fingerprint, date, time,photoIds?.join('|')]);
    useEffect(() => { stepTitle.current?.focus({ preventScroll: true }); }, [step]);
    useEffect(() => () => { requestSerial.current++; }, []);
    async function calculate() {
        if (busy || uncertainAttempt || !property)
            return;
        const serial = ++requestSerial.current;
        const requestedFingerprint = fingerprint;
        setBusy('quote');
        setError('');
        setAccepted(false);
        setQuoteState(null);
        try {
            const result = await gateway.quote({ propertyId, service, scope: cloneScope(fullScope), locale: requestLocale });
            if (serial === requestSerial.current && requestedFingerprint === currentFingerprint.current) {
                if (result.propertyRevision !== property.revision)
                    throw new Error('La vivienda ha cambiado. Actualiza sus datos antes de solicitar un nuevo presupuesto.');
                setQuoteState({ quote: result, fingerprint: requestedFingerprint });
                setNow(Date.now());
            }
        }
        catch (issue) {
            if (serial === requestSerial.current)
                setError(errorMessage(issue, t));
        }
        finally {
            if (serial === requestSerial.current)
                setBusy(null);
        }
    }
    async function submitRequest(retry = false) {
        if (busy)
            return;
        let attempt = uncertainAttempt;
        if (!retry || !attempt) {
            if (!property || !quote || expired || Date.parse(quote.expiresAt) <= Date.now() || revisionChanged || !accepted) {
                setNow(Date.now());
                setError(t("Revisa el presupuesto vigente y acepta las condiciones antes de enviar."));
                return;
            }
            try {
                const input: BookingRequest = { propertyId, service, scope: cloneScope(fullScope), locale: requestLocale, quoteId: quote.id, requestedStart: requestedDate(date, time), termsVersion: BOOKING_TERMS_VERSION, acceptTerms: true,photoIds:photoIds||[] };
                attempt = { input, key: actionKey(keys, { operation: 'requestBooking', input }) };
            }
            catch (issue) {
                setError(errorMessage(issue, t));
                return;
            }
        }
        if (!attempt)
            return;
        setBusy('request');
        setError('');
        try {
            const booking = await gateway.requestBooking(attempt.input, attempt.key);
            setUncertainAttempt(null);
            clearCustomerRequestDraft(ownerUid);
            setDashboardUnsaved(ownerUid,'booking-request',false);
            await onCreated(booking);
        }
        catch (issue) {
            const rejectedBeforeCreation = issue instanceof GatewayError && issue.status < 500 && !['REQUEST_TIMEOUT', 'NETWORK_ERROR', 'OPERATION_UNKNOWN'].includes(issue.code);
            setUncertainAttempt(rejectedBeforeCreation ? null : attempt);
            if (rejectedBeforeCreation && issue instanceof GatewayError && ['QUOTE_EXPIRED', 'QUOTE_STALE', 'QUOTE_SCOPE_CHANGED', 'PROPERTY_ARCHIVED'].includes(issue.code))
                setQuoteState(null);
            setError(errorMessage(issue, t));
        }
        finally {
            setBusy(null);
        }
    }
    async function next(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (locked)
            return;
        setError('');
        if (step === 0) {
            if (!property) {
                setError(t("Selecciona una vivienda disponible."));
                return;
            }
            setStep(1);
        }
        else if (step === 1) {
            const selected = fullScope.selection;
            if (selected?.service === 'windows' && (selected.standard + selected.double + selected.balconyDoors + selected.roof < 1 || selected.slatBlinds + selected.rollerShutters > selected.standard + selected.double + selected.balconyDoors + selected.roof)) {
                setError(t('Introduce al menos una ventana. Las persianas no pueden superar el número de ventanas.')); return;
            }
            if (selected?.service === 'regular' && selected.hours < getRegularMinimumHours(selected)) {
                setError(t('Revisa las horas y cantidades antes de continuar.')); return;
            }
            setStep(2);
        }
        else if (step === 2) {
            try {
                const visible=new FormData(event.currentTarget);
                const visibleDate=String(visible.get('requestedDate')??date),visibleTime=String(visible.get('requestedTime')??time);
                requestedDate(visibleDate, visibleTime);
                setDate(visibleDate);setTime(visibleTime);
                setStep(3);
                await calculate();
            }
            catch (issue) {
                setError(errorMessage(issue, t));
            }
        }
        else
            await submitRequest();
    }
    return <Modal title={t("Solicitar un servicio")} onClose={requestClose} wide><form className="stack" onSubmit={event => { void next(event); }}>
    <ol className="customer-wizard-progress" aria-label={t("Pasos de la solicitud")}>{[t("Vivienda"), t("Servicio"), t("Fecha"), t("Revisar")].map((label, index) => <li key={label} className={index === step ? 'current' : index < step ? 'done' : ''} aria-current={index === step ? 'step' : undefined}><span>{index < step ? <Icon name="check" size={16}/> : index + 1}</span>{label}</li>)}</ol>
    {step>0&&property&&<div className="customer-selected-property"><span><strong>{property.name}</strong><br/>{address(property)}</span><button className="button secondary" type="button" disabled={locked} onClick={()=>setStep(0)}>{t("Cambiar vivienda")}</button></div>}
    <h3 ref={stepTitle} tabIndex={-1} className="customer-step-title">{[t('Vivienda'), t('Servicio'), t('Fecha'), t('Revisar')][step]}</h3>
    {step === 0 && <div className="stack"><h3>{t("\u00BFD\u00F3nde necesitas el servicio?")}</h3>{properties.length ? <div className="customer-property-choices">{properties.map(item => <label className={`customer-choice ${propertyId === item.id ? 'selected' : ''}`} key={item.id}><input type="radio" name="request-property" value={item.id} checked={propertyId === item.id} disabled={locked} onChange={() => { setPropertyId(item.id);setPhotoIds(undefined);setPhotoRefs([]); setService(item.favoriteService); setScope({ extras: [], notes: '', selection:customerSelection(item.favoriteService,item) }); }}/><span><strong>{item.name}</strong><small>{address(item)}</small><small>{item.rooms}{" " + t("habitaciones \u00B7") + " "}{item.areaM2} m² · {item.bathrooms}{" " + t("ba\u00F1os")}</small></span></label>)}</div> : <p>{t("A\u00F1ade una vivienda antes de continuar.")}</p>}<button className="button secondary" type="button" disabled={locked} onClick={() => onAddProperty({propertyId,service,scope:cloneScope(fullScope),date,time,locale:requestLocale,...(photoIds!==undefined?{photoIds}:{})})}><Icon name="plus" size={17}/>{t("A\u00F1adir otra vivienda")}</button></div>}
    {step === 1 && <fieldset disabled={locked} className="customer-fieldset stack"><legend className="customer-field-legend">{t("\u00BFQu\u00E9 necesitas?")}</legend><div className="customer-service-choices">{SERVICES.map(value => <label className={`customer-choice ${service === value ? 'selected' : ''}`} key={value}><input type="radio" name="request-service" value={value} checked={service === value} onChange={() => { setService(value); setScope(current => ({ extras: [], notes: current.notes, selection:customerSelection(value,property) })); }}/><Icon name={value} size={23}/><strong>{SERVICE_LABELS[value]}</strong></label>)}</div>{extraChoices.length > 0 && <div><h4>{t("Extras que quieres incluir")}</h4><p className="muted customer-small">{t("Kraken revisar\u00E1 su alcance. El presupuesto se consulta con tu selecci\u00F3n completa.")}</p><div className="customer-check-options">{extraChoices.map(extra => <label key={extra}><input type="checkbox" checked={scope.extras.includes(extra)} onChange={event => setScope(current => ({ ...current, extras: event.target.checked ? [...current.extras, extra] : current.extras.filter(item => item !== extra) }))}/>{customerExtraLabel(language, extra)}</label>)}</div></div>}<ScopeFields service={service} scope={scope} setScope={setScope} property={property}/><FormField label={t("Detalles del servicio")} hint={t("Describe lo que necesitas. No incluyas c\u00F3digos de acceso ni datos de pago.")}><textarea rows={3} maxLength={1500} value={scope.notes} onChange={event => setScope(current => ({ ...current, notes: event.target.value }))} placeholder={service === 'moving' ? t("Muebles, origen y destino, plantas y acceso\u2026") : t("Zonas concretas, preferencias o cualquier detalle \u00FAtil\u2026")}/></FormField></fieldset>}
    {step===1&&property&&<section className="customer-wizard-photos"><h4>{d('photos')}</h4><p className="muted">{d('photosOptional')}</p><PropertyPhotos propertyId={property.id} language={language} selectedIds={photoIds} onSelectionChange={setPhotoIds} onPhotosChange={photoChange} disabled={locked}/></section>}
    {(step===1||step===2)&&<div className="customer-quote-box customer-estimate" aria-live="polite"><span>{t("Precio estimado")}</span><strong><CustomerPrice cents={estimate?.totalCents??null}/></strong><small>{t("El precio se consulta de nuevo antes de solicitar.")}</small></div>}
    {step === 2 && <fieldset disabled={locked} className="customer-fieldset stack"><legend className="customer-field-legend">{t("\u00BFQu\u00E9 fecha te vendr\u00EDa bien?")}</legend><p>{t("Es una fecha solicitada. Kraken comprobar\u00E1 la disponibilidad antes de confirmarla.")}</p><div className="form-grid"><FormField label={t("Fecha preferida")}><input name="requestedDate" type="date" required min={swissToday()} max={swissToday(Date.now(),366)} value={date} onInput={event => setDate(event.currentTarget.value)} onChange={event => setDate(event.target.value)}/></FormField><FormField label={t("Hora preferida")} hint={t("Hora de Z\u00FArich (Europe/Zurich).")}><input name="requestedTime" type="time" required min={BUSINESS_HOURS.opens} max={BUSINESS_HOURS.closes} step="1800" value={time} onInput={event => setTime(event.currentTarget.value)} onChange={event => setTime(event.target.value)}/></FormField></div></fieldset>}
    {step === 3 && <div className="stack"><h3>{t("Todo listo para revisar")}</h3><ScopeSummary scope={fullScope}/><dl className="customer-review-list"><div><dt>{t("Vivienda")}</dt><dd>{property?.name}<small>{property ? address(property) : t("La vivienda ya no est\u00E1 disponible.")}</small></dd></div><div><dt>{t('Habitaciones')}</dt><dd>{property?.rooms.toLocaleString(language)}</dd></div><div><dt>{t('Superficie (m²)')}</dt><dd>{property?.areaM2.toLocaleString(language)} m²</dd></div><div><dt>{t('Baños')}</dt><dd>{property?.bathrooms.toLocaleString(language)}</dd></div><div><dt>{t("Servicio")}</dt><dd>{SERVICE_LABELS[service]}<small>{scope.extras.length ? scope.extras.map(extra => customerExtraLabel(language, extra)).join(' · ') : !scopeHasQuantities(fullScope) ? t("Sin extras seleccionados") : null}</small></dd></div>{scope.notes && <div><dt>{t("Indicaciones")}</dt><dd className="customer-preserve-text">{scope.notes}</dd></div>}<div><dt>{t("Fecha solicitada")}</dt><dd>{date.split('-').reverse().join('/')} · {time}<small>{t("Hora de Z\u00FArich. Pendiente de disponibilidad.")}</small></dd></div></dl>
      <section className="customer-request-photo-review"><h4>{d('selectedPhotos')} · {photoIds?.length||0}</h4>{photoIds?.length?<PrivateChatPhotos photos={photoRefs.filter(photo=>photoIds.includes(photo.id))} media={chat?.client.media} language={language}/>:<p className="muted">{d('noPhotos')}</p>}<button type="button" className="button secondary" disabled={locked} onClick={()=>setStep(1)}>{t('Editar')}</button></section>
      <div className="customer-quote-box" aria-live="polite">{busy === 'quote' ? <p><Icon name="loading"/>{t("Consultando el presupuesto\u2026")}</p> : quote ? <><span>{quote.requiresReview || quote.price.totalCents === null ? t("Presupuesto por confirmar") : t("Precio de tu selecci\u00F3n")}</span><strong><CustomerPrice cents={quote.price.totalCents}/></strong>{quote.requiresReview && <p>{t("Kraken preparar\u00E1 una propuesta antes de que puedas pagar.")}</p>}<small>{expired || revisionChanged ? t("Este presupuesto necesita actualizarse.") : t('Válido hasta {date} (Zúrich).', { date: dateLabel(quote.expiresAt, language) })}</small></> : <p>{t("El presupuesto no est\u00E1 disponible todav\u00EDa.")}</p>}</div>
      {!uncertainAttempt && (!quote || expired || revisionChanged) && <button className="button secondary" type="button" disabled={Boolean(busy)} onClick={() => { void calculate(); }}><Icon name="repeat" size={17}/>{t("Actualizar presupuesto")}</button>}
      <label className="customer-consent"><input type="checkbox" checked={accepted} disabled={locked || !quote || expired || revisionChanged} onChange={event => setAccepted(event.target.checked)}/><span>{d('reviewTerms')}{' '}<a href={termsUrl} target="_blank" rel="noopener noreferrer">{d('termsLink')}</a></span></label><p className="muted customer-small">{t("Esta solicitud no inicia un pago. Podr\u00E1s revisar la propuesta y, cuando corresponda, abrir el pago de forma expl\u00EDcita.")}</p>
    </div>}
    <ErrorText error={error}/>
    {uncertainAttempt && <div className="customer-retry-note" role="status"><p>{t("El resultado todavía no está confirmado. Puede volver a comprobar la misma solicitud sin duplicarla.")}</p><button type="button" className="button" disabled={Boolean(busy)} onClick={() => { void submitRequest(true); }}>{busy === 'request' ? t("Comprobando\u2026") : t("Reintentar la misma solicitud")}</button><button type="button" className="button secondary" disabled={Boolean(busy)} onClick={onClose}>{t("Cerrar y revisar mis encargos")}</button></div>}
    <div className="customer-dialog-actions"><button type="button" className="button secondary" disabled={locked} onClick={() => { if (step === 0)
        requestClose();
    else {
        setStep(current => current - 1);
        setError('');
    } }}>{step === 0 ? t("Cancelar") : t("Atr\u00E1s")}</button><button className="button" disabled={locked || (step === 0 && !property) || (step === 3 && (!quote || expired || revisionChanged || !accepted))}>{busy && <Icon name="loading" size={17}/>}{step === 0 ? t("Elegir servicio") : step === 1 ? t("Elegir fecha") : step === 2 ? t("Revisar solicitud") : busy === 'request' ? t("Enviando\u2026") : t("Enviar solicitud")}</button></div>
  </form>{discardOpen&&<dialog className="customer-discard-request" ref={discardRef} role="alertdialog" aria-modal="true" aria-labelledby="customer-discard-title" onCancel={event=>{event.preventDefault();event.stopPropagation();setDiscardOpen(false);}}><h3 id="customer-discard-title">{d('discardTitle')}</h3><p>{d('discardBody')}</p><div className="customer-dialog-actions"><button type="button" ref={keepEditingRef} className="button" onClick={()=>setDiscardOpen(false)}>{d('keepEditing')}</button><button type="button" className="button secondary" onClick={discard}>{d('discard')}</button></div></dialog>}</Modal>;
}
const WINDOW_FIELDS: Array<[keyof Pick<WindowSelection, 'standard' | 'double' | 'balconyDoors' | 'roof' | 'slatBlinds' | 'rollerShutters'>, string]> = [
    ['standard', 'Ventanas simples'], ['double', 'Ventanas dobles'], ['balconyDoors', 'Puertas de balcón o ventanales'], ['roof', 'Ventanas de tejado'], ['slatBlinds', 'Persianas de láminas'], ['rollerShutters', 'Persianas enrollables'],
];
const MOVEOUT_FIELDS: Array<[keyof Pick<EndOfTenancySelection, 'guestWcs' | 'slatBlinds' | 'rollerShutters' | 'smallBalconies' | 'largeBalconies' | 'storageRooms' | 'garages' | 'carpetRooms'>, string]> = [
    ['guestWcs','Aseos de invitados'], ['slatBlinds','Persianas de láminas'], ['rollerShutters','Persianas enrollables'], ['smallBalconies','Balcones de hasta 8 m²'], ['largeBalconies','Balcones o terrazas de más de 8 m²'], ['storageRooms','Trasteros'], ['garages','Garajes'], ['carpetRooms','Habitaciones con moqueta'],
];
function ScopeFields({ service, scope, property, setScope }: { service: ServiceId; scope: Scope; property?: Property; setScope(update: (current: Scope) => Scope): void }) {
    const { language } = useTranslation();
    const t: CustomerTranslator = (source, params) => customerText(language, source, params);
    const selection = scope.selection;
    const createSelection = () => customerSelection(service, property);
    const update = (patch: Record<string, number | boolean | string>) => setScope(current => ({ ...current, selection:{ ...(current.selection ?? createSelection()), ...patch } as BookingSelection }));
    const regular = selection?.service === 'regular' ? selection : null;
    const windows = selection?.service === 'windows' ? selection : null;
    const end = selection?.service === 'endOfTenancy' ? selection : null;
    const construction = selection?.service === 'construction' ? selection : null;
    const moving = selection?.service === 'moving' ? selection : null;
    return <section className="customer-scope-fields stack">
        <label className="check-row"><input type="checkbox" checked={Boolean(selection)} onChange={event => setScope(current => { if (event.target.checked) return { ...current, selection:createSelection() }; const { selection:_, ...plain } = current; return plain; })}/><span>{t('Indicar horas o cantidades para calcular el precio')}</span></label>
        {!selection && <p className="muted customer-small">{t('Si no conoces las cantidades, Kraken revisará el alcance antes de confirmar el precio.')}</p>}
        {regular && <><div className="form-grid">
            {service === 'regular' && <FormField label={t('Frecuencia')}><select value={regular.frequency} onChange={event => update({ frequency:event.target.value })}>{(['once','weekly','fortnightly','monthly'] as const).map((value,index) => <option key={value} value={value}>{t(['Una sola vez','Semanal','Cada dos semanas','Mensual'][index])}</option>)}</select></FormField>}
            <FormField label={t('Horas de limpieza')} hint={t('Mínimo de horas según el servicio: {hours}.', { hours:getRegularMinimumHours(regular) })}><input required type="number" inputMode="decimal" min={getRegularMinimumHours(regular)} max={PRICING_LIMITS.personHours} step="0.25" value={regular.hours || ''} onChange={event => update({ hours:Number(event.target.value) })}/></FormField>
            <FormField label={t('Horas de planchado')}><input type="number" inputMode="decimal" min="0" max={PRICING_LIMITS.personHours} step="0.25" value={regular.ironingHours} onChange={event => update({ ironingHours:Number(event.target.value) })}/></FormField>
        </div><label className="check-row"><input type="checkbox" checked={regular.materials} onChange={event => update({ materials:event.target.checked })}/>{t('Material de limpieza de Kraken')}</label>{regular.frequency !== 'once' && <p className="info-note">{t('El presupuesto es por visita. Si el pago es mensual, Kraken propondrá el periodo y el total para que los aceptes.')}</p>}</>}
        {windows && <><div className="form-grid">{WINDOW_FIELDS.map(([key,label]) => <FormField key={key} label={t(label)}><input required type="number" min="0" max={PRICING_LIMITS.count} step="1" value={windows[key]} onChange={event => update({ [key]:Number(event.target.value) })}/></FormField>)}</div><label className="check-row"><input type="checkbox" checked={windows.difficultAccess} onChange={event => update({ difficultAccess:event.target.checked })}/>{t('Ventanas de acceso difícil, por encima de 3 m')}</label><label className="check-row"><input type="checkbox" checked={windows.winterGarden} onChange={event => update({ winterGarden:event.target.checked })}/>{t('Jardín de invierno')}</label></>}
        {construction&&<><div className="form-grid"><FormField label={t('Tipo de presupuesto')}><select value={construction.mode} onChange={event=>update({mode:event.target.value})}><option value="area">{t('Según la vivienda')}</option><option value="hourly">{t('Por horas')}</option></select></FormField><FormField label={t('Nivel de limpieza')}><select value={construction.level} onChange={event=>update({level:event.target.value})}><option value="light">{t('Ligera')}</option><option value="full">{t('Completa')}</option></select></FormField>{construction.mode==='hourly'&&<FormField label={t('Horas de limpieza')}><input type="number" required min={pricingConfig.construction.hourly.minimumHours} max={PRICING_LIMITS.personHours} step="0.25" value={construction.hours} onChange={event=>update({hours:Number(event.target.value)})}/></FormField>}<FormField label={t('Restos de cemento (m²)')}><input type="number" min="0" max={PRICING_LIMITS.areaM2} step="0.01" value={construction.cementM2} onChange={event=>update({cementM2:Number(event.target.value)})}/></FormField>{(['filmWindows','slatBlinds'] as const).map((key,index)=><FormField key={key} label={t(['Ventanas con film protector','Persianas de láminas'][index])}><input type="number" min="0" max={PRICING_LIMITS.count} step="1" value={construction[key]} onChange={event=>update({[key]:Number(event.target.value)})}/></FormField>)}</div><label className="check-row"><input type="checkbox" checked={construction.extraArea} onChange={event=>update({extraArea:event.target.checked})}/>{t('Superficie adicional por revisar')}</label></>}
        {moving&&<><div className="form-grid"><FormField label={t('Tipo de presupuesto')}><select value={moving.mode} disabled={!!moving.cleaning} onChange={event=>update({mode:event.target.value})}><option value="hourly">{t('Por horas')}</option><option value="fixed">{t('Según la vivienda')}</option></select></FormField><FormField label={t('Personas del equipo')}><select value={moving.team??1} onChange={event=>update({team:Number(event.target.value)})}><option value="1">1</option><option value="2">2</option></select></FormField>{moving.mode==='hourly'&&<FormField label={t('Horas previstas')}><input type="number" required min={pricingConfig.moving.hourly.teams[moving.team??1].minimumHours} max={PRICING_LIMITS.personHours} step="0.25" value={moving.estimatedHours??''} onChange={event=>update({estimatedHours:Number(event.target.value)})}/></FormField>}<FormField label={t('Habitaciones')}><input type="number" disabled={!!moving.cleaning} min="1" max={PRICING_LIMITS.rooms} step="0.5" value={moving.rooms??''} onChange={event=>update({rooms:Number(event.target.value)})}/></FormField><FormField label={t('Distancia prevista (km)')}><input type="number" min="0" max={PRICING_LIMITS.distanceKm} step="0.1" value={moving.distanceKm??''} onChange={event=>update({distanceKm:Number(event.target.value)})}/></FormField>{([['additionalHelpers','Ayudantes adicionales',PRICING_LIMITS.count],['originFloor','Planta de origen',PRICING_LIMITS.floor],['destinationFloor','Planta de destino',PRICING_LIMITS.floor],['largeWardrobes','Armarios grandes',PRICING_LIMITS.count],['boxes','Cajas de mudanza',PRICING_LIMITS.count]] as const).map(([key,label,max])=><FormField key={key} label={t(label)}><input type="number" min="0" max={max} step="1" value={moving[key]??0} onChange={event=>update({[key]:Number(event.target.value)})}/></FormField>)}<FormField label={t('Retirada de objetos (m³)')}><input type="number" min="0" max={PRICING_LIMITS.areaM2} step="0.01" value={moving.disposalM3??0} onChange={event=>update({disposalM3:Number(event.target.value)})}/></FormField></div>{([['originLift','Ascensor en origen'],['destinationLift','Ascensor en destino'],['piano','Piano'],['safe','Caja fuerte'],['furnitureLift','Elevador de muebles']] as const).map(([key,label])=><label className="check-row" key={key}><input type="checkbox" checked={!!moving[key]} onChange={event=>update({[key]:event.target.checked})}/>{t(label)}</label>)}{property?.type==='apartment'&&property.rooms<=pricingConfig.moving.combo[pricingConfig.moving.combo.length-1].rooms&&<label className="check-row"><input type="checkbox" checked={!!moving.cleaning} onChange={event=>setScope(current=>({...current,selection:event.target.checked?{...moving,mode:'fixed',rooms:property.rooms,sameAddress:true,cleaning:customerSelection('moveout',property) as EndOfTenancySelection}:{...moving,sameAddress:false,cleaning:undefined}}))}/>{t('Añadir limpieza de fin de alquiler en la misma dirección')}</label>}{moving.cleaning&&<ScopeFields service="moveout" property={property} scope={{extras:[],notes:'',selection:moving.cleaning}} setScope={updateClean=>setScope(current=>{if(current.selection?.service!=='moving')return current;const next=updateClean({extras:[],notes:'',selection:current.selection.cleaning});return {...current,selection:{...current.selection,cleaning:next.selection as EndOfTenancySelection|undefined,sameAddress:!!next.selection}};})}/>}<p className="muted customer-small">{t('Kraken revisará la distancia, el acceso y los objetos antes de confirmar la oferta.')}</p></>}
        {end && <><div className="form-grid"><FormField label={t('Tipo de presupuesto')}><select value={end.mode} onChange={event => update({ mode:event.target.value })}><option value="fixed">{t('Según la vivienda')}</option><option value="hourly">{t('Por horas')}</option></select></FormField>{end.mode === 'hourly' && <FormField label={t('Horas de limpieza')} hint={t('Mínimo de horas según el servicio: {hours}.', { hours:pricingConfig.endOfTenancy.hourly.minimumHours })}><input required type="number" min={pricingConfig.endOfTenancy.hourly.minimumHours} max={PRICING_LIMITS.personHours} step="0.25" value={end.hours || ''} onChange={event => update({ hours:Number(event.target.value) })}/></FormField>}{MOVEOUT_FIELDS.map(([key,label]) => <FormField key={key} label={t(label)}><input required type="number" min="0" max={PRICING_LIMITS.count} step="1" value={end[key]} onChange={event => update({ [key]:Number(event.target.value) })}/></FormField>)}</div><label className="check-row"><input type="checkbox" checked={end.heavySoiling} onChange={event => update({ heavySoiling:event.target.checked })}/>{t('Suciedad intensa')}</label></>}
    </section>;
}
function ScopeSummary({ scope }: { scope: Scope }) {
    const { language } = useTranslation();
    const t: CustomerTranslator = (source, params) => customerText(language, source, params);
    const selection = scope.selection;
    const lines: Array<[string, string | number]> = [];
    if (selection?.service === 'regular') {
        lines.push(['Horas de limpieza',selection.hours], ['Horas de planchado',selection.ironingHours]);
        lines.push(['Frecuencia',t(({ once:'Una sola vez',weekly:'Semanal',fortnightly:'Cada dos semanas',monthly:'Mensual' } as const)[selection.frequency])]);
        if (selection.materials) lines.push(['Material de limpieza de Kraken','✓']);
    }
    if (selection?.service === 'windows') {
        for (const [key,label] of WINDOW_FIELDS) if (selection[key] > 0) lines.push([label,selection[key]]);
        if (selection.difficultAccess) lines.push(['Ventanas de acceso difícil, por encima de 3 m','✓']);
        if (selection.winterGarden) lines.push(['Jardín de invierno','✓']);
    }
    if (selection?.service === 'endOfTenancy') {
        if (selection.mode === 'hourly') lines.push(['Horas de limpieza',selection.hours]);
        for (const [key,label] of MOVEOUT_FIELDS) if (selection[key] > 0) lines.push([label,selection[key]]);
        if (selection.heavySoiling) lines.push(['Suciedad intensa','✓']);
    }
    if (selection?.service === 'construction') {
        if (selection.level === 'light' || selection.level === 'full') lines.push(['Nivel de limpieza', t(selection.level === 'light' ? 'Ligera' : 'Completa')]);
        if (Number.isFinite(selection.areaM2) && selection.areaM2 > 0) lines.push(['Superficie (m²)', selection.areaM2]);
        if (selection.mode === 'hourly' && Number.isFinite(selection.hours) && selection.hours > 0) lines.push(['Horas de limpieza', selection.hours]);
        if (Number.isFinite(selection.cementM2) && selection.cementM2 > 0) lines.push(['Restos de cemento (m²)', selection.cementM2]);
        if (Number.isFinite(selection.filmWindows) && selection.filmWindows > 0) lines.push(['Ventanas con film protector', selection.filmWindows]);
        if (Number.isFinite(selection.slatBlinds) && selection.slatBlinds > 0) lines.push(['Persianas de láminas', selection.slatBlinds]);
        if (selection.extraArea) lines.push(['Superficie adicional por revisar','✓']);
    }
    if(selection?.service==='moving'){
        for(const [key,label] of [['estimatedHours','Horas previstas'],['additionalHelpers','Ayudantes adicionales'],['rooms','Habitaciones'],['distanceKm','Distancia prevista (km)'],['originFloor','Planta de origen'],['destinationFloor','Planta de destino'],['largeWardrobes','Armarios grandes'],['boxes','Cajas de mudanza'],['disposalM3','Retirada de objetos (m³)']] as const){const value=selection[key];if(typeof value==='number'&&Number.isFinite(value)&&(['originFloor','destinationFloor'].includes(key)||value>0))lines.push([label,value]);}
        if(selection.team)lines.push(['Personas del equipo',selection.team]);
        for(const [key,label]of[['originLift','Ascensor en origen'],['destinationLift','Ascensor en destino'],['piano','Piano'],['safe','Caja fuerte'],['furnitureLift','Elevador de muebles']]as const)if(selection[key])lines.push([label,'✓']);
        if(selection.cleaning)lines.push(['Añadir limpieza de fin de alquiler en la misma dirección','✓']);
    }
    return lines.length ? <><ul className="customer-scope-summary">{lines.map(([label,value]) => <li key={label}><span>{t(label)}</span><strong>{typeof value === 'number' ? value.toLocaleString(language) : value}</strong></li>)}</ul>{selection?.service==='moving'&&selection.cleaning?.service==='endOfTenancy'&&<ScopeSummary scope={{extras:[],notes:'',selection:selection.cleaning}}/>}</> : null;
}

function RepeatService({ booking, properties, onClose, onUseCurrent, onUseSnapshot }: {
    booking: Booking;
    properties: Property[];
    onClose(): void;
    onUseCurrent(property: Property): void;
    onUseSnapshot(): void;
}) {
    const { language } = useTranslation();
    const t: CustomerTranslator = (source, params) => customerText(language, source, params);
    const SERVICE_LABELS = customerServiceLabels(language);
    const current = properties.find(property => property.id === booking.propertySnapshot.id);
    const [choice, setChoice] = useState<'current' | 'snapshot'>(current ? 'current' : 'snapshot');
    return <Modal title={t("Pedir de nuevo")} onClose={onClose}><div className="stack"><p><strong>{SERVICE_LABELS[booking.service]}</strong> · {booking.reference}</p><p>{t("Elige los datos de partida. Despu\u00E9s revisar\u00E1s el servicio, pedir\u00E1s una fecha nueva y consultar\u00E1s un presupuesto actualizado.")}</p><div className="customer-property-choices">{current && <label className={`customer-choice ${choice === 'current' ? 'selected' : ''}`}><input type="radio" name="repeat-source" checked={choice === 'current'} onChange={() => setChoice('current')}/><span><strong>{t("Usar mi vivienda actual")}</strong><small>{current.name} · {current.areaM2}{" " + t("m\u00B2 \u00B7 revisi\u00F3n") + " "}{current.revision}</small></span></label>}<label className={`customer-choice ${choice === 'snapshot' ? 'selected' : ''}`}><input type="radio" name="repeat-source" checked={choice === 'snapshot'} onChange={() => setChoice('snapshot')}/><span><strong>{t("Preparar una copia de los datos anteriores")}</strong><small>{booking.propertySnapshot.name} · {booking.propertySnapshot.snapshotIncomplete ? t('Características pendientes de completar.') : <>{booking.propertySnapshot.areaM2}{" " + t("m\u00B2. Revisar\u00E1s y guardar\u00E1s una vivienda nueva.")}</>}</small></span></label></div><p className="muted customer-small">{t("El encargo original permanece intacto. No reutilizaremos su n\u00FAmero, su fecha, su precio ni su pago.")}</p><div className="customer-dialog-actions"><button className="button secondary" onClick={onClose}>{t("Cancelar")}</button><button className="button" onClick={() => { if (choice === 'current' && current)
        onUseCurrent(current);
    else
        onUseSnapshot(); }}>{choice === 'snapshot' ? t("Preparar copia") : t("Revisar nuevo servicio")}<Icon name="arrow" size={17}/></button></div></div></Modal>;
}
export function BookingDetail({ booking, messages, capabilities, gateway, keys, onClose, onRefresh, onRepeat,onInvoices }: {
    booking: Booking;
    messages: PageProps['data']['messages'];
    capabilities: PageProps['data']['capabilities'];
    gateway: PageProps['gateway'];
    keys: Map<string, string>;
    onClose(): void;
    onRefresh(): Promise<void>;
    onRepeat(booking: Booking): void;
    onInvoices?():void;
}) {
    const { language } = useTranslation();
    const chat=useKrakenChat();
    const t: CustomerTranslator = (source, params) => customerText(language, source, params);
    const SERVICE_LABELS = customerServiceLabels(language);
    const [busy, setBusy] = useState<'accept' | 'pay' | 'message' | 'date' | 'cancel' | null>(null);
    const d=(key:Parameters<typeof phase4Text>[1])=>phase4Text(language,key);
    const [cancelRecorded,setCancelRecorded]=useState(false);
    const progress=customerProgressState(booking);
    const detailActive=!cancelRecorded&&!['completed','cancelled'].includes(booking.status);
    const dateChangeAvailable=detailActive&&!booking.legacy&&Boolean(gateway.requestDateChange||capabilities?.messages);
    const invoicePage=capabilities?.invoicePaymentPage===true;
    const payable=invoicePage?!cancelRecorded&&bookingCanOpenPaymentPage(booking,capabilities):detailActive&&!booking.legacy&&!booking.isTest&&onlineCheckoutOffered(capabilities)&&capabilities?.payments&&capabilities.paymentReady&&canPay(booking);
    const proposalRef=useRef<HTMLElement>(null),dateTitleRef=useRef<HTMLHeadingElement>(null);
    const [newDateVisible,setNewDateVisible]=useState(pastUnconfirmedBooking(booking));
    const [newDate,setNewDate]=useState(''),[newTime,setNewTime]=useState('10:00');
    const [error, setError] = useState('');
    const [feedback, setFeedback] = useState('');
    const [message, setMessage] = useState('');
    const [acceptance, setAcceptance] = useState(false);
    const selectedPrice = booking.confirmedPrice ?? booking.price;
    const pendingProposal = booking.requiresCustomerAcceptance || booking.status === 'date_proposed';
    const proposalReady = !booking.legacy && booking.requiresCustomerAcceptance && selectedPrice.currency === 'CHF'
        && Number.isSafeInteger(selectedPrice.totalCents) && (selectedPrice.totalCents ?? 0) > 0
        && Boolean(booking.proposedStart && Number.isFinite(Date.parse(booking.proposedStart)));
    const currentDate = bookingDate(booking);
    const originalDate=pendingProposal?(booking.confirmedStart??booking.requestedStart):booking.requestedStart;
    const due = selectedPrice.totalCents === null ? null : Math.max(0, selectedPrice.totalCents - booking.paidCents);
    useEffect(() => { setAcceptance(false); }, [booking.id, booking.revision]);
    useEffect(()=>{setCancelRecorded(false);setNewDateVisible(pastUnconfirmedBooking(booking));setNewDate('');setNewTime('10:00');},[booking.id]);
    function openDateRequest(){if(busy)return;setNewDateVisible(true);requestAnimationFrame(()=>{dateTitleRef.current?.focus({preventScroll:true});dateTitleRef.current?.scrollIntoView({block:'center'});});}
    async function requestNewDate(event:FormEvent<HTMLFormElement>) {
        event.preventDefault();if(busy||!dateChangeAvailable)return;
        const visible=new FormData(event.currentTarget);
        const visibleDate=String(visible.get('requestedDate')??newDate),visibleTime=String(visible.get('requestedTime')??newTime);
        setNewDate(visibleDate);setNewTime(visibleTime);
        setBusy('date');setError('');setFeedback('');
        try {
            const start=requestedDate(visibleDate,visibleTime);
            const text=t('Solicitud de nueva fecha: {date}. Kraken debe confirmar la disponibilidad; la fecha del encargo no se cambia automáticamente.',{date:dateLabel(start,language)});
            const payload={action:'requestNewDate',id:booking.id,revision:booking.revision,requestedStart:start};
            if(gateway.requestDateChange)await gateway.requestDateChange(booking.id,booking.revision,{requestedStart:start},actionKey(keys,payload));
            else if(chat)await chat.client.send({conversationId:booking.customerId,bookingId:booking.id,text,locale:chatLocale(language)},actionKey(keys,payload));
            else await gateway.sendMessage(booking.id,text,actionKey(keys,payload));
            keys.delete(JSON.stringify(payload));setNewDateVisible(false);setFeedback(d('dateRequestSent'));await onRefresh();
        }catch(issue){setError(errorMessage(issue,t));}finally{setBusy(null);}
    }
    async function acceptProposal() {
        if (busy || !proposalReady || !acceptance)
            return;
        setBusy('accept');
        setError('');
        setFeedback('');
        try {
            await gateway.acceptProposal(booking.id, booking.revision, actionKey(keys, { action: 'acceptProposal', id: booking.id, revision: booking.revision }));
            setFeedback(t("Propuesta aceptada. No se ha iniciado ning\u00FAn pago."));
            await onRefresh();
        }
        catch (issue) {
            setError(issue instanceof GatewayError && issue.code === 'AVAILABILITY_DAY_BLOCKED'
                ? availabilityBookingCopy(language).dateUnavailable : errorMessage(issue, t));
        }
        finally {
            setBusy(null);
        }
    }
    async function checkout() {
        if (busy || !payable)
            return;
        setBusy('pay');
        setError('');
        setFeedback('');
        try {
            if(invoicePage){
                const uid=auth.currentUser?.uid;if(!uid)throw new GatewayError('SESSION_REQUIRED','SESSION_REQUIRED',401);
                const path=await createInvoicePaymentClient({origin:window.location.origin,identity:()=>auth.currentUser}).link({bookingId:booking.id,language:chatLocale(language)});
                if(auth.currentUser?.uid!==uid)throw new GatewayError('SESSION_REQUIRED','SESSION_REQUIRED',401);
                window.location.assign(path);return;
            }
            const result = await gateway.checkout(booking.id, booking.revision, actionKey(keys, { action: 'checkout', id: booking.id, revision: booking.revision }));
            if (result.isTest || !result.url)
                throw new Error('No se ha recibido una dirección de pago autorizada.');
            // The HTTP adapter has already checked the exact allowed provider origin.
            const target = new URL(result.url);
            if (target.protocol !== 'https:' || target.username || target.password)
                throw new Error('La dirección de pago recibida no es válida.');
            window.location.assign(target.href);
        }
        catch (issue) {
            setError(errorMessage(issue, t));
        }
        finally {
            setBusy(null);
        }
    }
    async function send(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const text = message.trim();
        if (busy || !capabilities?.messages || !text)
            return;
        setBusy('message');
        setError('');
        setFeedback('');
        try {
            const payload = { action: 'sendMessage', id: booking.id, text };
            if(chat)await chat.client.send({conversationId:booking.customerId,bookingId:booking.id,text,locale:chatLocale(language)},actionKey(keys,payload));else await gateway.sendMessage(booking.id, text, actionKey(keys, payload));
            keys.delete(JSON.stringify(payload));
            setMessage('');
            setFeedback(t("Mensaje registrado. Su estado de entrega aparece en la conversaci\u00F3n."));
            await onRefresh();
        }
        catch (issue) {
            setError(errorMessage(issue, t));
        }
        finally {
            setBusy(null);
        }
    }
    return <Modal title={t('Solicitud {reference}', { reference: booking.reference })} onClose={() => { if (!busy)
        onClose(); }} wide><div className="stack">
    <div className="customer-detail-title"><span className="icon-tile mint"><Icon name={booking.service} size={27}/></span><div><h3>{SERVICE_LABELS[booking.service]}</h3><p>{booking.propertySnapshot.name} · {booking.propertySnapshot.city}</p></div>{booking.isTest && <span className="badge warning">TEST</span>}</div>
    {booking.legacy && <p className="info-note">{t('Este encargo anterior conserva sus condiciones originales. Contacta con Kraken para cualquier gestión.')}</p>}<div className="customer-single-status"><CustomerStatus booking={booking}/></div>
    {!booking.legacy&&<section className="customer-detail-next"><h3>{d('nextStep')}</h3><CustomerBookingProgress booking={booking} language={language}/><p>{cancelRecorded?d('cancelledNext'):d(progress.message)}</p>{payable&&<div className="customer-detail-payment"><strong><Money cents={due}/></strong>{booking.paymentDueAt&&<p>{paymentPageText(chatLocale(language),'due')} {dateLabel(booking.paymentDueAt,language)}</p>}<button type="button" className="button" disabled={Boolean(busy)} onClick={()=>void checkout()}><Icon name="card"/>{busy==='pay'?t('Preparando…'):invoicePage?paymentPageText(chatLocale(language),'pay'):t('Continuar al pago')}</button><PaymentBrands policy={capabilities}/></div>}{!payable&&detailActive&&canPay(booking)&&capabilities?.invoices&&onInvoices&&<button type="button" className="button" disabled={Boolean(busy)} onClick={onInvoices}><Icon name="card"/>{d('viewInvoice')}</button>}{proposalReady&&detailActive&&<button type="button" className="button secondary" disabled={Boolean(busy)} onClick={()=>proposalRef.current?.focus({preventScroll:true})}>{t('Revisa la propuesta de Kraken')}</button>}{dateChangeAvailable&&<button type="button" className="button secondary" disabled={Boolean(busy)} onClick={openDateRequest}>{d('newDate')}</button>}</section>}
    {detailActive && !booking.legacy && booking.requiresCustomerAcceptance && <section ref={proposalRef} tabIndex={-1} className="customer-proposal"><h3>{t("Revisa la propuesta de Kraken")}</h3><p>{t("La propuesta actualizada requiere tu aceptaci\u00F3n.")}{" " + t("Importe:") + " "}<strong><Money cents={selectedPrice.totalCents}/></strong>.</p><label className="customer-consent"><input type="checkbox" checked={acceptance} disabled={Boolean(busy) || !proposalReady} onChange={event => setAcceptance(event.target.checked)}/><span>{t("Acepto esta propuesta de fecha y alcance con el importe indicado.")}</span></label><button className="button" disabled={Boolean(busy) || !acceptance || !proposalReady} onClick={() => { void acceptProposal(); }}>{busy === 'accept' ? t("Aceptando\u2026") : t("Aceptar propuesta")}</button><p className="muted customer-small">{t("Aceptar no inicia un cobro.")}</p>{!proposalReady && <p className="info-note">{t("Kraken preparará una propuesta antes de que puedas pagar.")}</p>}</section>}

    {detailActive && !booking.legacy && !booking.isTest && canPay(booking) && (!capabilities?.payments || !capabilities.paymentReady) && <p className="info-note">{t('El pago online no está disponible ahora. Contacta con Kraken para revisar este encargo.')}</p>}
    {booking.paymentStatus === 'processing' && <p className="customer-history-note"><Icon name="clock" size={19}/>{t("El pago est\u00E1 en verificaci\u00F3n. Su estado se actualizar\u00E1 cuando el servidor reciba la confirmaci\u00F3n.")}</p>}
    {detailActive&&pastUnconfirmedBooking(booking)&&<section className="customer-next-step"><h3>{t('Fecha solicitada vencida')}</h3><p>{t('La fecha solicitada ya ha pasado sin confirmación. Puede pedir otra; Kraken debe aceptarla.')}</p>{dateChangeAvailable?<button className="button" disabled={!!busy} onClick={openDateRequest}>{t('Elegir una nueva fecha')}</button>:<a className="button" href="mailto:kai@krakenpfm.ch">{t('Contactar con Kraken')}</a>}</section>}
    {newDateVisible&&dateChangeAvailable&&<form className="customer-appointment-request stack" onSubmit={event=>{void requestNewDate(event);}}><h3 ref={dateTitleRef} tabIndex={-1}>{t('Pedir una nueva fecha')}</h3><div className="form-grid"><FormField label={t('Fecha preferida')}><input name="requestedDate" type="date" required min={swissToday()} max={swissToday(Date.now(),366)} value={newDate} onInput={event=>setNewDate(event.currentTarget.value)} onChange={event=>setNewDate(event.target.value)}/></FormField><FormField label={t('Hora preferida')} hint={t('Hora de Zúrich (Europe/Zurich).')}><input name="requestedTime" type="time" required min={BUSINESS_HOURS.opens} max={BUSINESS_HOURS.closes} step="1800" value={newTime} onInput={event=>setNewTime(event.currentTarget.value)} onChange={event=>setNewTime(event.target.value)}/></FormField></div><p className="muted">{t('Esta petición no modifica la cita ni inicia un pago.')}</p><button className="button" disabled={!!busy}>{busy==='date'?<Icon name="loading"/>:null}{t('Enviar petición de fecha')}</button></form>}

    {booking.billingPeriod && <p className="info-note">{t('Periodo de facturación')}: {dateLabel(booking.billingPeriod.start, language)} – {dateLabel(booking.billingPeriod.end, language)} · {booking.billingPeriod.visits} {t('visitas')}</p>}
    <dl className="customer-review-list">{originalDate!==currentDate.start&&<div><dt>{t('Fecha anterior')}</dt><dd>{dateLabel(originalDate, language)}</dd></div>}<div><dt>{t(currentDate.label)}</dt><dd>{dateLabel(currentDate.start, language)}{pendingProposal && <small>{t("La propuesta actual requiere tu aceptaci\u00F3n; todav\u00EDa no es una nueva fecha confirmada.")}</small>}</dd></div><div><dt>{t("Direcci\u00F3n del encargo")}</dt><dd>{address(booking.propertySnapshot) || t('Dirección pendiente de completar')}<small>{t('Habitaciones')}: {booking.intakeSnapshot?.home.rooms??(booking.propertySnapshot.rooms>0?booking.propertySnapshot.rooms:d('notProvided'))} · {t('Superficie (m²)')}: {booking.intakeSnapshot?.home.areaM2??(booking.propertySnapshot.areaM2>0?booking.propertySnapshot.areaM2:d('notProvided'))} · {t('Baños')}: {booking.intakeSnapshot?.home.bathrooms??(!booking.propertySnapshot.snapshotIncomplete?booking.propertySnapshot.bathrooms:booking.propertySnapshot.bathrooms>0?booking.propertySnapshot.bathrooms:d('notProvided'))}</small></dd></div><div><dt>{t("Alcance guardado")}</dt><dd><ScopeSummary scope={booking.scopeSnapshot}/>{booking.scopeSnapshot.extras.length ? booking.scopeSnapshot.extras.map(extra => customerExtraLabel(language, extra)).join(' · ') : !scopeHasQuantities(booking.scopeSnapshot) ? t("Sin extras seleccionados") : null}{booking.scopeSnapshot.notes && <small className="customer-preserve-text">{booking.scopeSnapshot.notes}</small>}</dd></div><div><dt>{t("Precio al solicitar")}</dt><dd><CustomerPrice cents={booking.price.totalCents}/></dd></div>{booking.confirmedPrice && <div><dt>{pendingProposal ? t("Precio de la propuesta") : t("Precio confirmado")}</dt><dd><Money cents={booking.confirmedPrice.totalCents}/></dd></div>}<div><dt>{t("Importe pagado")}</dt><dd><Money cents={booking.paidCents}/></dd></div>{booking.refundedCents>0&&<div><dt>{t("Importe devuelto")}</dt><dd><Money cents={booking.refundedCents}/></dd></div>}</dl>
    {booking.customerDateRequest&&<p className="info-note"><strong>{d('newDate')}: {dateLabel(booking.customerDateRequest.requestedStart,language)}</strong><br/>{d('dateRequestSent')}</p>}
    {booking.intakeSnapshot?.photos.length>0&&<section className="customer-booking-photos"><h3>{d('photos')}</h3><PrivateChatPhotos photos={booking.intakeSnapshot.photos} media={chat?.client.media} language={language}/></section>}
    <CustomerCancellation booking={booking} gateway={gateway} language={language} keys={keys} disabled={Boolean(busy)&&busy!=='cancel'} onBusy={value=>setBusy(value?'cancel':null)} onCancelled={async()=>{setCancelRecorded(true);setFeedback(d('cancelSaved'));await onRefresh();}}/>
    <p className="muted customer-small">{t("Fechas en la zona horaria de Z\u00FArich. La direcci\u00F3n y el alcance corresponden a esta solicitud y se conservan aunque despu\u00E9s edites la vivienda.")}</p>
    <ErrorText error={error}/>{feedback && <p className="customer-feedback" role="status">{feedback}</p>}
    {chat?<section className="customer-conversation"><ChatEntry bookingId={booking.id} onOpen={onClose}/><h3><Icon name="mail" size={21}/>{t("Mensajes de este encargo")}</h3><ol className="customer-message-list">{[...messages].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)).map(item => <li key={item.id} className={`customer-message ${item.author}`}><header><strong>{item.author === 'customer' ? t("T\u00FA") : item.author === 'admin' ? 'Kraken' : t("Estado del servicio")}</strong><time dateTime={item.createdAt}>{dateLabel(item.createdAt, language)}</time></header><p>{item.text}</p>{customerDeliveryLabel(item.delivery)&&<small>{t(customerDeliveryLabel(item.delivery))}</small>}</li>)}</ol>{!messages.length && <p className="muted">{t("Puedes preguntar aqu\u00ED por el alcance o la fecha de este servicio.")}</p>}</section>:<section className="customer-conversation"><h3><Icon name="mail" size={21}/>{t("Mensajes de este encargo")}</h3><ol className="customer-message-list">{[...messages].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)).map(item => <li key={item.id} className={`customer-message ${item.author}`}><header><strong>{item.author === 'customer' ? t("T\u00FA") : item.author === 'admin' ? 'Kraken' : t("Estado del servicio")}</strong><time dateTime={item.createdAt}>{dateLabel(item.createdAt, language)}</time></header><p>{item.text}</p>{customerDeliveryLabel(item.delivery)&&<small>{t(customerDeliveryLabel(item.delivery))}</small>}</li>)}</ol>{!messages.length && <p className="muted">{t("Puedes preguntar aqu\u00ED por el alcance o la fecha de este servicio.")}</p>}{!booking.legacy && capabilities?.messages ? <form onSubmit={event => { void send(event); }} className="stack">{!capabilities?.emailReplies && <p className="info-note">{t('El mensaje se guardará en el panel. El envío por correo no está disponible ahora.')}</p>}<FormField label={t("Tu mensaje")}><textarea required minLength={1} maxLength={2000} rows={3} value={message} disabled={Boolean(busy)} onChange={event => setMessage(event.target.value)}/></FormField><button className="button secondary customer-message-send" disabled={Boolean(busy) || !message.trim()}><Icon name="send" size={18}/>{busy === 'message' ? t("Guardando\u2026") : t("Enviar mensaje")}</button></form> : <p className="info-note">{t('Los mensajes de este encargo no están disponibles ahora. Contacta con Kraken.')}</p>}</section>}
    <div className="customer-dialog-actions"><button className="button secondary" disabled={Boolean(busy)} onClick={onClose}>{t("Cerrar")}</button><button className="button" disabled={Boolean(busy)} onClick={() => onRepeat(booking)}><Icon name="repeat" size={18}/>{t("Pedir de nuevo")}</button></div>
  </div></Modal>;
}
