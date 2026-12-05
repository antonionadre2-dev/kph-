import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { DashboardData, Gateway } from '../src/dashboard/types';
import { customerTourPlan } from '../src/dashboard/tour-plan';

registerHooks({ load(url, context, next) {
  return url.endsWith('.css')
    ? { format: 'module', source: 'export {};', shortCircuit: true }
    : next(url, context);
} });
await import('./helpers/load-account-locales.mjs');
const { ACCOUNT_LOCALES } = await import('../components/account/account-locale');
const { onboardingCopy } = await import('../components/account/onboarding/onboarding.copy');
const { getDefaultTourSteps } = await import('../components/account/onboarding/KrakenOnboarding');
const { default: DashboardShell, customerNavigationTabs } = await import('../components/account/DashboardShell');
const { I18nProvider } = await import('../i18n');

const ids = ['new-request', 'homes', 'orders', 'invoices', 'chat', 'account'];
const navigationIds: Record<string, string> = {
  home: 'new-request', properties: 'homes', bookings: 'orders',
  invoices: 'invoices', chat: 'chat', account: 'account',
};
const destinations: Record<string, string> = {
  'new-request': 'home', homes: 'properties', orders: 'bookings',
  invoices: 'invoices', chat: 'home', account: 'account',
};
const combinations = [
  { invoices: false, chat: false }, { invoices: true, chat: false },
  { invoices: false, chat: true }, { invoices: true, chat: true },
];
const enabledIds = ({ invoices, chat }: typeof combinations[number]) =>
  ids.filter(id => (id !== 'invoices' || invoices) && (id !== 'chat' || chat));

for (const locale of ACCOUNT_LOCALES) {
  test(`${locale}: tour destinations follow enabled customer controls without changing input or copy`, () => {
    const copyBefore = structuredClone(onboardingCopy[locale]);
    const defaults = getDefaultTourSteps(locale);
    const before = structuredClone(defaults);
    const frozen = Object.freeze(defaults.map(step => Object.freeze(step)));
    assert.deepEqual(frozen.map(step => step.id), ids);

    for (const flags of combinations) {
      const features = Object.freeze({ ...flags });
      const plan = customerTourPlan(frozen, features);
      const expectedIds = enabledIds(features);
      assert.deepEqual(plan.map(step => step.id), expectedIds);
      assert.deepEqual(
        customerNavigationTabs(features.invoices, features.chat).map(([id]) => navigationIds[id]),
        expectedIds,
        'tour order must include chat in the same position as customer navigation',
      );
      for (const step of plan) {
        const original = frozen.find(input => input.id === step.id)!;
        assert.notEqual(step, original, 'a planned step must be a new object');
        assert.equal(step.title, original.title);
        assert.equal(step.description, original.description);
        assert.equal(step.tab, destinations[step.id]);
        assert.equal(step.selector, step.id === 'new-request'
          ? '[data-kraken-tour="new-request"]'
          : `[data-kraken-tour="nav-${step.id}"]`);
        assert.equal(step.mobileSelector, `.customer-bottom-nav [data-kraken-tour="nav-${step.id}"]`);
      }
      assert.deepEqual(features, flags);
    }
    assert.deepEqual(frozen, before);
    assert.deepEqual(onboardingCopy[locale], copyBefore);
  });
}

const customer: DashboardData = {
  session: { uid: 'local-tour-customer', role: 'customer', name: 'Local Customer', email: 'tour@example.test', locale: 'de' },
  customers: [], properties: [], bookings: [], messages: [], audit: [],
  capabilities: { allowedCheckoutOrigins: [] },
};
// A markup check must never call an account, payment or messaging service.
const gateway = new Proxy({ mode: 'demo' }, { get(target, key) {
  if (key === 'mode') return target.mode;
  return () => assert.fail('Tour rendering must not invoke a gateway operation');
} }) as Gateway;
const buttonTargets = (markup: string) => Array.from(
  markup.matchAll(/<button\b[^>]*\bdata-kraken-tour="([^"]+)"[^>]*>/g), match => match[1],
);

for (const locale of ACCOUNT_LOCALES) {
  test(`${locale}: every enabled desktop and mobile selector points to an actual button`, () => {
    for (const flags of combinations) {
      const plan = customerTourPlan(getDefaultTourSteps(locale), flags);
      const html = renderToStaticMarkup(React.createElement(I18nProvider, { initialLanguage: locale },
        React.createElement(DashboardShell, {
          data: { ...customer, session: { ...customer.session, locale } }, gateway,
          admin: false, tab: 'home', connectedMessages: flags.chat,
          onNavigate() {}, onSignOut: async () => {}, refresh: async () => {}, notify() {},
          ...(flags.invoices ? { invoiceSection: { label: onboardingCopy[locale].steps[3].title, content: 'LOCAL INVOICES' } } : {}),
        }),
      ));
      const desktop = html.match(/<nav\b[^>]*\bclass="customer-desktop-nav"[^>]*>([\s\S]*?)<\/nav>/)?.[1];
      const mobile = html.match(/<nav\b[^>]*\bclass="customer-bottom-nav(?: [^"]*)?"[^>]*>([\s\S]*?)<\/nav>/)?.[1];
      assert.ok(desktop, 'desktop navigation is rendered');
      assert.ok(mobile, 'mobile navigation is rendered');
      const navTargets = enabledIds(flags).map(id => 'nav-' + id);
      assert.deepEqual(buttonTargets(desktop), navTargets);
      assert.deepEqual(buttonTargets(mobile), navTargets);

      for (const step of plan) {
        const target = step.selector.match(/^\[data-kraken-tour="([^"]+)"\]$/)?.[1];
        assert.ok(target, 'desktop selector is a single control target');
        assert.ok(buttonTargets(html).includes(target), `${step.id}: targets a button rather than a page heading`);
        assert.ok(buttonTargets(mobile).includes(`nav-${step.id}`), `${step.id}: mobile button exists`);
        assert.doesNotMatch(step.selector, /heading|overview|\[data-kraken-tour="(?:homes|orders|account)"\]/);
      }
    }
  });
}

test('empty and unrecognized steps cannot introduce synthetic tour headings', () => {
  assert.deepEqual(customerTourPlan([], { invoices: true, chat: true }), []);
  assert.deepEqual(customerTourPlan([
    { id: 'overview', selector: '[data-kraken-tour="overview"]' },
    { id: 'missing-feature', selector: 'h1' },
  ], { invoices: true, chat: true }), []);
});
