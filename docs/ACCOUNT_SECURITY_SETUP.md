# Account security: configuration and release gate

This branch is prepared for isolated TEST review. It must not be published to `krakenpfm.ch` until the end-to-end release gate below passes. No real IAM, Firebase provider, DNS, billing or production credential change is included in this work.

## Server configuration

| Setting | Meaning | Safe initial state |
|---|---|---|
| `ACCOUNT_SECURITY_ENABLED` | Enables the app session guard and `/api/kraken-dashboard/auth/*` | `false` outside the isolated TEST runtime |
| `ACCOUNT_AUTH_SECRET` | At least 32 random characters; HMAC keys, capability encryption and CSRF proofs | Server secret only; never `VITE_*`, source code, logs or screenshots |
| `ACCOUNT_AUTH_WEB_API_KEY` | Firebase Web API key for the intended **TEST** Auth project; used by Identity Toolkit password verification/reset | Explicit TEST value; no fallback to the production web configuration |
| `ACCOUNT_EMAIL_LINK_ENABLED` | Opt-in to the wrapped, one-use email sign-in flow | `false` until generation, delivery, redemption and replay tests pass |
| `ACCOUNT_PASSWORD_RESET_ENABLED` | Opt-in to wrapped, one-use password reset | `false` until reset and revocation tests pass |
| `ACCOUNT_SECURITY_TEST_MODE` | Enables the local emulator REST target and the explicit long-lived local worker fallback | `true` only for the local demo harness |
| `FIREBASE_AUTH_EMULATOR_HOST` | Auth REST/Admin SDK emulator target | Explicit loopback `host:port` in local TEST |
| `FIRESTORE_EMULATOR_HOST` | Firestore Admin SDK emulator target | Explicit loopback `host:port` in local TEST |
| `ACCOUNT_ERASURE_ENABLED` | Separate opt-in owned by account-data endpoints | `false` until deletion permissions and retention review pass; emulator first |

`runtime.db` must be the isolated database prepared by the host. The auth factory does not create a Firebase app or choose a remote database. Keep project selection, emulator environment and anonymous emulator credentials explicit in the harness; do not let an emulator test perform ADC discovery or fall back to a real project. The host must supply a trusted `ipAddress(req)` adapter if its deployment proxy does not expose the effective client IP as `req.ip`; never trust an arbitrary caller-provided forwarding header.

The factory also needs the existing `sendMail` callback and a `schedule` callback that actually pins the whole worker Promise to the host request lifecycle. Merely having a mail callback does not make email/reset available. With the rollout flag on, availability additionally requires a scheduler, or explicit local emulator mode. If a scheduler cannot claim the work, the endpoint fails closed. The new-device alert uses the same durable outbox and sender; failed/unknown delivery is not represented as sent.

## Browser emulator configuration

For a **loopback-only demo**, set these at build/dev-server startup:

```dotenv
VITE_ACCOUNT_SECURITY_TEST_MODE=true
VITE_FIREBASE_TEST_PROJECT_ID=demo-kraken-account
VITE_FIREBASE_AUTH_EMULATOR_URL=http://127.0.0.1:9099
VITE_FIREBASE_FIRESTORE_EMULATOR_HOST=127.0.0.1:8099
VITE_FIREBASE_TEST_DATABASE_ID=(default)
```

`resolveAccountFirebaseConfiguration` rejects a public browser hostname, non-demo project, missing emulator or non-loopback emulator in this mode. It constructs a demo configuration and never falls back to `firebase-applet-config.json`. Keep emulator ports and project IDs identical on browser and server.

## Browser configuration for a real Firebase TEST preview

The separate mode below prepares a future real-provider TOTP test; it does not create or activate a cloud project:

```dotenv
VITE_ACCOUNT_ISOLATED_TEST=true
VITE_ACCOUNT_TEST_HOSTNAME=<exact-reviewed-preview-hostname>
VITE_FIREBASE_TEST_CLIENT_CONFIG=<JSON containing only the TEST Firebase public web configuration>
```

