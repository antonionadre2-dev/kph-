# Bank instructions and QR review — 6 December 2026

## Production diagnosis

A bounded, read-only query used the existing verified operator session with no new scopes. It targeted project `vivid-kite-477020-h6`, named database `ai-studio-c3c196d8-4523-4697-b51a-e29a8cc2483a`, at most three invoice documents and only their linked bookings. Two invoice/booking pairs were present. No application payment endpoint, provider, PDF archive or write API was called. No private record bodies, bank numbers or routing messages were recorded in the report.

Both invoices are open, confirmed and unpaid. Their frozen bank accounts differ from the owner's latest certificate. One is technically eligible to generate its existing QR. The other has an expired payment window and correctly refuses payment details. These are a recent sample, not an audit of every invoice. The current runtime bank configuration was not inspected.

The certificate's local CHF rail identifies Revolut Bank UAB as creditor, with a Lithuanian address, and requires a specific beneficiary message. That message is distinct from the invoice's RF reference. The existing v1 model supports only a Swiss/Liechtenstein creditor and an invoice-specific SCOR reference; replacing the old account alone would not preserve this routing instruction. This change adds no owner bank details; its tests use synthetic/public fixtures and it does not install bank details in TEST.

## Versioned preparation

The new explicit configuration/snapshot version 2 supports a reviewed LT creditor address, ordinary CH/LI IBAN, `paymentReferenceType:NON`, empty structured reference and an exact, separately frozen `paymentMessage`. It binds that snapshot to its invoice number. It does not append the invoice number, translate, trim or normalize the bank's message. Unsupported characters fail validation before invoice creation; accepted text must also be printable by the current PDF font.

The official QR encoder must receive an omitted reference property for NON: passing an empty reference string produces SCOR in the installed SDK. Tests inspect the encoded payload and actual QR symbol for this distinction, empty reference, creditor country, exact amount and exact message, including repeated and edge spaces. This is encoder verification, not an independent bank or SIX portal acceptance test.

Version 1 retains its original serialized field order, hash and SVG output. Old invoices and archived PDF originals are not backfilled, reissued or overwritten. Adding a bank snapshot to an old invoice would change its archive digest while retaining its document ID, so that unsafe migration is intentionally not performed. An expired window is not bypassed or extended.

The customer and owner bank panels use the six-language label “Message for beneficiary” for NON. The actual bank message remains unchanged. A shared beneficiary message cannot automatically identify an invoice: owner recording still requires explicit invoice selection, exact amount, date, revision, bank receipt confirmation and idempotency. The server derives reference type from the frozen snapshot; the browser's presentation flag is removed before transmission.

TEST v2 configuration accepts only an official SIX nonpayable notice, encodes CHF 0.00 and visibly identifies TEST outside the QR quiet zone. Arbitrary routing-message tests use fictitious LIVE-mode data in memory only; they are never connected to a bank or delivered as real payment instructions.

## Validation and evidence

All 108 invoice/bank automated checks passed, covering configuration/snapshot validation, immutable v1 compatibility, QR/PDF generation, customer API validation, six-language UI, manual settlement permission/revision/amount checks, one receipt job and preserved archived originals. All 14 read-only transport/diagnostic tests passed, covering pinned hosts/database, bounded query paths, credential validation and absence of write methods. TypeScript and whitespace validation passed. Six synthetic TEST PDFs were generated and every page visually reviewed: one A4 page per language, no observed layout or glyph defects. No owner bank details or provider calls are used in those files.

The code is deployed only to TEST: source `e3b9ad03466c40975e88327005d19c894c75a479`, deployment `dpl_DHGkcMMhZZCTb7fJgAemQfTNwBKw`, stable alias `https://kpfm-chat-test-20261203.vercel.app`. Candidate and stable-alias checks passed seven routes and all 90 frontend dependency hashes; anonymous dashboard/invoice reads remain 401. Build verification covered 581 static files and 211 runtime HTML files. The contained function includes 2,166 runtime dependencies, and actual server/Firebase Admin/Svix imports plus local health succeeded. Optional native/color-module trace warnings and licence-text parser warnings did not prevent the contained runtime smoke check. No bank profile was installed: this deployment prepares the v2 capability but does not activate a real Revolut QR or a Payrexx TEST payment. Rollback TEST deployment: `dpl_92GNxqckvJQvi3ppR4A8knTBKQJj`.

After updating the stable alias, both approved TEST identities signed in through the real Firebase password endpoint. The dashboard verified customer/admin roles and UID bindings; both accounts read all six existing invoices. All 12 private PDF downloads matched their previously recorded hashes, with the original amount, language, owner binding and unpaid state. No invoice was issued or payment recorded. This HTTP read proof does not claim zero technical rate-limit/metadata writes, and does not claim a browser/device test of a configured NON invoice. Report: `existing-invoices-regression.json`.

The production frontend entry was checked before and after and remains `/assets/index-BIbxl-2k.js`; no production deployment or environment change was made.

Local evidence is in `outputs/invoice-qr-next-step-2026-12-06/` in the parent workspace: `production-qr-detailed-diagnosis.json`, `final-bank-tests.log`, `typecheck-final.log` and `pdf-review/`. Read-only transport sources/tests are retained separately in `outputs/dashboard-connected-validation-2026-12-06/booking-isolation/`. The temporary official Firebase CLI installation used for operator authorization was removed after the diagnosis to recover disk space; the existing private session and redacted evidence remain intact.

## Activation still required

No production deployment, bank configuration change, invoice reissue, customer notification, charge or transfer is part of this preparation. Firestore rules, indexes, IAM, billing, quotas and region remain unchanged. Before enabling the latest local CHF rail, compare an official account-generated Revolut QR or obtain confirmation of the bank's required creditor/message fields. Format/checksum validation does not prove funds will reach the intended beneficiary. Existing invoices require a separate reviewed payment-instruction process, rather than a silent rewrite of their original PDF.

A real Payrexx TEST transaction, authentic green webhook delivery and paid receipt still require the separate verified TEST account the owner will create. Keep production `krakenpfm` in LIVE; leave the Make webhook unchanged.

## Primary references

- [SIX QR-bill v2.4, applicable from 14 November 2026](https://www.six-group.com/dam/download/banking-services/standardization/qr-bill/ig-qr-bill-v2.4-en.pdf): NON reference, unstructured message and nonpayable notices.
- [Revolut local Swiss transfers](https://help.revolut.com/en-CH/help/adding-money/add-money-with-a-bank-transfer/how-to-make-bank-transfers-to-a-swiss-revolut-account/): beneficiary and required message for local CHF transfers.
- [Revolut QR sharing](https://help.revolut.com/en-CH/help/transfers/more-help-with-transfers/swiss-qr-code/sending-and-receiving-qr-code-payments/): account-generated QR instructions.
