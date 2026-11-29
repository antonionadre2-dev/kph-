import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GUIDE_PATHS } from '../src/routing/guide-paths.ts';
import { getGuideByPath, getGuides } from '../src/seo/guide-content.ts';
import { getPageSeo } from '../src/seo/metadata.ts';
import { getRouteDisposition, PUBLIC_BASE_PATHS } from '../src/routing/route-policy.ts';
import { parsePath } from '../src/routing/router.ts';
import { publicHref } from '../src/routing/site-paths.ts';
import { resolveLocalSeoRoute } from '../src/seo/local-content.ts';

const languages = ['de', 'en', 'es', 'pt', 'it', 'fr'];
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cache = path.join(root, 'node_modules/.cache');
mkdirSync(cache, { recursive: true });
const temporary = mkdtempSync(path.join(cache, 'guide-test-'));
let render: (pathname: string, language: string) => string;
try {
  const outfile = path.join(temporary, 'render.cjs');
  await build({
    stdin: { contents: `import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';import {LocalSeoContent} from './components/LocalSeoContent.tsx';import {resolveLocalSeoRoute} from './src/seo/local-content.ts';export const render=(pathname,language)=>renderToStaticMarkup(React.createElement(LocalSeoContent,{route:resolveLocalSeoRoute(pathname),language}));`, resolveDir: root, loader: 'tsx' },
    outfile, bundle: true, platform: 'node', format: 'cjs', packages: 'external', loader: { '.css': 'empty' }, logLevel: 'warning',
  });
  render = createRequire(import.meta.url)(outfile).render;
} finally { rmSync(temporary, { recursive: true, force: true }); }

test('every reviewed guide is a public route with translated content in all six languages', () => {
  assert.ok(GUIDE_PATHS.length > 0);
  for (const pathname of GUIDE_PATHS) {
    assert.ok(PUBLIC_BASE_PATHS.includes(pathname));
    assert.equal(parsePath(pathname).page, 'guide-page');
    assert.equal(resolveLocalSeoRoute(pathname)?.kind, 'guide');
    const german = getGuideByPath(pathname, 'de')!;
    const titles = new Set<string>(), leads = new Set<string>();
    for (const language of languages) {
      const guide = getGuideByPath(pathname, language)!;
      assert.ok(guide, `${pathname} (${language})`);
      assert.equal(getRouteDisposition(publicHref(pathname, language)).status, 200);
      assert.equal(guide.sections.length, german.sections.length);
      assert.equal(guide.faqs.length, german.faqs.length);
      assert.deepEqual(guide.checklist.map(group => group.items.length), german.checklist.map(group => group.items.length));
      assert.ok(guide.seo.title.length <= 65, guide.seo.title);
      assert.ok(guide.seo.description.length <= 165, guide.seo.description);
      titles.add(guide.seo.title); leads.add(guide.lead);
    }
    assert.equal(titles.size, languages.length);
    assert.equal(leads.size, languages.length);
  }
  assert.equal(getGuides('de').length, GUIDE_PATHS.length);
});

test('guide metadata matches the visible article and exposes its FAQ', () => {
  for (const pathname of GUIDE_PATHS) for (const language of languages) {
    const guide = getGuideByPath(pathname, language)!;
    const meta = getPageSeo(publicHref(pathname, language));
    assert.equal(meta.indexable, true);
    assert.equal(meta.title, guide.seo.title);
    assert.equal(meta.h1, guide.h1);
    assert.equal(meta.description, guide.seo.description);
    assert.equal(meta.hreflangs.length, 7);
    const faq = meta.structuredData.find(item => item['@type'] === 'FAQPage') as { mainEntity: { name: string }[] };
    assert.deepEqual(faq.mainEntity.map(item => item.name), guide.faqs.map(item => item.question));
    const html = render(pathname, language);
    assert.equal((html.match(/<h1\b/g) || []).length, 1);
    assert.ok(html.includes('data-local-page="guide"'));
    assert.equal((html.match(/<details\b/g) || []).length, guide.faqs.length);
    assert.ok(html.includes(`href="${publicHref('/offerte?service=end', language)}"`));
    for (const link of guide.related) assert.ok(html.includes(`href="${publicHref(link.path, language)}"`), link.path);
  }
});

test('guides state no prices, ratings or unconfirmed guarantees', () => {
  for (const language of languages) for (const guide of getGuides(language)) {
    const text = JSON.stringify(guide);
    assert.doesNotMatch(text, /CHF|Fr\.\s?\d|\d+\s?%|ratingValue|aggregateRating/);
  }
  assert.equal(getRouteDisposition('/ratgeber/unbekannt').status, 404);
  assert.equal(getPageSeo('/ratgeber/unbekannt').indexable, false);
});
