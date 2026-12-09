import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, LoaderCircle, Lock, LockOpen, RefreshCw } from 'lucide-react';
import { END_OF_TENANCY_TIERS } from '../../src/booking/pricing';
import { auth } from '../../src/auth/firebase-client';
import {
  AvailabilityAdminError, createAvailabilityAdminClient,
  type AvailabilityAdminClient, type AvailabilityDay, type AvailabilityMonth,
  type AvailabilityMutation, type AvailabilityZone,
} from '../../src/availability/admin-contract';
import './availability-admin.css';

const moveout = {
  de: { label: 'Wohnungsabgabe bis', none: 'Nur intern', unit: 'Zimmer', invalid: 'Für die Umzugsreinigung sind 4–8 Stunden zulässig.' },
  es: { label: 'Limpieza de fin de alquiler hasta', none: 'Solo uso interno', unit: 'habitaciones', invalid: 'Para la limpieza de fin de alquiler se admiten 4–8 horas.' },
};
const copy = {
  de: {
    title: "Verfügbarkeit",
    intro: "Wählen Sie einen Tag, um ihn für neue Aufträge zu sperren oder wieder zu öffnen.",
    month: "Monat",
    zone: "Einsatzgebiet",
    refresh: "Aktualisieren",
    previous: "Vorheriger Monat",
    next: "Nächster Monat",
    loading: "Verfügbarkeit wird geladen…",
    error: "Verfügbarkeit nicht geladen. Veröffentlichen bleibt gesperrt.",
    noConfig: "Kein gültiges Arbeitsfenster konfiguriert. Es kann nichts veröffentlicht werden.",
    empty: "Für diesen Monat sind keine Tage vorhanden.",
    window: "Arbeitsfenster",
    blocked: "Tag gesperrt",
    ready: "Zeitfenster offen",
    open: "Offen",
    closed: "Geschlossen",
    unusable: "Wegen geänderter Verfügbarkeit nicht nutzbar",
    slots: "Veröffentlichte Zeitfenster",
    noSlots: "Keine freien Zeitfenster",
    close: "Schliessen",
    reopen: "Wieder öffnen",
    block: "Tag sperren",
    unblock: "Tag entsperren",
    allZones: "Die Tagessperre gilt für alle Einsatzgebiete. Bestehende Aufträge werden nicht geändert.",
    publish: "Zeitfenster veröffentlichen",
    start: "Beginn",
    end: "Ende",
    postal: "Postleitzahlen",
    postalHint: "Vierstellige PLZ, durch Komma oder Leerzeichen getrennt.",
    scope: "Leistungsumfang",
    scopeHint: "Welche Leistungen passen in dieses Zeitfenster?",
    invalid: "Prüfen Sie Beginn, Ende, vierstellige PLZ und Leistungsumfang. Das Zeitfenster muss im Arbeitsfenster liegen.",
    saved: "Änderung gespeichert.",
    pending: "Wird gespeichert…",
    tz: "Alle Zeiten: Europe/Zurich.",
    outside: "Dieses Zeitfenster liegt ausserhalb des Arbeitsfensters.",
    rest: "Diese Zeit liegt ausserhalb der verfügbaren Arbeitszeiten.",
    dayBlocked: "Dieser Tag ist gesperrt.",
    slotConflict: "Dieses Zeitfenster überschneidet sich mit einer bestehenden Freigabe.",
    bookingConflict: "Für den Tag besteht bereits ein bestätigter Auftrag.",
    generic: "Die Änderung wurde nicht bestätigt. Prüfen Sie den aktuellen Stand vor einem erneuten Versuch.",
    session: "Ihre Sitzung hat sich geändert. Melden Sie sich erneut an.",
    select: "Tag auswählen",
    booked: "Auftrag bestätigt",
    manual: "Veröffentlichte Zeitfenster bleiben beim Entsperren erhalten.",
  },
  es: {
    title: "Disponibilidad",
    intro: "Seleccione un día para bloquearlo o volver a abrirlo a nuevos encargos.",
    month: "Mes",
    zone: "Zona de servicio",
    refresh: "Actualizar",
    previous: "Mes anterior",
    next: "Mes siguiente",
    loading: "Cargando disponibilidad…",
    error: "No se cargó la disponibilidad. La publicación permanece deshabilitada.",
    noConfig: "No hay una ventana de trabajo válida configurada. No se puede publicar.",
    empty: "No hay días disponibles para consultar en este mes.",
    window: "Ventana de trabajo",
    blocked: "Día bloqueado",
    ready: "Franja abierta",
    open: "Abierta",
    closed: "Cerrada",
    unusable: "No utilizable por un cambio en la disponibilidad",
    slots: "Franjas publicadas",
    noSlots: "Sin franjas libres",
    close: "Cerrar",
    reopen: "Reabrir",
    block: "Bloquear día",
    unblock: "Desbloquear día",
    allZones: "El bloqueo del día afecta a todas las zonas. No modifica los encargos existentes.",
    publish: "Publicar franja",
    start: "Inicio",
    end: "Fin",
    postal: "Códigos postales",
    postalHint: "Códigos de cuatro cifras, separados por comas o espacios.",
    scope: "Alcance del servicio",
    scopeHint: "¿Qué servicios caben en esta franja?",
    invalid: "Revise inicio, fin, códigos postales de cuatro cifras y alcance. La franja debe estar dentro de la ventana de trabajo.",
    saved: "Cambio guardado.",
    pending: "Guardando…",
    tz: "Todas las horas: Europe/Zurich.",
    outside: "La franja queda fuera de la ventana de trabajo.",
    rest: "Esta franja queda fuera del horario disponible.",
    dayBlocked: "Este día está bloqueado.",
    slotConflict: "La franja se solapa con una disponibilidad existente.",
    bookingConflict: "Ya hay una cita confirmada para este día.",
    generic: "El cambio no se ha confirmado. Revise el estado actual antes de intentarlo de nuevo.",
    session: "La sesión ha cambiado. Vuelva a iniciar sesión.",
    select: "Seleccionar día",
    booked: "Cita confirmada",
    manual: "Al desbloquear se conservan las franjas publicadas.",
  },
};

