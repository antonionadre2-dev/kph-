import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
registerHooks({ load(url, context, nextLoad) { return url.endsWith('.css') ? { format: 'module', source: 'export {};', shortCircuit: true } : nextLoad(url, context); } });
await import('./helpers/load-account-locales.mjs');
const { AccountAuthView, accountReturnPath, cleanAccountAccessUrl, fetchAccountAccess } = await import('../components/account/AccountAuthPage.tsx');
const { I18nProvider } = await import('../i18n.ts');
const { accountText } = await import('../components/account/copy.ts');
const { signInHelpText } = await import('../src/auth/sign-in-help.ts');

function render(mode, locale = 'de', extra = {}) {
  return renderToStaticMarkup(React.createElement(I18nProvider, { initialLanguage: locale }, React.createElement(AccountAuthView, { mode, onNavigate() { throw Error('No navigation during render'); }, ...extra })));
}
test('access screens render six locales with real forms and retain guest booking navigation', () => {
  for (const locale of ['de', 'en', 'es', 'fr', 'it', 'pt']) for (const mode of ['login', 'register', 'customer-access']) {
    const html = render(mode, locale);
    assert.ok(html.includes(accountText(locale, mode === 'register' ? 'registerTitle' : mode === 'login' ? 'loginTitle' : 'recoverTitle')));
    assert.ok(html.includes(accountText(locale, 'guest')));
    assert.match(html, new RegExp(`href="${locale === 'de' ? '' : '/' + locale}/offerte"`));
    assert.doesNotMatch(html, /Eventos TEST|Explorar con datos TEST|role-switch/);
  }
});
test('unconfigured email access stays disabled and does not claim an email was sent', () => {
  const html = render('customer-access', 'en', { accessEnabled: false });
  assert.match(html, /Email-link access is not configured yet/);
  assert.match(html, /<button type="submit"[^>]+disabled=""/);
  assert.doesNotMatch(html, /will receive the next steps/);
  assert.doesNotMatch(html, /type="password"/);
});
test('password recovery is a separate email-only form with neutral copy and a way back in all six languages', () => {
  for (const locale of ['de','en','es','pt','it','fr']) {
    const html = render('login', locale, { passwordReset: true, email: 'fixture@example.test', notice: signInHelpText(locale, 'resetNotice') });
    assert.ok(html.includes(signInHelpText(locale, 'resetTitle')));
    assert.ok(html.includes(signInHelpText(locale, 'resetSubmit')));
    assert.ok(html.includes(signInHelpText(locale, 'backToLogin')));
    assert.match(html,/type="email"/);
    assert.doesNotMatch(html,/type="password"|autocomplete="new-password"|href="[^\"]*\/customer-access"/);
    assert.ok(!html.includes(accountText(locale,'googleSignIn')));
  }
});
test('login offers password help and only exposes email-link navigation when its server config is enabled', () => {
  const html = render('login', 'es', { accessEnabled: false });
  assert.ok(html.includes(signInHelpText('es', 'forgot')));
  assert.ok(html.includes(signInHelpText('es', 'show')));
  assert.doesNotMatch(html,/href="\/es\/customer-access"/);
  assert.match(render('login','es',{accessEnabled:true}),/href="\/es\/customer-access"/);
});
test('a valid email link offers explicit address verification even if requesting fresh links is disabled', () => {
  const html = render('customer-access', 'es', { hasAccessLink: true, accessEnabled: false });
  assert.match(html, /Confirmar correo y continuar/);
  assert.match(html, /correo al que se envió este enlace/);
  assert.doesNotMatch(html, /<button type="submit"[^>]+disabled=""/);
  assert.doesNotMatch(html, /oobCode|continueUrl|secret-capability/);
});
test('busy access prevents a second action while showing a useful loading state', () => {
  const html = render('register', 'fr', { busy: true, name: 'Local fixture', email: 'fixture@example.test' });
  assert.match(html, /aria-busy="true"/);
  assert.match(html, /Un instant…/);
  assert.match(html, /autocomplete="new-password"/i);
  assert.match(html, /<button type="button"[^>]+disabled=""/);
  assert.match(html, /value="Local fixture"/);
});
test('Google preparation disables only its own action in all six languages', () => {
  for (const locale of ['de', 'en', 'es', 'pt', 'it', 'fr']) for (const mode of ['login', 'register']) {
    const html = render(mode, locale, {
      googlePreparing: true, email: 'saved@example.test', password: 'Synthetic password',
      onGoogleLogin() { throw Error('Rendering must not open Google'); },
    });
    const googleButton = html.match(/<button\b(?=[^>]*\bclass="ka-button ka-google")[^>]*>[\s\S]*?<\/button>/)?.[0];
    assert.ok(googleButton, locale + ' ' + mode);
    assert.match(googleButton, /\bdisabled=""/);
    assert.match(googleButton, /aria-busy="true"/);
    assert.ok(googleButton.includes(accountText(locale, 'googleSignIn')));
    for (const name of ['email', 'password']) {
      const input = html.match(new RegExp('<input\\b[^>]*\\bname="' + name + '"[^>]*>'))?.[0];
      assert.ok(input, name + ' remains present');
      assert.doesNotMatch(input, /\bdisabled=/);
    }
    const submit = html.match(/<button\b(?=[^>]*\btype="submit")[^>]*>/)?.[0];
    assert.ok(submit); assert.doesNotMatch(submit, /\bdisabled=/);
    assert.doesNotMatch(html, /vivid-kite|firebaseapp\.com|access_token|oauthClientId/);
  }
});
test('a failed Google SDK offers a localized retry while password access retains its fields', () => {
  for (const locale of ['de', 'en', 'es', 'pt', 'it', 'fr']) for (const mode of ['login', 'register']) {
    const error = signInHelpText(locale, 'network');
    const html = render(mode, locale, {
      googlePrepareFailed: true, email: 'saved@example.test', password: 'Synthetic password', error,
      onGoogleLogin() { throw Error('Rendering must not retry Google'); },
    });
    const googleButton = html.match(/<button\b(?=[^>]*\bclass="ka-button ka-google")[^>]*>[\s\S]*?<\/button>/)?.[0];
    assert.ok(googleButton, locale + ' ' + mode);
    assert.doesNotMatch(googleButton, /\bdisabled=/);
    assert.match(googleButton, /aria-busy="false"/);
    assert.ok(googleButton.includes(accountText(locale, 'retry')));
    assert.match(html, /value="saved@example\.test"/);
    assert.match(html, /value="Synthetic password"/);
    assert.match(html, new RegExp('autocomplete="' + (mode === 'register' ? 'new-password' : 'current-password') + '"', 'i'));
    const form = html.match(/<form\b[^>]*>[\s\S]*?<\/form>/)?.[0];
    assert.ok(form); assert.match(form, /aria-busy="false"/);
    assert.doesNotMatch(form, /\bdisabled=/);
    assert.ok(form.includes(error.replaceAll('&', '&amp;').replaceAll("'", '&#x27;')));
    assert.doesNotMatch(html, /vivid-kite|firebaseapp\.com|access_token|oauthClientId/);
  }
});
test('form errors retain supplied fields and treat messages as plain text', () => {
  const html = render('register', 'en', { name: 'Saved local name', email: 'saved@example.test', error: '<img src=x onerror=alert(1)>' });
  assert.match(html, /value="Saved local name"/); assert.match(html, /value="saved@example.test"/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(html, /<img src=x/);
});
test('auth redirects are limited to known private routes', () => {
  assert.equal(accountReturnPath('/admin'), '/admin'); assert.equal(accountReturnPath('/dashboard'), '/dashboard');
  for (const path of ['https://example.invalid', '//example.invalid', '/admin?redirect=elsewhere', '/es/admin', null, '__proto__']) assert.equal(accountReturnPath(path), '/dashboard');
});
test('consumed Firebase link parameters are removed while the selected language remains', () => {
  const cleaned = cleanAccountAccessUrl('https://krakenpfm.ch/es/customer-access?lang=es&mode=signIn&oobCode=secret-capability&apiKey=public-config&continueUrl=https%3A%2F%2Fexample.invalid&languageCode=es&tenantId=tenant&link=secret-link&deep_link_id=secret#home');
  assert.equal(cleaned, '/es/customer-access?lang=es#home');
});
test('email access transport preserves session, cancellation and idempotency while using origin-only referrers', async () => {
  const original = globalThis.fetch, calls = [], controller = new AbortController();
  globalThis.fetch = async (path, options) => { calls.push({ path, options }); return new Response(JSON.stringify({ data: { accepted: true } }), { status: 200, headers: { 'Content-Type': 'application/json' } }); };
  try {
    await fetchAccountAccess('/api/kraken-dashboard/access/config', { headers: { Accept: 'application/json' }, signal: controller.signal });
    await fetchAccountAccess('/api/booking/config', { signal: controller.signal });
    const body = JSON.stringify({ email: 'fixture@example.test', locale: 'es' }), headers = { 'Content-Type': 'application/json', 'Idempotency-Key': 'synthetic-idempotency-key' };
    await fetchAccountAccess('/api/kraken-dashboard/access-requests', { method: 'POST', body, headers, signal: controller.signal });
    assert.deepEqual(calls.map(call => call.path), ['/api/kraken-dashboard/access/config', '/api/booking/config', '/api/kraken-dashboard/access-requests']);
    for (const { options } of calls) {
      assert.equal(options.credentials, 'same-origin'); assert.equal(options.cache, 'no-store'); assert.equal(options.redirect, 'error');
      // Older browsers still need the real first-party Origin; strict-origin never includes a link path/query in Referer.
      assert.equal(options.referrerPolicy, 'strict-origin'); assert.equal(options.signal, controller.signal);
    }
    assert.equal(calls[2].options.method, 'POST'); assert.equal(calls[2].options.body, body); assert.deepEqual(calls[2].options.headers, headers);
  } finally { globalThis.fetch = original; }
});
