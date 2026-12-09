import { END_OF_TENANCY_TIERS } from '../booking/pricing.ts';

export type AvailabilityZone = 'ZH' | 'WI' | 'SH';
export interface AvailabilitySlot { id: string; zone: AvailabilityZone; startsAt: string; endsAt: string; postalCodes: string[]; scope: string; closed: boolean; usable?: boolean; moveoutTierRooms?: number }
export interface AvailabilityDay { date: string; dayType: string | null; startsAt: string | null; endsAt: string | null; unavailableReason?: string; blocked: boolean; active?: boolean; booked?: boolean; slots: AvailabilitySlot[] }
export interface AvailabilityMonth { month: string; zone: AvailabilityZone; days: AvailabilityDay[]; configured?: boolean }
export interface AvailabilityConflict { date: string; reference: string }
export interface AvailabilityImportPreview { shifts: Array<{ date: string; startsAt: string; endsAt: string }>; conflicts: AvailabilityConflict[]; confirmation: string }
export interface AvailabilityImportResult { created: number; existing: number; conflicts: AvailabilityConflict[] }
export type AvailabilityMutation = { action: 'publish'; date: string; zone: AvailabilityZone; start: string; end: string; postalCodes: string[]; scope: string; moveoutTierRooms?: number }
  | { action: 'set_slot_closed'; date: string; id: string; closed: boolean }
  | { action: 'set_day_blocked'; date: string; blocked: boolean };
export interface AvailabilityAdminClient {
  calendar(month: string, zone: AvailabilityZone, signal?: AbortSignal): Promise<AvailabilityMonth>;
  mutate(body: AvailabilityMutation): Promise<void>;
  previewImport(month: string, text: string): Promise<AvailabilityImportPreview>;
  confirmImport(month: string, text: string, confirmation: string): Promise<AvailabilityImportResult>;
}
export class AvailabilityAdminError extends Error {
  constructor(public readonly code: string, public readonly conflicts: AvailabilityConflict[] = []) { super(code); this.name = 'AvailabilityAdminError'; }
}
const fail = (): never => { throw new AvailabilityAdminError('INVALID_SERVER_DATA'); };
const object = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const monthValid = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-(?:0[1-9]|1[0-2])$/.test(v);
const dateValid = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
const instant = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(v) && Number.isFinite(Date.parse(v));
const zoneValid = (v: unknown): v is AvailabilityZone => v === 'ZH' || v === 'WI' || v === 'SH';
const clean = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v);
function bounded<T>(task: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve,reject)=>{
    const aborted=()=>{reject(new AvailabilityAdminError('REQUEST_ABORTED'));};
    if(signal.aborted){void task.catch(()=>{});aborted();return;}
    signal.addEventListener('abort',aborted,{once:true});
    task.then(value=>{signal.removeEventListener('abort',aborted);resolve(value);},error=>{signal.removeEventListener('abort',aborted);reject(error);});
  });
}
function conflicts(value: unknown): AvailabilityConflict[] {
  if (!Array.isArray(value) || value.length > 1000) return fail();
  return value.map(v => { if (!object(v) || !dateValid(v.date) || !clean(v.reference, 160)) return fail(); return { date: v.date, reference: v.reference }; });
}
export function checkedAvailabilityMonth(value: unknown, month: string, zone: AvailabilityZone): AvailabilityMonth {
  if (!object(value) || value.month !== month || value.zone !== zone || !Array.isArray(value.days) || value.days.length > 31
    || value.configured !== undefined && typeof value.configured !== 'boolean') return fail();
  const seen = new Set<string>();
  const days = value.days.map(day => {
    if (!object(day) || !dateValid(day.date) || !day.date.startsWith(month + '-') || seen.has(day.date) || typeof day.blocked !== 'boolean'
      || day.dayType !== null && !clean(day.dayType, 40) || day.unavailableReason !== undefined && !clean(day.unavailableReason, 160)
      || day.booked !== undefined && typeof day.booked !== "boolean" || day.active !== undefined && typeof day.active !== 'boolean' || !Array.isArray(day.slots) || day.slots.length > 500) return fail();
    seen.add(day.date);
    const startsAt = day.startsAt ?? null, endsAt = day.endsAt ?? null;
    if ((startsAt !== null || endsAt !== null) && (!instant(startsAt) || !instant(endsAt) || Date.parse(endsAt) <= Date.parse(startsAt))) return fail();
    const ids = new Set<string>();
    const slots = day.slots.map(slot => {
      if (!object(slot) || !clean(slot.id, 160) || !slot.id || ids.has(slot.id) || !zoneValid(slot.zone) || slot.zone !== zone
        || !instant(slot.startsAt) || !instant(slot.endsAt) || Date.parse(slot.endsAt) <= Date.parse(slot.startsAt)
        || !Array.isArray(slot.postalCodes) || slot.postalCodes.length > 40 || slot.postalCodes.some((p: unknown) => typeof p !== 'string' || !/^[1-9]\d{3}$/.test(p))
        || slot.moveoutTierRooms !== undefined && !END_OF_TENANCY_TIERS.some(tier => tier.rooms === slot.moveoutTierRooms)
        || !clean(slot.scope, 1000) || typeof slot.closed !== 'boolean' || slot.usable !== undefined && typeof slot.usable !== 'boolean') return fail();
      ids.add(slot.id); return { id: slot.id, zone: slot.zone, startsAt: slot.startsAt, endsAt: slot.endsAt, postalCodes: [...slot.postalCodes], scope: slot.scope, closed: slot.closed, ...(slot.moveoutTierRooms === undefined ? {} : { moveoutTierRooms: slot.moveoutTierRooms }), ...(slot.usable === undefined ? {} : { usable: slot.usable }) };
    });
    return { date: day.date, dayType: day.dayType, startsAt, endsAt, blocked: day.blocked, slots, ...(day.booked === undefined ? {} : { booked: day.booked }), ...(day.active === undefined ? {} : { active: day.active }), ...(day.unavailableReason === undefined ? {} : { unavailableReason: day.unavailableReason }) };
  });
  return { month, zone, days, ...(value.configured === undefined ? {} : { configured: value.configured }) };
}
function checkedPreview(value: unknown): AvailabilityImportPreview {
  if (!object(value) || !Array.isArray(value.shifts) || value.shifts.length > 366 || !clean(value.confirmation, 2000) || !value.confirmation) return fail();
  return { confirmation: value.confirmation, conflicts: conflicts(value.conflicts), shifts: value.shifts.map(v => {
    if (!object(v) || !dateValid(v.date) || !instant(v.startsAt) || !instant(v.endsAt) || Date.parse(v.endsAt) <= Date.parse(v.startsAt)) return fail();
    return { date: v.date, startsAt: v.startsAt, endsAt: v.endsAt };
  }) };
}

