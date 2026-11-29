import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { Booking, BookingRequest, Customer, Locale, PageProps, Property, PropertyInput, Quote, Scope, ServiceId } from '../../src/dashboard/types';
import { canPay, GatewayError, validateProperty } from '../../src/dashboard/domain';
import { Badge, Empty, ErrorText, FormField, Icon, Modal, Money, dateLabel } from './ui';
import './customer.css';
import { useTranslation } from '../../i18n';
import { publicHref } from '../../src/routing/site-paths';
import { BOOKING_TERMS_VERSION } from '../../src/booking/terms';
import { getRegularMinimumHours, PRICING_LIMITS, pricingConfig, type BookingSelection, type WindowSelection, type EndOfTenancySelection } from '../../src/booking/pricing';
import { customerText, customerServiceLabels, customerExtraLabel, customerError, type CustomerTranslator } from './customerCopy';
import CustomerBookingWorkflows, {BookingDueStatus} from './CustomerBookingWorkflows';
import {cleanPreferences,cleanScope,createMeasuredSelection,emptyPreferences,preferenceExtras,scopeFromProperty} from './workflowActions';
import {workflowText} from './workflowCopy';
const SERVICES: ServiceId[] = ['windows', 'regular', 'deep', 'moveout', 'construction', 'moving'];
const LANGUAGES: Array<[
    Locale,
    string
]> = [['es', 'Español'], ['de', 'Deutsch'], ['en', 'English'], ['fr', 'Français'], ['it', 'Italiano'], ['pt', 'Português']];
const EMPTY_SCOPE: Scope = { extras: [], notes: '' };
const DELIVERY_LABELS: Record<string, string> = { draft: 'Guardado en el panel', queued: 'En cola', sent: 'Aceptado por proveedor · entrega pendiente', delivered: 'Entregado', bounced: 'No entregado', failed: 'Envío con incidencia', unknown: 'Estado de entrega por verificar', demo: 'Ejemplo · no enviado' };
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
    return cleanScope(scope);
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
function bookingDate(booking: Booking): {
    label: string;
    start: string;
} {
    if (booking.requiresCustomerAcceptance || booking.status === 'date_proposed') {
        return { label: 'Fecha propuesta · pendiente de aceptar', start: booking.proposedStart ?? booking.confirmedStart ?? booking.requestedStart };
    }
    return booking.confirmedStart
        ? { label: 'Fecha confirmada', start: booking.confirmedStart }
        : { label: 'Fecha solicitada', start: booking.requestedStart };
}
function editableProperty(property?: Property): PropertyInput {
    return property ? {
        name: property.name, type: property.type, street: property.street, number: property.number,
        postalCode: property.postalCode, city: property.city, rooms: property.rooms, areaM2: property.areaM2,
        bathrooms: property.bathrooms, floor: property.floor, elevator: property.elevator,
        fragranceFree: property.fragranceFree, pets: property.pets, notes: property.notes,
        favoriteService: property.favoriteService, preferences: property.preferences ? structuredClone(property.preferences) : emptyPreferences(),
    } : {
        name: '', type: 'apartment', street: '', number: '', postalCode: '', city: '',
        rooms: 0, areaM2: 0, bathrooms: 0, floor: '', elevator: false,
        fragranceFree: false, pets: false, notes: '', favoriteService: 'windows', preferences: emptyPreferences(),
    };
}
export function canRequestProperty(property?: Property): boolean {
    return Boolean(property && !property.archived && property.snapshotIncomplete !== true);
}
function swissParts(date: Date) {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date);
    const get = (type: string) => parts.find(part => part.type === type)?.value ?? '';
    return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour'), minute: get('minute') };
}
function swissToday(): string {
    const p = swissParts(new Date());
    return `${p.year}-${p.month}-${p.day}`;
}
function requestedDate(date: string, time: string): string {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time))
        throw new Error('Elige una fecha y una hora.');
    const [year, month, day] = date.split('-').map(Number);
    const [hour, minute] = time.split(':').map(Number);
    const target = Date.UTC(year, month - 1, day, hour, minute);
    let candidate = target;
    for (let attempt = 0; attempt < 3; attempt++) {
        const p = swissParts(new Date(candidate));
        const wall = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute));
        candidate += target - wall;
    }
    const p = swissParts(new Date(candidate));
    if (`${p.year}-${p.month}-${p.day}` !== date || `${p.hour}:${p.minute}` !== time)
        throw new Error('Esta hora no existe en la zona horaria de Zúrich. Elige otra.');
    if (candidate <= Date.now())
        throw new Error('La fecha y hora solicitadas deben estar en el futuro.');
    return new Date(candidate).toISOString();
}
interface WizardSeed {
    propertyId?: string;
    service?: ServiceId;
    scope?: Scope;
    locale?: Locale;
    date?: string;
    time?: string;
}
type CustomerDialog = {
    kind: 'property';
    property?: Property;
    initial?: PropertyInput;
    initialSource?: Property;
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
export default function CustomerDashboard({ data, gateway, tab, onTabChange, refresh, notify, securityPanel }: PageProps & {securityPanel?:ReactNode}) {
    const { language } = useTranslation();
    const t: CustomerTranslator = (source, params) => customerText(language, source, params);
    const SERVICE_LABELS = customerServiceLabels(language);
    const quoteUrl = publicHref('/offerte', language);
    const customer = data.customers.find(person => person.id === data.session.uid);
    const customerId = customer?.id ?? data.session.uid;
    const properties = data.properties.filter(property => property.ownerId === customerId);
    const activeProperties = properties.filter(property => !property.archived);
    const bookings = data.bookings.filter(booking => booking.customerId === customerId);
    const upcoming = [...bookings].filter(booking => !['completed', 'cancelled'].includes(booking.status))
        .sort((a, b) => new Date(bookingDate(a).start).getTime() - new Date(bookingDate(b).start).getTime())[0];
    const lastCompleted = [...bookings].filter(booking => booking.status === 'completed')
        .sort((a, b) => new Date(b.confirmedStart ?? b.requestedStart).getTime() - new Date(a.confirmedStart ?? a.requestedStart).getTime())[0];
    const [dialog, setDialog] = useState<CustomerDialog>(null);
    const [pageError, setPageError] = useState('');
    const [bookingFilter, setBookingFilter] = useState<'all' | 'active' | 'completed' | 'cancelled'>('all');
    const [archiveBusy, setArchiveBusy] = useState(false);
    const [archiveError, setArchiveError] = useState('');
    const keys = useRef(new Map<string, string>());
    const requestIntent=useRef(typeof window!=='undefined'&&new URLSearchParams(window.location.search).get('request')==='1');
    useEffect(()=>{if(requestIntent.current&&tab==='properties'){if(!customer?.phone||customer.phone.replace(/\D/g,'').length<7){notify(t('Añade un teléfono de contacto válido en Mi cuenta antes de solicitar un servicio.'));onTabChange('account');return;}requestIntent.current=false;startRequest();}},[tab,customer?.phone]);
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
        const selected=property??(activeProperties.length===1?activeProperties[0]:undefined);
        if(selected&&!canRequestProperty(selected)){
            setDialog({kind:'property',property:selected,requestSeed:{service:selected.favoriteService,scope:scopeFromProperty(selected)}});
            return;
        }
        setDialog({ kind: 'wizard', seed: { propertyId: property?.id, service: property?.favoriteService, ...(property ? {scope:scopeFromProperty(property)} : {}) } });
    }
    function openBooking(booking: Booking) { setDialog({ kind: 'booking', id: booking.id, fallback: booking }); }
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
      <div className="customer-property-actions"><button className="button" onClick={() => startRequest(property)}><Icon name={property.snapshotIncomplete?'edit':'home'} size={18}/>{property.snapshotIncomplete?workflowText(language,'completeProperty'):t("Usar esta vivienda")}</button>{!property.snapshotIncomplete&&<button className="button secondary" onClick={() => setDialog({ kind: 'property', property })}><Icon name="edit" size={17}/>{t("Editar")}</button>}{tab === 'properties' && <button className="icon-button" aria-label={t('Archivar {name}', { name: property.name })} onClick={() => { setArchiveError(''); setDialog({ kind: 'archive', property }); }}><Icon name="trash" size={18}/></button>}</div>
    </div>
  </article>;
    return <main className="customer-page">
    <ErrorText error={pageError}/>
    {pageError && <button className="button secondary" onClick={() => { void refresh().then(() => setPageError('')).catch(error => setPageError(errorMessage(error, t))); }}>{t("Actualizar datos")}</button>}

    {tab === 'home' && <>
      <section className="customer-hero">
        <div><p className="customer-eyebrow">{t("Hola,") + " "}{customer?.name ?? data.session.name}</p><h1>{t("Tu hogar, ya preparado.")}</h1><p>{t("Tus datos guardados. Tu pr\u00F3xima solicitud, m\u00E1s f\u00E1cil.")}</p><button className="button" onClick={() => startRequest()}><Icon name="plus"/>{t("Solicitar un servicio")}</button></div>
        <div className="customer-hero-art" aria-hidden="true"><span className="customer-mint-wave"/><img src="/dashboard-approved/kai.webp" alt=""/></div>
      </section>
      <div className="customer-overview-grid">
        <section className="card customer-next-service"><div className="section-heading"><span className="icon-tile mint"><Icon name="calendar"/></span><h2>{t("Pr\u00F3ximo servicio")}</h2></div>
          {upcoming ? <div className="customer-next-body"><span className="customer-service-illustration"><Icon name={upcoming.service} size={47}/></span><div><h3>{SERVICE_LABELS[upcoming.service]}</h3><p>{upcoming.propertySnapshot.name} · {upcoming.propertySnapshot.city}</p><p className="customer-icon-line"><Icon name="calendar" size={17}/>{t(bookingDate(upcoming).label)}: {dateLabel(bookingDate(upcoming).start, language)}</p><Badge kind="order" value={upcoming.status}/><p className="muted customer-small">{upcoming.status === 'requested' ? t("Kraken revisar\u00E1 el alcance y confirmar\u00E1 la fecha.") : upcoming.requiresCustomerAcceptance ? t("Tienes una propuesta pendiente de aceptar.") : t("Consulta el estado y todos los detalles de tu solicitud.")}</p></div><button className="customer-text-link" onClick={() => openBooking(upcoming)}>{t("Ver solicitud") + " "}<Icon name="right" size={18}/></button></div>
                : <div className="customer-next-empty"><p>{t("A\u00FAn no tienes servicios pendientes.")}</p><button className="button secondary" onClick={() => startRequest()}>{t("Preparar mi primera solicitud") + " "}<Icon name="arrow" size={17}/></button></div>}
        </section>
        <section className="card customer-steps-card"><h3><Icon name="layers"/>{t("Vivienda \u2192 Servicio \u2192 Fecha \u2192 Revisar")}</h3><p>{t("El precio se consulta de nuevo antes de solicitar.")}</p><div className="customer-steps-art" aria-hidden="true">{(['home', 'sparkles', 'calendar', 'check'] as const).map((name, index) => <span key={name}><i><Icon name={name} size={29}/></i>{index < 3 && <Icon name="arrow" size={17}/>}</span>)}</div></section>
      </div>
      <section className="customer-section"><div className="section-heading"><span className="icon-tile mint"><Icon name="home"/></span><h2>{t("Mis viviendas")}</h2>{activeProperties.length > 1 && <button className="customer-text-link" onClick={() => onTabChange('properties')}>{t("Ver todas") + " "}<Icon name="right" size={17}/></button>}</div><div className="customer-homes-grid">{activeProperties.slice(0, 1).map(propertyCard)}<button className="customer-add-property" onClick={() => setDialog({ kind: 'property' })}><span><Icon name="plus" size={32}/></span><strong>{t("A\u00F1adir vivienda")}</strong><small>{t("Guarda los datos una vez.")}</small></button></div></section>
      {lastCompleted && <section className="card customer-last-service"><h2><span className="icon-tile mint"><Icon name="sparkles"/></span>{t("Tu \u00FAltimo servicio")}</h2><div><strong>{SERVICE_LABELS[lastCompleted.service]}</strong><span className="muted">{dateLabel(lastCompleted.confirmedStart ?? lastCompleted.requestedStart, language)}</span></div><button className="button" onClick={() => setDialog({ kind: 'repeat', booking: lastCompleted })}><Icon name="repeat"/>{t("Pedir de nuevo")}</button></section>}
      <p className="customer-guest-note">{t("Este espacio guarda tus viviendas y solicitudes. Tambi\u00E9n puedes") + " "}<a href={quoteUrl}>{t("solicitar un servicio sin crear una cuenta")}</a>.</p>
    </>}

    {tab === 'properties' && <>
      <header className="customer-page-heading"><div><p className="customer-eyebrow">{t("Tu espacio Kraken")}</p><h1>{t("Mis viviendas")}</h1><p>{t("Detalles guardados para preparar el siguiente servicio.")}</p></div><button className="button" onClick={() => setDialog({ kind: 'property' })}><Icon name="plus"/>{t("A\u00F1adir vivienda")}</button></header>
      <p className="customer-history-note"><Icon name="shield" size={19}/>{t("Los cambios en una vivienda se aplican a nuevas solicitudes. Cada encargo anterior conserva sus datos originales.")}</p>
      {activeProperties.length ? <div className="customer-properties-list">{activeProperties.map(propertyCard)}</div> : <Empty title={t("Tu primera vivienda, en un momento")} text={t("A\u00F1ade su direcci\u00F3n y las caracter\u00EDsticas que nos ayudar\u00E1n a preparar el trabajo.")} action={<button className="button" onClick={() => setDialog({ kind: 'property' })}><Icon name="plus"/>{t("A\u00F1adir vivienda")}</button>}/>}
      {properties.some(property => property.archived) && <details className="card customer-archived"><summary>{t("Viviendas archivadas (")}{properties.filter(property => property.archived).length})</summary><p className="muted">{t("Se conservan como referencia. Puedes crear una nueva vivienda con estos datos.")}</p>{properties.filter(property => property.archived).map(property => <div className="customer-archive-row" key={property.id}><div><strong>{property.name}</strong><p>{address(property)}</p></div><button className="button secondary" onClick={() => setDialog({ kind: 'property', initial: { ...editableProperty(property), name: t('{name} · copia', { name: property.name }) }, initialSource:property })}>{t("Crear copia")}</button></div>)}</details>}
    </>}

    {tab === 'bookings' && <>
      <header className="customer-page-heading"><div><p className="customer-eyebrow">{t("Cada detalle, en su sitio")}</p><h1>{t("Mis encargos")}</h1><p>{t("Solicitudes, citas, mensajes y pagos.")}</p></div><button className="button" onClick={() => startRequest()}><Icon name="plus"/>{t("Solicitar servicio")}</button></header>
      <div className="customer-filter-row" aria-label={t("Filtrar encargos")}>{([['all', t("Todos")], ['active', t("En curso")], ['completed', t("Completados")], ['cancelled', t("Cancelados")]] as const).map(([value, label]) => <button key={value} className={`customer-filter ${bookingFilter === value ? 'selected' : ''}`} aria-pressed={bookingFilter === value} onClick={() => setBookingFilter(value)}>{label}</button>)}</div>
      {visibleBookings.length ? <div className="customer-booking-list">{visibleBookings.map(booking => <article className="card customer-booking-row" key={booking.id}><span className="icon-tile"><Icon name={booking.service} size={27}/></span><div className="customer-booking-summary"><span className="customer-reference">{booking.reference}{booking.isTest ? ' · TEST' : ''}</span><h2>{SERVICE_LABELS[booking.service]}</h2><p>{booking.propertySnapshot.name} · {booking.propertySnapshot.city}</p><p className="customer-small">{t(bookingDate(booking).label)}: {dateLabel(bookingDate(booking).start, language)}{" " + t("\u00B7 hora de Z\u00FArich")}</p><div className="customer-status-group"><Badge kind="order" value={booking.status}/><Badge kind="payment" value={booking.paymentStatus}/>{booking.refundStatus !== 'none' && <Badge kind="refund" value={booking.refundStatus}/>}</div></div><div className="customer-booking-price"><strong><Money cents={(booking.confirmedPrice ?? booking.price).totalCents}/></strong><button className="button secondary" onClick={() => openBooking(booking)}>{t("Ver detalles") + " "}<Icon name="right" size={17}/></button><button className="customer-text-link" onClick={() => setDialog({ kind: 'repeat', booking })}><Icon name="repeat" size={16}/>{t("Pedir de nuevo")}</button></div></article>)}</div> : <Empty title={t("No hay encargos en esta vista")} text={t("Cuando solicites un servicio, encontrar\u00E1s aqu\u00ED su estado y los siguientes pasos.")} action={<button className="button" onClick={() => startRequest()}>{t("Solicitar servicio")}</button>}/>}
    </>}

    {tab === 'account' && <>
      <header className="customer-page-heading"><div><p className="customer-eyebrow">{t("Tu informaci\u00F3n")}</p><h1>{t("Mi cuenta")}</h1><p>{t("Mant\u00E9n tus datos de contacto al d\u00EDa.")}</p></div></header>
      <ProfileForm customer={customer ?? { id: data.session.uid, name: data.session.name, email: data.session.email, phone: '', locale: data.session.locale, isTest: false }} gateway={gateway} onSaved={async () => { notify(t("Perfil actualizado.")); await refreshAfterMutation(); if(requestIntent.current)onTabChange('properties'); }}/>
      {securityPanel}
      <section className="card customer-account-help"><h2>{t("\u00BFNecesito una cuenta para pedir un servicio?")}</h2><p>{t("Este panel utiliza una cuenta para guardar viviendas e historial. La") + " "}<a href={quoteUrl}>{t("calculadora p\u00FAblica")}</a>{" " + t("permite continuar como invitado.")}</p><p className="muted">{t("Cambiar el idioma preferido guarda tu elecci\u00F3n para las comunicaciones. La interfaz conserva el idioma elegido en la web.")}</p></section>
    </>}

    {dialog?.kind === 'property' && <PropertyEditor property={dialog.property} initial={dialog.initial} initialSource={dialog.initialSource} continuing={Boolean(dialog.repeat)} requesting={Boolean(dialog.requestSeed)} gateway={gateway} onClose={() => setDialog(null)} onSaved={async (property) => {
                const repeat = dialog.repeat;
                const requestSeed = dialog.requestSeed;
                notify(t("Vivienda guardada."));
                await refreshAfterMutation();
                setDialog(repeat ? { kind: 'wizard', seed: { propertyId: property.id, service: repeat.service, scope: cloneScope(repeat.scopeSnapshot) } }
                    : requestSeed ? { kind: 'wizard', seed: { ...requestSeed, propertyId: property.id, service: requestSeed.service ?? property.favoriteService, scope:requestSeed.scope ?? scopeFromProperty(property) } } : null);
            }}/>}
    {dialog?.kind === 'archive' && <Modal title={t('Archivar {name}', { name: dialog.property.name })} onClose={() => { if (!archiveBusy)
        setDialog(null); }}><div className="stack"><p>{t("Esta vivienda dejar\u00E1 de estar disponible para nuevas solicitudes. Los encargos, mensajes y pagos anteriores se conservar\u00E1n.")}</p><ErrorText error={archiveError}/><div className="customer-dialog-actions"><button className="button secondary" disabled={archiveBusy} onClick={() => setDialog(null)}>{t("Conservar vivienda")}</button><button className="button" disabled={archiveBusy} onClick={() => { void archiveProperty(); }}>{archiveBusy ? <Icon name="loading"/> : <Icon name="trash"/>}{t("Archivar vivienda")}</button></div></div></Modal>}
    {dialog?.kind === 'wizard' && <BookingWizard properties={activeProperties} seed={dialog.seed} gateway={gateway} locale={customer?.locale ?? data.session.locale} keys={keys.current} onClose={() => setDialog(null)} onCreated={async (booking) => { notify(t("Solicitud recibida. La fecha a\u00FAn requiere confirmaci\u00F3n.")); await refreshAfterMutation(); setDialog({ kind: 'booking', id: booking.id, fallback: booking }); }} onAddProperty={seed => setDialog({ kind: 'property', requestSeed: seed })} onCompleteProperty={(property,seed)=>setDialog({kind:'property',property,requestSeed:seed})}/>}
    {dialog?.kind === 'repeat' && <RepeatService booking={dialog.booking} properties={activeProperties} onClose={() => setDialog(null)} onUseCurrent={property => setDialog(canRequestProperty(property)?{ kind: 'wizard', seed: { propertyId: property.id, service: dialog.booking.service, scope: cloneScope(dialog.booking.scopeSnapshot) } }:{kind:'property',property,repeat:dialog.booking})} onUseSnapshot={() => setDialog({ kind: 'property', initial: { ...editableProperty(dialog.booking.propertySnapshot), name: t('{name} · copia', { name: dialog.booking.propertySnapshot.name }) }, initialSource:dialog.booking.propertySnapshot, repeat: dialog.booking })}/>}
    {dialog?.kind === 'booking' && <BookingDetail booking={bookings.find(booking => booking.id === dialog.id) ?? dialog.fallback} messages={data.messages.filter(message => message.bookingId === dialog.id)} capabilities={data.capabilities} gateway={gateway} keys={keys.current} onClose={() => setDialog(null)} onRefresh={refreshAfterMutation} onRepeat={booking => setDialog({ kind: 'repeat', booking })}/>}
  </main>;
}
export function PropertyEditor({ property, initial, initialSource, continuing, requesting, gateway, onClose, onSaved }: {
    property?: Property;
    initial?: PropertyInput;
    initialSource?: Property;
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
    const sourceProperty=property??initialSource;
    const unknownType=sourceProperty?.snapshotIncomplete&&(!sourceProperty.incompleteFields||sourceProperty.incompleteFields.includes('type'));
    const unknownBathrooms=sourceProperty?.snapshotIncomplete&&(sourceProperty.incompleteFields?sourceProperty.incompleteFields.includes('bathrooms'):sourceProperty.bathrooms===0);
    const [typeInput,setTypeInput]=useState(()=>unknownType?'':form.type);
    const [bathroomsInput,setBathroomsInput]=useState(()=>sourceProperty?(unknownBathrooms?'':String(sourceProperty.bathrooms)):initial&&initial.bathrooms>0?String(initial.bathrooms):'');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const update = <K extends keyof PropertyInput>(key: K, value: PropertyInput[K]) => setForm(current => ({ ...current, [key]: value }));
    async function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (busy)
            return;
        const fieldErrors = validateProperty(form);
        if (Object.keys(fieldErrors).length || bathroomsInput.trim()==='' || typeInput==='') {
            setError(t('Revisa los campos de la vivienda indicados.'));
            return;
        }
        setBusy(true);
        setError('');
        try {
            const saved = await gateway.saveProperty({...form,...(form.preferences?{preferences:cleanPreferences(form.preferences,form)}:{})}, property?.id, property?.revision);
            await onSaved(saved);
        }
        catch (issue) {
            setError(errorMessage(issue, t));
        }
        finally {
            setBusy(false);
        }
    }
    return <Modal title={property?.snapshotIncomplete?workflowText(language,'completeProperty'):property ? t("Editar vivienda") : continuing ? t("Preparar una copia de la vivienda") : t("A\u00F1adir vivienda")} onClose={() => { if (!busy)
        onClose(); }} wide><form onSubmit={event => { void save(event); }} className="stack">
    <p className="muted">{continuing ? t("Revisa los datos hist\u00F3ricos. Al guardar se crear\u00E1 una vivienda nueva y podr\u00E1s preparar el servicio con un precio y una fecha nuevos.") : t("Estos datos ayudar\u00E1n a preparar tus pr\u00F3ximas solicitudes.")}{" " + t("Los encargos anteriores conservar\u00E1n su informaci\u00F3n original.")}</p>
    {property?.snapshotIncomplete&&<p className="info-note">{workflowText(language,'incompleteProperty')}</p>}
    <fieldset disabled={busy} className="customer-fieldset"><div className="form-grid">
      <FormField label={t("Nombre de la vivienda")}><input autoFocus required minLength={2} maxLength={80} value={form.name} onChange={event => update('name', event.target.value)} placeholder={t("Mi casa")} autoComplete="off"/></FormField>
      <FormField label={t("Tipo")}><select required value={typeInput} onChange={event => {setTypeInput(event.target.value as PropertyInput['type']);update('type', event.target.value as PropertyInput['type']);}}>{unknownType&&<option value="" disabled>{workflowText(language,'choosePropertyType')}</option>}<option value="apartment">{t("Apartamento")}</option><option value="house">{t("Casa")}</option></select></FormField>
      <FormField label={t("Calle")}><input required minLength={2} maxLength={160} value={form.street} onChange={event => update('street', event.target.value)} autoComplete="address-line1"/></FormField>
      <FormField label={t("N\u00FAmero")}><input required maxLength={20} value={form.number} onChange={event => update('number', event.target.value)}/></FormField>
      <FormField label={t("C\u00F3digo postal")}><input required inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={form.postalCode} onChange={event => update('postalCode', event.target.value)} autoComplete="postal-code"/></FormField>
      <FormField label={t("Localidad")}><input required minLength={2} maxLength={100} value={form.city} onChange={event => update('city', event.target.value)} autoComplete="address-level2"/></FormField>
      <FormField label={t("Habitaciones")}><input required type="number" min="0.5" max="50" step="0.5" value={form.rooms || ''} onChange={event => update('rooms', Number(event.target.value))}/></FormField>
      <FormField label={t("Superficie (m\u00B2)")}><input required type="number" min="0.01" max="10000" step="any" value={form.areaM2 || ''} onChange={event => update('areaM2', Number(event.target.value))}/></FormField>
      <FormField label={t("Ba\u00F1os")}><input required type="number" min="0" max="50" step="1" value={bathroomsInput} onChange={event => {setBathroomsInput(event.target.value);update('bathrooms', Number(event.target.value));}}/></FormField>
      <FormField label={t("Planta")}><input maxLength={30} value={form.floor} onChange={event => update('floor', event.target.value)} placeholder={t("Baja, 1.\u00AA, 2.\u00AA\u2026")}/></FormField>
      <FormField label={t("Servicio habitual")}><select value={form.favoriteService} onChange={event => {update('favoriteService',event.target.value as ServiceId);setForm(current=>({...current,favoriteService:event.target.value as ServiceId,preferences:{...(current.preferences??emptyPreferences()),extras:[],selection:undefined}}));}}>{SERVICES.map(service => <option key={service} value={service}>{SERVICE_LABELS[service]}</option>)}</select></FormField>
    </div><div className="customer-check-options"><label><input type="checkbox" checked={form.elevator} onChange={event => update('elevator', event.target.checked)}/>{t("Hay ascensor")}</label><label><input type="checkbox" checked={form.fragranceFree} onChange={event => update('fragranceFree', event.target.checked)}/>{t("Prefiero productos sin perfume")}</label><label><input type="checkbox" checked={form.pets} onChange={event => update('pets', event.target.checked)}/>{t("Hay mascotas")}</label></div>
    <PropertyPreferencesEditor form={form} onChange={preferences=>update('preferences',preferences)}/>
    <FormField label={t("Indicaciones de acceso o preferencias")} hint={t("No guardes contrase\u00F1as ni c\u00F3digos de acceso aqu\u00ED.")}><textarea rows={3} maxLength={2000} value={form.notes} onChange={event => update('notes', event.target.value)}/></FormField></fieldset>
    <ErrorText error={error}/><div className="customer-dialog-actions"><button className="button secondary" type="button" disabled={busy} onClick={onClose}>{t("Cancelar")}</button><button className="button" disabled={busy}>{busy && <Icon name="loading"/>}{busy ? t("Guardando\u2026") : continuing ? t("Guardar copia y continuar") : requesting ? t("Guardar y continuar") : t("Guardar vivienda")}</button></div>
  </form></Modal>;
}

