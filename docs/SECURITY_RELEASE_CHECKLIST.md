# MAS Security and Production Release Checklist

Last reviewed: 2026-12-04
Scope: MAS WebApp and native Android application

This is a verification checklist. Checked items must be supported by evidence. Source-code presence alone does not prove production configuration or security.

## Threat and access model

Test at minimum:
- Unauthenticated visitor
- Authenticated ordinary user
- Verified developer
- Unverified developer
- Listing owner
- Reviewer/admin
- Malicious or compromised account

For each server endpoint and database table, document who may read, create, update, and delete data.

## Authentication and authorization

- [ ] Server-side session validation for protected actions.
- [ ] Role checks performed server-side; never trust client-supplied role or user ID.
- [ ] Admin actions restricted to explicitly authorized accounts.
- [ ] Account recovery and session revocation tested.
- [ ] Sensitive actions require recent authentication where appropriate.
- [ ] Supabase RLS enabled and tested for every exposed table and storage bucket.
- [ ] Service-role credentials never appear in browser or mobile bundles.

## API and abuse resistance

- [ ] Rate limits applied to authentication-sensitive, publishing, review, payment, webhook, and upload endpoints.
- [ ] Rate limits use trusted identity/IP signals and fail safely.
- [ ] Request schemas validated on the server.
- [ ] Payload size and execution time bounded.
- [ ] CORS restricted to required origins.
- [ ] Error responses do not disclose secrets, stack traces, or internal records.
- [ ] Audit events recorded for sensitive state changes without storing secrets or unnecessary personal data.

## Payments

- [ ] Browser cannot mark a payment successful.
- [ ] Provider transaction re-verified server-side before entitlement activation.
- [ ] Webhook signature and timestamp checked.
- [ ] Webhook replay and duplicate delivery handled idempotently.
- [ ] Amount, currency, listing, user, and payment reference cross-checked.
- [ ] Pending, failed, cancelled, expired, refunded, and successful states handled.
- [ ] Reconciliation process compares internal records with provider settlement reports.
- [ ] Payment secrets held only in server-side environment configuration.

## Identity verification

- [ ] Didit webhook signature and timestamp verified.
- [ ] Duplicate event delivery does not duplicate state changes.
- [ ] KYC status updates are server-only.
- [ ] Identity documents and vendor payloads are access-restricted.
- [ ] Retention and deletion periods are defined and disclosed.
- [ ] Failed, expired, and manually reviewed sessions have clear states.

## Uploads and listings

- [ ] Allowed file types checked by content, not filename alone.
- [ ] File size and count limits enforced server-side.
- [ ] Ownership checked before upload, replacement, or deletion.
- [ ] Untrusted files are not served as executable same-origin content.
- [ ] Public downloads use controlled storage paths and safe content headers.
- [ ] Listing metadata and external URLs validated.
- [ ] Abuse reporting and takedown process operational.

## Web security headers

Review CSP against actual scripts, styles, fonts, images, API hosts, OAuth popups, payment redirects, and media sources before enforcing it. A guessed restrictive CSP can break login or checkout; a permissive CSP provides little protection.

- [ ] Strict-Transport-Security confirmed on production HTTPS domain.
- [ ] X-Content-Type-Options: nosniff.
- [ ] Frame embedding blocked unless a documented use case requires it.
- [ ] Referrer-Policy set.
- [ ] Permissions-Policy configured for only required browser capabilities.
- [ ] Content-Security-Policy tested in report-only mode before enforcement.
- [ ] CSP violations reviewed and policy tightened without broad unsafe allowances.

## Data protection and operations

- [ ] Data inventory and purpose documented.
- [ ] Data minimization and retention periods defined.
- [ ] Privacy notice matches actual collection and sharing.
- [ ] Data subject request and incident escalation process documented.
- [ ] Encryption in transit verified; provider-managed encryption at rest confirmed from provider documentation/configuration.
- [ ] Backups enabled and restore tested.
- [ ] Production access limited and reviewed.
- [ ] Secrets rotated after suspected exposure and never committed to Git.
- [ ] Dependency vulnerabilities scanned and triaged.
- [ ] Independent security assessment completed before broad launch.

## Release evidence

For each release record:
- Commit SHA and release date
- Web build and deployment result
- Android version, versionCode, build artifact, and device test results
- Database migration list and applied status
- Automated test and security scan links
- Open defects and risk acceptance owner
- Rollback procedure and last known-good release

## Stop-ship conditions

Do not release if any of these remain:
- Critical or high-severity exploitable vulnerability without an approved mitigation.
- Cross-user access to private data.
- Client-controlled payment or KYC state.
- Broken authentication or administrator authorization.
- Payment reconciliation mismatch.
- Data loss risk with no tested recovery path.
- Production build or critical user journey failing.


## Current implementation evidence (2026-12-04)

These are observed checks, not a certification or penetration test.

- WebApp: production build passed after dependency lockfile synchronization and payment verification hardening. The high/critical Bun dependency audit passed.
- Native Android dependencies: clean locked install, Expo SDK compatibility check, TypeScript check, Android bundle export, and high/critical npm audit passed after updating Metro to 0.83.8 and applying the Expo CLI tar v8 compatibility shim.
- Native Android APK: the latest production pipeline failed during the optimized Gradle release build. APK signature verification, clean-emulator installation/launch, and artifact upload were skipped; root cause remains unverified.
- Web response headers: HSTS, nosniff, frame denial, referrer policy, cross-origin opener policy, and a restricted Permissions-Policy are configured. Current CSP only sets frame-ancestors, object-src, and base-uri; a complete report-only policy still requires a host inventory and browser testing.
- PayChangu: server verification now checks the provider transaction reference against the requested tx_ref, verifies successful status, currency, integer amount, and a non-empty provider reference. Overpayments are logged for reconciliation; automated refunds are not implemented.
- Supabase: recent hardening migrations are present in production migration history. Two private rate-limit tables still have RLS disabled. Direct table privileges for anon/authenticated were observed as revoked; the Supabase advisor warning remains open. Leaked-password protection is also reported disabled.

## Open production decisions

1. Enable leaked-password protection in Supabase Auth settings. This is a dashboard setting and has not been changed in this code-only pass.
2. Decide whether to enable RLS on private.api_rate_limits and private.user_write_rate_limits. Proposed SQL for review:
   ```sql
   ALTER TABLE private.api_rate_limits ENABLE ROW LEVEL SECURITY;
   ALTER TABLE private.user_write_rate_limits ENABLE ROW LEVEL SECURITY;
   ```
   The tables have no direct anon/authenticated table grants and are accessed through privileged server-side functions. Confirm the functions still work after any RLS change before closing the advisor finding. Do not add client policies unless a documented client use case exists.
3. Complete a full CSP inventory and test report-only violations before enforcing a default-src policy.
4. Reconcile the 55 stale pending Developer Pro payment sessions in the production database. Do not delete or rewrite them until provider references and business purpose are reconciled.
