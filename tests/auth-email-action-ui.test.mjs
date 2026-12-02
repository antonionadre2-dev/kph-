import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
registerHooks({ load(url, context, nextLoad) { return url.endsWith('.css') ? { format: 'module', source: 'export {};', shortCircuit: true } : nextLoad(url, context); } });
await import('./helpers/load-account-locales.mjs');
const { KrakenAuthActionView } = await import('../components/account/KrakenAuthActionPage.tsx');
const { I18nProvider } = await import('../i18n.ts');
const { emailActionText } = await import('../src/auth/email-action-copy.ts');
const render = (language, props = {}) => renderToStaticMarkup(React.createElement(I18nProvider, { initialLanguage: language }, React.createElement(KrakenAuthActionView, { ready: true, ...props, onSubmit() { throw Error('Rendering cannot mutate an account'); } })));

test('six-language branded password forms expose no capability, external action or project identifier', () => {
  for (const language of ['de', 'en', 'es', 'pt', 'it', 'fr']) {
    const html = render(language);
    assert.equal((html.match(/<h1\b/g) || []).length, 1);
    assert.ok(html.includes(emailActionText(language, 'resetTitle')));
    assert.ok(html.includes(emailActionText(language, 'confirm')));
    assert.match(html, /alt="Kraken"/);
    assert.match(html, /Properties &amp;/);
    assert.equal((html.match(/type="password"/g) || []).length, 2);
    assert.equal((html.match(/autoComplete="new-password"/gi) || []).length, 2);
    assert.match(html, /minLength="8"/i);
    assert.match(html, new RegExp('href="' + (language === 'de' ? '' : '/' + language) + '/login"'));
    assert.doesNotMatch(html, /vivid-kite|oobCode|apiKey|continueUrl|<form[^>]+action=/);
  }
});

test('verification and recovery require an explicit button and never show password fields', () => {
  for (const mode of ['verifyEmail', 'recoverEmail']) for (const language of ['de', 'en', 'es', 'pt', 'it', 'fr']) {
    const html = render(language, { mode, email: 'fixture@example.test' });
    assert.ok(html.includes(emailActionText(language, mode === 'verifyEmail' ? 'verify' : 'recover')));
    assert.match(html, /fixture@example.test/);
    assert.match(html, /<button type="button" class="button full-width"/);
    assert.doesNotMatch(html, /type="password"|<form/);
  }
});

test('expired actions offer clean login navigation instead of an enabled submission', () => {
  const html = render('es', { error: 'invalidLink' });
  assert.ok(html.includes(emailActionText('es', 'invalidTitle')));
  assert.match(html, /role="alert"/);
  assert.match(html, /href="\/es\/login"/);
  assert.doesNotMatch(html, /<form|type="submit"|confirmPasswordReset|oobCode/);
});

test('loading, validation, busy and success states announce progress and remove password inputs on success', () => {
  assert.match(render('en', { loading: true, ready: false }), /role="status"/);
  assert.match(render('en', { busy: true }), /aria-busy="true"/);
  assert.match(render('en', { busy: true }), /type="submit" disabled=""/);
  const mismatch = render('es', { error: 'passwordMismatch' });
  assert.match(mismatch, /aria-invalid="true"/);
  assert.match(mismatch, /aria-describedby="auth-action-error"/);
  assert.match(mismatch, /role="alert"/);
  const done = render('en', { ready: false, done: true });
  assert.ok(done.includes(emailActionText('en', 'resetDone')));
  assert.match(done, /role="status"/);
  assert.doesNotMatch(done, /type="password"/);
});