type Copy = typeof copy.de;
const timeZone = 'Europe/Zurich';
const dateInZurich = () => new Intl.DateTimeFormat('sv-SE', {
  timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());
const zurichClock = new Intl.DateTimeFormat('de-CH', {
  timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const clock = (value: string) => zurichClock.format(new Date(value));

function shiftMonth(month: string, difference: number) {
  const [year, index] = month.split('-').map(Number);
  return new Date(Date.UTC(year, index - 1 + difference, 15)).toISOString().slice(0, 7);
}

function dayStatus(day: AvailabilityDay) {
  if (day.blocked) return 'blocked';
  if (day.booked) return 'booked';
  if (day.slots.some(slot => !slot.closed && slot.usable !== false)) return 'ready';
  return 'noSlots';
}

function failure(error: unknown, t: Copy, invalidDuration: string): string {
  const code = error instanceof AvailabilityAdminError ? error.code : '';
  return ({
    AVAILABILITY_OUTSIDE_WINDOW: t.outside,
    AVAILABILITY_REST_LIMIT: t.rest,
    AVAILABILITY_DAY_BLOCKED: t.dayBlocked,
    AVAILABILITY_SLOT_CONFLICT: t.slotConflict,
    AVAILABILITY_BOOKING_CONFLICT: t.bookingConflict,
    AVAILABILITY_MOVEOUT_WINDOW: invalidDuration,
    SESSION_CHANGED: t.session,
    SESSION_REQUIRED: t.session,
  } as Record<string, string>)[code] || t.generic;
}

export default function AvailabilityAdmin({ uid, language, client: suppliedClient }: {
  key?: string;
  uid: string;
  language: string;
  client?: AvailabilityAdminClient;
}) {
  const locale = language === 'es' ? 'es' : 'de-CH';
  const t = language === 'es' ? copy.es : copy.de;
  const tierCopy = language === 'es' ? moveout.es : moveout.de;
  const prefix = useId();
  const client = useMemo(() => suppliedClient || (typeof window === 'undefined' ? null
    : createAvailabilityAdminClient({ uid, identity: () => auth.currentUser, origin: window.location.origin })), [suppliedClient, uid]);
  const [month, setMonth] = useState(() => dateInZurich().slice(0, 7));
  const [selected, setSelected] = useState(dateInZurich);
  const [zone, setZone] = useState<AvailabilityZone>('ZH');
  const [calendar, setCalendar] = useState<AvailabilityMonth | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [postal, setPostal] = useState('');
  const [scope, setScope] = useState('');
  const [moveoutTier, setMoveoutTier] = useState('');
  const pending = useRef(false);
  const generation = useRef(0);

  useEffect(() => {
    const ticket = ++generation.current;
    const controller = new AbortController();
    setLoading(true);
    setLoadError(false);
    if (!client) {
      setLoading(false);
      setLoadError(true);
      return;
    }

    void client.calendar(month, zone, controller.signal).then(result => {
      if (controller.signal.aborted || ticket !== generation.current) return;
      setCalendar(result);
      setSelected(old => result.days.some(day => day.date === old) ? old : result.days[0]?.date || '');
    }).catch(() => {
      if (!controller.signal.aborted && ticket === generation.current) setLoadError(true);
    }).finally(() => {
      if (!controller.signal.aborted && ticket === generation.current) setLoading(false);
    });
    return () => controller.abort();
  }, [client, month, zone, reload]);

  useEffect(() => () => { generation.current++; }, []);

  const trusted = calendar?.month === month && calendar.zone === zone ? calendar : null;
  const day = trusted?.days.find(item => item.date === selected);
  const hasWindow = Boolean(day?.startsAt && day.endsAt && day.active !== false && trusted?.configured !== false);
  const canEdit = !!trusted && !loading && !loadError && !busy;
  const canPublish = canEdit && hasWindow && !!day?.endsAt && Date.parse(day.endsAt) > Date.now()
    && !day.booked && !day.blocked && !day.unavailableReason;
  const today = dateInZurich();
  const fullDate = new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeZone: 'UTC' });
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' });
  const labelDate = (date: string) => fullDate.format(new Date(date));
  const monthStart = new Date(month + '-01');
  const firstWeekday = (monthStart.getUTCDay() + 6) % 7;

  useEffect(() => {
    setStart(day?.startsAt ? clock(day.startsAt) : '');
    setEnd(day?.endsAt ? clock(day.endsAt) : '');
  }, [day?.date, day?.startsAt, day?.endsAt]);

  function changeMonth(value: string) {
    if (!/^20\d{2}-(?:0[1-9]|1[0-2])$/.test(value) || pending.current) return;
    setMonth(value);
    setError('');
    setNotice('');
  }

  async function save(mutation: AvailabilityMutation) {
    if (pending.current || !client || !canEdit) return;
    const ticket = generation.current;
    pending.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await client.mutate(mutation);
      if (ticket !== generation.current) return;
      setNotice(t.saved);
      setLoading(true);
      setReload(value => value + 1);
    } catch (cause) {
      if (ticket === generation.current) setError(failure(cause, t, tierCopy.invalid));
    } finally {
      pending.current = false;
      if (ticket === generation.current) setBusy(false);
    }
  }

  function publish(event: FormEvent) {
    event.preventDefault();
    if (!day || !canPublish) return;
    const codes = [...new Set<string>(postal.trim().split(/[\s,;]+/).filter(Boolean))];
    if (!/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end) || start >= end
      || start < clock(day.startsAt!) || end > clock(day.endsAt!) || !codes.length || codes.length > 40
      || codes.some(code => !/^[1-9]\d{3}$/.test(code)) || !scope.trim()) {
      setError(t.invalid);
      return;
    }
    void save({
      action: 'publish', date: day.date, zone, start, end, postalCodes: codes, scope: scope.trim(),
      ...(moveoutTier ? { moveoutTierRooms: Number(moveoutTier) } : {}),
    });
  }

  return <section className="availability-admin" aria-labelledby={prefix + '-title'}>
    <header className="availability-heading">
      <div><h2 id={prefix + '-title'}><CalendarDays size={22} aria-hidden="true" />{t.title}</h2><p>{t.intro}</p></div>
      <small>{t.tz}</small>
    </header>
    <div className="availability-toolbar">
      <label htmlFor={prefix + '-month'}>{t.month}
        <input id={prefix + '-month'} type="month" min="2000-01" max="2099-12" value={month} disabled={busy} onChange={event => changeMonth(event.target.value)} />
      </label>
      <div className="availability-month-buttons">
        <button type="button" disabled={busy || month === '2000-01'} aria-label={t.previous} onClick={() => changeMonth(shiftMonth(month, -1))}><ChevronLeft size={19} aria-hidden="true" /></button>
        <button type="button" disabled={busy || month === '2099-12'} aria-label={t.next} onClick={() => changeMonth(shiftMonth(month, 1))}><ChevronRight size={19} aria-hidden="true" /></button>
      </div>
      <label htmlFor={prefix + '-zone'}>{t.zone}
        <select id={prefix + '-zone'} value={zone} disabled={busy} onChange={event => {
          setZone(event.target.value as AvailabilityZone);
          setError('');
          setNotice('');
        }}>
          <option value="ZH">Zürich · ZH</option><option value="WI">Winterthur · WI</option><option value="SH">Schaffhausen · SH</option>
        </select>
      </label>
      <button className="availability-secondary" type="button" disabled={busy || loading} onClick={() => setReload(value => value + 1)}><RefreshCw size={17} aria-hidden="true" />{t.refresh}</button>
    </div>
    {loading && <p className="availability-status" role="status"><LoaderCircle size={18} className="availability-spin" aria-hidden="true" />{t.loading}</p>}
    {loadError && <p className="availability-error" role="alert">{t.error}</p>}
    {error && <p className="availability-error" role="alert">{error}</p>}
    {notice && <p className="availability-notice" role="status">{notice}</p>}
    {trusted && <div className="availability-workspace" aria-busy={loading || busy}>
      <div className="availability-calendar">
        <div className="availability-grid" role="group" aria-label={t.select}>
          {Array.from({ length: 7 }, (_, index) => <span className="availability-weekday" key={index} aria-hidden="true">
            {weekday.format(new Date(Date.UTC(2024, 0, index + 1)))}
          </span>)}
          {Array.from({ length: firstWeekday }, (_, index) => <span key={'empty-' + index} aria-hidden="true" />)}
          {trusted.days.map(item => {
            const status = dayStatus(item);
            return <button type="button" key={item.date} disabled={busy}
              className={'availability-day' + (item.date === selected ? ' selected' : '')}
              aria-label={labelDate(item.date) + ', ' + t[status]}
              aria-pressed={item.date === selected}
              aria-current={item.date === today ? 'date' : undefined}
              onClick={() => { setSelected(item.date); setError(''); setNotice(''); }}>
              <time dateTime={item.date}>{Number(item.date.slice(-2))}</time>
              <span className={'availability-dot ' + status} aria-hidden="true" />
            </button>;
          })}
        </div>
        <ul className="availability-legend">
          {(['blocked', 'booked', 'ready', 'noSlots'] as const).map(status => <li key={status}>
            <span className={'availability-dot ' + status} aria-hidden="true" />{t[status]}
          </li>)}
        </ul>
        {!trusted.days.length && <p>{t.empty}</p>}
      </div>
      <div className="availability-editor">{day ? <>
        <h3><time dateTime={day.date}>{labelDate(day.date)}</time></h3>
        <p className="availability-selection-status"><span className={'availability-dot ' + dayStatus(day)} aria-hidden="true" />{t[dayStatus(day)]}</p>
        <button className={day.blocked ? 'availability-primary' : 'availability-secondary'} type="button"
          aria-disabled={!canEdit}
          onClick={() => void save({ action: 'set_day_blocked', date: day.date, blocked: !day.blocked })}>
          {day.blocked ? <LockOpen size={16} aria-hidden="true" /> : <Lock size={16} aria-hidden="true" />}
          {day.blocked ? t.unblock : t.block}
        </button>
        <p className="availability-hint">{t.allZones} {t.manual}</p>
        {day.blocked || <details className="availability-publish">
          <summary>{t.publish}</summary>
          {hasWindow && <p className="availability-hint">{t.window} <strong>{clock(day.startsAt!)}–{clock(day.endsAt!)}</strong></p>}
          {day.booked && <p className="availability-warning">{t.bookingConflict}</p>}
          {!hasWindow && <p className="availability-warning">{t.noConfig}</p>}
          <form onSubmit={publish}>
            <fieldset disabled={!canPublish} aria-label={t.publish}>
              <div className="availability-time-fields">
                <label htmlFor={prefix + '-start'}>{t.start}<input id={prefix + '-start'} type="time" value={start} required onChange={event => setStart(event.target.value)} /></label>
                <label htmlFor={prefix + '-end'}>{t.end}<input id={prefix + '-end'} type="time" value={end} required onChange={event => setEnd(event.target.value)} /></label>
              </div>
              <label htmlFor={prefix + '-postal'}>{t.postal}
                <input id={prefix + '-postal'} value={postal} maxLength={1000} required onChange={event => setPostal(event.target.value)} aria-describedby={prefix + '-postal-hint'} />
              </label>
              <small id={prefix + '-postal-hint'}>{t.postalHint}</small>
              <label htmlFor={prefix + '-scope'}>{t.scope}
                <textarea id={prefix + '-scope'} rows={3} value={scope} maxLength={240} required onChange={event => setScope(event.target.value)} aria-describedby={prefix + '-scope-hint'} />
              </label>
              <small id={prefix + '-scope-hint'}>{t.scopeHint}</small>
              <label htmlFor={prefix + '-tier'}>{tierCopy.label}
                <select id={prefix + '-tier'} value={moveoutTier} onChange={event => setMoveoutTier(event.target.value)}>
                  <option value="">{tierCopy.none}</option>
                  {END_OF_TENANCY_TIERS.map(tier => <option key={tier.rooms} value={tier.rooms}>
                    {new Intl.NumberFormat(locale).format(tier.rooms)} {tierCopy.unit} · {tier.maxAreaM2} m²
                  </option>)}
                </select>
              </label>
              <button className="availability-primary" type="submit">{busy ? t.pending : t.publish}</button>
            </fieldset>
          </form>
        </details>}
      </> : <p>{t.select}</p>}</div>
      {day && <section className="availability-slots" aria-label={t.slots}>
        <h3>{t.slots}</h3>
        {day.slots.length ? <ul>{day.slots.map(slot => <li key={slot.id}>
          <div>
            <strong>{clock(slot.startsAt)}–{clock(slot.endsAt)} · {slot.zone}</strong>
            <span>{slot.scope}</span>
            {slot.moveoutTierRooms !== undefined && <small>{tierCopy.label} {new Intl.NumberFormat(locale).format(slot.moveoutTierRooms)} {tierCopy.unit}</small>}
            <small>{t.postal} · {slot.postalCodes.join(', ')}</small>
            <span className={'availability-slot-status' + (slot.closed || slot.usable === false || day.blocked ? ' unavailable' : '')}>
              {slot.closed ? t.closed : day.blocked ? t.blocked : slot.usable === false ? t.unusable : t.open}
            </span>
          </div>
          <button type="button" className="availability-secondary"
            disabled={!canEdit || slot.closed && (day.blocked || day.booked || !hasWindow || Date.parse(slot.startsAt) <= Date.now())}
            onClick={() => void save({ action: 'set_slot_closed', date: day.date, id: slot.id, closed: !slot.closed })}>
            {slot.closed ? t.reopen : t.close}
          </button>
        </li>)}</ul> : <p>{t.noSlots}</p>}
      </section>}
    </div>}
  </section>;
}
