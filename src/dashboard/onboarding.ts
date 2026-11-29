import type { DashboardData, Gateway, Locale } from './types';
import { GatewayError } from './domain';

export const onboardingPreferenceNotice: Record<Locale, string> = {
  de: 'Die Einstellung zum Rundgang konnte nicht synchronisiert werden. Sie können Ihr Konto weiter verwenden.',
  en: 'Your tour preference could not be synchronised. You can keep using your account.',
  es: 'No se ha podido sincronizar su preferencia del recorrido. Puede seguir utilizando su cuenta.',
  pt: 'Não foi possível sincronizar a sua preferência do percurso. Pode continuar a utilizar a sua conta.',
  it: 'Non è stato possibile sincronizzare la preferenza del percorso. Può continuare a usare il suo account.',
  fr: 'Votre préférence de visite n’a pas pu être synchronisée. Vous pouvez continuer à utiliser votre compte.',
};

/** Preferences use the same authenticated, UID-bound dashboard gateway as the profile. */
export function createDashboardOnboardingPersistence({ uid, currentUid, gateway, onSnapshot }: {
  uid: string; currentUid(): string | null | undefined;
  gateway: Pick<Gateway, 'load' | 'writeOnboarding'>;
  onSnapshot?(data: DashboardData): void;
}) {
  const assertOwner = (requestedUid: string, version: number) => {
    if (!uid || requestedUid !== uid || currentUid() !== uid) throw new GatewayError('SESSION_CHANGED', 'The session has changed.', 401);
    if (version !== 1) throw new GatewayError('INVALID_ONBOARDING_VERSION', 'Unsupported tour version.');
  };
  return {
    async read(requestedUid: string, version: number): Promise<'completed' | 'dismissed' | null> {
      assertOwner(requestedUid, version);
      const snapshot = await gateway.load();
      assertOwner(requestedUid, version);
      if (snapshot.session.uid !== uid) throw new GatewayError('SESSION_CHANGED', 'The session has changed.', 401);
      const preference = snapshot.onboarding;
      if (preference !== undefined && (preference.version !== 1 || typeof preference.eligible !== 'boolean'
        || ![null, 'completed', 'dismissed'].includes(preference.status))) {
        throw new GatewayError('INVALID_SERVER_DATA', 'Invalid tour preference.', 502);
      }
      onSnapshot?.(snapshot);
      return preference?.status ?? null;
    },
    async write(requestedUid: string, version: number, status: 'completed' | 'dismissed'): Promise<void> {
      assertOwner(requestedUid, version);
      if (!['completed', 'dismissed'].includes(status)) throw new GatewayError('INVALID_ONBOARDING_STATUS', 'Unsupported tour status.');
      if (!gateway.writeOnboarding) throw new GatewayError('DASHBOARD_UNAVAILABLE', 'Tour preferences are not available.', 503);
      await gateway.writeOnboarding(1, status);
      assertOwner(requestedUid, version);
    },
  };
}

/** Bounded render wait: a missing feature falls back to the explanatory step. */
export function waitForTourTarget(selector: string, { signal, timeoutMs = 1500 }: { signal: AbortSignal; timeoutMs?: number }): Promise<void> {
  return new Promise((resolve, reject) => {
    let observer: MutationObserver | undefined, timer: ReturnType<typeof setTimeout> | undefined;
    const stop = (error?: Error) => {
      observer?.disconnect(); if (timer) clearTimeout(timer); signal.removeEventListener('abort', abort);
      error ? reject(error) : resolve();
    };
    const abort = () => stop(new Error('TOUR_PREPARATION_CANCELLED'));
    const inspect = () => {
      if (signal.aborted) { abort(); return; }
      try {
        const visible = [...document.querySelectorAll<HTMLElement>(selector)].some(target => {
          const box = target.getBoundingClientRect(), style = getComputedStyle(target);
          return box.width > 0 && box.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
        });
        if (visible) stop();
      } catch { stop(new Error('TOUR_TARGET_UNAVAILABLE')); }
    };
    if (signal.aborted) { abort(); return; }
    signal.addEventListener('abort', abort, { once: true });
    observer = new MutationObserver(inspect);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true });
    timer = setTimeout(() => stop(new Error('TOUR_TARGET_UNAVAILABLE')), timeoutMs);
    inspect();
  });
}