export function ScopePreferenceFields({scope,setScope,service}:{scope:Scope;service?:ServiceId;setScope(update:(current:Scope)=>Scope):void}) {
    const {language}=useTranslation(),w=(key:Parameters<typeof workflowText>[1])=>workflowText(language,key);
    return <div className="workflow-preference-fields stack"><FormField label={w('frequency')}><select value={scope.frequency??(scope.selection?.service==='regular'?scope.selection.frequency:'once')} onChange={event=>setScope(current=>({...current,frequency:event.target.value as 'once'|'weekly'|'fortnightly'|'monthly',...(current.selection?.service==='regular'?{selection:{...current.selection,frequency:event.target.value as 'once'|'weekly'|'fortnightly'|'monthly'}}:{})}))}>{(['once','weekly','fortnightly','monthly'] as const).map(value=><option key={value} value={value} disabled={service==='deep'&&Boolean(scope.selection)&&value!=='once'}>{w(value)}</option>)}</select></FormField><div className="form-grid">{(['includedAreas','excludedAreas'] as const).map(field=><FormField key={field} label={w(field==='includedAreas'?'included':'excluded')} hint={w('onePerLine')}><textarea rows={3} maxLength={2000} value={(scope[field]??[]).join('\n')} onChange={event=>setScope(current=>({...current,[field]:event.target.value.split('\n')}))}/></FormField>)}</div><FormField label={w('important')}><textarea rows={3} maxLength={1500} value={scope.important??''} onChange={event=>setScope(current=>({...current,important:event.target.value}))}/></FormField></div>;
}
export function PropertyPreferencesEditor({form,onChange}:{form:PropertyInput;onChange(value:NonNullable<PropertyInput['preferences']>):void}) {
    const {language}=useTranslation(),w=(key:Parameters<typeof workflowText>[1])=>workflowText(language,key),p=form.preferences??emptyPreferences();
    const scope:Scope={extras:p.extras,notes:'',includedAreas:p.includedAreas,excludedAreas:p.excludedAreas,important:p.important,frequency:p.frequency,...(p.selection?{selection:p.selection}:{})};
    const setScope=(update:(current:Scope)=>Scope)=>{const next=update(scope);onChange({extras:next.extras,includedAreas:next.includedAreas??[],excludedAreas:next.excludedAreas??[],important:next.important??'',frequency:next.frequency??p.frequency,...(next.selection?{selection:next.selection}:{})});};
    return <fieldset className="workflow-preferences stack"><legend>{w('prefs')}</legend><p className="muted">{w('prefsHint')}</p><ScopePreferenceFields scope={scope} setScope={setScope} service={form.favoriteService}/>{preferenceExtras(form.favoriteService).length>0&&<div className="customer-check-options">{preferenceExtras(form.favoriteService).map(extra=><label key={extra}><input type="checkbox" checked={p.extras.includes(extra)} onChange={event=>setScope(current=>({...current,extras:event.target.checked?[...current.extras,extra]:current.extras.filter(value=>value!==extra)}))}/>{customerExtraLabel(language,extra)}</label>)}</div>}<ScopeFields service={form.favoriteService} scope={scope} setScope={setScope} property={form} showFrequency={false}/></fieldset>;
}

