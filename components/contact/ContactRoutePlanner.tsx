import React from 'react';
import { loadContactConfig, searchContactAddresses, calculateContactRoute } from './contact-api';
import { createLiveRouteSession, type LiveRouteState } from './contact-route-logic.js';
import type { KrakenRoute } from './contact-controller.js';
import { coverageRouteOverlay, contactRouteMapHref } from './coverage-route-overlay';
import { getContactRouteCopy, contactRouteNumberLocale } from '../../src/contact/route-copy';
import { publicHref } from '../../src/routing/site-paths';
import './contact-route-planner.css';

export type ContactRoutePlannerProps = {
  language: string;
  onRouteChange?: (route: KrakenRoute | null) => void;
};
type RouteSession = ReturnType<typeof createLiveRouteSession>;
const emptyState = (): LiveRouteState => ({ query: '', direction: 'outbound', selected: null,
  candidates: [], route: null, status: 'idle', phase: null, errorCode: null });

/** Mounted only after the visitor opens the planner. No search runs on mount or typing. */
export default function ContactRoutePlanner({ language, onRouteChange }: ContactRoutePlannerProps) {
  const copy = getContactRouteCopy(language);
  const id = React.useId();
  const languageRef = React.useRef(language);
  const callbackRef = React.useRef(onRouteChange);
  languageRef.current = language;
  callbackRef.current = onRouteChange;
  const sessionRef = React.useRef<RouteSession | null>(null);
  const stateRef = React.useRef<LiveRouteState>(emptyState());
  const [state, setState] = React.useState<LiveRouteState>(emptyState);
  const [configuration, setConfiguration] = React.useState<'loading' | 'ready' | 'error'>('loading');
  const [available, setAvailable] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);

  React.useEffect(() => {
    let alive = true;
    let session: RouteSession | null = null;
    const controller = new AbortController();
    const initial = { query: stateRef.current.query, direction: stateRef.current.direction };
    stateRef.current = { ...emptyState(), ...initial };
    setState(stateRef.current);
    setConfiguration('loading');
    setAvailable(false);
    callbackRef.current?.(null);
    void loadContactConfig(controller.signal).then(config => {
      if (!alive || controller.signal.aborted) return;
      session = createLiveRouteSession({
        routingAvailable: config.routing.available,
        initial,
        search: (query, signal) => searchContactAddresses(query, languageRef.current, signal),
        route: (candidate, direction, signal) => calculateContactRoute(candidate, direction === 'inbound' ? 'inbound' : 'outbound', signal),
        onChange(next) {
          if (!alive) return;
          stateRef.current = next;
          setState(next);
          callbackRef.current?.(next.status === 'ready' ? next.route : null);
        },
      });
      sessionRef.current = session;
      setAvailable(config.geocoding && config.routing.available);
      setConfiguration('ready');
      session.restore();
    }).catch(() => {
      if (!alive || controller.signal.aborted) return;
      setConfiguration('error');
    });
    return () => {
      alive = false;
      controller.abort();
      session?.destroy();
      if (sessionRef.current === session) sessionRef.current = null;
      callbackRef.current?.(null);
    };
  }, [attempt]);

  const busy = state.status === 'searching' || state.status === 'routing';
  const ready = state.status === 'ready' && state.route && state.selected;
  const overlay = ready ? coverageRouteOverlay(state.route) : null;
  const googleHref = ready ? contactRouteMapHref(state.selected!, state.direction) : null;
  const numberLocale = contactRouteNumberLocale(language);
  const distance = ready ? new Intl.NumberFormat(numberLocale, { maximumFractionDigits: 1 }).format(state.route!.distance_m / 1000) : '';
  const minutes = ready ? new Intl.NumberFormat(numberLocale, { maximumFractionDigits: 0 }).format(Math.ceil(state.route!.duration_s / 60)) : '';
  const errors: Record<string, string> = { invalid_request: copy.invalidRequest, no_route: copy.noRoute,
    not_configured: copy.notConfigured, rate_limited: copy.rateLimited, unavailable: copy.unavailable };
  const status = configuration === 'loading' ? copy.loading : configuration === 'error' ? copy.unavailable
    : !available ? copy.notConfigured : state.status === 'searching' ? copy.searching
    : state.status === 'routing' ? copy.loadingRoute : state.status === 'empty' ? copy.noResults
    : state.status === 'candidates' ? copy.resultsIntro : state.status === 'error' ? errors[state.errorCode || 'unavailable'] || copy.unavailable : '';

  return <section className="kr-contact-route" aria-labelledby={id + '-title'} data-contact-route-planner="">
    <h3 id={id + '-title'}>{copy.title}</h3>
    <p className="kr-contact-route-intro">{copy.intro}</p>
    <form onSubmit={event => {
      event.preventDefault();
      if (available && configuration === 'ready') void sessionRef.current?.find();
    }}>
      <label className="kr-contact-route-query-label" htmlFor={id + '-query'}>{copy.addressLabel}</label>
      <p id={id + '-data-use'} className="kr-contact-route-data-use">{copy.dataUse} <a href={publicHref('/gdpr', language)}>{copy.privacyLabel}</a>.</p>
      <div className="kr-contact-route-search-row">
        <input id={id + '-query'} data-route-query="" name="route-destination" type="search" autoComplete="off"
          required minLength={2} maxLength={160} value={state.query} placeholder={copy.placeholder}
          aria-describedby={id + '-data-use ' + id + '-status'}
          aria-invalid={state.status === 'error' && state.phase === 'search' && state.errorCode === 'invalid_request' || undefined}
          disabled={!available || configuration !== 'ready'}
          onChange={event => sessionRef.current?.edit(event.target.value)} />
        <button className="kr-contact-route-search" data-route-search="" type="submit"
          disabled={!available || configuration !== 'ready' || state.status === 'searching'}>{copy.search}</button>
      </div>
      <fieldset className="kr-contact-route-directions" disabled={!available || configuration !== 'ready'}>
        <legend>{copy.directionLabel}</legend>
        <div className="kr-contact-route-direction-options">
          {(['outbound', 'inbound'] as const).map(direction => <label key={direction}>
            <input type="radio" name={id + '-direction'} data-route-direction={direction} value={direction}
              checked={state.direction === direction} onChange={() => sessionRef.current?.setDirection(direction)} />
            <span>{copy[direction]}</span>
          </label>)}
        </div>
      </fieldset>
    </form>

    <div id={id + '-status'} className="kr-contact-route-status" role="status" aria-live="polite" aria-atomic="true" aria-busy={busy}>{status}</div>
    {(configuration === 'error' || configuration === 'ready' && !available) && <button className="kr-contact-route-retry" type="button" onClick={() => setAttempt(value => value + 1)}>{copy.retry}</button>}
    {state.status === 'candidates' && <ul className="kr-contact-route-candidates" aria-label={copy.resultsLabel}>
      {state.candidates.map(candidate => <li key={candidate.id}>
        <button data-route-candidate={candidate.id} type="button" onClick={() => void sessionRef.current?.select(candidate)}>{candidate.label}</button>
      </li>)}
    </ul>}
    {state.selected && <div className="kr-contact-route-selection">
      <p><strong>{copy.destination}:</strong> {state.selected.label}</p>
      {state.selected.kind === 'postcode' && <p className="kr-contact-route-note">{copy.postcodeApproximate}</p>}
      {state.selected.kind === 'place' && <p className="kr-contact-route-note">{copy.placeApproximate}</p>}
    </div>}
    {ready && <div className="kr-contact-route-result" aria-live="polite" aria-atomic="true">
      <dl className="kr-contact-route-metrics">
        <div><dt>{copy.distance}</dt><dd data-route-distance="">{distance} <span>km</span></dd></div>
        <div><dt>{copy.duration}</dt><dd data-route-duration="">{minutes} <span>min</span></dd></div>
      </dl>
      <p className="kr-contact-route-note">{copy.estimated}</p>
      {overlay && !overlay.desktopCovered && <p className="kr-contact-route-note kr-contact-route-map-warning">{copy.outsideDesktop}</p>}
      {overlay?.desktopCovered && !overlay.mobileCovered && <p className="kr-contact-route-note kr-contact-route-mobile-warning">{copy.outsideMobile}</p>}
      {googleHref && <>
        <a className="kr-contact-route-map-link" data-route-google-map="" href={googleHref} target="_blank" rel="noopener noreferrer external">{copy.openMap}</a>
        <p className="kr-contact-route-note">{copy.externalMapHint}</p>
      </>}
      <p className="kr-contact-route-attribution"><span>{copy.attribution}: </span>
        <a href="https://openrouteservice.org/" target="_blank" rel="noopener noreferrer">openrouteservice</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a>
      </p>
    </div>}
  </section>;
}
