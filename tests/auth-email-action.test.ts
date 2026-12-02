import test from 'node:test';
import assert from 'node:assert/strict';
import type { Auth } from 'firebase/auth';
import { cleanKrakenEmailActionUrl, completeKrakenEmailAction, emailActionErrorKey, inspectKrakenEmailAction, parseKrakenEmailAction, passwordActionError, type EmailActionSdk } from '../src/auth/email-action.ts';
import { EMAIL_ACTION_COPY, emailActionText } from '../src/auth/email-action-copy.ts';
const key = 'same-project-public-key', code = 'synthetic-code-0123456789';
const link = (mode = 'resetPassword', extra = '') => `https://krakenpfm.ch/auth/action?mode=${mode}&oobCode=${code}&apiKey=${key}${extra}`;
const auth = {} as Auth;
function fixture(operation = 'VERIFY_EMAIL') {
  const calls: unknown[][] = [];
  const sdk = {
    async verifyPasswordResetCode(...args: unknown[]) { calls.push(['inspect-reset', ...args]); return 'fixture@example.test'; },
    async checkActionCode(...args: unknown[]) { calls.push(['inspect-action', ...args]); return { operation, data: { email: 'fixture@example.test' } }; },
    async confirmPasswordReset(...args: unknown[]) { calls.push(['confirm-reset', ...args]); },
    async applyActionCode(...args: unknown[]) { calls.push(['apply-action', ...args]); },
  } as unknown as EmailActionSdk;
  return { calls, sdk };
}

await import('./helpers/load-account-locales.mjs');

test('email actions accept supported modes, bounded opaque codes and this configured project', () => {
  for (const mode of ['resetPassword', 'verifyEmail', 'recoverEmail']) assert.equal(parseKrakenEmailAction(link(mode), key)?.mode, mode);
  for (const href of [link('signIn'), link() + '&mode=verifyEmail', link() + '&oobCode=another-code', link() + '&apiKey=other', link().replace(key, 'foreign-project'), link() + '&tenantId=foreign', link().replace(code, 'too-short'), link().replace(code, 'a'.repeat(2049)), link().replace(code, '%0Aunsafe-code-0123456789'), 'invalid']) assert.equal(parseKrakenEmailAction(href, key), null);
  assert.ok(parseKrakenEmailAction(link().replace('&apiKey=' + key, ''), key));
});

test('six locales survive normalization without forwarding an arbitrary continuation', () => {
  for (const language of ['de', 'en', 'es', 'pt', 'it', 'fr']) {
    const href = link('resetPassword', '&lang=' + language + '&continueUrl=' + encodeURIComponent('https://outside.invalid/steal?oobCode=secret'));
    const action = parseKrakenEmailAction(href, key)!;
    assert.equal(action.language, language);
    assert.deepEqual(Object.keys(action), ['mode', 'code', 'language']);
    assert.equal(cleanKrakenEmailActionUrl(href, language), (language === 'de' ? '' : '/' + language) + '/auth/action');
    for (const copyKey of Object.keys(EMAIL_ACTION_COPY)) assert.ok(emailActionText(language, copyKey as keyof typeof EMAIL_ACTION_COPY).length > 0);
  }
  assert.equal(parseKrakenEmailAction(link('resetPassword', '&lang=de-CH'), key)?.language, 'de');
  assert.equal(parseKrakenEmailAction(link().replace('/auth/action', '/fr/auth/action'), key)?.language, 'fr');
  assert.equal(parseKrakenEmailAction(link('resetPassword', '&lang=unknown'), key, 'it')?.language, 'it');
  assert.equal(emailActionText('unknown', 'resetTitle'), emailActionText('de', 'resetTitle'));
});

test('inspection reads metadata without consuming verification, recovery or password actions', async () => {
  for (const [mode, operation] of [['verifyEmail', 'VERIFY_EMAIL'], ['recoverEmail', 'RECOVER_EMAIL']]) {
    const { calls, sdk } = fixture(operation), action = parseKrakenEmailAction(link(mode), key)!;
    assert.deepEqual(await inspectKrakenEmailAction(auth, sdk, action), { email: 'fixture@example.test' });
    assert.deepEqual(calls.map(call => call[0]), ['inspect-action']);
    assert.equal(calls[0][2], code);
  }
  const { calls, sdk } = fixture();
  await inspectKrakenEmailAction(auth, sdk, parseKrakenEmailAction(link(), key)!);
  assert.deepEqual(calls.map(call => call[0]), ['inspect-reset']);
});

test('explicit verification rechecks the operation before applying, without changing a session', async () => {
  const { calls, sdk } = fixture();
  await completeKrakenEmailAction(auth, sdk, parseKrakenEmailAction(link('verifyEmail'), key)!);
  assert.deepEqual(calls.map(call => call[0]), ['inspect-action', 'apply-action']);
  const wrong = fixture('RECOVER_EMAIL');
  await assert.rejects(completeKrakenEmailAction(auth, wrong.sdk, parseKrakenEmailAction(link('verifyEmail'), key)!), { code: 'auth/invalid-action-code' });
  assert.deepEqual(wrong.calls.map(call => call[0]), ['inspect-action']);
  assert.equal('signInWithEmailAndPassword' in sdk, false);
});

test('invalid passwords cannot consume a reset; explicit submit preserves provider failures', async () => {
  const action = parseKrakenEmailAction(link(), key)!, { calls, sdk } = fixture();
  for (const [password, confirmation, expected] of [['short', 'short', 'weakPassword'], ['a'.repeat(4097), 'a'.repeat(4097), 'weakPassword'], ['valid-long-password', 'different-long-password', 'passwordMismatch']]) {
    assert.equal(passwordActionError(password, confirmation), expected);
    await assert.rejects(completeKrakenEmailAction(auth, sdk, action, password, confirmation), { actionError: expected });
  }
  assert.equal(calls.length, 0);
  await completeKrakenEmailAction(auth, sdk, action, 'valid-long-password', 'valid-long-password');
  assert.deepEqual(calls[0], ['confirm-reset', auth, code, 'valid-long-password']);
  const expired = Object.assign(new Error('Private provider content'), { code: 'auth/expired-action-code' });
  await assert.rejects(completeKrakenEmailAction(auth, { ...sdk, async confirmPasswordReset() { throw expired; } }, action, 'valid-long-password', 'valid-long-password'), error => error === expired);
});

test('provider failures select fixed copy without exposing credentials or account existence', () => {
  for (const code of ['auth/invalid-action-code', 'auth/expired-action-code', 'auth/user-not-found', 'auth/user-disabled', 'auth/invalid-api-key']) assert.equal(emailActionErrorKey({ code, message: 'private-value' }), 'invalidLink');
  assert.equal(emailActionErrorKey({ code: 'auth/network-request-failed' }), 'network');
  assert.equal(emailActionErrorKey({ code: 'auth/too-many-requests' }), 'tooMany');
  assert.equal(emailActionErrorKey({ code: 'auth/password-does-not-meet-requirements' }), 'weakPassword');
  assert.equal(emailActionErrorKey({ code: 'unknown', message: code }), 'unavailable');
});
