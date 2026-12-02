import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { needsAuthSession } from '../src/auth/access.ts';
import { getRouteDisposition } from '../src/routing/route-policy.ts';
import { isRouteValid, parsePath } from '../src/routing/router.ts';
import { publicHref } from '../src/routing/site-paths.ts';
import { getPageSeo } from '../src/seo/metadata.ts';
import { clientSeoState } from '../src/seo/client-state.ts';
import { injectPageSeo } from '../src/seo/html.ts';
import { isPrivatePath, isPrivateUrl } from '../src/seo/crawl-policy.ts';
import { getSitemapUrls } from '../scripts/generate-sitemap.mjs';

const languages = ['de', 'en', 'es', 'pt', 'it', 'fr'] as const;
const labels = ['Ihr Kraken-Konto', 'Your Kraken account', 'Su cuenta Kraken', 'A sua conta Kraken', 'Il suo account Kraken', 'Votre compte Kraken'];
const actionQuery = '?mode=resetPassword&oobCode=synthetic-private-action&apiKey=synthetic-public-key&continueUrl=https%3A%2F%2Funtrusted.example%2Fprivate&lang=es';
const shell = '<html lang="de-CH"><head><title>Old page</title><meta name="robots" content="index, follow"><link rel="canonical" href="https://krakenpfm.ch/"></head><body><div id="root"></div></body></html>';

test('the native Firebase action entry accepts every locale without redirecting its one-time code', () => {
  for (const language of languages) {
    const entry = '/auth/action' + actionQuery.replace('lang=es', 'lang=' + language);
    assert.deepEqual(getRouteDisposition(entry), { status: 200 });
    assert.deepEqual(parsePath(entry), { page: 'auth-action', cityId: '', serviceId: '' });
    assert.equal(isRouteValid(entry), true);
  }
});

test('localized action pages and the German prefix alias resolve to the action handler', () => {
  for (const language of languages) {
    for (const route of new Set([publicHref('/auth/action', language), '/' + language + '/auth/action'])) {
      assert.deepEqual(getRouteDisposition(route + actionQuery), { status: 200 }, route);
      assert.equal(parsePath(route).page, 'auth-action', route);
    }
  }
  for (const unrelated of ['/auth', '/auth/action/unknown', '/es/auth/reset']) assert.equal(isRouteValid(unrelated), false);
});

test('action metadata is localized and private without publishing capabilities or public business schema', () => {
  for (const [index, language] of languages.entries()) {
    const route = publicHref('/auth/action', language);
    const address = route + actionQuery.replace('lang=es', 'lang=' + language);
    const metadata = getPageSeo(address), state = clientSeoState(address);
    assert.equal(metadata.title, labels[index] + ' | Kraken PFM');
    assert.equal(metadata.h1, labels[index]);
    assert.equal(metadata.indexable, false);
    assert.match(metadata.robots, /noindex/);
    assert.equal(metadata.canonical, 'https://krakenpfm.ch' + route);
    assert.deepEqual(metadata.hreflangs, []);
    assert.deepEqual(metadata.structuredData, []);
    assert.equal(state.canonical, metadata.canonical);
    assert.equal(state.indexable, false);
    const html = injectPageSeo(shell, address);
    assert.doesNotMatch(html, /synthetic-private-action|synthetic-public-key|untrusted\.example|hreflang=/);
    assert.doesNotMatch(html, /Page not found|Seite nicht gefunden|Página no encontrada/);
    const schema = JSON.parse(html.match(/<script id="kraken-page-schema" type="application\/ld\+json">([^<]+)<\/script>/)![1]);
    assert.deepEqual(schema['@graph'], []);
    assert.equal(isPrivatePath(route), true);
    assert.equal(isPrivateUrl(address), true);
  }
});

test('authentication actions stay out of public sitemaps and canonical-language crawl paths', () => {
  const urls = getSitemapUrls(), robots = readFileSync(new URL('../public/robots.txt', import.meta.url), 'utf8');
  assert.equal(urls.length, 162, 'Only the two reviewed public guides expand the public inventory; account actions stay excluded');
  assert.ok(urls.every(url => !new URL(url).pathname.includes('/auth')));
  for (const language of languages) {
    const prefix = language === 'de' ? '' : '/' + language;
    assert.ok(robots.split('\n').includes('Disallow: ' + prefix + '/auth'), language);
  }
});

test('using a Firebase email action does not require or implicitly resolve a customer login session', () => {
  for (const language of languages) {
    assert.equal(needsAuthSession(publicHref('/auth/action', language)), false);
    assert.equal(needsAuthSession('/' + language + '/auth/action'), false);
    assert.equal(needsAuthSession(publicHref('/login', language)), true);
  }
});

test('real HTTP action responses are private, nonredirecting and never echo the action payload', async () => {
  const previousDirectory = process.cwd(), previousVercel = process.env.VERCEL, previousNodeEnv = process.env.NODE_ENV;
  const fixture = mkdtempSync(path.join(tmpdir(), 'kraken-auth-action-http-'));
  mkdirSync(path.join(fixture, 'dist'));
  writeFileSync(path.join(fixture, 'dist/index.html'), shell);
  let server: ReturnType<typeof createServer> | undefined, closeApplication: (() => unknown) | undefined;
  try {
    process.chdir(fixture); process.env.VERCEL = '1'; process.env.NODE_ENV = 'production';
    const module = await import('../server.ts');
    const lifecycle = await module.appReady; closeApplication = lifecycle.close;
    server = createServer(module.default);
    await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve));
    const origin = 'http://127.0.0.1:' + (server.address() as { port: number }).port;
    for (const route of ['/auth/action', ...languages.map(language => '/' + language + '/auth/action')]) {
      const response = await fetch(origin + route + actionQuery, { redirect: 'manual', headers: { Host: 'krakenpfm.ch' } });
      assert.equal(response.status, 200, route);
      assert.equal(response.headers.get('location'), null, route);
      assert.equal(response.headers.get('cache-control'), 'private, no-store', route);
      assert.equal(response.headers.get('referrer-policy'), 'no-referrer', route);
      assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow', route);
      const html = await response.text();
      assert.doesNotMatch(html, /synthetic-private-action|synthetic-public-key|untrusted\.example/);
      assert.match(html, /Kraken PFM/);
    }
  } finally {
    if (server) await new Promise<void>(resolve => server!.close(() => resolve()));
    await closeApplication?.();
    process.chdir(previousDirectory);
    if (previousVercel === undefined) delete process.env.VERCEL; else process.env.VERCEL = previousVercel;
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previousNodeEnv;
    rmSync(fixture, { recursive: true, force: true });
  }
});
