# Shared payment providers: consolidated acceptance and release package

**Historical checkpoint — superseded:** use [Consolidated staging release package](STAGING_RELEASE_PACKAGE.md). It pins the serving-compatible candidate, corrected lease contract, current PR #586 tests and normal NMI merchant-key read-access extension. Earlier all-or-nothing NMI holds do not describe that explicit provisional mode.

**Current owner-ready release disposition:** see [Independent release readiness](RELEASE_READINESS.md) for the follow-up candidate, canonical corroboration bridge, NMI assessment and elapsed time from original intake. The receipts below preserve the earlier `bbb62543a` checkpoint; they are not a claim that the current release is deployed.

Captured 2026-12-22. Branch `feature/shared-payment-providers`. Tested source candidate **b66c7053a5bcf09217980b6b121fc8172ff20854**; documentation receipts are committed subsequently. This is an offline candidate, **not production acceptance**.

## Owner decision

One shared onboarding, encrypted credential, ownership, context-binding, import, checkpoint, persistence and health implementation now hosts PayPal, NMI and Stripe. PayPal and Stripe passed the bounded synthetic connectivity lifecycle. NMI passed that lifecycle only with an identity-bearing fixture; ordinary documented Classic profiles cannot satisfy immutable merchant verification. Qualified processor observations are reportable under financial permissions, but canonical economic publication remains unavailable. Dashboard Ready is consequently false.

| Provider | Disposition | Demonstrated behavior | Remaining gate |
| --- | --- | --- | --- |
| PayPal | MINOR AMENDMENT implemented; offline connectivity accepted | Verified account, encrypted scoped credentials, multiple accounts, historical and fresh scheduled pages, payments/refunds/actual fees, replay protection | Authorized live account/permission and initial/fresh-event acceptance; chargeback coverage unavailable; economic publication held |
| NMI | DEVELOPMENT REQUIRED for universal verified onboarding | Same shared lifecycle against identity-bearing synthetic profiles; existing certified Classic/refund parsing reused | Standard Classic profile lacks immutable merchant ID. Connection fails closed before saving credentials. Supported ownership proof contract is required; fees/chargebacks unavailable |
| Stripe | Compatible candidate integrated; offline connectivity accepted | Restricted-read verification, account identity, historical/fresh schedules, signed principal/actual fee evidence, recovery and replay | Authorized live acceptance; unsupported source/category/currency held; economic publication held |

Unsupported financial coverage does not prevent an otherwise verified, safe connection from importing supported evidence. It prevents unsupported metrics from being represented as complete or as zero. NMI's ownership failure is a connection gate, not a financial-coverage gate.

## Exact integration and ownership

Baseline: UAAS assessment `dd6c3c420ed685d38559a149084194a9c645ae42`. Shared contract `a1f46f61a`, evidence callback `f8395281`, runtime `f29ec0f70`, shared SQL/host/adapters `aa91b428d`, lifecycle/UI/recovery `d9d4b9f56`, legacy fences/concurrent proofs `b66c7053a`.

The exact Stripe delta `bd8288fab` was cherry-picked as `c0b116b31`, following its adapter/evidence/ES5 dependencies (`0f7453b1a`, `828d713f9`, `c8e0f8575`). Subsequent peer corrections `669cae2ba` and handoff documentation `027f45e17` are included as `f763388e0` and `ffed6a0a3`. No competing Stripe adapter was written. The Stripe session owned Stripe adapters/tests/docs; this session owned the shared contract/runtime/SQL/host/UI and PayPal/NMI changes. Compatible commits and interface changes were communicated incrementally. The peer's bounded review reported no remaining demonstrated Stripe-specific defect.

Assessment and Stripe branches/worktrees, main, PR #586 and unrelated workstreams were preserved. No other session's worktree was edited. No push, production-connected merge, deployment, live provider request or production mutation occurred.

## Reuse and minimum corrections

