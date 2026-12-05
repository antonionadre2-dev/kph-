import {
  useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState,
  type CSSProperties, type RefObject, type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import type { Locale } from '../../../src/dashboard/types';
import { onboardingCopy } from './onboarding.copy';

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
  title: string;
  description: string;
  /** Resolve once the existing dashboard section is ready to be measured. No data writes. */
  prepare?: () => void | Promise<void>;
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
interface Rect { left: number; top: number; width: number; height: number }
interface Size { width: number; height: number }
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

function getPlacement(rect: Rect | null, viewport: Size, panel: Size): CSSProperties {
  const margin = 24;
  const gap = 20;
  const width = Math.min(410, Math.max(0, viewport.width - margin * 2));
  const height = Math.min(panel.height || 340, Math.max(0, viewport.height - margin * 2));
  const clampTop = (top: number) => Math.max(margin, Math.min(top, viewport.height - height - margin));
  const clampLeft = (left: number) => Math.max(margin, Math.min(left, viewport.width - width - margin));
  if (rect && viewport.width >= 720) {
    if (rect.left + rect.width + gap + width <= viewport.width - margin) {
      return { width, left: rect.left + rect.width + gap, top: clampTop(rect.top) };
    }
    if (rect.left - gap - width >= margin) {
      return { width, left: rect.left - gap - width, top: clampTop(rect.top) };
    }
    if (rect.top + rect.height + gap + height <= viewport.height - margin) {
      return { width, left: clampLeft(rect.left), top: rect.top + rect.height + gap };
    }
    if (rect.top - gap - height >= margin) {
      return { width, left: clampLeft(rect.left), top: rect.top - gap - height };
    }
  }
  return { width, left: Math.max(margin, (viewport.width - width) / 2), top: Math.max(margin, (viewport.height - height) / 2) };
}

/**
 * Mount outside changing dashboard sub-routes. Import onboarding.css once.
 * All authentication, feature availability, translations and persistence remain
 * under the host application's control. The tour never books or pays for a job.
 */
export function KrakenOnboarding({
  locale, user, readiness, eligible, persistence, steps, welcomeImage,
  returnFocusRef, onPersistenceError, className = '',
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
  const [preparing, setPreparing] = useState(false);
  const [targetRect, setTargetRect] = useState<Rect | null>(null);
  const [viewport, setViewport] = useState<Size>({ width: 1024, height: 768 });
  const [panelSize, setPanelSize] = useState<Size>({ width: 410, height: 340 });
  const dialogRef = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const replayRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const viewRef = useRef<View>('closed');
  const ownerRef = useRef<string | null>(null);
  const readGeneration = useRef(0);
  const stepGeneration = useRef(0);
  const current = useRef({ uid, readiness, persistence, onPersistenceError, returnFocusRef });
  current.current = { uid, readiness, persistence, onPersistenceError, returnFocusRef };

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
    ownerRef.current = null;
    setView('closed');
    setTargetRect(null);
    setPreparing(false);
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
    rememberSeen(activeUid);
    setView('closed');
    setPreparing(false);
    setTargetRect(null);
    setReadResult({ uid: activeUid, state: 'ready', status });
    void (async () => {
      try { await current.current.persistence.write(activeUid, ONBOARDING_VERSION, status); }
      catch (error) { if (current.current.uid === activeUid) reportPersistenceError(error); }
    })();
  }, [reportPersistenceError, setView]);

  const startTour = useCallback(() => {
    const activeUid = current.current.uid;
    if (!activeUid || current.current.readiness !== 'ready' || tourSteps.length === 0) return;
    rememberSeen(activeUid);
    ownerRef.current = activeUid;
    ++stepGeneration.current;
    setStepIndex(0);
    setTargetRect(null);
    setView('tour');
  }, [tourSteps.length, setView]);
  useEffect(()=>{const replay=(event:Event)=>{if((event as CustomEvent)?.detail?.uid===uid)startTour();};window.addEventListener('kraken-account-replay-tour',replay);return()=>window.removeEventListener('kraken-account-replay-tour',replay);},[uid,startTour]);

  const isOpen = view !== 'closed' && ownerRef.current === uid && readiness === 'ready';
  const activeStep = tourSteps[stepIndex];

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
      const previous = previousFocusRef.current;
      const destination = previous?.isConnected && previous !== document.body && previous.getClientRects().length ? previous : current.current.returnFocusRef?.current;
      if (destination?.isConnected) destination.focus({ preventScroll: true });
      else replayRef.current?.focus({ preventScroll: true });
      previousFocusRef.current = null;
    }
  }, [isOpen, setView]);

  useEffect(() => {
    const dialog = dialogRef.current;
    return () => { if (dialog?.open) dialog.close(); };
  }, []);

  useBrowserLayoutEffect(() => {
    if (!isOpen) return;
    const frame = requestAnimationFrame(() => headingRef.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [isOpen, view, stepIndex, preparing]);

  useBrowserLayoutEffect(() => {
    if (!isOpen) return;
    const panel = panelRef.current;
    const measure = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
      if (!panel) return;
      const size = { width: panel.offsetWidth, height: panel.offsetHeight };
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
    let frame = 0;
    let resizeObserver: ResizeObserver | null = null;
    let attached = false;
    let preparationFailed = false;
    const stillCurrent = () => generation === stepGeneration.current
      && current.current.uid === uid && viewRef.current === 'tour';
    const measure = () => {
      if (!stillCurrent()) return;
      setViewport({ width: window.innerWidth, height: window.innerHeight });
      const measured = preparationFailed ? null : measureTarget(activeStep.selector);
      setTargetRect(measured?.rect ?? null);
    };
    setTargetRect(null);
    setPreparing(true);
    void (async () => {
      let preparationTimer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          Promise.resolve().then(() => activeStep.prepare?.()),
          new Promise<never>((_, reject) => { preparationTimer = setTimeout(() => reject(new Error('TOUR_PREPARATION_TIMEOUT')), 2000); }),
        ]);
      } catch { preparationFailed = true; }
      finally { if (preparationTimer) clearTimeout(preparationTimer); }
      if (!stillCurrent()) return;
      frame = requestAnimationFrame(() => {
        if (!stillCurrent()) return;
        const target = preparationFailed ? null : findVisibleTarget(activeStep.selector);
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
      cancelAnimationFrame(frame);
      resizeObserver?.disconnect();
      if (attached) {
        window.removeEventListener('resize', measure);
        window.removeEventListener('scroll', measure, true);
      }
    };
  }, [isOpen, view, uid, activeStep?.id, activeStep?.selector, activeStep?.prepare]);

  if (!user || tourSteps.length === 0) return null;

  const candidateName = user.name?.trim().split(/\s+/)[0]?.slice(0, 40);
  const shortName = candidateName?.includes('@') ? '' : candidateName;
  const welcomeTitle = shortName ? copy.welcomeNamedTitle.replace('{name}', shortName) : copy.welcomeTitle;
  const title = view === 'welcome' ? welcomeTitle : activeStep?.title ?? copy.welcomeTitle;
  const body = view === 'welcome' ? copy.welcomeBody : activeStep?.description ?? '';
  const position = getPlacement(view === 'tour' && !preparing ? targetRect : null, viewport, panelSize);
  const stepLabel = copy.stepOf.replace('{current}', String(stepIndex + 1)).replace('{total}', String(tourSteps.length));

  return (
    <div className={`kraken-onboarding ${className}`.trim()} lang={locale}>
      <button className="ko-replay" type="button" ref={replayRef} onClick={startTour} disabled={readiness !== 'ready'}>
        <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
          <circle cx="12" cy="12" r="9" /><path d="M9.2 8.8a3 3 0 0 1 5.8 1c0 2-3 2.3-3 4.2" /><path d="M12 17h.01" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
        {copy.replay}
      </button>

      <dialog
        ref={dialogRef}
        className="ko-dialog"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        onCancel={event => { event.preventDefault(); finish('dismissed'); }}
        onClose={() => { if (viewRef.current !== 'closed') finish('dismissed'); }}
        onKeyDown={(event: ReactKeyboardEvent<HTMLDialogElement>) => {
          if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey || !isOpen) return;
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
            <div className={`ko-panel ${view === 'welcome' ? 'ko-panel-welcome' : ''}`} ref={panelRef} style={position} aria-busy={preparing || undefined}>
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
                  <button className="ko-button ko-primary" type="button" onClick={startTour}>{copy.start}</button>
                  <button className="ko-button ko-secondary" type="button" onClick={() => finish('dismissed')}>{copy.later}</button>
                </div>
              ) : (
                <div className="ko-actions">
                  <button className="ko-skip" type="button" onClick={() => finish('dismissed')}>{copy.skip}</button>
                  <div className="ko-navigation">
                    {stepIndex > 0 && <button className="ko-button ko-secondary" type="button" disabled={preparing} onClick={() => {
                      setPreparing(true);
                      setTargetRect(null);
                      setStepIndex(index => Math.max(0, index - 1));
                    }}>{copy.previous}</button>}
                    <button className="ko-button ko-primary" type="button" disabled={preparing} onClick={() => {
                      if (stepIndex >= tourSteps.length - 1) finish('completed');
                      else {
                        setPreparing(true);
                        setTargetRect(null);
                        setStepIndex(index => index + 1);
                      }
                    }}>{stepIndex >= tourSteps.length - 1 ? copy.finish : copy.next}</button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </dialog>
    </div>
  );
}

export default KrakenOnboarding;
