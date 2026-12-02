The customer and sign-in presentation copy is split into one module per language.
Each module contains a complete set of values, including any German fallback
already resolved by the previous translators. No runtime German dictionary is
imported alongside a visitor's selected language.

`AccountLocaleBoundary` waits for the exact language before rendering its
children. It preserves language changes, deduplicates requests, ignores a stale
completion after unmount, and provides translated loading/error/retry labels.
Those three loader labels are intentionally small and eager so failures can be
understood even when the language module cannot be fetched.

Synchronous SSR consumers must call `await loadAccountLocale(language)` before
rendering. The SEO renderer does so per language. Node presentation suites use
`tests/helpers/load-account-locales.mjs`; that test helper is never a browser
entry. Public account navigation has a real localized link while its menu copy
loads, so a loading or failed request does not prevent reaching sign-in.

Keep the same keys and nested screen/step structure in all six modules. Add new
copy to the selected-language data rather than restoring six-column dictionaries
to the wrapper files. When a translation is missing, include the German value in
that locale's module before release. The locale-loading tests check complete
key sets and frozen semantic hashes of the strings extracted during this split.

The existing copy functions, record-shaped `authCopy`/`onboardingCopy`, source
identifiers and locale normalization rules remain available. Their values must
be read after the language is loaded; reading another not-yet-loaded language
throws rather than briefly rendering another visitor language. Private-route
titles/descriptions are also stored here to avoid importing the public SEO/FAQ
catalogue into the account route.

Administrator screens remain an independent lazy import. Their business logic,
navigation and translated content are preserved; customer routes do not fetch
the owner screen or its full dictionary.