Existing payment_transactions, commerce connections/accounts/credentials/schedules/runs, provider account bindings, protected evidence storage, credential encryption, session/permission authorization and Connections components are reused. There are no new tables or parallel payment architecture. Existing PayPal readers/classifiers, certified NMI Classic/refund helpers and the delivered Stripe reader remain the provider implementations. Existing canonical ledger/reconciliation behavior is preserved; the new host does not fabricate conversions to make a dashboard appear ready.

- Server-authorized organization/context/account scope precedes credential resolution; no global credential fallback. Account ownership and Business Context binding commit atomically with the encrypted credential and schedule.
- Multiple connections per tenant, with separate verified merchant identity/environment. Foreign, legacy-owned or disabled bound accounts are never silently adopted or rebound.
- One leased runtime for historical day windows and incremental overlap; durable pinned credential version, raw evidence before enrichment, bounded pages, retry cap and atomic checkpoint/event commits.
- Scoped unique event identities and immutable known financial facts prevent concurrent duplicates. Qualification recovery can enrich a held event only without changing already-known amount/currency/time/parent/provider identity. Monetary persistence uses decimal text; modern workspace_id is explicitly the organization, never default.
- Connection management and permission-projected observation reporting share health snapshots. Capability loss and safe provider error guidance are visible. Existing scheduler/STOP controls remain authoritative.
- Legacy global payment mutation requires existing admin authorization. Legacy customer lists/imports are organization-owned; browser global credential saving directs users to Connections. Legitimate existing admin automation remains supported.

29Next remains Stem Labs' authoritative sales source; Shopify remains fulfillment. All new provider observations carry reconciliation-only authority and salesRevenue=false. No new conversions, orders, revenue or profit rollups are written. This prevents duplicate revenue, but is **not completion of canonical financial reconciliation/report publication**.

## NH Discounts positive control

The prior read-only production assessment found one connected PayPal account and eleven registered NMI accounts (seven connected, four degraded), with twelve active organization-owned bindings. It also found no modern typed credentials/publication schedules for those accounts; these are legacy connections. Original assessment evidence remains in the preserved assessment worktree's `assessment/READINESS.md`.

No production reconfiguration or data change was made. A twelve-connection fixture with that exact status pattern proved legacy configuration, credentials, ownership bindings and financial rows unchanged by the new opt-in paths. This is regression evidence, not renewed live acceptance. The other Mac session retains Mitch's production client acceptance responsibility.

## Acceptance receipts and limits

[Manifest](evidence/manifest.json) records source/tree identity, timestamps and receipt hashes. [Build receipt](evidence/build-verification.json) records successful checks.

| Receipt | Result | Scope |
| --- | --- | --- |
| [API regressions](evidence/api-regression.tap) | 207/207 | PayPal42, NMI31, Stripe30 plus shared runtime/financial/legacy regressions |
| [UI/service/database](evidence/ui-regression.tap) | 15/15 | PGlite migration/service lifecycle, health and owned legacy proxy |
| [Independent PostgreSQL](evidence/postgres-proof.tap) | 4/4 groups | Actual SQL migration, separate sessions, concurrency/atomicity, roles/RLS and integrated adapters |
| Application and provider/runtime ES5 typechecks | PASS | Production application config; unrelated all-test TypeScript errors are outside this receipt |
| Focused lint, Next production build, Worker dry run, diff check | PASS | Existing unrelated hook warnings remain; dry run did not deploy |

The PostgreSQL proofs use two isolated tenants, two merchant accounts per provider per tenant, real encrypted service/host paths, historical completion and fresh incremental events. They cover cross-tenant denial, concurrent lease/commit winners, same external IDs across tenants, replay, immutable conflicts, evidence/enrichment recovery, partial-page rollback, revoked versions, pause/control denial and browser-role scoped-row denial. PostgreSQL and PGlite runs overlap in test coverage and are not summed as independent distinct test cases.

