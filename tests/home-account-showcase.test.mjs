import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFile, stat } from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

registerHooks({ load(url, context, nextLoad) {
  if (url.endsWith('.css')) return { format: 'module', source: 'export {};', shortCircuit: true };
  if (/\/components\/(?:Auth|firebase)\.|\/node_modules\/(?:@firebase|firebase)\//.test(url)) throw Error('The homepage illustration initialized authentication');
  return nextLoad(url, context);
} });
const { default: HomeAccountShowcase, HomeAccountScreens } = await import('../components/home/HomeAccountShowcase.tsx');
const { HOME_ACCOUNT_COPY, getHomeAccountCopy } = await import('../components/home/home-account-copy.ts');
const { HOME_ACCOUNT_ASSETS } = await import('../components/home/home-account-assets.ts');
const locales = ['de', 'en', 'es', 'pt', 'it', 'fr'];
const render = (props = {}) => renderToStaticMarkup(React.createElement(HomeAccountShowcase, { language: 'de', ...props }));

test('the supplied compact section uses six active locales and real account/guest destinations', () => {
  for (const language of locales) {
    const html = render({ language }), prefix = language === 'de' ? '' : '/' + language, copy = HOME_ACCOUNT_COPY[language];
    assert.equal((html.match(/id="mi-kraken"/g) || []).length, 1);
    assert.equal((html.match(/<h2\b/g) || []).length, 1);
    assert.doesNotMatch(html, /<h1\b|<header\b|<footer\b|<iframe\b|<script\b|<select\b/);
    assert.deepEqual([...html.matchAll(/<a[^>]+href="([^"]+)"/g)].map(match => match[1]), [prefix + '/dashboard', prefix + '/offerte?service=end']);
    for (const value of [copy.title, copy.description, copy.screenLanguageLabel, copy.screenLanguageValue, copy.screenAccessTitle, copy.screenHomeTitle]) assert.ok(html.includes(value.replaceAll('&', '&amp;')));
    assert.equal((html.match(/class="screen screen--/g) || []).length, 3);
    assert.equal((html.match(/<li>/g) || []).length, 4);
  }
  assert.equal(getHomeAccountCopy('unknown'), HOME_ACCOUNT_COPY.de);
  assert.equal(getHomeAccountCopy('es-CH'), HOME_ACCOUNT_COPY.es);
});

test('all three example screens are one labelled image without active controls or claims of a live account', () => {
  for (const language of locales) {
    const html = renderToStaticMarkup(React.createElement(HomeAccountScreens, { language }));
    assert.match(html, /role="img" aria-label="[^"]+"/);
    assert.match(html, /class="kraken-screens" aria-hidden="true"/);
    assert.doesNotMatch(html, /<(?:a|input|button|select|textarea|form)\b|tabindex=|onclick=/i);
    assert.ok(html.includes(HOME_ACCOUNT_COPY[language].caption));
    assert.match(html, /example\.test/);
    assert.doesNotMatch(html, /CHF|Payrexx|TWINT|IBAN|bookingId|firebase/);
  }
});

test('a supplied actual session has an escaped greeting and exactly one account action', () => {
  for (const language of locales) {
    const html = render({ language, session: { name: '<Anna> Other' } });
    assert.match(html, /data-account-showcase="authenticated"/);
    assert.match(html, /&lt;Anna&gt;/);
    assert.equal((html.match(/<a\b/g) || []).length, 1);
    assert.doesNotMatch(html, /\/offerte\?service=/);
    assert.ok(html.includes(HOME_ACCOUNT_COPY[language].returningDescription));
  }
  assert.ok(render({ session: { name: 'private@example.test' } }).includes(HOME_ACCOUNT_COPY.de.welcomeUnnamed));
  assert.doesNotMatch(render({ session: { name: 'private@example.test' } }), /private@example/);
});

test('the ZIP media is native, lazy, dimensioned and reduced rather than shipping the original Spanish raster screens', async () => {
  let bytes = 0;
  for (const asset of Object.values(HOME_ACCOUNT_ASSETS)) bytes += (await stat(new URL('../public' + asset.src, import.meta.url))).size;
  assert.ok(bytes < 60_000, `Showcase images require ${bytes} bytes`);
  assert.deepEqual(HOME_ACCOUNT_ASSETS.house.crop, { left: 153, top: 185, width: 370, height: 218 });
  const html = render();
  assert.equal((html.match(/loading="lazy"/g) || []).length, 6);
  assert.doesNotMatch(html, /kraken-access-homes-v2\.png|KRAKEN_SHOWCASE_CONFIG|copy\.json|fetchpriority="high"/i);
  for (const image of html.matchAll(/<img\b([^>]+)>/g)) {
    assert.match(image[1], /width="\d+" height="\d+"/);
    assert.match(image[1], /decoding="async"/);
  }
});

test('homepage placement replaces the former full presentation and leaves its separate confirmation component intact', async () => {
  const home = await readFile(new URL('../components/home/ApprovedHome.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(home, /<MiKrakenSection\b/);
  assert.equal((home.match(/<HomeAccountShowcase\b/g) || []).length, 1);
  assert.ok(home.indexOf('<HomeAccountShowcase') > home.indexOf('className="faq-section'));
  const confirmation = await readFile(new URL('../components/ServiceCalculatorPage.tsx', import.meta.url), 'utf8');
  assert.match(confirmation, /<MiKrakenSection[^>]+variant="confirmation"/);
  const css = await readFile(new URL('../components/home/home-account-showcase.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /\.preview-|@font-face|(?:^|\})\s*\.screen\b/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /min-height:44px/);
  // The three example screens must remain side by side before any media query.
  const baseCss = css.split('@media')[0];
  assert.match(baseCss, /\.kraken-screens\{display:grid;grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
});
