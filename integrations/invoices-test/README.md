# Invoice integration — local TEST module

Adapted from the user's `kraken-facturas-codigo-y-evidencias (1).zip`, dated
29 November 2026. This directory contains server logic, shared DTOs and tests.
It is not mounted in the live Express server and does not replace the existing
booking, payment, authentication or email system. No production data, provider
credentials or customer documents are included.

## Local checks

Run from the repository root, using the existing TypeScript runner and this
module's separately installed dependencies:

```sh
node --import tsx --test integrations/invoices-test/tests/*.test.ts
```

The original standalone-HTML assertion is preserved. Its large preview is
reference material rather than a deployable module asset; the assertion skips
when that file is absent. To include all original checks, pass its filesystem
path explicitly:

```sh
INVOICE_TEST_REFERENCE_HTML='/absolute/path/to/kraken-facturas-test/deliverables/kraken-facturas-preview.html' \
  node --import tsx --test integrations/invoices-test/tests/*.test.ts
```

Tests use fictitious records and synthetic signed webhooks. HTTP tests bind
only to loopback. Payrexx transport tests use injected mocks; PDF/QR generation
is local. None of these checks demonstrates a real Firebase transaction,
Payrexx TEST payment, banking transaction, Resend delivery or SIX validation.

`tests/document-fixtures.ts` contains only the document fixtures needed by the
original QR/PDF tests. The demo App, role selectors, browser payment mutations
and public PDF collection were not copied.

## Router boundary

`createInvoiceRouter()` exports relative, bounded invoice/admin/webhook routes.
Unrelated paths pass through before parsing, authentication or the local 404.
An eventual TEST host must mount it under a dedicated prefix **before** any
parent JSON parser, retaining the webhook's signed raw bytes.
`createInvoiceApp()` is a standalone `/api` wrapper for local HTTP tests.
Neither function is imported by the production entry point.

The service requires `mode: 'TEST'` and emits only TEST invoices. The Firestore
adapter requires a `kraken_test_…` collection prefix. The default HTTP payment
adapter deliberately refuses unsafe retirement/renewal. These guards remain.

## Frozen data and private documents

- `BookingSnapshot` remains the trusted server input. Browser totals, deadlines,
  roles and success redirects cannot issue or pay an invoice.
- Signed discount lines are supported when quantity and cents agree and the
  final invoice sum remains strictly positive. Safe-integer and magnitude
  checks reject overflow. Payment/refund validation remains separate.
- Supply `billingSnapshot: captureBillingSnapshot(testBillingEnvironment)` to
  `InvoiceService`. It copies only issuer/bank facts, validates them and freezes
  them with each invoice. References derive from this frozen bank account.
  Later environment/config changes do not change historical documents.
- Normal JSON/list DTOs omit that private snapshot. Server PDF, receipt and
  authorized bank adapters use `getDocumentSource(actor, id)`, which applies
  the same ownership check and strips internal payment notes for customers.
  There is no HTTP endpoint returning the raw document source. Payment details
  remain blocked for invoices under payment review.
- `TestInvoiceDocuments` requires a frozen billing snapshot and an injected,
  private, atomic **create-only** `ImmutableInvoiceDocumentStore`. It verifies
  content identity and SHA-256 before returning stored bytes. Concurrent
  requests return the first committed document. Paid/cancelled invoices keep
  their original PDF; if it was never archived, the module fails rather than
  inventing a historical original. Receipts have immutable refund versions.
- Archive the original immediately after issuance, before checkout/email, using
  an idempotent persistent worker outside Firestore transaction callbacks.
  A real private archive adapter and that issuance/outbox wiring are still
  pending. This directory does not claim persistence through a process restart.

The public SIX example profile and fonts are TEST dependencies. QR previews
remain CHF 0.00 non-payment notices. Never transfer to example accounts or put
real customer PDFs in public directories. The direct renderer's snapshot-less
fallback exists only for the original TEST fixtures; non-TEST documents cannot
fall back to current environment values.

## Pending integration

An isolated TEST Firebase project and rules/emulator checks, the existing
confirmation transaction/outbox, guest grants and expiry, actual Payrexx TEST
checkout/TWINT/webhook verification, a persistent private document archive,
Resend worker and delivery tests, verified bank data, and SIX validation remain
separate work. Keep current production payment and email paths unchanged.
