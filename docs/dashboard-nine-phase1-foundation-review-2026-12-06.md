# Invoice payment foundation — local review, 6 December 2026

Follow-up: `dashboard-nine-phase1-connected-review-2026-12-06.md` records the subsequent route, OTP, CTA and renewal connections. This document preserves the earlier foundation checkpoint.

## Scope and status

Phase 0 was completed and delivered as the two-page `Informe-previo-Kraken.pdf` in the parent workspace's `outputs/dashboard-nine-phase0-2026-12-06` directory. Its findings describe production commit `80a5184` and remain the baseline.

This is **part of Phase 1, not the completed payment flow**. Changes are isolated in branch `codex/dashboard-nine-payments-2026-12-06`, based on prepared TEST source `4a50918e9f00bbbb1dae0ad962b8dc2878705fe3`. Production is unchanged. No account, credential, permission, invoice, booking, bank snapshot, email queue or payment-provider configuration was changed. No email or real/test-provider payment was sent.

The owner confirmed that a separate Payrexx TEST instance does not exist yet and will create it. Do not switch `krakenpfm` LIVE into TEST. Do not ask for keys in chat.

## Implemented in this branch

- Reused and independently tested the prepared server catalogue: nine Gateway methods, six public brands, readiness-gated browser capabilities. Its existing code is not newly published by this change.
- Added optional persisted invoice context to the Payrexx adapter: invoice number/version, concept, customer fields and language-specific return URLs with success/failed/cancelled display hints. Reference, invoice prefix and provider mode must match. Existing booking callers retain their previous behavior until invoice integration is wired.
- Read the actual payment brand/wallet only from the authenticated provider transaction after amount, CHF, reference, transaction, mode and instance checks. Unknown methods remain unknown. Store a known method only after a non-stale verified settlement; display it in the invoice and export it in Cash CSV. Historical invoices without that evidence still say Payrexx. Stored invoice originals are not rewritten.
- Added an encrypted opaque invoice locator (lowercase hex, maximum 60 days), separate from authorization. A verified account must match the persisted owner UID and email. An unowned guest invoice instead requires a six-digit mailbox code: ten-minute expiry, five attempts, atomic one-time consumption and rate limits. The resulting host-only Secure/HttpOnly/SameSite=Strict cookie lasts at most 30 minutes. Adopting a guest invoice into an account invalidates its previous guest grants. Payment permission is revoked when settled; a separate read-only receipt purpose still requires independently verified recipient proof. Void invoices are denied.
- Added a reusable six-language payment view with verified-access, ready, checking, failed, paid, refund, expiry and unavailable states. It hides invoice/address/bank/email information before proof, exposes the payment button prominently, offers invoice/receipt actions, and supports invoice-bound QR/bank instructions without fabricating missing bank data. Refunds show original/refunded/net amounts only with consistent payment evidence.
- Added a local, static visual fixture at `http://127.0.0.1:4327/`. It uses fictitious TEST data; its buttons do not charge, send or download anything. The yellow fixture label is not part of the reusable component.

## Evidence and limits

- **166 focused tests passed, zero failed or skipped.** Includes existing booking/webhook/invoice security and lifecycle tests, new catalogue readiness tests, adapter invoice context and method checks, cross-account/cross-invoice authorization, OTP replay/expiry and six-language rendering/refund states.
- TypeScript check passed with a 2 GB memory limit. Client production bundle and server bundle compiled. The client build deliberately omitted copying public assets into the temporary build directory; it is a compile check, not a Vercel release. Existing large-chunk and server CJS `import.meta` warnings remain; neither is evidence of a completed performance phase.
- Browser fixture measured in German and Spanish at 1440×900, 1200×668, 390×844 and 844×390: no horizontal overflow, no visible target smaller than 44×44, all logo assets loaded. The complete pay button ends at y=356.5 in portrait and y=311.6 in landscape, within both first viewports. A first landscape check exposed a clipped button; the scoped low-height layout corrected it.
- Reduced-motion emulation: spinner animation `none`, no second payment action while checking. Verification view contained none of the supplied fixture invoice number, amount, address or masked email.
- Evidence directory in the parent workspace: `outputs/dashboard-nine-phase1-2026-12-06/`. It contains the test/build logs, `visual-measurements.json`, `checking-reduced-motion.json`, eight layout screenshots and access/paid-state screenshots. These prove local presentation and isolated behavior, **not a genuine provider payment or connected OTP delivery**.

## Files changed

New presentation: `components/InvoicePaymentPage.tsx`, `components/invoice-payment-page.css`, `src/invoicing/payment-page-copy.ts`.

New authorization primitive: `server/invoice-payment-access.ts`.

Verified method transport/presentation: `src/invoicing/payrexx-method.ts`, `src/invoicing/types.ts`, `src/invoicing/client.ts`, `server/booking.ts`, `server/booking-invoices.ts`, `server/booking-invoice-cash.ts`, `components/account/InvoicePanel.tsx`.

Adapter and review fixture: `server/booking-payrexx.ts`, `scripts/invoice-payment-page-preview.mjs`.

Tests: `tests/payment-capabilities.test.ts`, `tests/payrexx-invoice-adapter.test.ts`, `tests/invoice-payment-access.test.ts`, `tests/invoice-payment-page.test.mjs`, `tests/booking-full-prepayment.test.ts`, `tests/booking-invoices.test.ts`, `tests/booking-invoice-client.test.ts`, `tests/booking-invoice-panel.test.mjs`, `tests/booking-invoice-cash.test.ts`.

## Still required to complete Phase 1

1. Wire private atomic challenge storage and the existing transactional-email delivery system; keep sender/recipient/language server-owned. Derive identity from a revoked-token check and current account availability; never downgrade an invalid authenticated request to anonymous guest-cookie access.
2. Wire the dynamic `/{lang}/zahlung/{token}` route, private/no-store/noindex headers, route/SEO protection and all invoice-specific APIs. Every data, PDF, receipt and checkout operation must reauthorize the current binding. Route names and URLs currently are not installed in the SPA.
3. Connect authenticated and guest CTAs to this page; integrate persisted invoice context with the canonical checkout service. The optional adapter context alone does not change current checkout references or redirects.
4. Implement safe renewal and reconciliation across expired/in-flight attempts. Payrexx documents that expiry is not returned as an expired Gateway state and an attempt begun before expiry may finish later. Do not infer safe renewal from `waiting` or blindly replace an uncertain POST. Retain and reconcile old attempts before trusting a new one.
5. Allow an eligible open/overdue invoice to be paid after the service; current old checkout eligibility still cuts it off. Add the ten-minute reconciliation fallback, verified owner notice and activity evidence without duplicate receipt emails.
6. Finish the QR/address/public-reference integration and get three SIX validations and Swiss bank-app scans without paying. No real PDF has been regenerated or corrected in this work.
7. Connect the separate Payrexx TEST instance, then prove card/TWINT, success/failure/cancel returns, one paid invoice and receipt, genuine green webhook delivery, false-webhook rejection and replay idempotence. Local mocked tests are not this acceptance.

Phases 2–7 and final scorecard remain as reported in Phase 0. The approved short-notice reminder omission is recorded there; no historical contract or scheduled job was modified. In particular, leave K-2026-0CX0BHUG's delivered initial request and its legitimate 8 December reminder untouched.

## Primary provider references

- [Gateway fields and method/provider filters](https://developers.payrexx.com/reference/create-a-gateway)
- [Authenticated transaction fields](https://developers.payrexx.com/reference/retrieve-a-transaction)
- [Gateway expiry and in-flight attempts](https://docs.payrexx.com/developer/guides/gateway/payment-page-expiry)
