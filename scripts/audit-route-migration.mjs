import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { getRouteDisposition, RETIRED_PAGE_PATHS, RETIRED_SERVICE_SLUGS } from '../src/routing/route-policy.ts';
import { ROUTE_MUNICIPALITIES } from '../src/routing/municipalities.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const historicalBase = 'd299da3';
const csvRow = values => values.map(value => '"' + String(value).replaceAll('"', '""') + '"').join(',');
let historicalBaseAvailable = false;
try {
  git(['cat-file', '-e', `${historicalBase}^{commit}`]);
  historicalBaseAvailable = true;
} catch (error) {
  if (error.code === 'ENOENT') throw error;
}
const commits = historicalBaseAvailable
  ? git(['log', historicalBase, '--format=%H', '--', 'public/sitemap.xml']).trim().split('\n').filter(Boolean)
  : [];
const inventory = new Map();
let provenance;
if (!historicalBaseAvailable) {
  // A shallow clone may omit the old sitemap history. Reuse only the source
  // URLs and evidence from the reviewed, committed inventory, never its old
  // destinations or status codes. A missing or malformed seed must fail closed.
  const seedPath = 'docs/ROUTE_MIGRATION.csv';
  const seedCommit = git(['rev-parse', 'HEAD']).trim();
  const [header, ...lines] = git(['show', `${seedCommit}:${seedPath}`]).trim().split(/\r?\n/);
  if (header !== 'old_url,new_url,status,evidence') throw new Error(`Unexpected inventory header in ${seedPath}`);
  for (const line of lines) {
    const columns = [...line.matchAll(/"((?:[^"]|"")*)"(?:,|$)/g)].map(match => match[1].replaceAll('""', '"'));
    if (columns.length !== 4 || csvRow(columns) !== line) throw new Error(`Invalid committed inventory row: ${line}`);
    const [source, , , evidence] = columns;
    const url = new URL(source, 'https://krakenpfm.ch');
    if (url.origin !== 'https://krakenpfm.ch' || source !== url.pathname + url.search || !evidence) {
      throw new Error(`Invalid committed inventory source: ${source}`);
    }
    inventory.set(source, evidence);
  }
  if (!inventory.size) throw new Error('The committed migration inventory is empty.');
  provenance = { source: 'committed migration inventory fallback', seedCommit, seedPath, seededUrls: inventory.size };
} else {
  provenance = { source: 'historical Git sitemaps', historicalBase };
}
for (const commit of commits) {
  const xml = git(['show', `${commit}:public/sitemap.xml`]);
  for (const match of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
    const url = new URL(match[1].replaceAll('&amp;', '&'));
    inventory.set(url.pathname + url.search, 'historical sitemap');
  }
}
// Explicit routable aliases in the former router are included even if absent from a sitemap.
for (const place of ROUTE_MUNICIPALITIES) inventory.set('/reinigung/' + place.slug, 'former municipality router');
for (const city of ['schaffhausen', 'zurich', 'zuerich', 'winterthur', 'neuhausen', 'stein-am-rhein']) {
  for (const service of [...RETIRED_SERVICE_SLUGS, 'end-of-tenancy', 'daily-cleaning', 'deep-cleaning', 'moving-furniture', 'window-cleaning']) {
    inventory.set(`/services/${city}/${service}`, 'former service router');
    inventory.set(`/seo/${city}/${service}`, 'former service alias');
    inventory.set(`/reinigung-${city}-${service}`, 'former German service alias');
  }
}
for (const alias of ['/about', '/ueber-kraken', '/our-story', '/quote', '/consultation', '/contact', '/contacto', '/services', '/imprint', '/reinigung/uhwiesen', ...RETIRED_PAGE_PATHS]) inventory.set(alias, 'former static router');
inventory.set('/blog/1', 'former blog router');
const rows = [...inventory].map(([source, evidence]) => ({ source, evidence, ...getRouteDisposition(source) })).sort((a, b) => a.source.localeCompare(b.source));
const unmatched = rows.filter(row => row.status === 404);
if (unmatched.length) throw new Error(`Unclassified historical routes; inventories were not overwritten: ${unmatched.map(row => row.source).join(', ')}`);
const csv = records => 'old_url,new_url,status,evidence\n' + records.map(row => csvRow([row.source, row.location || '', row.status, row.evidence])).join('\n') + '\n';
writeFileSync(path.join(root, 'docs/ROUTE_MIGRATION.csv'), csv(rows));
writeFileSync(path.join(root, 'docs/URL_REMOVALS.csv'), csv(rows.filter(row => row.status === 410)));
console.log(JSON.stringify({ historicalBase, historicalBaseAvailable, provenance, historicalSitemapCommits: commits.length, inventoried: rows.length, redirected: rows.filter(row => row.status === 301).length, removed: rows.filter(row => row.status === 410).length, retained: rows.filter(row => row.status === 200).length, unmatched: unmatched.map(row => row.source) }, null, 2));
