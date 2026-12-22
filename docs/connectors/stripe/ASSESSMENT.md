# Stripe accelerated integration assessment and offline handoff

Date: 2026-12-22. Scope: source-only offline candidate; no production acceptance.
UAAS v1.0: [exact standard](https://github.com/nomadinc/tracekit/blob/dd6c3c420ed685d38559a149084194a9c645ae42/docs/workstreams/UNIVERSAL_ACCOUNT_ACCEPTANCE.md).
Base: `56d73ef5c`; branch `feature/stripe-five-day-offline`; worktree `/private/tmp/tracekit-stripe-five-day`.
The dirty originating worktree, PR #586 and all other worktrees were left untouched.

## Feasibility decision

A read-only Stripe connector is feasible without a connector framework redesign.
The initial source and official API assessment completed within the 60-minute ceiling.
The smallest safe deliverable under current authorization is an executable offline reader/normalizer plus synthetic page-store contract tests. This is not a connected, production-ready integration.
No major architecture replacement is indicated. Existing commerce adapters are not suitable for blindly publishing processor records as orders.

Stripe balance transactions provide gross, fee and net in smallest currency units, a source relationship, category, creation time and paginated retrieval. Use them as processor evidence; enrich with the referenced charge, refund or dispute. Dispute status by itself never establishes a financial debit or recovery. Restricted keys cannot be assumed read-only from their prefix: configure read permissions and verify authorized requests; never probe by attempting a financial write.

## Existing reusable components and concrete gaps

| Concern | Existing component inspected | Smallest Stripe work / boundary |
| --- | --- | --- |
| Architecture | `docs/architecture/COMMERCE_PROVIDER_FRAMEWORK.md` | Keep processor authority complementary to commerce sales |
| Authentication / secrets | `ui/lib/commerce/typed-credential-store.ts`, `credential-crypto.ts` | Reuse encrypted API-key purpose, rotation and audit; resolve credentials only after tenant/connection authorization |
| Tenant / account ownership | `ui/lib/commerce/control-plane.ts`, `server-control-plane.ts` | Reuse access gateway and provider-account records; do not treat a returned Stripe ID as tenant authority |
| Business Context | `ui/lib/identity/business-context-resolution.ts`, commerce control-plane mappings | Authorize versioned binding before import/publication; missing/ambiguous binding blocks |
| HTTP / pagination | Provider-specific clients/verifiers already exist | Add bounded Stripe GET client, fixed window, `starting_after`; no universal HTTP rewrite |
| Runtime / retry / recovery | `api/src/connector-runtime.ts`, `docs/operations/CONNECTOR_RUNTIME_V1.md` | Wire Stripe task handler, leases, capped retry and per-account pacing; not implemented here |
| Historical and incremental sync | `ui/lib/commerce/continuous-scheduler.ts`, `continuous-intelligence.ts`, existing historical/incremental workers | Reuse schedule eligibility and overlap/deep cadence; add Stripe page handler and durable checkpoint serialization |
| Evidence / normalization | `evidence-first-ingestion.ts`, `durable-evidence.ts`, `supabase-evidence-store-core.ts` | Preserve raw page before enrichment and final evidence before checkpoint; version normalization |
| Identity | `api/src/identity-service.ts`, `identity-normalization.ts` | Existing `stripe_customer_id`; account-namespace source identity. Shared identity service must authorize any cross-account resolution; no email inference |
| Ledger | `supabase/migrations/001_tracekit_core_ledger.sql`, existing commerce financial/event mappings | Map qualified Stripe observations to current tenant-safe financial persistence; do not write directly to the original legacy schema merely because its name matches |
| Reconciliation | `api/src/financial-reconciliation.ts` | Existing deterministic matching and conflict diagnostics; add approved Stripe charge references to its input. Candidate exact-reference helper only |
| Reporting / health | `api/src/financial-import-monitor.ts`, `ui/lib/financial-reconciliation.ts` | Preserve signed event types and currency; verify processor/sales source qualification on each affected report before publication |
| Stripe baseline | `docs/architecture/CHARGEBACK_INGESTION_PIPELINE.md`, identity identifiers, mock references | References exist, but provider verifier has no Stripe branch. No supported Stripe connector to activate |

## Candidate behavior and boundaries

Source: `api/src/connectors/stripe/offline-adapter.ts`; tests: `api/src/stripe-offline-adapter.test.ts`.

- GET-only, fixed Stripe host, redirects denied, 15-second request timeout, explicit API version; accepts restricted-key format only. Tests use a fake key and synthetic transport exclusively.
- Verifies `GET /v1/account` against the server-resolved expected account every page. Positive identity response does not claim permission introspection or permission to use another tenant.
- Immutable fixed `[from,to)` window, maximum 100 transactions/page, bounded sequential source enrichment, explicit scope-bound checkpoint; incremental overlap starts only after completed prior window.
- Integer minor units are preserved for amount, fee and net; no floating point conversion or assumed USD/exchange rate. Presentment charge values are not substituted for settlement balance currency. Actual `fee` is preserved including negative fee reversal; missing fee is an error, never zero.
- Payment/refund/dispute adjustments require a matching associated source and balance-transaction reference. Unknown categories, unsupported source types, missing references and unrecognized financial semantics remain `review_required` with raw evidence retained.
- Balance-transaction identity is the financial dedupe key within organization, connection, account and binding. Fee is a component of that same observation: a writer must not append it twice or count both net and gross less fee. Immutable binding must not be changed to replay a new ledger key; any future rebind requires controlled mapping migration.
- Exact persisted charge references may associate a 29Next order. Processor observations always declare `salesRevenue: false`, including unmatched payments. No orders are invented; no heuristic metadata/email/amount/date matching.
- Source-only customer key is organization/account namespaced; no actual identity merge or customer publication occurs.
- Page-store port requires authorization, raw retention, atomic idempotent upsert and checkpoint compare-and-swap under a durable lease. In-memory tests simulate that contract; no database implementation or durability claim is made.
- Classifies auth, missing permission, rate-limit and transient errors without exposing provider bodies/secrets. Runtime backoff, Retry-After, quotas, metrics, deep refresh of mutable source status and full readiness health remain host integration work.

No UI/catalog entry, server route, scheduler registration, secret access, migration, network call to Stripe, deployment or financial action was added/executed. OAuth, webhooks and marketplace features are deferred. Unsupported source families such as `py_` payments, standalone fee categories and incomplete balance relationships remain review-required until independently qualified; they must not silently qualify as supported financial coverage.

## Minimum path to functional readiness / estimate

Estimate: 3–5 engineering days total for documented, eligible Stripe accounts, including this offline slice; engineering estimate, not demonstrated elapsed delivery. Large historical imports have separate measured completion time. Parallel customer acceptance/onboarding and provider permissions are external prerequisites and must be recorded separately from engineering delays.

1. Add Stripe catalog/verifier and resumable onboarding through existing authorized control plane and typed credential store. Confirm read access for Account, Balance Transactions, Charges, Refunds and Disputes without write probes. Record unsupported capabilities explicitly. A key prefix is insufficient proof of least privilege.
2. Implement a tenant-safe evidence/page-store adapter using existing persistence, unique financial keys and atomic checkpoint CAS/leases. Audit source authority and dedupe across existing commerce refunds/chargebacks as well as sales. Do not publish both commerce and processor adjustments for the same fact.
3. Wire existing scheduler/runtime with overlap polling, full historical windows, deep status refresh, pacing and bounded retry. Preserve paused/disabled/global controls. Complete per-domain lifecycle refresh and unknown/missing evidence handling.
4. Connect approved account-namespaced identity and exact order relationships, then shared financial read models. Check all affected customer-facing reports, exports/API/MCP scopes under normal client permissions. Raw balance amounts alone do not establish order sales or conversion rates.
5. Run durable-store, multi-tenant, legacy/new/correct onboarding, normal-client and operational acceptance; separately authorize staging/deployment and actual customer onboarding.

## Shared-change coordination

This branch adds files only. No shared production interfaces were changed and no integration/merge was attempted. PayPal/NMI and Mitch account sessions therefore need no change to their current work. Before integrating, coordinate these concrete shared seams with their owners: provider capability catalog/verifier, typed-key permission manifest, processor financial authority/deduplication, exact order references, page-store transactions and health/readiness. Reuse the proposed process document rather than introducing separate provider frameworks. Coordination is pending; no messages to other sessions were sent or implied.

## Official references inspected

Accessed 2026-12-22; API reference examples showed `2026-12-16.endive`. Pin and contract-test the selected version before activation.

- [Keys and restricted permissions](https://docs.stripe.com/keys)
- [Account identity](https://docs.stripe.com/api/accounts/retrieve)
- [Balance transaction pagination and created filters](https://docs.stripe.com/api/balance_transactions/list)
- [Balance evidence and minor units](https://docs.stripe.com/api/balance_transactions/object)
- [Charge relationships](https://docs.stripe.com/api/charges/object)
- [Refund relationships](https://docs.stripe.com/api/refunds/object)
- [Dispute balance relationships](https://docs.stripe.com/api/disputes/object)
- [Currencies and presentment/settlement distinction](https://docs.stripe.com/currencies)
- [Per-account rate limits](https://docs.stripe.com/rate-limits)

## Remaining activation prerequisites

Owner-authorized environments and deployment; approved Stripe account and read-permission configuration; tenant-safe encrypted credential onboarding; actual account verification; authorized Business Context/publication binding; implemented durable store/scheduler/runtime handler; complete capability coverage qualification; financial source authority validation; independent review and full UAAS acceptance; normal client session and fresh automatic ingestion evidence. Nothing in this handoff grants those authorizations or changes STOP controls.