/** Same-origin, UID-bound adapter. Mutation capture and Bearer identity follow
 * the existing dashboard; uncertain operations are never retried automatically. */
export function createAvailabilityAdminClient(options: {
  uid: string; identity(): { uid: string; getIdToken(): Promise<string> } | null;
  origin: string; fetcher?: typeof fetch; timeoutMs?: number;
}): AvailabilityAdminClient {
  const origin = new URL(options.origin);
  if (origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash
    || origin.protocol !== 'https:' && !(origin.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname))) throw new AvailabilityAdminError('INVALID_API_ORIGIN');
  const fetcher = options.fetcher || fetch, keys = new Map<string, string>();
  function current() { const user = options.identity(); if (!user || user.uid !== options.uid) throw new AvailabilityAdminError('SESSION_CHANGED'); return user; }
  async function request(path: string, body?: unknown, signal?: AbortSignal): Promise<unknown> {
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 15000);
    const abort = () => controller.abort(); signal?.addEventListener('abort', abort, { once: true }); if (signal?.aborted) controller.abort();
    const signature = body === undefined ? null : JSON.stringify(body);
    const key = signature === null ? null : keys.get(signature) || crypto.randomUUID(); if (signature !== null) keys.set(signature, key!);
    try {
      const user = current(), token = await bounded(user.getIdToken(),controller.signal); current();
      if (controller.signal.aborted) throw new AvailabilityAdminError('REQUEST_ABORTED');
      if (typeof token !== 'string' || !token.trim()) throw new AvailabilityAdminError('SESSION_REQUIRED');
      if (body !== undefined) {
        const capture = await bounded(fetcher(new URL('/api/booking/config', origin), { method: 'GET', credentials: 'same-origin', cache: 'no-store', redirect: 'error', referrerPolicy: 'strict-origin', signal: controller.signal }),controller.signal);
        current(); if (!capture.ok) throw new AvailabilityAdminError('MUTATION_POLICY_REQUIRED');
      }
      const response = await bounded(fetcher(new URL('/api/kraken-dashboard/availability' + path, origin), { method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error', referrerPolicy: 'strict-origin', signal: controller.signal,
        headers: { Accept: 'application/json', Authorization: 'Bearer ' + token, ...(body === undefined ? {} : { 'Content-Type': 'application/json', 'Idempotency-Key': key! }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }),controller.signal);
      const json = await bounded(response.json(),controller.signal); current();
      if (controller.signal.aborted) throw new AvailabilityAdminError('REQUEST_ABORTED');
      if (!response.ok) {
        if (signature !== null && response.status < 500) keys.delete(signature);
        const code = object(json) && object(json.error) && clean(json.error.code, 120) ? json.error.code : 'AVAILABILITY_UNAVAILABLE';
        let list: AvailabilityConflict[] = []; try { if (object(json) && object(json.error) && json.error.conflicts) list = conflicts(json.error.conflicts); } catch { /* Never display malformed private data. */ }
        throw new AvailabilityAdminError(code, list);
      }
      if (!object(json) || !Object.hasOwn(json, 'data')) return fail();
      if (signature !== null) keys.delete(signature);
      return json.data;
    } catch (cause) { if (cause instanceof AvailabilityAdminError) throw cause; throw new AvailabilityAdminError(controller.signal.aborted ? 'REQUEST_ABORTED' : 'AVAILABILITY_UNAVAILABLE'); }
    finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); }
  }
  return {
    async calendar(month, zone, signal) { if (!monthValid(month) || !zoneValid(zone)) throw new AvailabilityAdminError('INVALID_INPUT'); return checkedAvailabilityMonth(await request(`?month=${encodeURIComponent(month)}&zone=${zone}`, undefined, signal), month, zone); },
    async mutate(body) { const result = await request('', body); if (!object(result) || result.ok !== true) return fail(); },
    async previewImport(month, text) { return checkedPreview(await request('', { action: 'preview_import', month, text })); },
    async confirmImport(month, text, confirmation) { const value = await request('', { action: 'confirm_import', month, text, confirmation }); if (!object(value) || !Number.isSafeInteger(value.created) || value.created < 0 || !Number.isSafeInteger(value.existing) || value.existing < 0) return fail(); return { created: value.created, existing: value.existing, conflicts: conflicts(value.conflicts) }; },
  };
}
