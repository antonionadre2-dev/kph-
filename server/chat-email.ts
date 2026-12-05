import {chatBookingReference} from './chat-booking-reference.ts';
import crypto from 'node:crypto';
import { verifyResendWebhook } from './booking-webhooks.ts';
import { senderMailbox } from './booking-email-suppression.ts';
import { chatEmailLocale, renderChatEmail } from './chat-email-content.ts';
import {isConnectedChatEmailPolicy,isConnectedChatTransport,connectedChatRecipientAllowed,connectedChatSenderMatches,type ConnectedChatEmailPolicy} from './chat-email-connected-policy.ts';

export const CHAT_MAIL_JOBS = 'kraken_chat_email_jobs';
const CONVERSATIONS = 'kraken_chat_conversations', PRIVATE = 'kraken_chat_private', ROUTES = 'kraken_chat_reply_routes', CONTROL = 'kraken_chat_email_control';
export const CHAT_EMAIL_DELAY_MS = 10 * 60_000;
const TOKEN_LIFETIME_MS = 30 * 86_400_000;
const digest = (value: string) => crypto.createHash('sha256').update(value).digest('hex');
const validId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const clone = <T>(value: T): T => structuredClone(value);

export interface ChatEmailMessage {
  id: string; conversationId: string; ownerUid: string; author: 'admin' | 'customer' | 'system'; text: string;
  bookingId: string | null; bookingReference?:string; photos?:{id:string;width:number;height:number}[]; createdAt: string; sequence: number; channel: 'Web' | 'E-Mail'; locale: string;isTest?:boolean;
}
export interface ChatEmailJob {
  id: string; conversationId: string; messageId: string; sequence: number; audience: 'customer' | 'owner';
  dueAt: number; createdAt: number; status: 'queued' | 'processing' | 'sent' | 'cancelled' | 'unknown' | 'failed'; isTest: boolean;
  attempt?: number; claimId?: string; claimedAt?: number; finishedAt?: number; providerId?: string; reason?: string;
}
export interface ChatEmailTransaction { get(collection: string, id: string): Promise<any | null>; set(collection: string, id: string, value: any): void }
export interface ChatEmailStore {
  get(collection: string, id: string): Promise<any | null>;
  due(now: number, limit: number): Promise<ChatEmailJob[]>;
  pendingOwner(limit: number): Promise<ChatEmailJob[]>;
  transact<T>(work: (tx: ChatEmailTransaction) => Promise<T>): Promise<T>;
}
export class ChatEmailError extends Error {
  constructor(public code: string, public status = 400) { super(code); }
}

/** Called in the same transaction as the chat append. Historical/system events never mail. */
export function notificationJobForMessage(message: ChatEmailMessage): ChatEmailJob | null {
  if (message.author === 'system') return null;
  const now = Date.parse(message.createdAt);
  if (!validId(message.id) || !validId(message.conversationId) || !Number.isFinite(now) || !Number.isSafeInteger(message.sequence) || message.sequence < 1) throw new ChatEmailError('CHAT_MAIL_INVALID_MESSAGE');
  return { id: digest(`chat-mail-v1:${message.conversationId}:${message.id}`), conversationId: message.conversationId, messageId: message.id, sequence: message.sequence,
    audience: message.author === 'admin' ? 'customer' : 'owner', dueAt: now + CHAT_EMAIL_DELAY_MS, createdAt: now, status: 'queued', isTest: message.isTest!==false };
}

const sinks = new WeakSet<object>();
export interface ChatTestMail { id: string; to: string; replyTo?: string; subject: string; text: string; html: string; idempotencyKey: string; createdAt: number; headers?: Record<string, string> }
/** Deliberately has no HTTP/provider adapter. TEST can never call Resend by passing a key. */
export function createChatTestEmailSink(recipients: string[]) {
  const allowed = new Set(recipients.map(value => senderMailbox(value)).filter((value): value is string => Boolean(value)));
  if (!allowed.size || allowed.size !== recipients.length || [...allowed].some(value => !value.endsWith('.test'))) throw new ChatEmailError('CHAT_MAIL_TEST_RECIPIENT_REQUIRED', 503);
  const messages: ChatTestMail[] = [], accepted = new Map<string, string>();
  let nextFailure: 'definite' | 'unknown' | null = null;
  const sink = {
    kind: 'isolated-test-sink' as const,
    get messages() { return clone(messages); },
    failNext(kind: 'definite' | 'unknown') { nextFailure = kind; },
    async send(message: Omit<ChatTestMail, 'id'>) {
      if (!allowed.has(message.to) || !message.to.endsWith('.test')) throw Object.assign(new ChatEmailError('CHAT_MAIL_RECIPIENT_BLOCKED', 403), { definitelyNotSent: true });
      if (accepted.has(message.idempotencyKey)) return { id: accepted.get(message.idempotencyKey)! };
      if (nextFailure) {
        const kind = nextFailure; nextFailure = null;
        throw Object.assign(new ChatEmailError(kind === 'unknown' ? 'CHAT_MAIL_OUTCOME_UNKNOWN' : 'CHAT_MAIL_TEMPORARY_FAILURE', 503), { definitelyNotSent: kind === 'definite' });
      }
      const id = `test-mail-${digest(message.idempotencyKey).slice(0, 24)}`;
      accepted.set(message.idempotencyKey, id); messages.push({ ...clone(message), id }); return { id };
    },
  };
  sinks.add(sink); return sink;
}
export type ChatTestEmailSink = ReturnType<typeof createChatTestEmailSink>;
export interface ChatEmailTransport {send(message:Omit<ChatTestMail,'id'>):Promise<{id:string}>}

