import {
  useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState,
  type CSSProperties, type RefObject, type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import type { Locale } from '../../../src/dashboard/types';
import { onboardingCopy } from './onboarding.copy';
import { placeTourPanel, type TourRect as Rect, type TourSize as Size } from './onboarding-placement';

export const ONBOARDING_VERSION = 1;
export type OnboardingStatus = 'completed' | 'dismissed';
export type OnboardingReadiness = 'loading' | 'ready' | 'error';

export interface OnboardingPersistence {
  read(uid: string, version: number): Promise<OnboardingStatus | null>;
  write(uid: string, version: number, status: OnboardingStatus): Promise<void>;
}

export interface TourStep {
  id: string;
  selector: string;
  /** A visible bottom navigation button on small screens. */
  mobileSelector?: string;
  title: string;
  description: string;
  /** Resolve once the existing dashboard section is ready to be measured. No data writes. */
  prepare?: (context: { signal: AbortSignal }) => void | Promise<void>;
}

export interface KrakenOnboardingProps {
  locale: Locale;
  user: { uid: string; name?: string } | null;
  readiness: OnboardingReadiness;
  /** Explicitly provided by the registration/profile flow; never inferred from local storage. */
  eligible: boolean;
  persistence: OnboardingPersistence;
  /** Omit unavailable features from this array. An empty array disables the guide. */
  steps?: readonly TourStep[];
  welcomeImage?: string;
  returnFocusRef?: RefObject<HTMLElement | null>;
  onPersistenceError?: (error: unknown) => void;
  className?: string;
  showReplayButton?: boolean;
  onReplayReturn?: () => void | Promise<void>;
}

export interface OnboardingReadResult {
  uid: string;
  state: 'loading' | 'ready' | 'error';
  status: OnboardingStatus | null;
}

export interface WelcomeDecision {
  userId: string | null;
  readiness: OnboardingReadiness;
  eligible: boolean;
  persisted: OnboardingReadResult | null;
  seenInSession: boolean;
  hasSteps?: boolean;
  anotherDialogOpen?: boolean;
}

/** Do not treat a failed or stale profile read as an invitation to show a welcome. */
export function shouldAutoWelcome({
  userId, readiness, eligible, persisted, seenInSession, hasSteps = true, anotherDialogOpen = false,
}: WelcomeDecision): boolean {
  return Boolean(
    userId && readiness === 'ready' && eligible && hasSteps && !seenInSession && !anotherDialogOpen
    && persisted?.uid === userId && persisted.state === 'ready' && persisted.status === null,
  );
}

export function getDefaultTourSteps(locale: Locale): readonly TourStep[] {
  return onboardingCopy[locale].steps.map(step => ({
    ...step,
    selector: `[data-kraken-tour="${step.id}"]`,
  }));
}

// In-memory suppression survives component remounts and React Strict Mode.
// It contains no credentials and does not write browser storage. A page reload
// still relies on the host's per-account persistence for completed/dismissed tours.
const seenThisPage = new Set<string>();
const sessionKey = (uid: string) => `${ONBOARDING_VERSION}:${uid}`;
function rememberSeen(uid: string) {
  const key = sessionKey(uid);
  seenThisPage.delete(key);
  seenThisPage.add(key);
  if (seenThisPage.size > 100) {
    const oldest = seenThisPage.values().next().value;
    if (oldest) seenThisPage.delete(oldest);
  }
}

type View = 'closed' | 'welcome' | 'tour';
const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

function anotherDialogIsOpen(ownDialog: HTMLDialogElement | null): boolean {
  return Array.from(document.querySelectorAll('dialog[open]')).some(dialog => dialog !== ownDialog);
}

function findVisibleTarget(selector: string): HTMLElement | null {
  try {
    return Array.from(document.querySelectorAll<HTMLElement>(selector)).find(target => {
      if (!target.getClientRects().length) return false;
      const style = window.getComputedStyle(target);
      const box = target.getBoundingClientRect();
      return style.visibility !== 'hidden' && style.display !== 'none' && box.width > 0 && box.height > 0;
    }) ?? null;
  } catch {
    return null;
  }
}

function measureTarget(selector: string): { target: HTMLElement; rect: Rect } | null {
  try {
    const target = findVisibleTarget(selector);
    if (!target) return null;
    const box = target.getBoundingClientRect();
    const left = Math.max(5, box.left - 5);
    const top = Math.max(5, box.top - 5);
    const right = Math.min(window.innerWidth - 5, box.right + 5);
    const bottom = Math.min(window.innerHeight - 5, box.bottom + 5);
    if (right <= left || bottom <= top) return null;
    return { target, rect: { left, top, width: right - left, height: bottom - top } };
  } catch {
    // A removed or invalid target does not block the conceptual explanation.
    return null;
  }
}

/**
 * Mount outside changing dashboard sub-routes. Import onboarding.css once.
 * All authentication, feature availability, translations and persistence remain
 * under the host application's control. The tour never books or pays for a job.
 */
export function KrakenOnboarding({
  locale, user, readiness, eligible, persistence, steps, welcomeImage,
  returnFocusRef, onPersistenceError, className = '', showReplayButton = true, onReplayReturn,
}: KrakenOnboardingProps) {
  const copy = onboardingCopy[locale];
  const defaultSteps = useMemo(() => getDefaultTourSteps(locale), [locale]);
  const tourSteps = steps ?? defaultSteps;
  const uid = user?.uid ?? null;
  const uniqueId = useId();
  const titleId = `${uniqueId}-onboarding-title`;
  const bodyId = `${uniqueId}-onboarding-body`;
  const [readResult, setReadResult] = useState<OnboardingReadResult | null>(null);
  const [view, setViewState] = useState<View>('closed');
  const [stepIndex, setStepIndex] = useState(0);
  const [unavailableIds, setUnavailableIds] = useState<readonly string[]>([]);
  const [preparing, setPreparing] = useState(false);
  const [targetRect, setTargetRect] = useState<Rect | null>(null);
  const [bottomBoundary, setBottomBoundary] = useState<number | undefined>(undefined);
  const [viewport, setViewport] = useState<Size>({ width: 1024, height: 768 });
  const [panelSize, setPanelSize] = useState<Size>({ width: 320, height: 256 });
  const dialogRef = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const replayRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const manualReplay = useRef(false), pendingReplayReturn = useRef<string | null>(null);
  const viewRef = useRef<View>('closed');
  const ownerRef = useRef<string | null>(null);
  const readGeneration = useRef(0);
  const stepGeneration = useRef(0);
  const stepAbortRef = useRef<AbortController | null>(null);
  const directionRef = useRef(1);
  const pendingPreference = useRef<{uid:string;generation:number}|null>(null);
  const readResultRef = useRef(readResult);
  readResultRef.current = readResult;
  const availableSteps = useMemo(() => tourSteps.filter(step => !unavailableIds.includes(step.id)), [tourSteps, unavailableIds]);
  const current = useRef({ uid, readiness, persistence, onPersistenceError, returnFocusRef, onReplayReturn });
  current.current = { uid, readiness, persistence, onPersistenceError, returnFocusRef, onReplayReturn };

  const setView = useCallback((next: View) => {
    viewRef.current = next;
    setViewState(next);
  }, []);

  const reportPersistenceError = useCallback((error: unknown) => {
    try { current.current.onPersistenceError?.(error); } catch { /* host logging must not block use */ }
  }, []);

  useEffect(() => {
    const generation = ++readGeneration.current;
    ++stepGeneration.current;
    stepAbortRef.current?.abort();
    ownerRef.current = null;
    manualReplay.current = false;pendingReplayReturn.current = null;pendingPreference.current = null;
    setView('closed');
    setTargetRect(null);
    setPreparing(false);
    setUnavailableIds([]);
    if (!uid || readiness !== 'ready') {
      setReadResult(null);
      return;
    }
    setReadResult({ uid, state: 'loading', status: null });
    void (async () => {
      try {
        const status = await current.current.persistence.read(uid, ONBOARDING_VERSION);
        if (status !== null && status !== 'completed' && status !== 'dismissed') {
          throw new Error('Unexpected onboarding state returned by persistence');
        }
        if (generation !== readGeneration.current || current.current.uid !== uid || current.current.readiness !== 'ready') return;
        setReadResult({ uid, state: 'ready', status });
      } catch (error) {
        if (generation !== readGeneration.current || current.current.uid !== uid) return;
        setReadResult({ uid, state: 'error', status: null });
        reportPersistenceError(error);
      }
    })();
    return () => { ++readGeneration.current; ++stepGeneration.current; };
    // Changing callback object identity must not close an in-progress tour or refetch.
    // Change uid/readiness to indicate a new account load; host callbacks live in a ref.
  }, [uid, readiness, reportPersistenceError, setView]);

  useEffect(() => {
    if (viewRef.current !== 'closed' || !shouldAutoWelcome({
      userId: uid, readiness, eligible, persisted: readResult,
      seenInSession: uid ? seenThisPage.has(sessionKey(uid)) : false,
      hasSteps: tourSteps.length > 0,
      anotherDialogOpen: anotherDialogIsOpen(dialogRef.current),
    })) return;
    if (!uid) return;
    ownerRef.current = uid;
    setView('welcome');
  }, [uid, readiness, eligible, readResult, tourSteps.length, setView]);

  const finish = useCallback((status: OnboardingStatus) => {
    const activeUid = current.current.uid;
    if (!activeUid || ownerRef.current !== activeUid || viewRef.current === 'closed') return;
    ++stepGeneration.current;
    stepAbortRef.current?.abort();
    ++readGeneration.current;
    rememberSeen(activeUid);
    pendingReplayReturn.current = manualReplay.current ? activeUid : null;
    manualReplay.current = false;
    setView('closed');
    setPreparing(false);
    setTargetRect(null);
    const saved = readResultRef.current;
    const existingStatus = saved?.uid === activeUid && saved.state === 'ready' ? saved.status : null;
    // Replaying a completed or dismissed guide does not change the account's preference.
    if (existingStatus) return;
    if (saved?.uid !== activeUid || saved.state !== 'ready') { reportPersistenceError(new Error('ONBOARDING_PREFERENCE_UNCONFIRMED')); return; }
    if (pendingPreference.current?.uid === activeUid) return;
    const ticket={uid:activeUid,generation:readGeneration.current};pendingPreference.current=ticket;
    void (async () => {
      try {
        await current.current.persistence.write(activeUid, ONBOARDING_VERSION, status);
        if(current.current.uid===activeUid&&pendingPreference.current===ticket&&readGeneration.current===ticket.generation){
          const savedResult:OnboardingReadResult={uid:activeUid,state:'ready',status};readResultRef.current=savedResult;setReadResult(savedResult);
        }
      } catch (error) { if (current.current.uid === activeUid&&pendingPreference.current===ticket) { setReadResult({uid:activeUid,state:'error',status:null});reportPersistenceError(error); } }
      finally{if(pendingPreference.current===ticket)pendingPreference.current=null;}
    })();
  }, [reportPersistenceError, setView]);

  const startTour = useCallback((manual = false) => {
    const activeUid = current.current.uid;
    if (!activeUid || current.current.readiness !== 'ready' || tourSteps.length === 0 || pendingPreference.current?.uid === activeUid) return;
    rememberSeen(activeUid);
    manualReplay.current = manual;
    ownerRef.current = activeUid;
    ++stepGeneration.current;
    stepAbortRef.current?.abort();
    directionRef.current = 1;
    setUnavailableIds([]);
    setStepIndex(0);
    setTargetRect(null);
    setPreparing(true);
    setView('tour');
  }, [tourSteps.length, setView]);
  useEffect(()=>{const replay=(event:Event)=>{if((event as CustomEvent)?.detail?.uid===uid)startTour(true);};window.addEventListener('kraken-account-replay-tour',replay);return()=>window.removeEventListener('kraken-account-replay-tour',replay);},[uid,startTour]);

  const isOpen = view !== 'closed' && ownerRef.current === uid && readiness === 'ready';
  const activeStep = availableSteps[Math.min(stepIndex, availableSteps.length - 1)];
  const selectedIndex = activeStep ? availableSteps.indexOf(activeStep) : 0;

  const goToStep = useCallback((index: number) => {
    if (preparing || index < 0 || index >= availableSteps.length || index === selectedIndex) return;
    directionRef.current = index < selectedIndex ? -1 : 1;
    stepAbortRef.current?.abort();
    ++stepGeneration.current;
    setPreparing(true);
    setTargetRect(null);
    setStepIndex(index);
  }, [preparing, availableSteps.length, selectedIndex]);

  const nextStep = useCallback(() => {
    if (preparing) return;
    if (selectedIndex >= availableSteps.length - 1) finish('completed');
    else goToStep(selectedIndex + 1);
  }, [preparing, selectedIndex, availableSteps.length, finish, goToStep]);

  // Native modal semantics provide inert background and keyboard containment.
  useBrowserLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen) {
      if (!dialog.open) {
        // A slow preference read must never interrupt an already-open form.
        if (anotherDialogIsOpen(dialog)) {
          ownerRef.current = null;
          setView('closed');
          return;
        }
        previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        if (typeof dialog.showModal === 'function') {
          dialog.showModal();
          if (current.current.uid) rememberSeen(current.current.uid);
        }
        else {
          // Older unsupported browsers keep the dashboard usable.
          setView('closed');
          return;
        }
      }
    } else if (dialog.open) {
      dialog.close();
      const previous = previousFocusRef.current, restoreReplay = pendingReplayReturn.current === current.current.uid && current.current.onReplayReturn;
      pendingReplayReturn.current = null;
      previousFocusRef.current = null;
      if (restoreReplay) {
        const owner = current.current.uid;
        void Promise.resolve().then(() => { if (current.current.uid === owner) return restoreReplay(); }).catch(() => { if (current.current.uid === owner) current.current.returnFocusRef?.current?.focus({preventScroll:true}); });
      } else {
        const destination = previous?.isConnected && previous !== document.body && previous.getClientRects().length ? previous : current.current.returnFocusRef?.current;
        if (destination?.isConnected) destination.focus({ preventScroll: true });
        else replayRef.current?.focus({ preventScroll: true });
      }
    }
  }, [isOpen, setView]);

  useEffect(() => {
    const dialog = dialogRef.current;
    return () => { if (dialog?.open) dialog.close(); };
  }, []);

  useBrowserLayoutEffect(() => {
    if (!isOpen || view === 'tour' && preparing) return;
    const frame = requestAnimationFrame(() => headingRef.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [isOpen, view, activeStep?.id, preparing]);

  useBrowserLayoutEffect(() => {
    if (!isOpen) return;
    const panel = panelRef.current;
    const measure = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
      if (!panel) return;
      const size = { width: panel.offsetWidth, height: Math.max(panel.offsetHeight, panel.scrollHeight) };
      setPanelSize(previous => previous.width === size.width && previous.height === size.height ? previous : size);
    };
    measure();
    const observer = typeof ResizeObserver !== 'undefined' && panel ? new ResizeObserver(measure) : null;
    if (panel) observer?.observe(panel);
    window.addEventListener('resize', measure);
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure); };
  }, [isOpen, view]);

  useEffect(() => {
    if (!isOpen || view !== 'tour' || !activeStep || !uid) return;
    const generation = ++stepGeneration.current;
    const controller = new AbortController();
    stepAbortRef.current = controller;
    let frame = 0;
    let resizeObserver: ResizeObserver | null = null;
    let attached = false;
    const stillCurrent = () => generation === stepGeneration.current
      && !controller.signal.aborted && current.current.uid === uid && ownerRef.current === uid && viewRef.current === 'tour';
    const targetSelector = () => activeStep.mobileSelector && findVisibleTarget(activeStep.mobileSelector) ? activeStep.mobileSelector : activeStep.selector;
    const skipUnavailable = () => {
      if (!stillCurrent()) return;
      const remaining = availableSteps.filter(step => step.id !== activeStep.id);
      if (!remaining.length || directionRef.current > 0 && selectedIndex >= remaining.length) {
        finish('completed');
        return;
      }
      setUnavailableIds(previous => previous.includes(activeStep.id) ? previous : [...previous, activeStep.id]);
      setStepIndex(directionRef.current < 0 ? Math.max(0, selectedIndex - 1) : selectedIndex);
    };
    const measure = () => {
      if (!stillCurrent()) return;
      setViewport({ width: window.innerWidth, height: window.innerHeight });
      const measured = measureTarget(targetSelector());
      if (!measured) { skipUnavailable(); return; }
      setTargetRect(measured?.rect ?? null);
      const nav = findVisibleTarget('[data-kraken-tour-nav]');
      setBottomBoundary(nav?.getBoundingClientRect().top);
    };
    setTargetRect(null);
    setPreparing(true);
    void (async () => {
      let preparationTimer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          Promise.resolve().then(() => activeStep.prepare?.({ signal: controller.signal })),
          new Promise<never>((_, reject) => { preparationTimer = setTimeout(() => reject(new Error('TOUR_PREPARATION_TIMEOUT')), 2000); }),
        ]);
      } catch { skipUnavailable(); return; }
      finally { if (preparationTimer) clearTimeout(preparationTimer); }
      if (!stillCurrent()) return;
      frame = requestAnimationFrame(() => {
        if (!stillCurrent()) return;
        const target = findVisibleTarget(targetSelector());
        if (!target) { skipUnavailable(); return; }
        if (target && target.getClientRects().length) {
          // Instant scrolling respects reduced motion without a forced animation.
          target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' as ScrollBehavior });
        }
        measure();
        setPreparing(false);
        window.addEventListener('resize', measure);
        window.addEventListener('scroll', measure, true);
        attached = true;
        if (target && typeof ResizeObserver !== 'undefined') {
          resizeObserver = new ResizeObserver(measure);
          resizeObserver.observe(target);
        }
      });
    })();
    return () => {
      ++stepGeneration.current;
      controller.abort();
      if (stepAbortRef.current === controller) stepAbortRef.current = null;
      cancelAnimationFrame(frame);
      resizeObserver?.disconnect();
      if (attached) {
        window.removeEventListener('resize', measure);
        window.removeEventListener('scroll', measure, true);
      }
    };
  }, [isOpen, view, uid, activeStep?.id, activeStep?.selector, activeStep?.mobileSelector, activeStep?.prepare, availableSteps, selectedIndex, finish]);

  if (!user || tourSteps.length === 0) return null;

  const candidateName = user.name?.trim().split(/\s+/)[0]?.slice(0, 40);
  const shortName = candidateName?.includes('@') ? '' : candidateName;
  const welcomeTitle = shortName ? copy.welcomeNamedTitle.replace('{name}', shortName) : copy.welcomeTitle;
  const title = view === 'welcome' ? welcomeTitle : activeStep?.title ?? copy.welcomeTitle;
  const body = view === 'welcome' ? copy.welcomeBody : activeStep?.description ?? '';
  const placement = placeTourPanel(view === 'tour' ? targetRect : null, viewport, panelSize,
    { bottomBoundary: view === 'tour' ? bottomBoundary : undefined, mobile: bottomBoundary !== undefined || viewport.width < 720 });
  const position: CSSProperties = placement ? { width: placement.width, left: placement.left, top: placement.top, maxHeight: placement.maxHeight } : {};
  const stepLabel = copy.stepOf.replace('{current}', String(selectedIndex + 1)).replace('{total}', String(availableSteps.length));

  return (
    <div className={`kraken-onboarding ${className}`.trim()} lang={locale}>
      {showReplayButton && <button className="ko-replay" type="button" ref={replayRef} onClick={() => startTour(true)} disabled={readiness !== 'ready'}>
        <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
          <circle cx="12" cy="12" r="9" /><path d="M9.2 8.8a3 3 0 0 1 5.8 1c0 2-3 2.3-3 4.2" /><path d="M12 17h.01" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
        {copy.replay}
      </button>}

      <dialog
        ref={dialogRef}
        className="ko-dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        onCancel={event => { event.preventDefault(); finish('dismissed'); }}
        onClose={() => { if (viewRef.current !== 'closed') finish('dismissed'); }}
        onKeyDown={(event: ReactKeyboardEvent<HTMLDialogElement>) => {
          if (event.altKey || event.ctrlKey || event.metaKey || !isOpen) return;
          if (event.key === 'Escape') { event.preventDefault(); finish('dismissed'); return; }
          if (view === 'tour' && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
            event.preventDefault();
            if (event.key === 'ArrowLeft') goToStep(selectedIndex - 1);
            else nextStep();
            return;
          }
          if (event.key !== 'Tab') return;
          const dialog: HTMLDialogElement = event.currentTarget;
          const focusable = Array.from<HTMLElement>(dialog.querySelectorAll<HTMLElement>(
            'button, a[href], input, select, textarea, [tabindex], [contenteditable="true"]',
          )).filter(element => {
            if (element.tabIndex < 0 || element.matches(':disabled, [aria-disabled="true"]')) return false;
            if (element.closest('[hidden], [inert]') || !element.getClientRects().length) return false;
            const style = window.getComputedStyle(element);
            return style.visibility !== 'hidden' && style.display !== 'none';
          });
          if (!focusable.length) {
            event.preventDefault();
            headingRef.current?.focus({ preventScroll: true });
            return;
          }
          const active = document.activeElement;
          const first = focusable[0];
          const last = focusable[focusable.length - 1];
          const isInSequence = active instanceof HTMLElement && focusable.includes(active);
          if (!isInSequence || (event.shiftKey ? active === first : active === last)) {
            event.preventDefault();
            (event.shiftKey ? last : first).focus({ preventScroll: true });
          }
        }}
      >
        {isOpen && (
          <>
            {view === 'tour' && targetRect && !preparing
              ? <div className="ko-spotlight" style={targetRect} aria-hidden="true" />
              : <div className="ko-dimmer" aria-hidden="true" />}
            {view === 'tour' && !preparing && targetRect && placement && placement.side !== 'center' && <span
              className={`ko-arrow ko-arrow-${placement.side}`} aria-hidden="true"
              style={placement.side === 'left' || placement.side === 'right'
                ? {top:placement.top+placement.arrowOffset,left:placement.left+(placement.side==='left'?placement.width:0)}
                : {left:placement.left+placement.arrowOffset,top:placement.top+(placement.side==='above'?placement.height:0)}}
            />}
            <div
              className={`ko-panel ${view === 'welcome' ? 'ko-panel-welcome' : 'ko-panel-tour'} ${view === 'tour' && (preparing || !targetRect || !placement) ? 'ko-panel-preparing' : ''}`}
              ref={panelRef} style={position} aria-busy={preparing || undefined}
              data-placement={placement?.side}
              data-tour-step={view === 'tour' ? activeStep?.id : undefined}
              data-tour-state={view === 'welcome' ? 'welcome' : preparing || !targetRect || !placement ? 'preparing' : 'ready'}
            >

              <button className="ko-close" type="button" aria-label={copy.close} onClick={() => finish('dismissed')}>
                <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="m6 6 12 12M18 6 6 18" /></svg>
              </button>
              {view === 'welcome' && welcomeImage && <img className="ko-welcome-image" src={welcomeImage} alt="" width="600" height="400" decoding="async" />}
              {view === 'tour' && <p className="ko-progress" aria-live="polite" aria-atomic="true">{stepLabel}</p>}
              <h2 id={titleId} ref={headingRef} tabIndex={-1}>{title}</h2>
              <p id={bodyId} className="ko-description">{body}</p>
              {preparing && <p className="ko-preparing" role="status">{copy.preparing}</p>}
              {view === 'welcome' ? (
                <div className="ko-welcome-actions">
                  <button className="ko-button ko-primary" type="button" onClick={() => startTour()}>{copy.start}</button>
                  <button className="ko-button ko-secondary" type="button" onClick={() => finish('dismissed')}>{copy.later}</button>
                </div>
              ) : (
                <>
                  <nav className="ko-dots" aria-label={copy.progressLabel}>
                    {availableSteps.map((step, index) => <button
                      className={`ko-dot ${index === selectedIndex ? 'is-active' : ''}`} key={step.id} type="button"
                      aria-label={copy.goToStep.replace('{step}', String(index + 1)).replace('{title}', step.title)}
                      aria-current={index === selectedIndex ? 'step' : undefined}
                      disabled={preparing} onClick={() => goToStep(index)}
                    ><span /></button>)}
                  </nav>
                  <div className="ko-actions">
                    <button className="ko-skip" type="button" onClick={() => finish('dismissed')}>{copy.skip}</button>
                    <div className="ko-navigation">
                      <button className="ko-button ko-secondary" type="button" disabled={preparing || selectedIndex === 0} onClick={() => goToStep(selectedIndex - 1)}>{copy.previous}</button>
                      <button className="ko-button ko-primary" type="button" disabled={preparing} onClick={nextStep}>{selectedIndex >= availableSteps.length - 1 ? copy.finish : copy.next}</button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </>
        )}
      </dialog>
    </div>
  );
}

export default KrakenOnboarding;