export function BookingWizard({ properties, seed, gateway, locale, keys, onClose, onCreated, onAddProperty, onCompleteProperty }: {
    properties: Property[];
    seed: WizardSeed;
    gateway: PageProps['gateway'];
    locale: Locale;
    keys: Map<string, string>;
    onClose(): void;
    onCreated(booking: Booking): Promise<void>;
    onAddProperty(seed: WizardSeed): void;
    onCompleteProperty(property:Property,seed:WizardSeed):void;
}) {
    const { language } = useTranslation();
    const t: CustomerTranslator = (source, params) => customerText(language, source, params);
    const SERVICE_LABELS = customerServiceLabels(language);
    const [step, setStep] = useState(0);
    const [requestLocale, setRequestLocale] = useState<Locale>(seed.locale ?? locale);
    const [propertyId, setPropertyId] = useState(seed.propertyId ?? properties.find(canRequestProperty)?.id ?? '');
    const [service, setService] = useState<ServiceId>(seed.service ?? properties.find(property => property.id === propertyId)?.favoriteService ?? 'windows');
    const [scope, setScope] = useState<Scope>(() => seed.scope ? cloneScope(seed.scope) : scopeFromProperty(properties.find(property=>property.id===propertyId)));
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
    const expired = !quote || !Number.isFinite(Date.parse(quote.expiresAt)) || Date.parse(quote.expiresAt) <= now;
    const revisionChanged = Boolean(quote && property && quote.propertyRevision !== property.revision);
    const locked = Boolean(busy || uncertainAttempt);
    const extras = ['regular', 'deep'].includes(service) ? ['oven', 'fridge'] : []; // Other scope needs measured quantities and server review.
    const extraChoices = [...new Set([...extras, ...scope.extras])];
    const termsUrl = publicHref('/terms', language);
    useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 15000); return () => window.clearInterval(timer); }, []);
    useEffect(() => { setAccepted(false); }, [fingerprint, date, time]);
    useEffect(() => { stepTitle.current?.focus({ preventScroll: true }); }, [step]);
    useEffect(() => () => { requestSerial.current++; }, []);
    async function calculate() {
        if (busy || uncertainAttempt || !property)
            return;
        if(!canRequestProperty(property)){setError(workflowText(language,'incompleteProperty'));return;}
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
        if(!uncertainAttempt&&!canRequestProperty(property)){setError(workflowText(language,'incompleteProperty'));return;}
        let attempt = uncertainAttempt;
        if (!retry || !attempt) {
            if (!property || !quote || expired || Date.parse(quote.expiresAt) <= Date.now() || revisionChanged || !accepted) {
                setNow(Date.now());
                setError(t("Revisa el presupuesto vigente y acepta las condiciones antes de enviar."));
                return;
            }
            try {
                const input: BookingRequest = { propertyId, service, scope: cloneScope(fullScope), locale: requestLocale, quoteId: quote.id, requestedStart: requestedDate(date, time), termsVersion: BOOKING_TERMS_VERSION, acceptTerms: true };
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
            if (!canRequestProperty(property)) {
                setError(property?workflowText(language,'incompleteProperty'):t("Selecciona una vivienda disponible."));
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
                requestedDate(date, time);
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
    return <Modal title={t("Solicitar un servicio")} onClose={() => { if (!busy)
        onClose(); }} wide><form className="stack" onSubmit={event => { void next(event); }}>
    <ol className="customer-wizard-progress" aria-label={t("Pasos de la solicitud")}>{[t("Vivienda"), t("Servicio"), t("Fecha"), t("Revisar")].map((label, index) => <li key={label} className={index === step ? 'current' : index < step ? 'done' : ''} aria-current={index === step ? 'step' : undefined}><span>{index < step ? <Icon name="check" size={16}/> : index + 1}</span>{label}</li>)}</ol>
    <h3 ref={stepTitle} tabIndex={-1} className="customer-step-title">{[t('Vivienda'), t('Servicio'), t('Fecha'), t('Revisar')][step]}</h3>
    {step === 0 && <div className="stack"><h3>{t("\u00BFD\u00F3nde necesitas el servicio?")}</h3>{properties.length ? <div className="customer-property-choices">{properties.map(item => <div className="stack" key={item.id}><label className={`customer-choice ${propertyId === item.id ? 'selected' : ''}`}><input type="radio" name="request-property" value={item.id} checked={propertyId === item.id} disabled={locked||!canRequestProperty(item)} onChange={() => { setPropertyId(item.id); setService(item.favoriteService); setScope(scopeFromProperty(item)); }}/><span><strong>{item.name}</strong><small>{address(item)}</small><small>{item.snapshotIncomplete?t('Características pendientes de completar.'):<>{item.rooms}{" " + t("habitaciones \u00B7") + " "}{item.areaM2} m² · {item.bathrooms}{" " + t("ba\u00F1os")}</>}</small></span></label>{item.snapshotIncomplete&&<button type="button" className="button secondary" disabled={locked} onClick={()=>onCompleteProperty(item,{propertyId:item.id,service:item.favoriteService,scope:scopeFromProperty(item),date,time,locale:requestLocale})}>{workflowText(language,'completeProperty')}</button>}</div>)}</div> : <p>{t("A\u00F1ade una vivienda antes de continuar.")}</p>}<button className="button secondary" type="button" disabled={locked} onClick={() => onAddProperty({ propertyId, service, scope: cloneScope(fullScope), date, time, locale: requestLocale })}><Icon name="plus" size={17}/>{t("A\u00F1adir otra vivienda")}</button></div>}
    {step === 1 && <fieldset disabled={locked} className="customer-fieldset stack"><legend className="customer-field-legend">{t("\u00BFQu\u00E9 necesitas?")}</legend><div className="customer-service-choices">{SERVICES.map(value => <label className={`customer-choice ${service === value ? 'selected' : ''}`} key={value}><input type="radio" name="request-service" value={value} checked={service === value} onChange={() => { setService(value); setScope(current => ({ ...current,extras: [],selection:undefined })); }}/><Icon name={value} size={23}/><strong>{SERVICE_LABELS[value]}</strong></label>)}</div>{extraChoices.length > 0 && <div><h4>{t("Extras que quieres incluir")}</h4><p className="muted customer-small">{t("Kraken revisar\u00E1 su alcance. El presupuesto se consulta con tu selecci\u00F3n completa.")}</p><div className="customer-check-options">{extraChoices.map(extra => <label key={extra}><input type="checkbox" checked={scope.extras.includes(extra)} onChange={event => setScope(current => ({ ...current, extras: event.target.checked ? [...current.extras, extra] : current.extras.filter(item => item !== extra) }))}/>{customerExtraLabel(language, extra)}</label>)}</div></div>}<ScopePreferenceFields scope={scope} setScope={setScope} service={service}/><ScopeFields service={service} scope={scope} setScope={setScope} property={property} showFrequency={false}/><FormField label={t("Idioma de las comunicaciones")}><select value={requestLocale} onChange={event => setRequestLocale(event.target.value as Locale)}>{LANGUAGES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></FormField><FormField label={t("Detalles del servicio")} hint={t("Describe lo que necesitas. No incluyas c\u00F3digos de acceso ni datos de pago.")}><textarea rows={3} maxLength={1500} value={scope.notes} onChange={event => setScope(current => ({ ...current, notes: event.target.value }))} placeholder={service === 'moving' ? t("Muebles, origen y destino, plantas y acceso\u2026") : t("Zonas concretas, preferencias o cualquier detalle \u00FAtil\u2026")}/></FormField></fieldset>}
    {step === 2 && <fieldset disabled={locked} className="customer-fieldset stack"><legend className="customer-field-legend">{t("\u00BFQu\u00E9 fecha te vendr\u00EDa bien?")}</legend><p>{t("Es una fecha solicitada. Kraken comprobar\u00E1 la disponibilidad antes de confirmarla.")}</p><div className="form-grid"><FormField label={t("Fecha preferida")}><input type="date" required min={swissToday()} value={date} onInput={event => setDate(event.currentTarget.value)} onChange={event => setDate(event.target.value)}/></FormField><FormField label={t("Hora preferida")} hint={t("Hora de Z\u00FArich (Europe/Zurich).")}><input type="time" required value={time} onInput={event => setTime(event.currentTarget.value)} onChange={event => setTime(event.target.value)}/></FormField></div></fieldset>}
    {step === 3 && <div className="stack"><h3>{t("Todo listo para revisar")}</h3><ScopeSummary scope={fullScope}/><dl className="customer-review-list"><div><dt>{t("Vivienda")}</dt><dd>{property?.name}<small>{property ? address(property) : t("La vivienda ya no est\u00E1 disponible.")}</small></dd></div><div><dt>{t("Servicio")}</dt><dd>{SERVICE_LABELS[service]}<small>{scope.extras.length ? scope.extras.map(extra => customerExtraLabel(language, extra)).join(' · ') : t("Sin extras seleccionados")}</small></dd></div>{scope.notes && <div><dt>{t("Indicaciones")}</dt><dd className="customer-preserve-text">{scope.notes}</dd></div>}<div><dt>{t("Fecha solicitada")}</dt><dd>{date.split('-').reverse().join('/')} · {time}<small>{t("Hora de Z\u00FArich. Pendiente de disponibilidad.")}</small></dd></div></dl>
      <div className="customer-quote-box" aria-live="polite">{busy === 'quote' ? <p><Icon name="loading"/>{t("Consultando el presupuesto\u2026")}</p> : quote ? <><span>{quote.requiresReview || quote.price.totalCents === null ? t("Presupuesto por confirmar") : t("Precio de tu selecci\u00F3n")}</span><strong><Money cents={quote.price.totalCents}/></strong>{quote.requiresReview && <p>{t("Kraken preparar\u00E1 una propuesta antes de que puedas pagar.")}</p>}<small>{t("Versi\u00F3n de tarifa:") + " "}{quote.price.pricingVersion}</small><small>{expired || revisionChanged ? t("Este presupuesto necesita actualizarse.") : t('Válido hasta {date} (Zúrich).', { date: dateLabel(quote.expiresAt, language) })}</small></> : <p>{t("El presupuesto no est\u00E1 disponible todav\u00EDa.")}</p>}</div>
      {!uncertainAttempt && (!quote || expired || revisionChanged) && <button className="button secondary" type="button" disabled={Boolean(busy)} onClick={() => { void calculate(); }}><Icon name="repeat" size={17}/>{t("Actualizar presupuesto")}</button>}
      <label className="customer-consent"><input type="checkbox" checked={accepted} disabled={locked || !quote || expired || revisionChanged} onChange={event => setAccepted(event.target.checked)}/><span>{t("He le\u00EDdo y acepto las") + " "}<a href={termsUrl} target="_blank" rel="noopener noreferrer">{t("condiciones del servicio")}</a>{" " + t("(versi\u00F3n") + " "}{BOOKING_TERMS_VERSION}{t("). Solicito la revisi\u00F3n del servicio y de la fecha indicada.")}</span></label><p className="muted customer-small">{t("Esta solicitud no inicia un pago. Podr\u00E1s revisar la propuesta y, cuando corresponda, abrir el pago de forma expl\u00EDcita.")}</p>
    </div>}
    <ErrorText error={error}/>
    {uncertainAttempt && <div className="customer-retry-note" role="status"><p>{t("No se ha confirmado el resultado de este intento. Puedes reintentarlo con la misma solicitud y la misma clave, sin crear un intento distinto autom\u00E1ticamente.")}</p><button type="button" className="button" disabled={Boolean(busy)} onClick={() => { void submitRequest(true); }}>{busy === 'request' ? t("Comprobando\u2026") : t("Reintentar la misma solicitud")}</button><button type="button" className="button secondary" disabled={Boolean(busy)} onClick={onClose}>{t("Cerrar y revisar mis encargos")}</button></div>}
    <div className="customer-dialog-actions"><button type="button" className="button secondary" disabled={locked} onClick={() => { if (step === 0)
        onClose();
    else {
        setStep(current => current - 1);
        setError('');
    } }}>{step === 0 ? t("Cancelar") : t("Atr\u00E1s")}</button><button className="button" disabled={locked || !canRequestProperty(property) || (step === 3 && (!quote || expired || revisionChanged || !accepted))}>{busy && <Icon name="loading" size={17}/>}{step === 0 ? t("Elegir servicio") : step === 1 ? t("Elegir fecha") : step === 2 ? t("Revisar solicitud") : busy === 'request' ? t("Enviando\u2026") : t("Enviar solicitud")}</button></div>
  </form></Modal>;
}
const WINDOW_FIELDS: Array<[keyof Pick<WindowSelection, 'standard' | 'double' | 'balconyDoors' | 'roof' | 'slatBlinds' | 'rollerShutters'>, string]> = [
    ['standard', 'Ventanas simples'], ['double', 'Ventanas dobles'], ['balconyDoors', 'Puertas de balcón o ventanales'], ['roof', 'Ventanas de tejado'], ['slatBlinds', 'Persianas de láminas'], ['rollerShutters', 'Persianas enrollables'],
];
const MOVEOUT_FIELDS: Array<[keyof Pick<EndOfTenancySelection, 'guestWcs' | 'slatBlinds' | 'rollerShutters' | 'smallBalconies' | 'largeBalconies' | 'storageRooms' | 'garages' | 'carpetRooms'>, string]> = [
    ['guestWcs','Aseos de invitados'], ['slatBlinds','Persianas de láminas'], ['rollerShutters','Persianas enrollables'], ['smallBalconies','Balcones de hasta 8 m²'], ['largeBalconies','Balcones o terrazas de más de 8 m²'], ['storageRooms','Trasteros'], ['garages','Garajes'], ['carpetRooms','Habitaciones con moqueta'],
];
export function ScopeFields({ service, scope, property, setScope, showFrequency=true }: { service: ServiceId; scope: Scope; property?: Pick<Property,'type'|'rooms'|'areaM2'|'bathrooms'>; setScope(update: (current: Scope) => Scope): void; showFrequency?:boolean }) {
    const { language } = useTranslation();
    const t: CustomerTranslator = (source, params) => customerText(language, source, params);
    const selection = scope.selection;
    if (service === 'moving') return <p className="info-note">{t('El alcance requiere una revisión de Kraken antes de confirmar el precio.')}</p>;
    const recurringDeep=service==='deep'&&(scope.frequency??'once')!=='once';
    const createSelection=()=>createMeasuredSelection(service,scope,property);
    const update = (patch: Record<string, number | boolean | string>) => setScope(current => ({ ...current, ...(patch.frequency?{frequency:patch.frequency as 'once'|'weekly'|'fortnightly'|'monthly'}:{}),selection:{ ...(current.selection ?? createSelection()), ...patch } as BookingSelection }));
    const regular = selection?.service === 'regular' ? selection : null;
    const windows = selection?.service === 'windows' ? selection : null;
    const end = selection?.service === 'endOfTenancy' ? selection : null;
    const construction=selection?.service==='construction'?selection:null;
    return <section className="customer-scope-fields stack">
        <label className="check-row"><input type="checkbox" checked={Boolean(selection)} disabled={recurringDeep&&!selection} onChange={event => setScope(current => { if (event.target.checked) return { ...current, selection:createSelection() }; const { selection:_, ...plain } = current; return plain; })}/><span>{t('Indicar horas o cantidades para calcular el precio')}</span></label>
        {recurringDeep&&<p className="info-note">{workflowText(language,'deepFrequencyInfo')}</p>}
        {!selection && <p className="muted customer-small">{t('Si no conoces las cantidades, Kraken revisará el alcance antes de confirmar el precio.')}</p>}
        {regular && <><div className="form-grid">
            {service === 'regular' && showFrequency && <FormField label={t('Frecuencia')}><select value={regular.frequency} onChange={event => update({ frequency:event.target.value })}>{(['once','weekly','fortnightly','monthly'] as const).map((value,index) => <option key={value} value={value}>{t(['Una sola vez','Semanal','Cada dos semanas','Mensual'][index])}</option>)}</select></FormField>}
            <FormField label={t('Horas de limpieza')} hint={t('Mínimo de horas según el servicio: {hours}.', { hours:getRegularMinimumHours(regular) })}><input required type="number" inputMode="decimal" min={getRegularMinimumHours(regular)} max={PRICING_LIMITS.personHours} step="0.25" value={regular.hours || ''} onChange={event => update({ hours:Number(event.target.value) })}/></FormField>
            <FormField label={t('Horas de planchado')}><input type="number" inputMode="decimal" min="0" max={PRICING_LIMITS.personHours} step="0.25" value={regular.ironingHours} onChange={event => update({ ironingHours:Number(event.target.value) })}/></FormField>
        </div><label className="check-row"><input type="checkbox" checked={regular.materials} onChange={event => update({ materials:event.target.checked })}/>{t('Material de limpieza de Kraken')}</label>{regular.frequency !== 'once' && <p className="info-note">{t('El presupuesto es por visita. Si el pago es mensual, Kraken propondrá el periodo y el total para que los aceptes.')}</p>}</>}
        {windows && <><div className="form-grid">{WINDOW_FIELDS.map(([key,label]) => <FormField key={key} label={t(label)}><input required type="number" min="0" max={PRICING_LIMITS.count} step="1" value={windows[key]} onChange={event => update({ [key]:Number(event.target.value) })}/></FormField>)}</div><label className="check-row"><input type="checkbox" checked={windows.difficultAccess} onChange={event => update({ difficultAccess:event.target.checked })}/>{t('Ventanas de acceso difícil, por encima de 3 m')}</label><label className="check-row"><input type="checkbox" checked={windows.winterGarden} onChange={event => update({ winterGarden:event.target.checked })}/>{t('Jardín de invierno')}</label></>}
        {construction&&<><div className="form-grid"><FormField label={t('Tipo de presupuesto')}><select value={construction.mode} onChange={event=>update({mode:event.target.value})}><option value="area">{workflowText(language,'areaMode')}</option><option value="hourly">{t('Por horas')}</option></select></FormField><FormField label={workflowText(language,'constructionLevel')}><select value={construction.level} onChange={event=>update({level:event.target.value})}><option value="light">{workflowText(language,'light')}</option><option value="full">{workflowText(language,'full')}</option></select></FormField><FormField label={t('Superficie (m²)')}><input type="number" readOnly value={property?.areaM2??construction.areaM2}/></FormField>{construction.mode==='hourly'&&<FormField label={t('Horas de limpieza')}><input type="number" required min={pricingConfig.construction.hourly.minimumHours} max={PRICING_LIMITS.personHours} step="0.25" value={construction.hours||''} onChange={event=>update({hours:Number(event.target.value)})}/></FormField>}{([['cementM2','cement'],['filmWindows','film'],['slatBlinds','slatBlinds']] as const).map(([key,label])=><FormField key={key} label={workflowText(language,label)}><input type="number" min="0" max={key==='cementM2'?10000:PRICING_LIMITS.count} step={key==='cementM2'?'0.01':'1'} value={construction[key]} onChange={event=>update({[key]:Number(event.target.value)})}/></FormField>)}</div><label className="check-row"><input type="checkbox" checked={construction.extraArea} onChange={event=>update({extraArea:event.target.checked})}/>{workflowText(language,'additionalArea')}</label></>}
        {end && <><div className="form-grid"><FormField label={t('Tipo de presupuesto')}><select value={end.mode} onChange={event => update({ mode:event.target.value })}><option value="fixed">{t('Según la vivienda')}</option><option value="hourly">{t('Por horas')}</option></select></FormField>{end.mode === 'hourly' && <FormField label={t('Horas de limpieza')} hint={t('Mínimo de horas según el servicio: {hours}.', { hours:pricingConfig.endOfTenancy.hourly.minimumHours })}><input required type="number" min={pricingConfig.endOfTenancy.hourly.minimumHours} max={PRICING_LIMITS.personHours} step="0.25" value={end.hours || ''} onChange={event => update({ hours:Number(event.target.value) })}/></FormField>}{MOVEOUT_FIELDS.map(([key,label]) => <FormField key={key} label={t(label)}><input required type="number" min="0" max={PRICING_LIMITS.count} step="1" value={end[key]} onChange={event => update({ [key]:Number(event.target.value) })}/></FormField>)}</div><label className="check-row"><input type="checkbox" checked={end.heavySoiling} onChange={event => update({ heavySoiling:event.target.checked })}/>{t('Suciedad intensa')}</label></>}
    </section>;
}
function ScopeSummary({ scope }: { scope: Scope }) {
    const { language } = useTranslation();
    const t: CustomerTranslator = (source, params) => customerText(language, source, params);
    const selection = scope.selection;
    const lines: Array<[string, string | number]> = [];
    if (scope.frequency&&selection?.service!=='regular')lines.push(['Frecuencia',workflowText(language,scope.frequency)]);
    if (scope.includedAreas?.length) lines.push(['Zonas a incluir',scope.includedAreas.join(' · ')]);
    if (scope.excludedAreas?.length) lines.push(['Zonas a excluir',scope.excludedAreas.join(' · ')]);
    if (scope.important) lines.push(['Especialmente importante',scope.important]);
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
    return lines.length ? <ul className="customer-scope-summary">{lines.map(([label,value]) => <li key={label}><span>{label==='Zonas a incluir'?workflowText(language,'included'):label==='Zonas a excluir'?workflowText(language,'excluded'):label==='Especialmente importante'?workflowText(language,'important'):t(label)}</span><strong>{typeof value === 'number' ? value.toLocaleString(language) : value}</strong></li>)}</ul> : null;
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
    return <Modal title={t("Pedir de nuevo")} onClose={onClose}><div className="stack"><p><strong>{SERVICE_LABELS[booking.service]}</strong> · {booking.reference}</p><p>{t("Elige los datos de partida. Despu\u00E9s revisar\u00E1s el servicio, pedir\u00E1s una fecha nueva y consultar\u00E1s un presupuesto actualizado.")}</p><div className="customer-property-choices">{current && <label className={`customer-choice ${choice === 'current' ? 'selected' : ''}`}><input type="radio" name="repeat-source" checked={choice === 'current'} onChange={() => setChoice('current')}/><span><strong>{t("Usar mi vivienda actual")}</strong><small>{current.name} · {current.snapshotIncomplete?t('Características pendientes de completar.'):<>{current.areaM2}{" " + t("m\u00B2 \u00B7 revisi\u00F3n") + " "}{current.revision}</>}</small></span></label>}<label className={`customer-choice ${choice === 'snapshot' ? 'selected' : ''}`}><input type="radio" name="repeat-source" checked={choice === 'snapshot'} onChange={() => setChoice('snapshot')}/><span><strong>{t("Preparar una copia de los datos anteriores")}</strong><small>{booking.propertySnapshot.name} · {booking.propertySnapshot.snapshotIncomplete ? t('Características pendientes de completar.') : <>{booking.propertySnapshot.areaM2}{" " + t("m\u00B2. Revisar\u00E1s y guardar\u00E1s una vivienda nueva.")}</>}</small></span></label></div><p className="muted customer-small">{t("El encargo original permanece intacto. No reutilizaremos su n\u00FAmero, su fecha, su precio ni su pago.")}</p><div className="customer-dialog-actions"><button className="button secondary" onClick={onClose}>{t("Cancelar")}</button><button className="button" onClick={() => { if (choice === 'current' && current)
        onUseCurrent(current);
    else
        onUseSnapshot(); }}>{choice === 'snapshot' ? t("Preparar copia") : current?.snapshotIncomplete?workflowText(language,'completeProperty'):t("Revisar nuevo servicio")}<Icon name="arrow" size={17}/></button></div></div></Modal>;
}
function BookingDetail({ booking, messages, capabilities, gateway, keys, onClose, onRefresh, onRepeat }: {
    booking: Booking;
    messages: PageProps['data']['messages'];
    capabilities: PageProps['data']['capabilities'];
    gateway: PageProps['gateway'];
    keys: Map<string, string>;
    onClose(): void;
    onRefresh(): Promise<void>;
    onRepeat(booking: Booking): void;
}) {
    const { language } = useTranslation();
    const t: CustomerTranslator = (source, params) => customerText(language, source, params);
    const SERVICE_LABELS = customerServiceLabels(language);
    const [busy, setBusy] = useState<'accept' | 'pay' | 'message' | null>(null);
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
    const due = selectedPrice.totalCents === null ? null : Math.max(0, selectedPrice.totalCents - booking.paidCents);
    useEffect(() => { setAcceptance(false); }, [booking.id, booking.revision]);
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
            setError(errorMessage(issue, t));
        }
        finally {
            setBusy(null);
        }
    }
    async function checkout() {
        if (busy || booking.legacy || (booking.isTest&&!capabilities?.testMode) || !capabilities?.payments || !capabilities.paymentReady || !canPay(booking))
            return;
        setBusy('pay');
        setError('');
        setFeedback('');
        try {
            const result = await gateway.checkout(booking.id, booking.revision, actionKey(keys, { action: 'checkout', id: booking.id, revision: booking.revision }));
            if (result.isTest !== (capabilities?.testMode===true) || !result.url)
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
            await gateway.sendMessage(booking.id, text, actionKey(keys, payload));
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
    {booking.legacy && <p className="info-note">{t('Este encargo anterior conserva sus condiciones originales. Contacta con Kraken para cualquier gestión.')}</p>}<div className="customer-status-panels"><div><span>{t("Servicio")}</span><Badge kind="order" value={booking.status}/></div><div><span>{t("Pago")}</span><Badge kind="payment" value={booking.paymentStatus}/></div><div><span>{t("Devoluci\u00F3n")}</span><Badge kind="refund" value={booking.refundStatus}/></div></div>
    {booking.billingPeriod && <p className="info-note">{t('Periodo de facturación')}: {dateLabel(booking.billingPeriod.start, language)} – {dateLabel(booking.billingPeriod.end, language)} · {booking.billingPeriod.visits} {t('visitas')}</p>}
    <dl className="customer-review-list"><div><dt>{t("Fecha solicitada originalmente")}</dt><dd>{dateLabel(booking.requestedStart, language)}</dd></div><div><dt>{t(currentDate.label)}</dt><dd>{dateLabel(currentDate.start, language)}{pendingProposal && <small>{t("La propuesta actual requiere tu aceptaci\u00F3n; todav\u00EDa no es una nueva fecha confirmada.")}</small>}</dd></div>{pendingProposal && booking.confirmedStart && <div><dt>{t("Confirmaci\u00F3n anterior")}</dt><dd>{dateLabel(booking.confirmedStart, language)}<small>{t("Referencia anterior a la propuesta pendiente.")}</small></dd></div>}<div><dt>{t("Direcci\u00F3n del encargo")}</dt><dd>{address(booking.propertySnapshot) || t('Dirección pendiente de completar')}<small>{booking.propertySnapshot.snapshotIncomplete ? t('Características pendientes de completar.') : <>{booking.propertySnapshot.rooms} {t('habitaciones')} · {booking.propertySnapshot.areaM2} m² · {booking.propertySnapshot.bathrooms} {t('baños')}</>}</small></dd></div><div><dt>{t("Alcance guardado")}</dt><dd><ScopeSummary scope={booking.scopeSnapshot}/>{booking.scopeSnapshot.extras.length ? booking.scopeSnapshot.extras.map(extra => customerExtraLabel(language, extra)).join(' · ') : t("Sin extras seleccionados")}{booking.scopeSnapshot.notes && <small className="customer-preserve-text">{booking.scopeSnapshot.notes}</small>}</dd></div><div><dt>{t("Precio al solicitar")}</dt><dd><Money cents={booking.price.totalCents}/></dd></div>{booking.confirmedPrice && <div><dt>{pendingProposal ? t("Precio de la propuesta") : t("Precio confirmado")}</dt><dd><Money cents={booking.confirmedPrice.totalCents}/></dd></div>}<div><dt>{t("Importe pagado")}</dt><dd><Money cents={booking.paidCents}/></dd></div><div><dt>{t("Importe devuelto")}</dt><dd><Money cents={booking.refundedCents}/></dd></div></dl>
    <p className="muted customer-small">{t("Fechas en la zona horaria de Z\u00FArich. La direcci\u00F3n y el alcance corresponden a esta solicitud y se conservan aunque despu\u00E9s edites la vivienda.")}</p>
    {!booking.legacy && booking.requiresCustomerAcceptance && <section className="customer-proposal"><h3>{t("Revisa la propuesta de Kraken")}</h3><p>{booking.proposedStart ? t('Nueva fecha: {date}.', { date: dateLabel(booking.proposedStart, language) }) : t("La propuesta actualizada requiere tu aceptaci\u00F3n.")}{" " + t("Importe:") + " "}<strong><Money cents={selectedPrice.totalCents}/></strong>.</p><label className="customer-consent"><input type="checkbox" checked={acceptance} disabled={Boolean(busy) || !proposalReady} onChange={event => setAcceptance(event.target.checked)}/><span>{t("Acepto esta propuesta de fecha y alcance con el importe indicado.")}</span></label><button className="button" disabled={Boolean(busy) || !acceptance || !proposalReady} onClick={() => { void acceptProposal(); }}>{busy === 'accept' ? t("Aceptando\u2026") : t("Aceptar propuesta")}</button><p className="muted customer-small">{t("Aceptar no inicia un cobro.")}</p>{!proposalReady && <p className="info-note">{t("Kraken preparará una propuesta antes de que puedas pagar.")}</p>}</section>}
    <BookingDueStatus booking={booking}/>
    {!booking.legacy && (!booking.isTest||capabilities?.testMode===true) && capabilities?.payments && capabilities.paymentReady && canPay(booking) && <section className="customer-payment-action"><div><h3>{t("Pago disponible")}</h3><p>{t("Importe pendiente:") + " "}<strong><Money cents={due}/></strong></p></div><button className="button" disabled={Boolean(busy)} onClick={() => { void checkout(); }}><Icon name="card"/>{busy === 'pay' ? t("Preparando\u2026") : t("Continuar al pago")}</button></section>}
    {!booking.legacy && (!booking.isTest||capabilities?.testMode===true) && canPay(booking) && (!capabilities?.payments || !capabilities.paymentReady) && <p className="info-note">{t('El pago online no está disponible ahora. Contacta con Kraken para revisar este encargo.')}</p>}
    {booking.paymentStatus === 'processing' && <p className="customer-history-note"><Icon name="clock" size={19}/>{t("El pago est\u00E1 en verificaci\u00F3n. Su estado se actualizar\u00E1 cuando el servidor reciba la confirmaci\u00F3n.")}</p>}
    <ErrorText error={error}/>{feedback && <p className="customer-feedback" role="status">{feedback}</p>}
    <CustomerBookingWorkflows booking={booking} gateway={gateway} capabilities={capabilities} keys={keys} onRefresh={onRefresh}/>
    <section className="customer-conversation"><h3><Icon name="mail" size={21}/>{t("Mensajes de este encargo")}</h3><ol className="customer-message-list">{[...messages].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)).map(item => <li key={item.id} className={`customer-message ${item.author}`}><header><strong>{item.author === 'customer' ? t("T\u00FA") : item.author === 'admin' ? 'Kraken' : t("Estado del servicio")}</strong><time dateTime={item.createdAt}>{dateLabel(item.createdAt, language)}</time></header><p>{item.text}</p><small>{t(DELIVERY_LABELS[item.delivery] || 'Estado de entrega por verificar')}</small></li>)}</ol>{!messages.length && <p className="muted">{t("Puedes preguntar aqu\u00ED por el alcance o la fecha de este servicio.")}</p>}{!booking.legacy && capabilities?.messages ? <form onSubmit={event => { void send(event); }} className="stack">{!capabilities?.emailReplies && <p className="info-note">{t('El mensaje se guardará en el panel. El envío por correo no está disponible ahora.')}</p>}<FormField label={t("Tu mensaje")}><textarea required minLength={1} maxLength={2000} rows={3} value={message} disabled={Boolean(busy)} onChange={event => setMessage(event.target.value)}/></FormField><button className="button secondary customer-message-send" disabled={Boolean(busy) || !message.trim()}><Icon name="send" size={18}/>{busy === 'message' ? t("Guardando\u2026") : t("Enviar mensaje")}</button></form> : <p className="info-note">{t('Los mensajes de este encargo no están disponibles ahora. Contacta con Kraken.')}</p>}</section>
    <div className="customer-dialog-actions"><button className="button secondary" disabled={Boolean(busy)} onClick={onClose}>{t("Cerrar")}</button><button className="button" disabled={Boolean(busy)} onClick={() => onRepeat(booking)}><Icon name="repeat" size={18}/>{t("Pedir de nuevo")}</button></div>
  </div></Modal>;
}
function ProfileForm({ customer, gateway, onSaved }: {
    customer: Customer;
    gateway: PageProps['gateway'];
    onSaved(): Promise<void>;
}) {
    const { language } = useTranslation();
    const t: CustomerTranslator = (source, params) => customerText(language, source, params);
    const SERVICE_LABELS = customerServiceLabels(language);
    const [name, setName] = useState(customer.name);
    const [phone, setPhone] = useState(customer.phone);
    const [locale, setLocale] = useState<Locale>(customer.locale);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    useEffect(() => { setName(customer.name); setPhone(customer.phone); setLocale(customer.locale); }, [customer.id, customer.name, customer.phone, customer.locale]);
    async function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (busy)
            return;
        setBusy(true);
        setError('');
        try {
            await gateway.updateProfile({ name, phone, locale });
            await onSaved();
        }
        catch (issue) {
            setError(errorMessage(issue, t));
        }
        finally {
            setBusy(false);
        }
    }
    return <section className="card customer-profile"><form className="stack" onSubmit={event => { void save(event); }}><div className="section-heading"><span className="icon-tile mint"><Icon name="user"/></span><h2>{t("Datos de contacto")}</h2></div><fieldset disabled={busy} className="customer-fieldset"><div className="form-grid"><FormField label={t("Nombre")}><input required minLength={2} maxLength={120} autoComplete="name" value={name} onChange={event => setName(event.target.value)}/></FormField><FormField label={t("Tel\u00E9fono")}><input type="tel" required minLength={7} maxLength={40} autoComplete="tel" value={phone} onChange={event => setPhone(event.target.value)}/></FormField><FormField label={t("Email de acceso")} hint={t("El cambio de email requiere el proceso de verificaci\u00F3n de la cuenta.")}><input type="email" value={customer.email} readOnly autoComplete="email"/></FormField><FormField label={t("Idioma preferido")} hint={t("Preferencia para las comunicaciones del servicio.")}><select value={locale} onChange={event => setLocale(event.target.value as Locale)}>{LANGUAGES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></FormField></div></fieldset><ErrorText error={error}/><div className="customer-dialog-actions"><button className="button" disabled={busy}>{busy && <Icon name="loading" size={17}/>}{busy ? t("Guardando\u2026") : t("Guardar cambios")}</button></div></form></section>;
}