export function createChatReplyAddress(input: { conversationId: string; domain: string; secret: string; now: number; bookingId?:string|null }, connectedPolicy?:ConnectedChatEmailPolicy) {
  if (!validId(input.conversationId) || !(/^[a-z0-9.-]+\.test$/.test(input.domain)||isConnectedChatEmailPolicy(connectedPolicy)&&connectedPolicy.replyDomain===input.domain) || input.secret.length < 32 || !Number.isSafeInteger(input.now)) throw new ChatEmailError('CHAT_REPLY_CONFIG_REQUIRED', 503);
  if(input.bookingId!==undefined&&input.bookingId!==null&&!validId(input.bookingId))throw new ChatEmailError('CHAT_REPLY_CONFIG_REQUIRED',503);
  const routeId = digest(`chat-reply:${input.conversationId}${input.bookingId?':booking:'+input.bookingId:''}`).slice(0, 24), expiresAt = input.now + TOKEN_LIFETIME_MS;
  const value = `${routeId}-${expiresAt.toString(36)}`, signature = crypto.createHmac('sha256', input.secret).update(value).digest('hex').slice(0, 28);
  const local = `r-${value}-${signature}`;
  if (local.length > 64) throw new ChatEmailError('CHAT_REPLY_CONFIG_REQUIRED', 503);
  return { address: `${local}@${input.domain}`, routeId, expiresAt };
}
function verifyReplyAddress(address: string, domain: string, secret: string, now: number) {
  const [local, actualDomain] = address.split('@');
  if (actualDomain !== domain) throw new ChatEmailError('CHAT_REPLY_NOT_AUTHORIZED', 403);
  const parts = /^r-([a-f0-9]{24})-([a-z0-9]{1,10})-([a-f0-9]{28})$/.exec(local || '');
  if (!parts) throw new ChatEmailError('CHAT_REPLY_NOT_AUTHORIZED', 403);
  const expiresAt = Number.parseInt(parts[2], 36), expected = crypto.createHmac('sha256', secret).update(`${parts[1]}-${parts[2]}`).digest('hex').slice(0, 28);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= now || expiresAt > now + TOKEN_LIFETIME_MS || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(parts[3]))) throw new ChatEmailError('CHAT_REPLY_NOT_AUTHORIZED', 403);
  return { routeId: parts[1], expiresAt };
}

export interface ReceivedChatEmail {
  id: string; from: string; to: string[]; text?: string | null; html?: string | null;
  message_id?: string; headers?: Record<string, string>;
}
/** No HTML is persisted. Limit raw input before conversion; never silently truncate customer words. */
export function chatEmailPlainText(email: ReceivedChatEmail): string {
  if ((email.text?.length || 0) > 100_000 || (email.html?.length || 0) > 100_000) throw new ChatEmailError('CHAT_EMAIL_BODY_TOO_LARGE', 413);
  const plain = typeof email.text === 'string' && email.text.trim() ? email.text : (email.html || '').replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '').replace(/<\s*(?:br|\/p|\/div)\s*\/?\s*>/gi, '\n').replace(/<[^>]*>/g, '').replace(/&#(\d+);/g, (_, value) => {
    const n = Number(value); return n >= 32 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '';
  }).replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, key) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }[key]!));
  // Common quoted replies are omitted; opaque/raw email headers remain private.
  const text = plain.split(/\r?\n/).filter(line => !/^\s*>/.test(line)).join('\n').split(/\n(?:On .{1,180} wrote:|Am .{1,180} schrieb|El .{1,180} escribió:|Le .{1,180} a écrit\s*:)/i)[0].trim();
  if (!text || text.length > 2_000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text) || /<[^>]+>/.test(text)) throw new ChatEmailError('CHAT_EMAIL_INVALID_TEXT');
  return text;
}