NMI positive fixtures deliberately contain an identity-bearing gateway extension. A separate documented-profile fixture without it is rejected. These tests do not establish that arbitrary live NMI accounts provide that extension. Tests use extracted authoritative table definitions plus compatibility columns and dependency fixtures, **not a complete production migration-chain rehearsal**. Provider permissions, quotas, network freshness and actual client data are not verified.

## UAAS v1.0 and Five-Day Standard

Applied [UAAS at the exact baseline](../../workstreams/UNIVERSAL_ACCOUNT_ACCEPTANCE.md) and [Five-Day Connector Standard](../FIVE_DAY_CONNECTOR_STANDARD.md).

| UAAS criterion | Disposition |
| --- | --- |
| UAC-01 universal configuration | PASS offline shared interfaces; no Stem-specific code |
| UAC-02 complete lifecycle | PASS synthetic first three lifecycle gates for PayPal/Stripe; NMI standard-profile identity FAIL; Dashboard Ready held for all |
| UAC-03 existing-account compatibility | PASS twelve-connection offline regression; live compatibility NOT VERIFIED |
| UAC-04 tenant isolation | PASS scoped service/SQL/RLS/legacy boundary proofs; live environment NOT VERIFIED |
| UAC-05 financial correctness | PASS scoped exact observations, atomic dedupe and no duplicate revenue; canonical economic publication NOT IMPLEMENTED |
| UAC-06 proof with real workflow | PASS synthetic end-to-end historical/fresh/recovery workflow; real client acceptance NOT VERIFIED |
| UAC-07 operational behavior | PASS bounded pages/retries/pacing and multi-account fixtures; live quota/latency/freshness NOT VERIFIED |
| UAC-08 release evidence | PASS offline receipts/build; staging/full-schema/production acceptance NOT VERIFIED |

Measured implementation interval: **2h 04m 33s**, first shared-contract commit at 12:26:32 UTC through receipt capture at 14:31:05 UTC on December 22. Prior assessment/coordination was not separately clocked; this is elapsed wall time including tools/tests, not billed engineer-hours. The offline candidate arrived within the accelerated 24-hour target and Five-Day window. **Complete three-provider universal onboarding and economic-dashboard acceptance has not met either completion target yet.** No external permission delay has been demonstrated; no live request was attempted.

## Remaining blockers and revised estimates

