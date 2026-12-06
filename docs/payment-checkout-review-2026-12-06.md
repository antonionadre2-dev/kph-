# Payment access review — 6 December 2026

## Implemented for review

The previous public payment catalogue was frozen at 2 December with no verified methods. It independently returned false for all LIVE checkout offers even when `/api/booking/config` reported `paymentReady:true`. This hid the calculator, customer order and invoice checkout actions. Technical readiness did not mean the interface offered a payment.

Availability and Gateway routing now belong to `server/payrexx-commercial-policy.ts`, based on the owner's 6 December account review. Only a safe six-brand projection and an offer flag reach the browser. The calculator and dashboard require current technical readiness as well as that flag. Invoice checkout continues to validate ownership, current revision, mode, amount, confirmation, payment state and the returned HTTPS provider origin. A missing bank/QR response does not disable an otherwise eligible online action.

New Gateways send `psp:[44,36]` and exactly nine `pm` values: `twint`, `visa`, `mastercard`, `post-finance-pay`, `apple-pay`, `google-pay`, `samsung-pay`, `american-express`, `klarna`. `invoice` and `pay-by-bank` are excluded. Existing Gateways are not recreated or modified. PSP selection is a global filter, not an individual method-to-provider routing matrix. TEST/LIVE remains a provider/account configuration and is not changed by this API request.

The website displays only the six requested original Payrexx logos: TWINT, Visa, Mastercard, PostFinance Pay, Apple Pay and Google Pay. Source: Payrexx payment-logos, CC0, pinned commit `2653e6f66f1613920b6855105ba68fef094dd75b`. The other methods remain on Payrexx's hosted checkout.

## QR is a separate payment path

A QR requires a valid frozen bank snapshot on an eligible, unpaid invoice. It may be withheld when the agreement changed, the payment deadline expired, payment reconciliation is pending, a checkout exists or a bank/address cannot be represented. Adding current bank configuration does not rewrite an older invoice snapshot. No invoice was reissued or bank account changed in this review.

The production configuration endpoint was read on 6 December: mode LIVE, paymentReady true, invoicesReady true, old payment method count zero. An initial invoice-diagnostic attempt could not use the redacted environment values and made zero invoice reads; its temporary copy was removed. A later bounded diagnosis used the already-authorized Google operator session and read two invoice/booking pairs from the named production database. Both freeze older bank details, one is QR-eligible and one has an expired payment window. Current bank environment configuration was not inspected or changed. See `invoice-bank-message-review-2026-12-06.md`; the QR problem is not explained solely by the old online-payment catalogue.

## Existing webhooks

Historical files reviewed: `outputs/payrexx-review-2026-11-26/VERIFICACION.md`, `outputs/payrexx-review-2026-11-27/account-check.json`, and `outputs/payment-terms-alignment-2026-11-27/webhook-verification.json` in the parent workspace. The latter records the duplicate removed, with the current site webhook, other integration and credentials unchanged. These establish the documented cases; they do not recreate every individual historical attempt.

Historical evidence distinguishes the duplicate webhook's `401 INVALID_SIGNATURE` from the current webhook's `404 UNKNOWN_REFERENCE` for a fictitious/empty reference. The first is an authentication failure; the second is the intended refusal to assign an unknown payment to a booking. No new real provider transaction has been proved in this review. The endpoint retains raw-body HMAC verification, provider-side reconciliation and idempotence. Returning from Payrexx or receiving arbitrary JSON never marks an invoice paid.

The Payrexx→Make webhook was not changed or called. Make's sendLead consumers remain in legacy components, outside the current React route tree. That does not establish whether Payrexx's independent external Make scenario is used; keep its configuration intact.

## Validation and remaining connection

- 207 relevant automated tests passed, including catalogue projection, Gateway filters, existing reconciliation/refunds, API configuration, six-language invoice payment actions, missing-bank UI independence, QR eligibility and calculator copy.
- TypeScript validation passed with a 2 GB memory limit. An initial 768 MB check exhausted its memory; it was not a product failure.
- No production deployment, charge, manual payment, invoice reissue, account-mode switch, webhook edit or Firestore configuration change in this work.
- A genuine provider TEST transaction and a green delivery/paid invoice remain pending. The owner confirmed on 6 December that no separate TEST account exists yet and will create it. Use a separate Payrexx account/instance, verified and configured with its provider in TEST, its own API key and a TEST webhook. Keep `krakenpfm` in LIVE. Local fixtures are not evidence of a real Payrexx payment.

## Primary references

- [Gateway fields: psp and pm](https://developers.payrexx.com/reference/create-a-gateway)
- [Payment method identifiers](https://docs.payrexx.com/developer/general-info/payment-method)
- [Provider identifiers](https://docs.payrexx.com/developer/general-info/payment-provider)
- [Raw-body signature, retry and timeout](https://docs.payrexx.com/developer/guides/webhook)
- [Verified account, configured provider and TEST mode](https://docs.payrexx.com/merchant/english/payment/testing)
- [Official brand assets](https://github.com/payrexx/payment-logos/tree/2653e6f66f1613920b6855105ba68fef094dd75b)
