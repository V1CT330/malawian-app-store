# MAS Investor Readiness Register

Last reviewed: 2026-12-04
Owner: Wealth Grid
Product: Malawian App Store (MAS)

## Purpose

Convert investor feedback into verifiable product, market, commercial, operational, and governance evidence. This register is an execution control, not a claim that any target has been achieved.

## Current investment gap

Launch Africa Ventures acknowledged the mission and problem understanding but declined at the current pre-MVP, pre-revenue stage because market validation was not yet demonstrated. The next application should be based on measured traction rather than a revised narrative alone.

## Evidence rules

- Never report registrations as active developers without a defined activity test.
- Never report submitted listings as published listings.
- Never report initiated checkouts as revenue. Count revenue only after provider-confirmed successful settlement and reconciliation.
- Separate monthly recurring revenue, annual contract value, gross transaction value, refunds, fees, and net receipts.
- Record the measurement period, source, extraction date, and owner for every metric.
- Mark unavailable metrics as not yet measured. Do not estimate them as actuals.
- Separate WebApp and Android usage, and report combined figures only after deduplication.
- Do not claim security certification, legal compliance, or a successful audit without independent evidence.

## Workstreams and acceptance criteria

### 1. Product reliability

- [ ] Web production build succeeds from a clean locked dependency install.
- [ ] Android production APK builds and installs on supported Android devices.
- [ ] Core user journey tested end to end: sign up, sign in, browse, view listing, and download/open the product.
- [ ] Core developer journey tested end to end: register, complete verification, submit listing, pay where required, pass review, publish, and manage the listing.
- [ ] Errors, empty states, loading states, and support/reporting paths are usable.
- [ ] Web and Android parity matrix documented; differences are intentional and disclosed.

Evidence: CI run links, build artifact/version, device test records, test date, tester, and defects closed.

### 2. Security and trust

- [ ] Authentication and authorization reviewed on server routes and database policies.
- [ ] Supabase RLS policies tested using anonymous, ordinary-user, developer, and admin roles.
- [ ] Payment status can only be changed after server-side provider verification.
- [ ] PayChangu webhook signature, idempotency, replay handling, and settlement reconciliation tested.
- [ ] Didit webhook signature, timestamp tolerance, idempotency, and KYC state mapping tested.
- [ ] Upload type, size, ownership, and access restrictions tested.
- [ ] Security headers reviewed against actual OAuth, payment, identity, and media dependencies.
- [ ] Dependency and secret scans pass; findings are triaged and documented.
- [ ] Independent penetration test or qualified security review completed before broad public launch.
- [ ] Incident response, backup, restore, and account recovery procedures exercised.

Evidence: dated test reports, CI runs, migration status, security review, remediation log, and restore exercise. A migration file in Git is not proof that it has been applied to production.

### 3. Market validation

- [ ] Interview at least 20 target Malawian developers or digital product publishers.
- [ ] Record the problem, current distribution channels, publishing barriers, willingness to publish, and willingness to pay.
- [ ] Recruit at least 10 pilot developers who consent to a real pilot.
- [ ] Obtain at least 5 real listings that pass review and are published.
- [ ] Track listing quality, time to publish, failed submissions, and developer support requests.
- [ ] Run a user discovery pilot and measure real product discovery and download/open intent.
- [ ] Document competitor alternatives and why developers/users would switch.

These are proposed validation gates, not current traction claims. Revise them only when the evidence justifies it.

### 4. Commercial validation

Proposed published-listing pricing: MK1,000 per listing per month or MK12,000 per listing per year. Developer accounts are free. Pro and premium features are postponed.

- [ ] Conduct price interviews and test actual willingness to pay.
- [ ] Verify checkout amount, currency, billing period, listing association, and payment reference.
- [ ] Confirm publication period begins only after successful publication, according to the published terms.
- [ ] Verify rejected and withdrawn submissions do not incorrectly start a paid publishing period.
- [ ] Reconcile provider transactions, refunds, fees, and net settlements.
- [ ] Measure paid conversion, renewal, cancellation, refunds, and revenue concentration.
- [ ] Prepare a 12-month operating model with assumptions clearly separated from actuals.

Do not claim revenue until real payments are settled and reconciled.

### 5. Retention and growth

- [ ] Define active developer: a verified developer who performed a meaningful action in the measurement period.
- [ ] Define active user: a unique user who meaningfully browsed, viewed, or opened a listing in the measurement period.
- [ ] Track weekly and monthly active developers and users.
- [ ] Track developer activation, listing publication conversion, repeat publishing, renewal, and churn.
- [ ] Track user return rate and listing engagement.
- [ ] Report acquisition channels and cost only when source and spend are measurable.
- [ ] Collect permissioned testimonials and case studies.

