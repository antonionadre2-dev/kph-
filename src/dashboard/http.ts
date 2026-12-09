import type { AccountSettings, AccountDeletionResult, CustomerCancellationQuote, AdminAction, Booking, BookingRequest, Checkout, Customer, DashboardData, Gateway, Property, PropertyInput, Quote, QuoteInput } from './types';
import { GatewayError, isCents } from './domain';

export interface HttpGatewayOptions {
  /** Adaptador del Firebase Auth existente; no se instala ni configura Firebase aquí. */
  getIdToken: () => Promise<string | null>;
  signOut: () => Promise<void>;
  basePath?: string;
  /** Normalmente window.location.origin. Inyectable en pruebas sin navegador. */
  origin?: string;
  /** Solo desarrollo local explícito; nunca habilitar HTTP en un dominio público. */
  allowLoopbackHttp?: boolean;
  /** Trusted fixture constructor option; never read from browser URL, request data or roles. */
  expectedIsTest?: boolean;
  fetchImpl?: typeof fetch;
  getCsrfToken?: () => Promise<string | null>;
  /** Orígenes HTTPS exactos del checkout verificados en la configuración de producción. */
  allowedCheckoutOrigins?: string[];
  timeoutMs?: number;
  /** Bind this instance to the Firebase account which created it. */
  expectedUid?: string;
}

function assertRevision(revision: number): void {
  if (!Number.isSafeInteger(revision) || revision < 1) throw new GatewayError('INVALID_REVISION', 'Falta la revisión actual del registro.');
}
function assertIdempotency(key: string): void {
  if (typeof key !== 'string' || !/^[A-Za-z0-9._:-]{8,160}$/.test(key)) throw new GatewayError('INVALID_IDEMPOTENCY_KEY', 'Falta un identificador válido para la operación.');
}
function record(value: unknown): value is Record<string, unknown> { return Boolean(value && typeof value === 'object' && !Array.isArray(value)); }
function assertBooking(value: unknown): asserts value is Booking {
  if (!record(value) || typeof value.id !== 'string' || typeof value.customerId !== 'string' || typeof value.isTest !== 'boolean'
    || !Number.isSafeInteger(value.revision) || !isCents(value.paidCents) || !isCents(value.refundedCents) || value.refundedCents > value.paidCents
    || !record(value.price) || value.price.currency !== 'CHF' || !(value.price.totalCents === null || isCents(value.price.totalCents))
    || (value.confirmedPrice !== null && (!record(value.confirmedPrice) || value.confirmedPrice.currency !== 'CHF' || !(value.confirmedPrice.totalCents === null || isCents(value.confirmedPrice.totalCents))))) {
    throw new GatewayError('INVALID_SERVER_DATA', 'El servidor devolvió datos de encargo incoherentes.', 502);
  }
}

