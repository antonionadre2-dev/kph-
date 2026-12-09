import {senderMailbox} from './booking-email-suppression.ts';
import {assertChatCloudTestDatabase,readChatCloudTestServerConfig} from './chat-test-config.ts';

const previewOrigin = 'https://kpfm-chat-test-20261203.vercel.app';
const approvedRecipients = new Set([
  'antonionadre2@gmail.com',
  'antonionadre2+kraken-chat-test@gmail.com',
]);

interface BookingTestEmailPolicy {
  readonly apiKey: string;
  readonly from: string;
  allowsRecipient(email: unknown): boolean;
}

/** Booking mail in the connected TEST preview never inherits a Live transport. */
export function readBookingTestEmailPolicy(
  env: NodeJS.ProcessEnv,
  database: {projectId?: string; databaseId?: string},
): BookingTestEmailPolicy | null {
  if (env.KRAKEN_BOOKING_TEST_EMAIL_ENABLED !== 'true' || env.VERCEL !== '1' || env.VERCEL_ENV !== 'preview') return null;

  try {
    const config = readChatCloudTestServerConfig(env);
    if (!config || config.origin !== previewOrigin || config.allowedEmails.some(email => !approvedRecipients.has(email))) return null;
    assertChatCloudTestDatabase(config, database);

    const reuseChatSender = env.KRAKEN_CHAT_TEST_EMAIL_ENABLED === 'true'
      && env.KRAKEN_BOOKING_TEST_RESEND_SEND_API_KEY === undefined && env.KRAKEN_BOOKING_TEST_EMAIL_FROM === undefined;
    const apiKey = reuseChatSender ? env.KRAKEN_CHAT_TEST_RESEND_SEND_API_KEY : env.KRAKEN_BOOKING_TEST_RESEND_SEND_API_KEY;
    const sender = reuseChatSender ? env.KRAKEN_CHAT_TEST_EMAIL_FROM : env.KRAKEN_BOOKING_TEST_EMAIL_FROM;
    if (!apiKey || !/^re_[A-Za-z0-9_-]{20,200}$/.test(apiKey) || apiKey === env.KRAKEN_CHAT_TEST_RESEND_RECEIVE_API_KEY
      || !sender || !/^Kraken PFM(?: TEST)? <[^<>]+>$/.test(sender)) return null;
    const address = senderMailbox(sender);
    const domain = address?.split('@')[1];
    if (!domain || (domain !== 'krakenpfm.ch' && !domain.endsWith('.krakenpfm.ch'))) return null;

    const allowed = new Set(config.allowedEmails);
    return Object.freeze({
      apiKey,
      from: `Kraken PFM TEST <${address}>`,
      allowsRecipient(email: unknown) {
        const mailbox = senderMailbox(email);
        return typeof email === 'string' && mailbox === email.trim().toLowerCase() && allowed.has(mailbox);
      },
    });
  } catch {
    return null;
  }
}
