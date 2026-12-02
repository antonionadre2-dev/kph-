import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
registerHooks({ load(url, context, nextLoad) { return url.endsWith('.css') ? { format: 'module', source: 'export {};', shortCircuit: true } : nextLoad(url, context); } });
await import('./helpers/load-account-locales.mjs');
const { AccountAuthView } = await import('../components/account/AccountAuthPage.tsx');
const { I18nProvider } = await import('../i18n.ts');
const { authCopy } = await import('../components/account/experience/auth.copy.ts');
const fingerprint = 'a'.repeat(64);
function render(language, emailVerified = true, proof = { uidHash: fingerprint, emailVerified }) {
  return renderToStaticMarkup(React.createElement(I18nProvider, { initialLanguage: language }, React.createElement(AccountAuthView, {
    mode: 'login', onNavigate() { throw Error('SSR must not navigate'); }, googlePreviewProof: proof,
    email: 'synthetic-private-address@example.test', password: 'synthetic-private-password', name: 'synthetic-private-name',
    onGoogleLogin: async () => { throw Error('SSR must not authenticate'); },
  })));
}
test('six-language proof panels show only the fingerprint and verification status and offer no private route', () => {
  for (const language of ['de', 'en', 'es', 'pt', 'it', 'fr']) {
    for (const verified of [true, false]) {
      const html = render(language, verified), copy = authCopy[language];
      assert.ok(html.includes(copy.googlePreviewProofTitle));
      assert.ok(html.includes(copy.googlePreviewProofDescription));
      assert.ok(html.includes(copy.googlePreviewProofHashLabel));
      assert.ok(html.includes(verified ? copy.googlePreviewProofYes : copy.googlePreviewProofNo));
      assert.match(html, /data-google-preview-proof="complete"/);
      assert.match(html, new RegExp('id="google-preview-uid-sha256">' + fingerprint));
      assert.ok(html.includes('data-google-preview-email-verified="' + verified + '"'));
      assert.equal((html.match(/<h1\b/g) || []).length, 1);
      assert.doesNotMatch(html, /<form|<input|synthetic-private|access_token|id_token|oobCode|vivid-kite/);
      assert.doesNotMatch(html, /href="[^"]*\/(?:dashboard|admin|register|customer-access|offerte)\b/);
      assert.ok(html.includes('href="' + (language === 'de' ? '/' : '/' + language + '/') + '"'));
    }
  }
});
test('the proof view refuses an invalid fingerprint instead of echoing an unredacted identity', () => {
  assert.doesNotMatch(render('en', true, { uidHash: 'synthetic-private-uid', emailVerified: true }), /synthetic-private|data-google-preview-proof|<form|<input/);
});