export function createChatEmailService(options: {
  store: ChatEmailStore; sink: ChatEmailTransport; connectedPolicy?:ConnectedChatEmailPolicy; ownerEmail: string; ownerLocale?: 'es' | 'de'; origin: string;
  replyDomain: string; replySecret: string; webhookSecret?: string; clock?: () => number;
  fetchReceived?: (id: string) => Promise<ReceivedChatEmail>;
  verifyInboundSender?: (email: ReceivedChatEmail) => Promise<boolean>;
  identity?: (ownerUid: string) => Promise<{ uid: string; email: string; emailVerified: boolean; disabled?: boolean; name?: string }>;
  appendInbound?: (actor: any, key: string, input: any, internal: { channel: 'E-Mail' }) => Promise<any>;
}) {
  const { store, sink } = options, clock = options.clock || Date.now;
  const origin = new URL(options.origin);
  const connected=isConnectedChatEmailPolicy(options.connectedPolicy)?options.connectedPolicy:null;
  if(connected){
    if(!isConnectedChatTransport(connected,sink)||origin.origin!==connected.origin||options.ownerEmail!==connected.ownerEmail||options.replyDomain!==connected.replyDomain)throw new ChatEmailError('CHAT_MAIL_TEST_CONFIGURATION_REQUIRED',503);
  }else if (!sinks.has(sink) || options.connectedPolicy || !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname) || !/^https?:$/.test(origin.protocol) || origin.username || origin.password || origin.pathname !== '/' || !senderMailbox(options.ownerEmail)?.endsWith('.test')) throw new ChatEmailError('CHAT_MAIL_TEST_CONFIGURATION_REQUIRED', 503);
  const allowed=(email:unknown)=>connected?connectedChatRecipientAllowed(connected,email):Boolean(senderMailbox(email)?.endsWith('.test'));
  const senderMatches=(expected:unknown,sender:unknown)=>connected?connectedChatSenderMatches(connected,expected,sender):senderMailbox(expected)===sender;
  createChatReplyAddress({ conversationId: 'configuration-probe', domain: options.replyDomain, secret: options.replySecret, now: clock() },connected||undefined);

  async function claim(jobs: ChatEmailJob[], audience: 'customer' | 'owner') {
    return store.transact(async tx => {
      const now = clock(), control = audience === 'owner' ? await tx.get(CONTROL, 'owner') : null;
      if (control?.lastAttemptAt > now - CHAT_EMAIL_DELAY_MS) return null;
      const selected: Array<{ job: ChatEmailJob; message: ChatEmailMessage; contact: any }> = [];
      const changes: Array<{ id: string; value: any }> = [];
      for (const candidate of jobs.slice(0, 100)) {
        const job = await tx.get(CHAT_MAIL_JOBS, candidate.id) as ChatEmailJob | null;
        if (!job || job.status !== 'queued' || job.audience !== audience || job.isTest !== true || job.createdAt > now || audience === 'customer' && job.dueAt > now) continue;
        const conversation = await tx.get(CONVERSATIONS, job.conversationId), contact = await tx.get(PRIVATE, job.conversationId);
        const message = await tx.get(`${CONVERSATIONS}/${job.conversationId}/messages`, job.messageId) as ChatEmailMessage | null;
        const readSequence = audience === 'customer' ? conversation?.customerReadSequence : conversation?.adminReadSequence;
        const valid = conversation?.isTest === true && contact?.isTest === true && contact?.ownerUid === job.conversationId && message?.conversationId === job.conversationId && message?.sequence === job.sequence && message.author === (audience === 'customer' ? 'admin' : 'customer');
        if (!valid || Number(readSequence) >= job.sequence || audience === 'customer' && conversation.emailNotifications === false) {
          changes.push({ id: job.id, value: { ...job, status: 'cancelled', finishedAt: now, reason: !valid ? 'invalid_test_scope' : Number(readSequence) >= job.sequence ? 'already_read' : 'notifications_disabled' } }); continue;
        }
        if (typeof message.text !== 'string' || message.text.length > 2_000 || !allowed(contact.email)) {
          changes.push({ id: job.id, value: { ...job, status: 'cancelled', finishedAt: now, reason: 'invalid_test_recipient' } }); continue;
        }
        if(message.bookingId&&!message.bookingReference){const booking=await tx.get('kraken_bookings',message.bookingId);if(booking?.ownerUid===job.conversationId&&(booking.mode==='test'||booking.isTest===true||booking.dashboard?.isTest===true)&&chatBookingReference(booking.reference))message.bookingReference=booking.reference;}
        selected.push({ job, message, contact });
      }
      const claimId = digest(selected.map(row => row.job.id).sort().join(':'));
      for (const change of changes) tx.set(CHAT_MAIL_JOBS, change.id, change.value);
      if (!selected.length) return null;
      for (const row of selected) tx.set(CHAT_MAIL_JOBS, row.job.id, { ...row.job, status: 'processing', claimId, claimedAt: now, attempt: (row.job.attempt || 0) + 1 });
      if (audience === 'owner') tx.set(CONTROL, 'owner', { lastAttemptAt: now, claimId, isTest: true });
      const first = selected[0], bookingIds=new Set(selected.map(row=>row.message.bookingId||null)),bookingId=bookingIds.size===1?first.message.bookingId:null, reply = audience === 'customer' ? createChatReplyAddress({ conversationId: first.job.conversationId, domain: options.replyDomain, secret: options.replySecret, now,bookingId },connected||undefined) : null;
      if (reply) tx.set(ROUTES, reply.routeId, { ownerUid: first.job.conversationId, isTest: true, expiresAt: reply.expiresAt,bookingId,bookingReference:bookingId?chatBookingReference(first.message.bookingReference)||null:null });
      return { selected, claimId, reply, now };
    });
  }

  async function dispatch(jobs: ChatEmailJob[], audience: 'customer' | 'owner') {
    const claimed = await claim(jobs, audience); if (!claimed) return { sent: 0, cancelled: 0, unknown: 0 };
    const { selected, claimId, reply, now } = claimed, first = selected[0];
    const content = renderChatEmail({ audience, origin: origin.origin, locale: audience === 'owner' ? options.ownerLocale || 'es' : first.message.locale, messages: selected.map(row => ({ text: row.message.text, name: row.contact.name, bookingId: row.message.bookingId,bookingReference:chatBookingReference(row.message.bookingReference),photoCount:row.message.photos?.length||0 })) });
    let status: ChatEmailJob['status'] = 'sent', providerId: string | undefined, reason: string | undefined;
    try {
      const result = await sink.send({ ...content, to: audience === 'owner' ? options.ownerEmail : first.contact.email, ...(reply ? { replyTo: reply.address } : {}), idempotencyKey: `chat-test:${claimId}`, createdAt: now, headers: { 'Auto-Submitted': 'auto-generated', 'X-Kraken-Chat-Notification': '1' } });
      providerId = result.id;
    } catch (error: any) {
      status = error?.permanent === true ? 'cancelled' : error?.definitelyNotSent === true ? selected.every(row => (row.job.attempt || 0) < 2) ? 'queued' : 'failed' : 'unknown';
      reason = status === 'cancelled' ? 'permanent_test_recipient_or_provider_rejection' : status === 'unknown' ? 'outcome_unknown_do_not_resend' : status === 'queued' ? 'definitely_not_sent_retry' : 'retry_limit';
    }
    await store.transact(async tx => {
      const current = await Promise.all(selected.map(row => tx.get(CHAT_MAIL_JOBS, row.job.id)));
      selected.forEach((row, index) => {
        if (current[index]?.claimId !== claimId || current[index]?.status !== 'processing') return;
        tx.set(CHAT_MAIL_JOBS, row.job.id, { ...current[index], status, ...(status === 'queued' ? { dueAt: clock() + CHAT_EMAIL_DELAY_MS } : { finishedAt: clock() }), ...(providerId ? { providerId } : {}), ...(reason ? { reason } : {}) });
      });
      if (audience === 'owner') tx.set(CONTROL, 'owner', { lastAttemptAt: now, ...(status === 'sent' ? { lastSentAt: now } : {}), claimId, isTest: true });
    });
    return { sent: status === 'sent' ? 1 : 0, cancelled: 0, unknown: status === 'unknown' ? 1 : 0 };
  }

  return {
    mode: connected?'connected-test-resend' as const:'isolated-test-sink' as const,
    async runDue(limit = 50) {
      const due = await store.due(clock(), Math.max(1, Math.min(100, Math.floor(limit)))), result = { sent: 0, unknown: 0 };
      const customers = new Map<string, ChatEmailJob[]>();
      for (const job of due) if (job.audience === 'customer') customers.set(job.conversationId, [...(customers.get(job.conversationId) || []), job]);
      for (const jobs of customers.values()) { const done = await dispatch(jobs, 'customer'); result.sent += done.sent; result.unknown += done.unknown; }
      if (due.some(job => job.audience === 'owner')) { const done = await dispatch(await store.pendingOwner(100), 'owner'); result.sent += done.sent; result.unknown += done.unknown; }
      return { ...result, mode: connected?'connected-test-resend' as const:'isolated-test-sink' as const };
    },
    async receive(raw: Buffer, headers: Record<string, string>) {
      if (!options.webhookSecret || !options.fetchReceived || !options.identity || !options.appendInbound || !options.verifyInboundSender) throw new ChatEmailError('CHAT_RECEIVING_NOT_CONFIGURED', 503);
      const { event } = verifyResendWebhook(raw, headers, options.webhookSecret);
      if (event.type !== 'email.received') return { received: true, ignored: true };
      const data = event.data;
      if (!data || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(data.email_id) || !Array.isArray(data.to) || data.to.length !== 1) throw new ChatEmailError('CHAT_EMAIL_INVALID_EVENT');
      const sender = senderMailbox(data.from), recipient = senderMailbox(data.to[0]);
      if (!(connected?connectedChatSenderMatches(connected,options.ownerEmail,sender):sender?.endsWith('.test')) || !recipient) throw new ChatEmailError('CHAT_REPLY_NOT_AUTHORIZED', 403);
      const route = verifyReplyAddress(recipient, options.replyDomain, options.replySecret, clock());
      const mapping = await store.get(ROUTES, route.routeId);
      if (!mapping || mapping.isTest !== true || !validId(mapping.ownerUid)) throw new ChatEmailError('CHAT_REPLY_NOT_AUTHORIZED', 403);
      const contact = await store.get(PRIVATE, mapping.ownerUid), conversation = await store.get(CONVERSATIONS, mapping.ownerUid), identity = await options.identity(mapping.ownerUid);
      if (!contact || contact.isTest !== true || conversation?.isTest !== true || contact.ownerUid !== mapping.ownerUid || !senderMatches(contact.email,sender) || identity.uid !== mapping.ownerUid || identity.disabled || identity.emailVerified !== true || !senderMatches(identity.email,sender)) throw new ChatEmailError('CHAT_REPLY_NOT_AUTHORIZED', 403);
      const email = await options.fetchReceived(data.email_id);
      if (email.id !== data.email_id || senderMailbox(email.from) !== sender || !Array.isArray(email.to) || email.to.length !== 1 || senderMailbox(email.to[0]) !== recipient || !await options.verifyInboundSender(email)) throw new ChatEmailError('CHAT_REPLY_NOT_AUTHORIZED', 403);
      if (email.text !== undefined && email.text !== null && typeof email.text !== 'string' || email.html !== undefined && email.html !== null && typeof email.html !== 'string' || email.headers && (typeof email.headers !== 'object' || Array.isArray(email.headers) || Object.entries(email.headers).some(([key, value]) => key.length > 200 || typeof value !== 'string' || value.length > 16_384))) throw new ChatEmailError('CHAT_EMAIL_INVALID_EVENT');
      const mailHeaders = Object.fromEntries(Object.entries(email.headers || {}).map(([key, value]) => [key.toLowerCase(), value]));
      if (mailHeaders['auto-submitted'] && mailHeaders['auto-submitted'].toLowerCase() !== 'no' || /^(?:bulk|list|junk)$/i.test(mailHeaders.precedence || '') || mailHeaders['x-kraken-chat-notification']) return { received: true, ignored: true };
      let bookingId:string|null=null;if(mapping.bookingId!==undefined&&mapping.bookingId!==null){if(!validId(mapping.bookingId))throw new ChatEmailError('CHAT_REPLY_NOT_AUTHORIZED',403);const booking=await store.get('kraken_bookings',mapping.bookingId);if(booking?.ownerUid!==mapping.ownerUid||!(booking.mode==='test'||booking.isTest===true||booking.dashboard?.isTest===true)||mapping.bookingReference&&chatBookingReference(booking.reference)!==mapping.bookingReference)throw new ChatEmailError('CHAT_REPLY_NOT_AUTHORIZED',403);bookingId=mapping.bookingId;}
      const text = chatEmailPlainText(email), key = `email_${digest(data.email_id)}`;
      const locale = chatEmailLocale(conversation.locale);
      const result = await options.appendInbound({ uid: identity.uid, email: connected?senderMailbox(identity.email)!:sender, name: identity.name || contact.name || sender.split('@')[0], verified: true, admin: false, locale }, key, { conversationId: mapping.ownerUid, text, locale,...(bookingId?{bookingId}:{}) }, { channel: 'E-Mail' });
      return { received: true, messageId: result?.id || result?.data?.id || null };
    },
  };
}
