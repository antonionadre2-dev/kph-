import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

registerHooks({ load(url, context, nextLoad) {
  if (url.endsWith('.css')) return { format: 'module', source: 'export {};', shortCircuit: true };
  // These presentation tests must never initialize the real Firebase SDK.
  if (/\/node_modules\/(?:@firebase\/auth|firebase\/auth)\//.test(url)) throw Error('Presentation loaded Firebase');
  return nextLoad(url, context);
} });
await import('./helpers/load-account-locales.mjs');
const { AccountAuthView, VerificationPanelView, createAccountReturnNavigation } = await import('../components/account/AccountAuthPage.tsx');
const { AccountButton } = await import('../components/account/experience/AccountButton.tsx');
const { authCopy } = await import('../components/account/experience/auth.copy.ts');
const { myKrakenName } = await import('../src/account/brand.ts');
const { I18nProvider } = await import('../i18n.ts');
const { default: AccountEntryLink } = await import('../components/account/AccountEntryLink.tsx');
const locales = ['de', 'en', 'es', 'pt', 'it', 'fr'];
const render = (Component, locale, props) => renderToStaticMarkup(React.createElement(I18nProvider, { initialLanguage: locale }, React.createElement(Component, props)));
const idle = () => { throw Error('No auth or navigation during presentation rendering'); };

test('new scenes match login, registration, recovery and verification without replacing provider controls', () => {
  for (const locale of locales) {
    for (const [mode, passwordReset, scene] of [['login', false, 'login'], ['register', false, 'register'], ['login', true, 'recovery'], ['customer-access', false, 'recovery']]) {
      const html = render(AccountAuthView, locale, { mode, passwordReset, onNavigate: idle });
      assert.ok(html.includes(`/account-experience/kai-${scene}-compact.webp`));
      assert.match(html, /width="1536" height="1024"/);
      assert.equal((html.match(/<h1\b/g) || []).length, 1);
      assert.match(html, /<form/);
      assert.doesNotMatch(html, /\/dashboard-approved\/kai.webp|Explorar demostración|preview-toolbar|type="password"[^>]*value="[^"]+"/);
      assert.ok(html.includes(`${locale === 'de' ? '' : '/' + locale}/offerte`));
    }
    const html = render(VerificationPanelView, locale, { onNavigate: idle, email: 'fixture@example.test', canVerify: true, onSend: idle, onRefresh: idle, onSignOut: idle });
    assert.match(html, /\/account-experience\/kai-welcome-compact.webp/);
    assert.doesNotMatch(html, /<form|type="password"|<input/);
    assert.equal((html.match(/<h1\b/g) || []).length, 1);
  }
});

test('a reset notice alone cannot create a successful state; provider-accepted reset uses neutral confirmation', () => {
  for (const locale of locales) {
    const pending = render(AccountAuthView, locale, { mode: 'login', passwordReset: true, notice: 'Untrusted presentation text', onNavigate: idle });
    assert.match(pending, /<form/);
    const accepted = render(AccountAuthView, locale, { mode: 'login', passwordReset: true, resetSent: true, onNavigate: idle });
    assert.ok(accepted.includes(authCopy[locale].screens['reset-sent'].title));
    assert.ok(accepted.includes(authCopy[locale].screens['reset-sent'].description));
    assert.match(accepted, /class="ka-description" role="status"/);
    assert.doesNotMatch(accepted, /<form|<input|type="password"/);
    assert.match(accepted, /\/account-experience\/kai-recovery-compact.webp/);
  }
});

test('Google and verification operations appear only when a real operation is supplied', () => {
  const passive = render(AccountAuthView, 'en', { mode: 'login', onNavigate: idle });
  assert.doesNotMatch(passive, /class="ka-button ka-google"/);
  const connected = render(AccountAuthView, 'en', { mode: 'login', onNavigate: idle, onGoogleLogin: idle });
  assert.match(connected, /class="ka-button ka-google"/);
  const disabled = render(VerificationPanelView, 'en', { onNavigate: idle, busy: true, canVerify: true, onSend: idle, onRefresh: idle });
  assert.match(disabled, /aria-busy="true"/);
  assert.match(disabled, /<button type="button"[^>]+disabled=""/);
});

test('public account entry stays neutral without an auth provider and displays real loading separately', () => {
  for (const locale of locales) {
    const neutral = render(AccountEntryLink, locale, { language: locale });
    assert.match(neutral, /data-account-state="unresolved"/);
    assert.ok(neutral.includes(myKrakenName(locale)));
    assert.doesNotMatch(neutral, /data-account-state="guest"|aria-busy="true"/);
    const loading = render(AccountButton, locale, { locale, status: 'loading', loginHref: '/login', registerHref: '/register', dashboardHref: '/dashboard' });
    assert.match(loading, /data-account-state="loading"/);
    assert.match(loading, /aria-busy="true"/);
    assert.match(loading, /disabled=""/);
    assert.ok(loading.includes(authCopy[locale].loadingSession));
    const personal = render(AccountButton, locale, { locale, status: 'authenticated', name: 'Alex Kraken', loginHref: '/login', registerHref: '/register', dashboardHref: '/dashboard' });
    assert.ok(personal.includes(myKrakenName(locale)));
    assert.match(personal, /data-account-state="authenticated"/);
    const plain = render(AccountEntryLink, locale, { language: locale, plain: true });
    assert.match(plain, new RegExp(`href="${locale === 'de' ? '' : '/' + locale}/dashboard"`));
  }
});

test('two account disclosures in the same React tree receive independent control identities', () => {
  const props = { locale: 'de', status: 'unresolved', loginHref: '/login', registerHref: '/register', dashboardHref: '/dashboard' };
  const html = renderToStaticMarkup(React.createElement('div', null,
    React.createElement(AccountButton, { ...props, key: 'header' }),
    React.createElement(AccountButton, { ...props, key: 'secondary' })));
  const controls = [...html.matchAll(/aria-controls="([^"]+-account)"/g)].map(match => match[1]);
  assert.equal(controls.length, 2);
  assert.equal(new Set(controls).size, 2, 'each disclosure must control its own popover');
  assert.equal((html.match(/aria-expanded="false"/g) || []).length, 2);
  // Closed popovers are intentionally unmounted, with no duplicate target IDs.
  assert.doesNotMatch(html, /class="ka-account-popover"/);
});

test('a late provider completion retains the latest UI language and the fixed private return path', async () => {
  const currentLanguage = { current: 'es' }, destinations = [];
  const navigate = createAccountReturnNavigation(currentLanguage, path => destinations.push(path));
  let release;
  const provider = new Promise(resolve => { release = resolve; });
  const completion = provider.then(() => navigate('/dashboard', new URLSearchParams({ verification: 'pending' })));
  currentLanguage.current = 'fr'; release(); await completion;
  assert.deepEqual(destinations, ['/fr/dashboard?verification=pending']);
  currentLanguage.current = 'pt'; navigate('/admin');
  assert.equal(destinations[1], '/pt/admin');
  navigate('https://outside.invalid');
  assert.equal(destinations[2], '/pt/dashboard');
});
