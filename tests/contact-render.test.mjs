import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getMetadataForPath } from '../seoConfig.ts';
import { getApprovedPageMetadata } from '../src/seo/local-metadata.ts';
import { getContactCopy } from '../src/contact/contact-copy.ts';
import { getPageSeo } from '../src/seo/metadata.ts';
import { homeText } from '../components/home/homeTranslations.ts';
import { publicHref } from '../src/routing/site-paths.ts';
import { resolveContactManifestEntry } from '../scripts/render-contact.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const languages = ['de', 'en', 'es', 'pt', 'it', 'fr'];
const cache = path.join(root, 'node_modules/.cache');
mkdirSync(cache, { recursive: true });
const temporary = mkdtempSync(path.join(cache, 'contact-render-test-'));
let render, renderPage, renderSharedHeader;
try {
  const outfile = path.join(temporary, 'render.cjs');
  await build({
    stdin: { contents: `export {loadAccountLocale as preloadLocale} from './components/account/account-locale.ts';import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';import KontaktPage,{ContactContent} from './components/KontaktPage.tsx';import ApprovedHeader from './components/home/ApprovedHeader.tsx';import {I18nProvider} from './i18n.ts';export const render=language=>renderToStaticMarkup(React.createElement(ContactContent,{language,onNavigate:()=>{}}));export const renderPage=language=>renderToStaticMarkup(<I18nProvider initialLanguage={language}><KontaktPage onNavigate={()=>{}}/></I18nProvider>);export const renderSharedHeader=language=>renderToStaticMarkup(<I18nProvider initialLanguage={language}><ApprovedHeader onNavigate={()=>{}} page="services"/></I18nProvider>);`, resolveDir: root, loader: 'tsx' },
    outfile, bundle: true, platform: 'node', format: 'cjs', packages: 'external', loader: { '.css': 'empty' }, logLevel: 'warning',
  });
  const renderer=createRequire(import.meta.url)(outfile);
  await Promise.all(languages.map(renderer.preloadLocale));
  ({render,renderPage,renderSharedHeader}=renderer);
} finally { rmSync(temporary, { recursive: true, force: true }); }

