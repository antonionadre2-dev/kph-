# Route migration and selective legacy URL cleanup

The baseline migration and the current public-page review were published on 2 December 2026. This follow-up, dated 3 December 2026, recovers two proven legacy URLs for a still-relevant flat-handover article; it does not request bulk removals in Search Console. Deployment evidence is recorded separately from this routing inventory.

German remains the Swiss German reference without a prefix. English, Spanish, Portuguese, Italian and French use `/en/`, `/es/`, `/pt/`, `/it/` and `/fr/`. Every reviewed translation has a self canonical, six reciprocal language links and German `de-CH` as `x-default`. The sitemap contains the same 27 reviewed pages in six languages: 162 canonical URLs, each with a 200 route policy. Modification dates come from the reviewed content-date source, rather than the date of an inventory rebuild.

| Previous URL | Current URL | Status |
| --- | --- | --- |
| `/about` | `/ueber-uns` | 301 |
| `/quote?lang=es&service=end` | `/es/offerte?service=end` | 301 |
| `/services/zurich/end-of-tenancy?hl=fr` | `/fr/umzugsreinigung/zuerich` | 301 |
| `/services/winterthur/daily-cleaning` | `/wohnungsreinigung/winterthur` | 301 |
| `/reinigung/uster` | `/reinigung/region-zuerich` | 301 |
| `/reinigung/neuhausen-am-rheinfall` | `/reinigung/kanton-schaffhausen` | 301 |
| `/blog/wohnungsabgabe-zurich-perfekte-uebergabe` | `/ratgeber/wohnungsabgabe-zuerich-checkliste` | 301 |
| `/blog/1` | `/ratgeber/wohnungsabgabe-zuerich-checkliste` | 301 |
| `/services/zurich/gardening` | Removed service | 410 |
| `/commercial` | Removed business page | 410 |

`src/routing/site-paths.ts` is the shared URL authority for native links, navigation and metadata. `src/routing/route-policy.ts` defines permanent redirects and removed routes. Legacy language parameters are removed after the locale is moved to the prefix. Other query values, repeated query keys, service selection and opaque booking/recovery values are preserved. Native links preserve fragments; a browser retains its original fragment across an HTTP redirect whose Location has no fragment. Unknown routes remain 404. API and asset URLs are not language-prefixed.

The complete table is [ROUTE_MIGRATION.csv](./ROUTE_MIGRATION.csv): 736 inventoried URLs, with 286 redirects, 440 removals, 10 retained URLs and no unhandled route. The useful handover article moves to its relevant current guide in one hop, including all six language choices, query context and fragments. Other retired blog content, including the former smart-facility-management article, remains 410. Historical municipality URLs map to their existing parent regional hub; this is not a claim that a date or service at every surrounding address is confirmed. The regional pages request the actual address and check the job individually.

The inventory script uses historical sitemap revisions through pre-migration base `d299da3` when that Git object is available. In a shallow checkout that omits it, the script seeds the inventory from **the CSV committed at HEAD**, preserving its source URLs and evidence labels. It recalculates every destination and status from the current route policy; it never treats old CSV destinations as routing rules. Former-router aliases and the proven `/blog/1` article alias are then included in either mode. Output reports the mode, historical-base availability, seed commit/path and seed URL count, so a fallback cannot be mistaken for a fresh historical-sitemap audit. A missing or malformed committed seed, or an unclassified historical URL, stops regeneration before either CSV is overwritten.

[URL_REMOVALS.csv](./URL_REMOVALS.csv) lists only the 410 URLs whose former search results should be retired; the recovered handover article is no longer in that list. A 410 must remain fetchable so search engines can observe it. Replaced pages use permanent redirects rather than a removal request. Inspect representative responses after deployment and keep the current sitemap in Search Console. These server responses do not guarantee when Google changes its results.

`/quote-demo` is retained with `noindex`; this cleanup does not retire the demo or customer flows. Customer access, authentication, review invitations and opaque saved booking links remain outside the sitemap. The renamed calculator retains no-store caching and no-referrer handling, including translated prefixes.

Service JSON-LD derives published numeric offers from the same calculator engine and visible price cards. Request-only selections do not acquire an invented numeric offer. End-of-tenancy FAQs and regional/service FAQs match visible content; FAQ markup does not promise a rich result. The single business entity uses its operating name, the true Schaffhausen address, and coordinates from the official Swiss building address register record `102196962`, checked on 25 November 2026. Insurance coverage, any unconfirmed commercial conditions, verified reviews, and a response-time commitment remain owner decisions. This cleanup does not change prices or structured-data offers.

Run `node --import tsx scripts/audit-route-migration.mjs` to regenerate the CSV files. The 3 December shallow-checkout run reported fallback provenance from commit `b7050923d4f5b0d08ebf3f15d7ea9d4fc93e8250`, seeding all 735 previously reviewed URLs and adding `/blog/1` for the current total of 736. Tests cover the complete inventory, all 162 canonical language URLs and a plain Node server graph with real local HTTP requests for public pages, redirects, 410/404 responses, private indexing, security headers and CORS. No production account, DNS or search account is changed by these checks.