1. **NMI immutable ownership proof:** documented Classic profile provides business/contact details, not the required immutable merchant ID ([provider contract](https://docs.nmi.com/reference/query)). Obtain a supported read-only identity or established ownership-verification contract. Do not infer ownership from a label, company, email or customer-supplied ID. Estimated bounded implementation/testing **4–8 engineering hours after that contract is known**; no unconditional live completion estimate is defensible now.
2. **Economic publication:** the authorized evidence report works, but canonical order matching, authority-controlled adjustments and financial/profit reporting qualification remain internal development. Reuse existing reconciliation/ledger paths with explicit coverage and cross-commerce identity proof; no duplicate sales. Estimate **12–24 engineering hours** for a bounded supported slice, subject to fixture evidence and precision requirements. Dashboard Ready stays false until accepted.
3. **Release prerequisites:** representative full-schema staging rehearsal and separately authorized PayPal/Stripe client lifecycle proof, estimated **2–4 engineering hours** excluding approvals and actual provider response conditions. These are release gates, not grounds to rebuild functioning readers. NMI activation remains held independently.

These are estimates, not proof of completion. PayPal/Stripe evidence connectivity can be reviewed/released separately from unsupported financial metrics if the owner accepts the explicit scope; this package does not authorize that release.

## Mitch's account connection steps after authorized release

1. Sign into Stem Labs, select the intended Business Context, and open **Connections → Payment providers**. The identity needs connectors.manage; the server also enforces imports.manage and financials.reconcile and context access.
2. Choose **Connect PayPal**, **Connect NMI** or **Connect STRIPE**. Enter an account label, environment, actual merchant account ID, authorized workspace and historical import start date.
3. PayPal: supply that account's Client ID and client secret with transaction reporting and account/balance identity permissions. Stripe: supply a restricted read key for the selected environment with the required account/reporting/source reads. NMI: supply its security key and supported endpoint **only after immutable ownership verification is qualified**; ordinary profiles currently show a hold and save no key.
4. Select **Verify and connect**. Repeat with each merchant account; no account-specific code is needed. Do not reuse a foreign organization's account or an existing legacy binding as a shortcut.
5. Open the connection's label to inspect Connected, Initial import complete, Automatic sync, errors, unavailable coverage and qualified observations. Import runs only when existing workspace controls permit. The configured five-minute worker advances historical windows, then incremental overlap. Dashboard Ready remains pending economic qualification.
6. Use pause/resume/retry/disconnect under authorized workspace controls. These actions cannot override organization scheduler/STOP state. Have the designated Mac acceptance session prove a bounded initial import and a fresh event after separate production authorization.

No one should send credentials through this report/chat. Existing NH Discounts accounts require no reconnection or credential migration for this candidate.

## Owner-ready deployment checklist — preparation only

- Review the exact tested source and documentation commit. Compare production/main drift before integration; do not merge this old baseline blindly. Preserve PR #586 and unrelated sessions.
- Rehearse `supabase/migrations/20261222122632_shared_payment_provider_readiness.sql` against the full representative staging migration chain. Validate existing grants/RLS, service_role-only RPC execution, index/lock budget, backups and all twelve legacy bindings/configuration. No destructive down migration or historical row rewrite is required.
- Verify existing server-only encryption key/key ID, Supabase service role/URL, protected commerce-evidence storage and CRON_SECRET. Verify current organization import controls. Do not add global secret fallbacks, activate credentials or change STOP state.
- Release reviewed SQL/host/UI/worker legacy fences in fail-closed order under a separate deployment authorization. The new cron route is `/api/cron/payment-providers`, configured every five minutes. Modern connections are opt-in; existing legacy account schedules are not adopted or resumed.
- Obtain separate authorization for actual account secrets, bounded live historical/fresh-event proof and production activation. Live account/permission gates and NMI ownership gate remain open. Unsupported metrics must display unavailable, not zero or complete.
- If rollback is needed under future authorization, pause only new opt-in schedules and retain scoped financial/evidence history. Preserve security fences/RLS and existing legacy configuration; do not reopen global customer mutation, delete accepted financial facts, or change STOP controls.

## Reproduction

From the exact source candidate, install locked dependencies in its isolated worktree (`npm ci --ignore-scripts` in api and ui). Do not load production environment files or use live credentials.

API, from `api`:

```sh
node --import ./node_modules/tsx/dist/loader.mjs --test src/paypal.test.ts src/nmi-refunds.test.ts src/nmi-refund-dry-run.test.ts src/nmi-lifecycle-diagnostics.test.ts src/connector-runtime.test.ts src/financial-import-monitor.test.ts src/financial-reconciliation.test.ts src/gateway-classic-admin.test.ts src/stripe-offline-adapter.test.ts src/stripe-payment-adapter.test.ts src/stripe-shared-runtime.test.ts src/payment-legacy-boundary.test.ts
```

UI/service/PGlite, from `ui`:

```sh
node --import ./node_modules/tsx/dist/loader.mjs --test tests/payment-provider-database.test.ts tests/payment-provider-health.test.ts tests/gateway-classic-proxy.test.ts
node_modules/.bin/tsc --noEmit --incremental false --pretty false -p tsconfig.application.json
npm run build
```

Independent PostgreSQL uses the same database suite with `PAYMENT_TEST_PG_SOCKET` pointing to a separately initialized temporary Unix-socket-only cluster under `/private/tmp/tracekit-shared-payment-pg-*`, port55439, TCP disabled. The helper rejects unrelated socket paths, creates/drops disposable test databases and does not consume production connection URLs. Run the database suite with that variable only in the isolated test environment, then stop that temporary cluster. The original proof cluster was stopped after capture. Do not substitute a hosted database URL.
