import type { DashboardOnboarding } from '../src/dashboard/types.ts';

/** An absent preference permits a first visit; corrupt stored values fail closed. */
export function dashboardOnboarding(value: unknown): DashboardOnboarding {
  if (value === undefined) return { version: 1, eligible: true, status: null };
  const state = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
  if (!state || state.version !== 1 || typeof state.eligible !== 'boolean'
    || state.status !== null && state.status !== 'completed' && state.status !== 'dismissed') return { version: 1, eligible: false, status: null };
  return { version: 1, eligible: state.eligible, status: state.status === 'completed' ? 'completed' : state.status === 'dismissed' ? 'dismissed' : null };
}

/** Called only with the Admin SDK record fetched for the revoked-token-checked UID. */
export function recentRegistration(record: unknown, uid: string, now: number): boolean {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return false;
  const person = record as { uid?: unknown; disabled?: unknown; metadata?: { creationTime?: unknown } };
  if (person.uid !== uid || person.disabled === true || typeof person.metadata?.creationTime !== 'string' || !Number.isFinite(now)) return false;
  const createdAt = Date.parse(person.metadata.creationTime);
  return Number.isFinite(createdAt) && createdAt <= now && now - createdAt <= 5 * 60_000;
}
