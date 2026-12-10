import assert from 'node:assert/strict';
import test from 'node:test';
import {readBookingTestEmailPolicy} from '../server/booking-test-email-policy.ts';

const projectId = 'kraken-chat-test';
const origin = 'https://kpfm-chat-test-20261203.vercel.app';
const mailbox = 'antonionadre2@gmail.com';
const alias = 'antonionadre2+kraken-chat-test@gmail.com';
const database = {projectId, databaseId: '(default)'};
const fakeKey = 're_' + 'fixture-test-not-a-secret';
const environment = (): NodeJS.ProcessEnv => ({
  VERCEL: '1',
  VERCEL_ENV: 'preview',
  KRAKEN_BOOKING_TEST_EMAIL_ENABLED: 'true',
  KRAKEN_BOOKING_TEST_RESEND_SEND_API_KEY: fakeKey,
  KRAKEN_BOOKING_TEST_EMAIL_FROM: 'Kraken PFM <test@mail.krakenpfm.ch>',
  KRAKEN_CHAT_TEST_ENABLED: 'true',
  KRAKEN_CHAT_TEST_ORIGIN: origin,
  KRAKEN_CHAT_TEST_PROJECT_ID: projectId,
  KRAKEN_CHAT_TEST_DATABASE_ID: database.databaseId,
  KRAKEN_CHAT_TEST_ALLOWED_EMAILS: JSON.stringify([mailbox, alias]),
  APP_URL: origin,
  BOOKING_FIREBASE_PROJECT_ID: projectId,
  BOOKING_FIREBASE_DATABASE_ID: database.databaseId,
  BOOKING_ENABLED: 'true',
  BOOKING_TOKEN_SECRET: 'test-only-secret-for-configuration-validation',
  PAYREXX_MODE: 'test',
  FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
    type: 'service_account',
    project_id: projectId,
    client_email: `fixture@${projectId}.iam.gserviceaccount.com`,
    private_key: '-----BEGIN PRIVATE KEY-----\nsynthetic-fixture\n-----END PRIVATE KEY-----',
  }),
});

test('booking TEST mail uses only the dedicated key, Kraken sender and approved addresses', () => {
  const policy = readBookingTestEmailPolicy(environment(), database);
  assert.ok(policy);
  assert.equal(policy.apiKey, fakeKey);
  assert.equal(policy.from, 'Kraken PFM TEST <test@mail.krakenpfm.ch>');
  for (const email of [mailbox, alias, ` ${alias.toUpperCase()} `]) assert.equal(policy.allowsRecipient(email), true);
  for (const email of ['other@example.test', 'antonionadre2+unknown@gmail.com', `Fixture <${mailbox}>`, `${alias}\n`, [alias], null]) {
    assert.equal(policy.allowsRecipient(email), false);
  }
  const restricted = readBookingTestEmailPolicy({...environment(), KRAKEN_CHAT_TEST_ALLOWED_EMAILS: JSON.stringify([alias])}, database);
  assert.ok(restricted);
  assert.equal(restricted.allowsRecipient(mailbox), false);
});

test('booking TEST mail can reuse the preview send key without ever falling back to its receive key', () => {
  const env = {
    ...environment(),
    KRAKEN_BOOKING_TEST_RESEND_SEND_API_KEY: undefined,
    KRAKEN_BOOKING_TEST_EMAIL_FROM: undefined,
    KRAKEN_CHAT_TEST_EMAIL_ENABLED: 'true',
    KRAKEN_CHAT_TEST_RESEND_SEND_API_KEY: fakeKey,
    KRAKEN_CHAT_TEST_RESEND_RECEIVE_API_KEY: 're_fixture-cannot-use-receive-only',
    KRAKEN_CHAT_TEST_EMAIL_FROM: 'Kraken PFM TEST <test@krakenpfm.ch>',
  };
  assert.equal(readBookingTestEmailPolicy(env, database)?.apiKey, fakeKey);
  assert.equal(readBookingTestEmailPolicy({...env, KRAKEN_CHAT_TEST_EMAIL_ENABLED: 'false'}, database), null);
  assert.equal(readBookingTestEmailPolicy({...env, KRAKEN_CHAT_TEST_RESEND_SEND_API_KEY: undefined}, database), null);
  assert.equal(readBookingTestEmailPolicy({...env, KRAKEN_BOOKING_TEST_EMAIL_FROM: env.KRAKEN_CHAT_TEST_EMAIL_FROM}, database), null);
  assert.equal(readBookingTestEmailPolicy({...env, KRAKEN_CHAT_TEST_RESEND_SEND_API_KEY: env.KRAKEN_CHAT_TEST_RESEND_RECEIVE_API_KEY}, database), null);
});

test('booking TEST mail stays off on unsupported hosts, databases, recipients and credentials', () => {
  const cases: NodeJS.ProcessEnv[] = [
    {KRAKEN_BOOKING_TEST_EMAIL_ENABLED: undefined},
    {VERCEL: undefined},
    {VERCEL_ENV: 'production'},
    {VERCEL_ENV: 'development'},
    {KRAKEN_CHAT_TEST_ENABLED: 'false'},
    {APP_URL: 'https://krakenpfm.ch', KRAKEN_CHAT_TEST_ORIGIN: 'https://krakenpfm.ch'},
    {APP_URL: 'https://other-preview.vercel.app', KRAKEN_CHAT_TEST_ORIGIN: 'https://other-preview.vercel.app'},
    {PAYREXX_MODE: 'live'},
    {PAYREXX_INSTANCE: 'krakenpfm'},
    {RESEND_API_KEY: fakeKey},
    {RESEND_SCHEDULING_API_KEY: fakeKey},
    {FIREBASE_SERVICE_ACCOUNT_JSON: 'malformed'},
    {KRAKEN_CHAT_TEST_ALLOWED_EMAILS: JSON.stringify([mailbox, 'other@example.test'])},
    {KRAKEN_CHAT_TEST_ALLOWED_EMAILS: 'malformed'},
    {KRAKEN_BOOKING_TEST_RESEND_SEND_API_KEY: undefined},
    {KRAKEN_BOOKING_TEST_RESEND_SEND_API_KEY: 're_not-valid'},
    {KRAKEN_BOOKING_TEST_EMAIL_FROM: 'Other <test@krakenpfm.ch>'},
    {KRAKEN_BOOKING_TEST_EMAIL_FROM: 'Kraken PFM <test@not-krakenpfm.ch>'},
    {KRAKEN_BOOKING_TEST_EMAIL_FROM: 'Kraken PFM <test@krakenpfm.ch.example.test>'},
    {KRAKEN_BOOKING_TEST_EMAIL_FROM: 'Kraken PFM <test@krakenpfm.ch>\nBcc: other@example.test'},
  ];
  for (const invalid of cases) assert.equal(readBookingTestEmailPolicy({...environment(), ...invalid}, database), null);
  assert.equal(readBookingTestEmailPolicy(environment(), {projectId: 'vivid-kite-477020-h6', databaseId: '(default)'}), null);
  assert.equal(readBookingTestEmailPolicy(environment(), {projectId, databaseId: 'wrong'}), null);
});
