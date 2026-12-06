import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { CONTACT_ROUTE_LANGUAGES, getContactRouteCopy, normalizeContactRouteLanguage, contactRouteNumberLocale } from '../src/contact/route-copy';
import { publicHref } from '../src/routing/site-paths';

test('the planner has complete distinct copy and data-sharing disclosure in all six languages', () => {
  const keys = Object.keys(getContactRouteCopy('de')).sort(), titles = new Set<string>();
  for (const language of CONTACT_ROUTE_LANGUAGES) {
    const copy = getContactRouteCopy(language);
    assert.deepEqual(Object.keys(copy).sort(), keys);
    assert.ok(Object.values(copy).every(value => typeof value === 'string' && value.trim().length > 0));
    assert.match(copy.dataUse, /swisstopo/); assert.match(copy.dataUse, /HeiGIT\/openrouteservice/);
    assert.ok(copy.postcodeApproximate && copy.placeApproximate && copy.estimated && copy.outsideDesktop && copy.outsideMobile);
    assert.notEqual(copy.outbound, copy.inbound); titles.add(copy.title);
    assert.doesNotThrow(() => new Intl.NumberFormat(contactRouteNumberLocale(language)).format(54234.2 / 1000));
  }
  assert.equal(titles.size, 6); assert.doesNotMatch(Object.values(getContactRouteCopy('de')).join(' '), /ß/);
});

test('language aliases and unsupported inputs use a bounded language key with German fallback', () => {
  for (const [input, output] of [[' DE_CH ', 'de'], ['EN-gb', 'en'], ['es-ES', 'es'], ['pt-BR', 'pt'], ['it-CH', 'it'], ['fr_CH', 'fr']]) {
    assert.equal(normalizeContactRouteLanguage(input), output); assert.equal(getContactRouteCopy(input), getContactRouteCopy(output));
  }
  for (const value of ['__proto__', 'constructor', null, {}, 5, 'xx']) assert.equal(getContactRouteCopy(value), getContactRouteCopy('de'));
});

test('initial planner markup has localized labels and privacy links without external map navigation or invented metrics', async () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), cache = path.join(root, 'node_modules/.cache');
  mkdirSync(cache, { recursive: true });
  const temporary = mkdtempSync(path.join(cache, 'contact-route-render-'));
  const originalFetch = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = (async () => { requests++; throw new Error('NO_NETWORK_DURING_RENDER'); }) as typeof fetch;
  try {
    const outfile = path.join(temporary, 'render.cjs');
    await build({ stdin: { contents: `import React from 'react';import{renderToStaticMarkup}from'react-dom/server';import ContactRoutePlanner from './components/contact/ContactRoutePlanner.tsx';export const render=language=>renderToStaticMarkup(React.createElement(ContactRoutePlanner,{language}));`, resolveDir: root, loader: 'tsx' }, outfile, bundle: true, platform: 'node', format: 'cjs', packages: 'external', loader: { '.css': 'empty' }, logLevel: 'warning' });
    const render = createRequire(import.meta.url)(outfile).render;
    for (const language of CONTACT_ROUTE_LANGUAGES) {
      const html: string = render(language), copy = getContactRouteCopy(language);
      assert.ok(html.includes(copy.title)); assert.ok(html.includes(copy.addressLabel)); assert.ok(html.includes(copy.loading));
      assert.ok(html.includes(`href="${publicHref('/gdpr', language)}"`));
      assert.match(html, /aria-live="polite"/);
      assert.doesNotMatch(html, /data-route-distance|data-route-duration|https:\/\/www\.google\.com\/maps\/dir|<iframe|<h1|navigator\.geolocation/);
    }
    assert.equal(requests, 0);
  } finally { globalThis.fetch = originalFetch; rmSync(temporary, { recursive: true, force: true }); }
});