const escape = value => value.replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/'/g,'&#x27;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
test('contact rendering resolves the unique synthetic Vite entry without eagerly importing its route planner', () => {
  const entry = {
    file: 'assets/KontaktPage-fixture.js', name: 'KontaktPage', isDynamicEntry: true,
    css: ['assets/KontaktPage-fixture.css', 'assets/route-utilities-fixture.css'],
    dynamicImports: ['components/contact/ContactRoutePlanner.tsx'],
  };
  const manifest = {
    '_KontaktPage-fixture.js': entry,
    '_KontaktPage-fixture.css': { file: entry.css[0], name: 'KontaktPage' },
    'components/contact/ContactRoutePlanner.tsx': { name: 'ContactRoutePlanner', isDynamicEntry: true, css: ['assets/ContactRoutePlanner-fixture.css'] },
  };
  const before = structuredClone(manifest);
  assert.equal(resolveContactManifestEntry(manifest), entry);
  assert.deepEqual(resolveContactManifestEntry(manifest).css, entry.css);
  assert.deepEqual(resolveContactManifestEntry(manifest).dynamicImports, ['components/contact/ContactRoutePlanner.tsx']);
  assert.deepEqual(manifest, before);
});
test('contact rendering retains the original source-key entry when it exists', () => {
  const original = { css: ['assets/KontaktPage-original.css'] };
  assert.equal(resolveContactManifestEntry({
    'components/KontaktPage.tsx': original,
    '_KontaktPage-other.js': { name: 'KontaktPage', isDynamicEntry: true, css: ['assets/other.css'] },
  }), original);
});
test('contact rendering rejects absent or ambiguous dynamic entries and incomplete stylesheet lists', () => {
  for (const manifest of [
    {},
    { '_KontaktPage-wrong.js': { name: 'KontaktPage', isDynamicEntry: false, css: ['assets/contact.css'] } },
    { '_KontaktPage-missing.js': { name: 'KontaktPage', isDynamicEntry: true } },
    { 'components/KontaktPage.tsx': { css: [] } },
    { 'components/KontaktPage.tsx': { css: ['assets/contact.css', ''] } },
  ]) assert.throws(() => resolveContactManifestEntry(manifest), /Contact stylesheet is missing/);
  assert.throws(() => resolveContactManifestEntry({
    '_KontaktPage-one.js': { name: 'KontaktPage', isDynamicEntry: true, css: ['assets/one.css'] },
    '_KontaktPage-two.js': { name: 'KontaktPage', isDynamicEntry: true, css: ['assets/two.css'] },
  }), /Contact entry is ambiguous/);
});
test('contact uses the shared public header, branding and direct-contact actions in every language',()=>{
  const header = html => html.match(/<header class="site-header(?: [^"]*)?"[\s\S]*?<\/header>/)?.[0];
  // React useId includes the parent-tree position, which differs between a full
  // contact page and the isolated shared header. Keep every other attribute.
  const sharedHeaderMarkup = html => html.replace(/ aria-current="page"/g,'')
    .replace(/aria-controls="[^"]+-account"/g,'aria-controls="generated-account"');
  for(const language of languages){
    const html=renderPage(language),contactHeader=header(html),sharedHeader=header(renderSharedHeader(language));
    assert.ok(contactHeader&&sharedHeader);
    for(const markup of [contactHeader,sharedHeader]){
      assert.equal((markup.match(/<a class="kr-account-entry"/g)||[]).length,1);
      assert.ok(markup.includes('href="'+publicHref('/dashboard',language)+'"'));
      assert.doesNotMatch(markup,/class="ka-account-trigger"|aria-controls="[^"]+-account"/);
    }
    assert.equal(sharedHeaderMarkup(contactHeader),sharedHeaderMarkup(sharedHeader));
    assert.match(contactHeader,/class="header-contact-bar"/);
    assert.ok(contactHeader.includes(escape(homeText(language,'Reinigung & kleine Umzüge'))));
    assert.ok(contactHeader.includes(`href="${publicHref('/kontakt',language)}" aria-current="page"`));
    assert.doesNotMatch(contactHeader,/data-contact-header|contact-header-quote|brand-lockup--contact/);
    assert.match(html,/class="contact-shell container"/);
    assert.match(html,/class="contact-action kr-button kr-button--primary"/);
  }
});
test('redesigned contact renders native enquiry, coverage and direct destinations in six languages', () => {
  for (const language of languages) {
    const html = render(language), copy=getContactCopy(language);
    assert.equal((html.match(/<h1\b/g)||[]).length,1);
    for(const text of [copy.hero.title,copy.hero.intro,copy.hero.hours,copy.person.name,copy.person.role,...copy.faqs.flatMap(faq=>[faq.question,faq.answer])])assert.ok(html.includes(escape(text)),language+': '+text);
    assert.match(html,/href="tel:\+41774505705"/);
    assert.match(html,/href="https:\/\/wa.me\/41774505705"/);
    assert.match(html,/href="mailto:kai@krakenpfm.ch"/);
    assert.ok(html.includes('href="'+publicHref('/quote',language)+'"'));
    assert.ok(html.includes('href="'+publicHref('/gdpr',language)+'"'));
    assert.ok(html.indexOf('contact-message-section')<html.indexOf('kr-contact-coverage'));
    assert.ok(html.indexOf('contact-intro-hours')<html.indexOf('contact-message-section'));
    assert.match(html,/coverage-region\.svg/);
    const initialPicture=html.match(/<div[^>]*class="kr-contact-coverage-map"[^>]*>[\s\S]*?<noscript>/)?.[0];
    assert.ok(initialPicture);
    assert.match(initialPicture,/src="\/kraken-contact\/assets\/coverage-placeholder\.svg"/);
    assert.doesNotMatch(initialPicture,/src(?:Set|set)?="[^"]*coverage-region(?:-mobile)?\.svg/);
    assert.match(html,/swisstopo/);
    assert.match(html,/name="postalCode"/);
    const phone=html.match(/<input[^>]*name="phone"[^>]*>/)?.[0];
    assert.ok(phone&&!phone.includes('required'));
    assert.doesNotMatch(html,/contact-(?:exterior|interior|marker)\.webp|Europe\/Zurich|kr-result|kr-geography|kr-gallery|<iframe|data:image\/|(?:CHF|EUR)\s*\d|name="subject"|contact-response-time/);
  }
});

test('contact production canonicals, alternates and metadata follow the selected language', () => {
  for(const language of languages){
    const path=publicHref('/kontakt',language),meta=getPageSeo(path,language),copy=getContactCopy(language);
    assert.equal(meta.canonical,'https://krakenpfm.ch'+path);
    assert.equal(meta.title,copy.meta.title);
    assert.equal(meta.h1,copy.hero.title);
    assert.equal(meta.hreflangs.length,7);
    assert.ok(meta.hreflangs.some(alt=>alt.lang==='x-default'));
  }
});

test('the supplied route data preserves independent examples in both directions', () => {
  const data = JSON.parse(readFileSync(path.join(root, 'public/kraken-contact/data/contact-map-data.json'), 'utf8'));
  assert.deepEqual(data.destinations.map(destination => destination.id), ['schaffhausen', 'neuhausen', 'rheinfall']);
  for (const destination of data.destinations) {
    for (const route of Object.values(destination.routes)) {
      assert.ok(Number.isFinite(route.distance_m) && route.distance_m > 0);
      assert.ok(Number.isFinite(route.duration_s) && route.duration_s > 0);
      assert.equal(route.geometry.type, 'LineString');
      assert.ok(route.geometry.coordinates.length > 1);
    }
    assert.notEqual(destination.routes.outbound.distance_m, destination.routes.inbound.distance_m);
  }
  assert.match(data.routing.note, /Precomputed route examples/);
  assert.match(data.routing.map_data, /OpenStreetMap/);
  assert.match(data.map.attribution, /swisstopo/);
});