/** Adaptador HTTP exclusivamente del mismo origen. Nunca simula un backend conectado. */
export function createHttpGateway(options: HttpGatewayOptions): Gateway {
  const rawOrigin = options.origin ?? (typeof window !== 'undefined' ? window.location.origin : '');
  let origin: URL;
  try { origin = new URL(rawOrigin); } catch { throw new GatewayError('INVALID_API_ORIGIN', 'Configura el origen HTTPS real de la aplicación.'); }
  const loopbackHost = ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname);
  const explicitLoopback = options.allowLoopbackHttp === true && origin.protocol === 'http:' && loopbackHost;
  const expectedIsTest=options.expectedIsTest===true;
  if(options.expectedIsTest!==undefined&&typeof options.expectedIsTest!=='boolean')throw new GatewayError('INVALID_GATEWAY_CONFIG','A trusted response namespace must be a boolean.');
  if ((origin.protocol !== 'https:' && !explicitLoopback) || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) {
    throw new GatewayError('HTTPS_REQUIRED', 'El modo conectado requiere un origen HTTPS exacto.');
  }
  const basePath = (options.basePath ?? '/api/kraken-dashboard').replace(/\/$/, '');
  if (!/^\/[A-Za-z0-9/_-]+$/.test(basePath) || basePath.startsWith('//') || basePath.includes('//')) {
    throw new GatewayError('INVALID_API_PATH', 'La API debe usar una ruta absoluta del mismo origen.');
  }
  const fetcher = options.fetchImpl ?? globalThis.fetch;
  const timeout = options.timeoutMs ?? 15_000;
  if (typeof options.getIdToken !== 'function' || typeof options.signOut !== 'function' || typeof fetcher !== 'function' || !Number.isFinite(timeout) || timeout < 1 || timeout > 60_000) {
    throw new GatewayError('INVALID_GATEWAY_CONFIG', 'Faltan adaptadores de sesión o una configuración HTTP válida.');
  }
  const allowedCheckoutOrigins = new Set([origin.origin]);
  function allowCheckoutOrigin(configured:string) {
    let value: URL;
    try { value = new URL(configured); } catch { throw new GatewayError('INVALID_CHECKOUT_ORIGIN', 'Un origen de checkout configurado no es válido.'); }
    if (value.protocol !== 'https:' || value.username || value.password || value.pathname !== '/' || value.search || value.hash) throw new GatewayError('INVALID_CHECKOUT_ORIGIN', 'Los orígenes permitidos de checkout deben ser HTTPS exactos.');
    allowedCheckoutOrigins.add(value.origin);
  }
  for (const configured of options.allowedCheckoutOrigins ?? []) allowCheckoutOrigin(configured);
  const newKey = () => globalThis.crypto.randomUUID();
  const unresolvedKeys = new Map<string, string>();
  async function implicitMutation<T>(operation: string, payload: unknown, send: (key: string) => Promise<T>): Promise<T> {
    const fingerprint = operation + ':' + JSON.stringify(payload);
    const key = unresolvedKeys.get(fingerprint) ?? newKey();
    unresolvedKeys.set(fingerprint, key);
    try {
      const result = await send(key);
      unresolvedKeys.delete(fingerprint);
      return result;
    } catch (error) {
      // Una respuesta incierta conserva la clave solo en memoria para el reintento manual.
      if (error instanceof GatewayError && error.status < 500) unresolvedKeys.delete(fingerprint);
      throw error;
    }
  }
  const pathId = (value: string) => {
    if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) throw new GatewayError('INVALID_ID', 'Identificador de registro no válido.');
    return encodeURIComponent(value);
  };
  async function request<T>(path: string, method = 'GET', body?: unknown, idempotencyKey?: string, revision?: number): Promise<T> {
    if (idempotencyKey) assertIdempotency(idempotencyKey);
    if (revision !== undefined) assertRevision(revision);
    const token = await options.getIdToken();
    if (typeof token !== 'string' || !token.trim()) throw new GatewayError('SESSION_REQUIRED', 'Inicia sesión para continuar.', 401);
    const headers = new Headers({ Accept: 'application/json', Authorization: `Bearer ${token}` });
    if (body !== undefined) headers.set('Content-Type', 'application/json');
    if (idempotencyKey) headers.set('Idempotency-Key', idempotencyKey);
    if (revision !== undefined) headers.set('If-Match', `"${revision}"`);
    if (method !== 'GET' && options.getCsrfToken) {
      const csrf = await options.getCsrfToken();
      if (!csrf) throw new GatewayError('CSRF_REQUIRED', 'Actualiza la sesión antes de enviar cambios.', 403);
      headers.set('X-CSRF-Token', csrf);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetcher(new URL(basePath + path, origin), {
        method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        credentials: 'same-origin', mode: 'same-origin', redirect: 'error', cache: 'no-store',
        referrerPolicy: 'same-origin', signal: controller.signal,
      });
      if (response.status === 204 && response.ok) return undefined as T;
      let envelope: unknown;
      try { envelope = await response.json(); } catch {
        throw new GatewayError('INVALID_SERVER_RESPONSE', 'El servidor no devolvió una respuesta JSON válida. Comprueba el estado antes de repetir la operación.', response.status || 502);
      }
      if (!response.ok) {
        const error = record(envelope) && record(envelope.error) ? envelope.error : null;
        const fields: Record<string, string> = {};
        if (error && record(error.fields)) for (const [key, value] of Object.entries(error.fields)) if (typeof value === 'string') fields[key] = value;
        throw new GatewayError(typeof error?.code === 'string' ? error.code : `HTTP_${response.status}`,
          typeof error?.message === 'string' ? error.message : response.status === 401 ? 'La sesión ha caducado. Inicia sesión de nuevo.' : response.status === 409 || response.status === 412 ? 'El registro ha cambiado. Actualiza la vista y revisa los datos.' : 'No se pudo completar la operación. Revisa el estado antes de reintentar.', response.status, fields);
      }
      if (!record(envelope) || !Object.prototype.hasOwnProperty.call(envelope, 'data')) throw new GatewayError('INVALID_SERVER_RESPONSE', 'La respuesta no confirma el resultado esperado. Actualiza el estado.', 502);
      return envelope.data as T;
    } catch (error) {
      if (error instanceof GatewayError) throw error;
      throw new GatewayError(controller.signal.aborted ? 'REQUEST_TIMEOUT' : 'NETWORK_ERROR',
        'No se ha podido confirmar el resultado. Actualiza el encargo antes de reintentar con el mismo identificador.', 503);
    } finally { clearTimeout(timer); }
  }

  return {
    mode: 'live',
    async load() {
      const data = await request<DashboardData>('/dashboard');
      if (!data || !record(data.session) || typeof data.session.uid !== 'string' || !['customer', 'admin'].includes(data.session.role)
        || ![data.customers, data.properties, data.bookings, data.messages, data.audit].every(Array.isArray)) throw new GatewayError('INVALID_SERVER_DATA', 'La sesión o los datos del panel no son válidos.', 502);
      if(data.contactEnquiries!==undefined&&(data.session.role!=='admin'||!Array.isArray(data.contactEnquiries)))throw new GatewayError('INVALID_SERVER_DATA','Invalid private contact inbox.',502);
      if(data.onboarding!==undefined&&(!record(data.onboarding)||data.onboarding.version!==1||typeof data.onboarding.eligible!=='boolean'
        ||data.onboarding.status!==null&&data.onboarding.status!=='completed'&&data.onboarding.status!=='dismissed'
        ||Object.keys(data.onboarding).some(key=>!['version','eligible','status'].includes(key))))throw new GatewayError('INVALID_SERVER_DATA','Invalid onboarding preference.',502);
      data.bookings.forEach(assertBooking);
      if(options.expectedUid&&data.session.uid!==options.expectedUid)throw new GatewayError('SESSION_CHANGED','The session has changed.',401);
      if(data.capabilities){
        if(data.capabilities.availability!==undefined&&typeof data.capabilities.availability!=='boolean')throw new GatewayError('INVALID_SERVER_DATA','Invalid availability capability.',502);
        if(data.capabilities.invoices!==undefined&&typeof data.capabilities.invoices!=='boolean')throw new GatewayError('INVALID_SERVER_DATA','Invalid invoice capability.',502);
        const configured=data.capabilities.allowedCheckoutOrigins;
        if(!Array.isArray(configured)||configured.length>10||configured.some(value=>typeof value!=='string'))throw new GatewayError('INVALID_SERVER_DATA','Invalid checkout configuration.',502);
        allowedCheckoutOrigins.clear();allowedCheckoutOrigins.add(origin.origin);
        for(const value of options.allowedCheckoutOrigins??[])allowCheckoutOrigin(value);
        for(const value of configured)allowCheckoutOrigin(value);
      }
      return data;
    },
    async saveProperty(input: PropertyInput, id?: string, revision?: number) {
      if (id) {
        assertRevision(revision!);
        const path = `/properties/${pathId(id)}`;
        const payload = { input, expectedRevision: revision };
        return implicitMutation(path, payload, key => request<Property>(path, 'PATCH', payload, key, revision));
      }
      return implicitMutation('/properties', { input }, key => request<Property>('/properties', 'POST', { input }, key));
    },
    async archiveProperty(id, revision) {
      const path = `/properties/${pathId(id)}/archive`, payload = { expectedRevision: revision };
      await implicitMutation(path, payload, key => request(path, 'POST', payload, key, revision));
    },
    async quote(input: QuoteInput) {
      const quote = await request<Quote>('/quotes', 'POST', input, newKey());
      if (!quote || quote.isTest !== expectedIsTest || !record(quote.price) || quote.price.currency !== 'CHF' || !(quote.price.totalCents === null || isCents(quote.price.totalCents))) throw new GatewayError('INVALID_QUOTE_RESPONSE', 'El servidor no devolvió una cotización real válida.', 502);
      return quote;
    },
    async requestBooking(input: BookingRequest, key) {
      const booking = await request<Booking>('/bookings', 'POST', input, key);
      assertBooking(booking);
      if(booking.isTest!==expectedIsTest)throw new GatewayError('INVALID_BOOKING_RESPONSE','The booking response belongs to another environment.',502);
      return booking;
    },
    async checkout(bookingId, revision, key) {
      const checkout = await request<Checkout>(`/bookings/${pathId(bookingId)}/checkout`, 'POST', { expectedRevision: revision }, key, revision);
      if (!checkout || checkout.isTest !== expectedIsTest || typeof checkout.message !== 'string' || !(checkout.url === null || typeof checkout.url === 'string')) throw new GatewayError('INVALID_CHECKOUT_RESPONSE', 'El servidor no confirmó un checkout real.', 502);
      if (checkout.url !== null) {
        let target: URL;
        try { target = new URL(checkout.url); } catch { throw new GatewayError('INVALID_CHECKOUT_URL', 'El enlace de pago no es válido.', 502); }
        if (target.protocol !== 'https:' || target.username || target.password || !allowedCheckoutOrigins.has(target.origin)) throw new GatewayError('CHECKOUT_ORIGIN_NOT_ALLOWED', 'El origen del enlace de pago no está autorizado en la configuración.', 502);
      }
      return checkout; // Crear o abrir checkout no modifica un estado de pago.
    },
    async acceptProposal(bookingId, revision, key) { await request(`/bookings/${pathId(bookingId)}/accept-proposal`, 'POST', { expectedRevision: revision }, key, revision); },
    async sendMessage(bookingId, text, key) { await request(`/bookings/${pathId(bookingId)}/messages`, 'POST', { text }, key); },
    async updateProfile(input: Pick<Customer, 'name' | 'phone' | 'locale'>) { await implicitMutation('/profile', { input }, key => request('/profile', 'PATCH', { input }, key)); },
    async markOnboardingEligible() { const input={onboardingRegistration:true};await implicitMutation('/profile',{input},key=>request('/profile','PATCH',{input},key)); },
    async writeOnboarding(version, status) {
      if(version!==1||!['completed','dismissed'].includes(status))throw new GatewayError('INVALID_ONBOARDING','Invalid onboarding preference.');
      const input={onboarding:{version,status}};await implicitMutation('/profile',{input},key=>request('/profile','PATCH',{input},key));
    },
    async adminAction(bookingId: string, revision: number, action: AdminAction, key: string) { await request(`/admin/bookings/${pathId(bookingId)}/actions`, 'POST', { action, expectedRevision: revision }, key, revision); },
    async saveCustomerNote(id: string, expectedRevision: number, text: string, key: string) { await request(`/admin/customers/${pathId(id)}/notes`, 'PATCH', { text, expectedRevision }, key, expectedRevision); },
    async cancellationQuote(id) { return request<CustomerCancellationQuote>(`/bookings/${pathId(id)}/cancellation-quote`); },
    async cancelBooking(id, revision, input, key) { await request(`/bookings/${pathId(id)}/cancel`, 'POST', { ...input, expectedRevision: revision }, key, revision); },
    async requestDateChange(id, revision, input, key) { await request(`/bookings/${pathId(id)}/date-requests`, 'POST', { ...input, expectedRevision: revision }, key, revision); },
    async accountSettings() { return request<AccountSettings>('/account'); },
    async updateAccountPreferences(expectedRevision, emailNotifications, key) { await request('/account/preferences','PATCH',{expectedRevision,emailNotifications},key,expectedRevision); },
    async deleteAccount(expectedRevision, confirmed, key) { const result=await request<AccountDeletionResult>('/account/delete','POST',{expectedRevision,confirmed},key,expectedRevision); if(!result||!['deleted','cleanup_pending','verification_required','preparing','verification_pending'].includes(result.status)||result.uid!==options.expectedUid&&options.expectedUid)throw new GatewayError('INVALID_SERVER_DATA','Invalid account deletion confirmation.',502); return result; },
    async signOut() { await options.signOut(); unresolvedKeys.clear(); },
  };
}