### 6. Governance and fundraising

- [ ] Confirm company registration, ownership, founder details, and intellectual-property ownership records.
- [ ] Maintain cap table and founder vesting/ownership records where applicable.
- [ ] Maintain contracts, privacy notice, terms, refund policy, content/takedown policy, and developer agreement.
- [ ] Review Malawi data protection, consumer, electronic transaction, tax, and payment obligations with qualified local counsel.
- [ ] Prepare a monthly management account and cash runway report.
- [ ] Build a data room containing corporate documents, product demo, architecture, security evidence, traction exports, financial model, and fundraising use of funds.
- [ ] Keep every investor claim traceable to a source document or metric.

## Verified technical evidence snapshot (2026-12-04)

- Web production build: PASS on commit `bf2932a574e8db311b179a5aca3ee8ba5231ce24` (GitHub Actions run [47367962202](https://github.com/V1CT330/malawian-app-store/actions/runs/47367962202)).
- High/critical Bun dependency audit: PASS; no high or critical vulnerabilities found across 584 checked packages; two findings below the configured threshold remain to be triaged (run [47367962218](https://github.com/V1CT330/malawian-app-store/actions/runs/47367962218)).
- Native Android release APK: FAIL at the optimized Gradle release build step on commit `273b3095652c8acbfaea490819edb9be4f2f8712`. APK signature verification, emulator installation, launch test, and artifact upload were skipped. Failure cause is not yet verified.
- Production database baseline is recorded below, but the figures are raw aggregates and are not evidence of product-market fit or publisher subscription revenue.

## Investor metrics snapshot

Update monthly. Leave values blank until measured from reliable sources.

| Metric | Current value | Period | Evidence/source |
|---|---:|---|---|
| Registered developers | Not yet measured | | |
| Verified developers | Not yet measured | | |
| Monthly active developers | Not yet measured | | |
| Published apps/websites | Not yet measured | | |
| Active published listings | Not yet measured | | |
| Monthly active users | Not yet measured | | |
| Listing views | Not yet measured | | |
| Downloads/opens | Not yet measured | | |
| Paying published listings | Not yet measured | | |
| Gross receipts | Not yet measured | | |
| Refunds and payment fees | Not yet measured | | |
| Net settled revenue | Not yet measured | | |
| Monthly renewal rate | Not yet measured | | |
| Developer retention | Not yet measured | | |
| User retention | Not yet measured | | |

## Initial production database baseline

Snapshot queried on 2026-12-04 from the connected MAS production database. These are raw database aggregates, not audited investor metrics. Do not publish them externally until the underlying accounts, events, and provider transactions have been classified as genuine pilot activity rather than internal testing or seeded records.

| Measure | Recorded baseline | Qualification |
|---|---:|---|
| User profiles | 5 | Includes all profile types; not a customer count |
| Developer accounts | 4 | Account flag, not necessarily active developers |
| KYC-approved profiles | 1 | Provider and identity workflow still require operational verification |
| Listings | 3 | 2 published, 1 archived |
| Listing view events | 170 | All-time events; 3 distinct viewer IDs |
| Install events | 39 | All-time events; 1 distinct installer ID |
| Active publisher entitlements | 2 | Entitlement rows; payment reconciliation still required |
| Payment sessions | 90 | 3 paid, 32 failed, 55 pending |
| Recorded paid payment amount | MK15,000 | All 3 paid sessions are tagged `developer_pro`, not `publisher_listing`; do not classify as recurring publisher revenue |
| Publisher-listing paid sessions | 0 recorded | No paid session under the current per-listing publishing purpose was present in this snapshot |

The payment table shows 55 old pending Developer Pro sessions. Developer Pro is postponed. These records need a reviewed expiry/reconciliation policy before they are treated as valid receivables or active revenue. Do not bulk-delete or rewrite them without first reconciling the provider references.

**Interpretation:** MAS has a small live database footprint and some recorded product activity, but it has not yet demonstrated meaningful market validation or recurring publisher revenue. This supports the investor feedback. The next commercial proof is a genuine developer publishing and paying for a listing under the current pricing model, followed by renewal and retention evidence.

## Release gates

Do not describe MAS as investor-ready merely because the checklist exists.

1. Technical readiness: clean builds, tested critical journeys, no unresolved critical security issues.
2. Pilot readiness: support process, policies, privacy disclosures, verified payment and KYC flows.
3. Market evidence: active developers, published listings, active users, repeated use, and documented feedback.
4. Commercial evidence: settled payments, reconciled revenue, pricing validation, and renewal evidence.
5. Fundraising readiness: consistent metrics, financial model, data room, and a clear use-of-funds plan.

## Decision log

Record date, decision, evidence, owner, risk, and rollback plan for material product or commercial changes.