Do not set the emulator flag or emulator URLs in this mode. The JSON must contain the TEST `projectId`, `apiKey`, `appId` and its `<projectId>.firebaseapp.com` `authDomain`; optional public Firebase fields are allowlisted and validated. A service-account key or arbitrary field is rejected. The project must be a real project distinct from production; the known production API key/app ID/auth domain are also rejected. Storage, if present, must belong to the TEST project. Public browser configuration is not a place for server credentials.

The browser must use HTTPS on exactly `VITE_ACCOUNT_TEST_HOSTNAME`; explicit loopback HTTP is allowed for local QA against an independently approved cloud TEST backend. Production Kraken domains, other previews, missing config and conflicting emulator settings fail closed. Do not clear TEST flags while retaining repository production configuration. The host must independently select the same isolated server Auth/database project, synthetic data, captured mail and TEST/disconnected payment provider. This client helper cannot prove the server's cloud credentials or grant provider access. Dashboard test responses require both this validated client mode and the server's independent `capabilities.testMode === true`; a mode mismatch is rejected.

## Minimum Firebase IAM for a future real TEST runtime

These are proposed permissions, not grants made by this delivery. Apply them only to the exact server identity of the intended TEST project, after review. The official Identity Platform IAM table maps account lookup, OOB generation, account updates and deletion to the permissions below. [Identity Platform API permissions](https://docs.cloud.google.com/identity-platform/docs/access-control).

| Operation in this code | Required permission |
|---|---|
| `getUserByEmail`; revoked-token verification through account lookup | `firebaseauth.users.get` |
| `generatePasswordResetLink`, `generateSignInWithEmailLink` / `sendOobCode` with a returned link | `firebaseauth.users.sendEmail` |
| Server password update and `revokeRefreshTokens` (`validSince`) | `firebaseauth.users.update` |
| Account-data identity deletion, only when its separate gate is approved | `firebaseauth.users.delete` |

`generate*Link` returns an action link to the server; Resend delivery is a separate permission/configuration boundary. The returned-link API requires OAuth authorization. [sendOobCode reference](https://docs.cloud.google.com/identity-platform/docs/reference/rest/v1/accounts/sendOobCode). Password changes and revocation use account update operations. [accounts.update reference](https://docs.cloud.google.com/identity-platform/docs/reference/rest/v1/accounts/update).

Normal browser sign-up does not require granting the runtime broad account-creation rights. Seeding a TEST administrator is an administrative setup operation, separate from `/register`. This implementation does not create Firebase custom tokens or Firebase session cookies, so it does not require `iam.serviceAccounts.signBlob` or `firebaseauth.users.createSession` for those purposes. Retain database access restricted to the intended database; do not replace the existing database condition with project-wide data access. Do not grant Owner or a broad admin role as a shortcut.

## Administrator eligibility and TOTP

The app role is now **server-issued boolean custom claim `admin: true` plus verified email**. Email allowlists no longer grant staff access. `/register` cannot set the claim. Every admin app session additionally requires a Firebase-verified `firebase.sign_in_second_factor` of `totp`; phone MFA or a client-supplied role is insufficient.

Firebase TOTP requires Firebase Authentication with Identity Platform, verified email and a supported primary provider. Password and Google are supported; anonymous/custom-token/phone-only approaches are not substitutes for this flow. Enrollment uses the Firebase SDK; the secret stays in component memory and is entered manually into the authenticator app. After enrollment, sign out and complete a new sign-in with its code. [Firebase TOTP prerequisites and enrollment](https://firebase.google.com/docs/auth/web/totp-mfa).

The Auth emulator does **not** currently support TOTP MFA end to end. The official SDK runs these integrations against a real backend. Use a separately provisioned Firebase **TEST** project for that final check; this does not mean using the production Kraken website or its real users. Mock claims and adapter tests validate the guard but are not evidence that an authenticator enrollment/challenge worked in a real project. [Firebase SDK integration-test limitations](https://github.com/firebase/firebase-js-sdk/blob/main/packages/auth/README.md#integration-testing-with-the-production-backend).

## Registration project boundary

The server account config exposes its public Auth project ID. Registration refuses to create an SDK identity until security is enabled, the CSRF config is present and that project exactly matches the browser Firebase app. Unconfigured previews therefore cannot create identities in the production project before reporting a configuration error.

## Sessions, attempts and capabilities

- Browser password attempts first undergo server-side Identity Toolkit verification. Durable transactional reservations prevent concurrent requests from bypassing five failed checks per email and IP in a 15-minute window. The Vercel host uses the validated `x-real-ip` header only when running on Vercel; local forwarding headers are ignored. A provider outage is not counted as an incorrect password. Successful checks issue a short-lived, one-use proof pinned to email, provider UID when available and origin IP.
- Calling the Firebase SDK directly cannot create a password app session without that proof. The own-session guard must cover every private data/operator route, not only page navigation. The browser's Firebase persistence is not the application session policy.
- Google OAuth and TOTP failures occur inside Firebase/Google. This code does not claim it can observe or rate-limit every direct request to those external providers. Their protections and any additional Identity Platform policy require independent verification; do not describe the own password counter as a provider-wide Google/TOTP lockout.
- App sessions expire after 30 days for customers and 12 hours for admins. Sensitive actions require both fresh Firebase authentication and a recent app-session exchange, within five minutes. Global logout/password reset/password change revoke Firebase refresh tokens and invalidate all own sessions through an account version.
- Reset capabilities expire after 60 minutes; email-login capabilities after 15 minutes. Atomic consumption prevents reuse. The provider's action link is encrypted in private server storage and returned only where needed to complete SDK sign-in. It is not used as the public navigation URL. The public URL contains only the one-use wrapper in the fragment; the UI removes it immediately.
- Reset/email requests always commit a preparation job before user lookup. The same acknowledgement is sent for registered and absent addresses **before** lookup, link generation and delivery. The worker processes these after acknowledgement, pinned to the runtime. Customer sign-in does not process other users' queued requests, which would otherwise introduce a timing oracle. Repeated request keys reuse the same job.
- The app cookies are host-scoped, HttpOnly, SameSite=Strict and Secure on HTTPS. Local HTTP uses separate names. New-device recognition uses an opaque browser cookie, not a hardware fingerprint. Clearing browser data can therefore trigger another legitimate alert.

Firebase ID tokens are normally short-lived and renewable; they are not a 30-day application session. Password resets also revoke Firebase tokens, and this code additionally invalidates its own sessions. [Firebase session and revocation behavior](https://firebase.google.com/docs/auth/admin/manage-sessions).

Private state is stored in `kraken_account_security` and `kraken_account_auth_outbox` through Admin SDK transactions. Browser SDK access must remain denied. Application expiry does not mean physical deletion at the expiry instant; retention/cleanup of those records needs the separate privacy review. An interrupted mail dispatch remains unknown rather than being reported as successful or blindly duplicated.

## Release gate without locking out the owner

1. Keep the new branch out of Production. Turning the new flags off is **not** a replacement for this gate: the new UI deliberately fails closed when auth is unconfigured, and claim-only role resolution changes the previous email-based behavior.
2. In the isolated environment, complete signup → verify email → profile/home; password reset and replay/expiry; email link and replay/expiry; global logout and expired sessions; wrong-account/private-API denial; data export/deletion with its independent gate; and six failed password attempts. Mail must be captured, payments TEST/disconnected and data synthetic.
3. In a real Firebase TEST project, verify Google, TOTP enrollment, TOTP challenge, unverified-email denial, fresh reauthentication and a genuine new-browser alert. Confirm the precise required permissions using the actual intended service identity. Do not replace this check with fake emulator MFA claims.
4. Before any later production cutover, explicitly approve the owner identity's claim migration and verify a recovery procedure that does not depend on the new web login. Confirm verified email, provider MFA configuration, sender readiness and the correct database/project. Keep the last known working deployment available. Do not publish claim-only code while the owner has only the old email allowlist grant.
5. Roll out email/reset/erasure independently only after their own provider and end-to-end checks pass. Confirm flags through the public config response, and verify private guards through authenticated API requests. Do not remove session/MFA checks to make a rollout pass.

Focused code checks are in `tests/account-auth-security.test.ts`, `tests/account-auth-http.test.ts`, `tests/auth-firebase-test-config.test.ts` and the auth/UI/session suites. Their local/injected results must be reported separately from browser/emulator and real TEST-provider results. No production transaction is an acceptable test.
