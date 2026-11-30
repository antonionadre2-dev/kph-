import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFile } from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

registerHooks({ load(url, context, nextLoad) {
  if (url.endsWith('.css')) return { format: 'module', source: 'export {};', shortCircuit: true };
  if (/\/components\/(?:Auth|firebase)\.|\/node_modules\/(?:@firebase|firebase)\//.test(url)) throw Error('Public presentation initialized authentication');
  return nextLoad(url, context);
} });
const { default: MiKrakenSection, MiKrakenPreview } = await import('../components/account-presentation/MiKrakenSection.tsx');
const { miKrakenCopy, MI_KRAKEN_INVOICE_BENEFIT_ENABLED } = await import('../components/account-presentation/mi-kraken.copy.ts');
const locales = ['de', 'en', 'es', 'pt', 'it', 'fr'];
const render = (props = {}) => renderToStaticMarkup(React.createElement(MiKrakenSection, { language: 'de', ...props }));

test('guest presentation has exactly four real localized links and one labelled noninteractive example', () => {
  for (const language of locales) {
    const html = render({ language });
    const prefix = language === 'de' ? '' : '/' + language;
    assert.deepEqual([...html.matchAll(/href="([^"]+)"/g)].map(match => match[1]), ['/register', '/login', '/offerte', '/gdpr'].map(path => prefix + path));
    assert.equal((html.match(/<h2\b/g) || []).length, 1);
    assert.equal((html.match(/role="img"/g) || []).length, 1);
    assert.match(html, /data-account-presentation="guest"/);
    assert.match(html, /aria-hidden="true"/);
    assert.ok(html.includes(miKrakenCopy[language].preview.example));
    assert.ok(html.includes(miKrakenCopy[language].preview.label));
    assert.equal((html.match(/class="mi-kraken-benefit-title"/g) || []).length, 3);
    assert.doesNotMatch(html, /<h1\b|<button\b|<input\b|<form\b|<img\b|<iframe\b|<script\b|tabindex=/i);
    assert.ok(!html.includes(miKrakenCopy[language].futureInvoiceBenefit.description));
  }
  assert.equal(MI_KRAKEN_INVOICE_BENEFIT_ENABLED, false);
});

test('example is a single accessible image, never a second application or a payment offer', () => {
  for (const language of locales) {
    const html = renderToStaticMarkup(React.createElement(MiKrakenPreview, { language }));
    assert.equal((html.match(/role="img"/g) || []).length, 1);
    assert.match(html, /class="mi-kraken-preview-content" aria-hidden="true"/);
    assert.doesNotMatch(html, /<(?:a|button|input|select|textarea|form|img)\b|tabindex=|href=|onclick=/i);
    assert.doesNotMatch(html, /TWINT|Payrexx|IBAN|QR|\bCHF\b/);
  }
});

test('an actual session replaces all acquisition actions with one dashboard link and an escaped greeting', () => {
  for (const language of locales) {
    const html = render({ language, session: { name: '<Anna> <script>alert(1)</script>' } });
    assert.deepEqual([...html.matchAll(/href="([^"]+)"/g)].map(match => match[1]), [(language === 'de' ? '' : '/' + language) + '/dashboard']);
    assert.match(html, /data-account-presentation="authenticated"/);
    assert.ok(html.includes('&lt;Anna&gt;'));
    assert.doesNotMatch(html, /<script|\/register|\/login|mi-kraken-trust|class="mi-kraken-benefit-title"/);
    assert.equal((html.match(/<h2\b/g) || []).length, 1);
  }
  assert.ok(render({ session: { name: '   ' } }).includes(miKrakenCopy.de.welcomeUnnamed));
});

test('confirmation stays honest before a real continuation and cannot invent a dismiss operation', () => {
  for (const language of locales) {
    const html = render({ language, variant: 'confirmation' });
    assert.ok(html.includes(miKrakenCopy[language].compactTitle));
    assert.ok(html.includes(miKrakenCopy[language].compactIntro));
    assert.doesNotMatch(html, /role="img"|mi-kraken-benefits|<button|\/login|schon ausgefüllt|Ein Klick|ya están rellenados/);
    const available = render({ language, variant: 'confirmation', confirmationDataReady: true, onDismiss() { throw Error('No render-time action'); } });
    assert.ok(available.includes(miKrakenCopy[language].compactReadyIntro));
    assert.match(available, /<button class="mi-kraken-secondary" type="button"/);
  }
});

test('all requested languages are complete, unknown languages fall back to German and IDs stay unique', () => {
  const keys = Object.keys(miKrakenCopy.de);
  for (const language of locales) {
    assert.deepEqual(Object.keys(miKrakenCopy[language]), keys);
    assert.ok(miKrakenCopy[language].benefits.every(item => item.title && item.description));
    const html = render({ language });
    assert.ok(!html.includes('undefined'));
    assert.doesNotMatch(html, /in einer Minute|en un minuto|zwei Klicks|dos toques|one minute|two clicks/);
  }
  assert.ok(render({ language: 'unknown' }).includes(miKrakenCopy.de.title));
  const html = renderToStaticMarkup(React.createElement('div', null,
    React.createElement(MiKrakenSection, { language: 'de', id: 'home-mi-kraken' }),
    React.createElement(MiKrakenSection, { language: 'es', id: 'confirmation-mi-kraken', variant: 'confirmation' })));
  const ids = [...html.matchAll(/<h2[^>]+id="([^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(ids).size, 2);
});

const luminance = hex => {
  const values = hex.replace('#', '').match(/../g).map(value => parseInt(value, 16) / 255).map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
  return values.reduce((result, value, index) => result + value * [.2126, .7152, .0722][index], 0);
};
test('the declared text palette meets 4.5:1, even at the 14px minimum', async () => {
  for (const [foreground, background] of [
    ['#05294b', '#f2f8fb'], ['#4a6379', '#f2f8fb'], ['#36566d', '#f2f8fb'],
    ['#ffffff', '#05294b'], ['#ffffff', '#103e60'], ['#05294b', '#e4f1f5'],
    ['#05294b', '#ffffff'], ['#4a6379', '#ffffff'], ['#245a48', '#eff8f2'],
  ]) {
    const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
    const ratio = (values[0] + .05) / (values[1] + .05);
    assert.ok(ratio >= 4.5, `${foreground} on ${background}: ${ratio.toFixed(2)}`);
  }
  const css = await readFile(new URL('../components/account-presentation/mi-kraken.css', import.meta.url), 'utf8');
  const sizes = [...css.matchAll(/font-size:\s*([\d.]+)px/g)].map(match => Number(match[1]));
  assert.ok(sizes.length > 5);
  assert.ok(sizes.every(size => size >= 14));
  assert.match(css, /min-block-size: 44px/);
  assert.match(css, /min-block-size: 48px/);
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)/);
});
