# Connected TEST invoice review — 6 December 2026

## Scope and deployment

Only the isolated `kraken-chat-test` Firebase project, default Firestore database and `kpfm-chat-test-20261203` Vercel Preview were used. `BOOKING_INVOICES_ENABLED=true` was added to that Preview. Booking payment and generic booking email credentials remain absent. Production `krakenpfm.ch` was not deployed or reconfigured. Firestore rules, indexes, IAM, region, billing and quotas remain unchanged.

The invoice checks below used TEST deployment `dpl_92GNxqckvJQvi3ppR4A8knTBKQJj`, application source `86a16580fdda094812d568bc9e8ccc4cdb04a843`, including the runtime payment-offer correction in `payment-checkout-review-2026-12-06.md`. The stable TEST preview remains `https://kpfm-chat-test-20261203.vercel.app`; its subsequent bank-message update is recorded in `invoice-bank-message-review-2026-12-06.md`. Technical payment/email readiness remains false; no online payment is simulated by the preview.

Build verified 581 static files, 90 frontend dependencies, all generated runtime HTML and accepted legal documents. The function's 2,166 runtime dependency files are physically contained; an actual server import, Firebase Admin/Svix import and local health request passed without provider calls. Candidate and stable alias checks covered seven routes, 90 frontend assets and six original brand SVG hashes. Rollback: invoice-enabled deployment `dpl_Dn2vGddBurb2VKbYq9tQV9CPr3AL`.

## Actual connected invoice checks

Using the two existing approved TEST identities, the executor signed in with real passwords and verified UIDs and roles. It created six clearly labelled synthetic homes at Testweg 99, six current-catalogue requests, owner confirmations and six unpaid TEST invoices. Each request selected one of DE/EN/ES/PT/IT/FR.

For every invoice:

- Repeating issuance returned the same number; no duplicate invoice was created.
- Customer and owner invoice reads showed the same correct TEST document and amount.
- Actual private PDF download succeeded. All six PDFs were extracted and their language title, invoice number and TEST marker verified; all six pages were rendered and visually reviewed.
- Anonymous invoice/PDF access returned 401. Unpaid receipt access returned 409. Missing TEST bank details returned 409. Checkout returned 503 and created no Gateway or transaction.
- Canonical records remained tied to this run, its new home, approved UID, TEST mode and exact notes. No third-customer isolation proof is claimed.

No TEST bank data was configured, so these documents deliberately have no payable QR. A later bounded production diagnosis is recorded in `invoice-bank-message-review-2026-12-06.md`; these TEST fixtures alone did not diagnose production.

## Session fixture and final queue cleanup

The first preflight stopped before writes because the approved TEST customer's phone was empty. A reviewed wrapper saved a private exact backup, set only a clearly synthetic phone and monotonically advanced the revision, then restored the original phone presence/value. Unrelated profile fields remained unchanged. No real phone, Auth user, role or production profile was changed.

The six-invoice HTTP run completed its financial/PDF/negative checks, then its original final inventory assertion failed: it incorrectly assumed every optional reminder would remain queued. The existing application had safely cancelled reminder jobs because payment/scheduling was unavailable. This was a harness assumption, not a delivery failure. The original failed report remains intact.

The guard was corrected and independently tested. A bounded cleanup checked the exact run/booking/home/UID binding and each job's ID digest and absence of provider/delivery attempts. It cancelled 24 queued jobs across two bounded passes and preserved six already-cancelled application jobs. Final read-only verification found all 30 jobs terminal, no delivery attempts, no provider IDs and no sent timestamps. No queue was drained, email sent or invoice recreated. A separate final-verification report binds the original report and all PDF hashes.

Twelve offline guard/wrapper tests passed after this repair. The application payment review separately passed 207 relevant tests and TypeScript.

## Real browser views

The final connected view proof passed with two independent Chrome sessions: customer ES at 375 × 812 and owner DE at 1280 × 900. Seven screenshots cover list, invoice detail, total and owner cash overview. Both sessions displayed the same TEST invoice and amount, with no horizontal overflow, blocked requests or browser exceptions. The only API error in each was the expected 409 for unconfigured TEST bank details. No financial action or PDF download was triggered by the browser proof.

The customer welcome was dismissed through the actual UI with the narrowly allowed onboarding PATCH; its original preference presence/value was restored afterwards, preserving phone and all unrelated fields and advancing the revision monotonically. No physical-device claim is made. Two earlier harness attempts were retained: one blocked an Auth CORS preflight too strictly; one needed explicit German navigation. Neither required a product change.

Final browser report: `invoice-view-proof-3748d7ba-ae4b-4949-b554-650828011b5d.json`. Screenshots include `customer-es-375-invoice-detail.png`, `owner-de-1280-cash.png` and `owner-de-1280-invoice-detail.png` in the evidence directory below.

## Evidence

Local evidence directory in the parent workspace: `outputs/dashboard-invoices-connected-2026-12-06/`.

- `invoice-final-verification.json`: successful independent final check, linked original report hash and six PDF hashes.
- `invoice-proof-ba39ea89-ca4f-44e4-8c90-385037415b45.json`: original complete-per-invoice checks and retained final inventory failure.
- `invoice-final-cleanup.json`: final bounded cleanup; zero blocked jobs and profile restored.
- `pdf-language-check.json`, `TEST-R-2026-0001-de.pdf` through `TEST-R-2026-0006-fr.pdf`, and `invoice-<language>.png`.
- `payment-candidate-proof.json`, `payment-alias-proof.json`, `payment-artifact-verification.json`, `payment-runtime-proof.json`.
- `final-guard-tests.log`, `payment-validation.log`, `typecheck-final.log`.

## Still pending

A real provider TEST payment, authentic webhook delivery and paid-invoice receipt await the separate Payrexx account the owner will create. Production remains LIVE and the Make webhook is intact. A later read-only production sample found two old bank snapshots and one expired payment window; see the dedicated bank-message review. No production invoice, bank snapshot or payment state was altered.
