# Stripe delta for the shared payment infrastructure

This handoff supersedes the standalone preparation plan in ASSESSMENT.md. It does not authorize activation. The PayPal/NMI session owns the shared host and the consolidated release package.

## Agreed source and ownership

- Stripe worktree: `/private/tmp/tracekit-stripe-five-day`; branch `feature/stripe-five-day-offline`, continuing from `fc5c5e06d`.
- Coordinator: Codex task `01a29dab-624f-7d72-934e-63a9231b80d5` (Accelerate PayPal and NMI onboarding).
- Integration worktree/branch: `/private/tmp/tracekit-shared-payment-providers`, `feature/shared-payment-providers`.
- Exact common integration baseline: `dd6c3c420ed685d38559a149084194a9c645ae42`, plus replay of ONLY the initial Stripe commit as `549508e3d`. The Stripe branch's older ancestry must not replace the shared baseline.
- Agreed contract: `a1f46f61aa7d4c1ada72a5570e239ecea387b763`, `api/src/connectors/payments/contracts.ts`; exact cherry-pick on Stripe branch is `23850a957`. Evidence-first amendment `f8395281f827bce8c57780b7a91b69ea5ee93523` is applied as `151482207`. Shared runtime `f29ec0f70` is applied exactly as `d0768aba8`.
- Coordinator owns `api/src/connectors/payments/*`, shared migrations/RPCs, `ui/lib/commerce/payment-*`, payment UI/API/cron/health and minimal existing-surface registrations; also PayPal and NMI adapters.
- Stripe owns `api/src/connectors/stripe/*`, Stripe tests and this documentation. No shared deficiency is independently corrected here.

Direct coordination was performed via the named existing Codex task. The source baseline, contract SHA, ownership and integration sequence were explicitly confirmed by that task. No other worktree was edited.

## Implementation supplied

`StripePaymentAdapter` implements the agreed `PaymentProviderAdapter`:

- `verify(secret, expectedExternalAccountId, environment)`: environment-bound restricted-key format, verified account identity, real read permission probes for Balance Transactions, Charges, Refunds and Disputes. Empty accounts can qualify read access; they never establish import completeness. A 403 on an optional resource becomes an unavailable capability. Account/balance access, auth and transient failures remain errors. Prefix alone never proves least privilege.
- `readPage(scope, secret, cursor)`: validates the full supplied scope shape/provider, verifies the expected Stripe account, requests one finite `[from,to)` balance page (at most one day, matching the shared runtime), enriches exact charge/refund/dispute references, returns evidence and the next shared cursor. The shared host must authenticate/authorize that supplied scope; the adapter cannot establish TraceKit ownership itself.
- Default 25/max 50 balance records; sequential bounded source reads, fixed Stripe host, GET only, redirect refusal and request timeout. At most page-size + 2 calls per normal page. Shared runtime owns pacing, Retry-After/backoff and resume.
- Payment principal remains reconciliation evidence with `salesRevenue:false`. Separate fee observations use the actual balance `fee`, negative for a cost and positive for a fee recovery. Refund/chargeback/reversal values use balance evidence, never a case status or nominal disputed amount.
- Stable `stripe:<external-account>:<balance-transaction>:principal|fee` source event IDs survive overlapping windows and replay. Shared host adds authoritative tenant/connection/provider-account dimensions and owns atomic dedupe plus cross-source financial authority. These provider IDs alone do not prevent a commerce mirror from double-booking.
- Exact decimal-string conversion for initially qualified 0/2-decimal settlement currencies, including Stripe's ISK/UGX API representation. No floating point rounding or inferred exchange rate. Other denominations (including three-decimal KWD) retain raw minor units but return review-required/UNKNOWN monetary observations, because the existing Profit Engine rounds to two decimals.
- Missing/unavailable source references, unsupported categories/source families, and unknown currency semantics remain review-required. Standalone Stripe fees, `py_*` source families, transfers and payouts do not qualify implicitly. Current support is bounded, not a claim of complete Stripe account coverage.
- Existing offline `preparePage`/`OfflinePageStore` helpers remain fixture utilities only. Production integration must call the shared adapter/host. Do not wire those helpers into a separate persistence or scheduling path.

No Stripe database, credential store, onboarding endpoint, scheduler, report engine, deployment configuration or production registration was introduced.

## Demonstrated shared dependencies, reported directly

1. Baseline PayPal global credential lookup and `workspace_id:"default"` cannot serve as a new universal tenant path. NMI baseline is diagnostic-only. The coordinator owns their scoped corrections; existing legacy behavior is preserved here.
2. Shared host must resolve credentials only after authoritative organization/Business Context/connection/provider-account authorization, preserve pauses and disabled controls, and transactionally/resumably finish onboarding.
3. Shared host must atomically retain evidence, persist payment observations, apply exact source-authority/mirror dedupe and advance a durable checkpoint. Payment principal must never become sales. Refund/dispute/fee observations must not become economic events until their authority is proven.
4. Evidence-first gap resolved through the coordinator-owned optional fourth `readPage` argument. Stripe invokes the shared retention callback immediately after fetching a raw page, before page validation or source enrichment. Tests prove retention on malformed evidence and enrichment failure, plus no enrichment when retention fails. No separate Stripe evidence service was created.
5. Existing shared reporting rounds to two decimals; initial qualified currency coverage is explicitly bounded. Unsupported denominations must remain operationally visible and prevent a false full financial readiness claim.

## Integration sequence and 24-hour target

The reuse assessment completed within 60 minutes (source inspection and shared-contract agreement); no major framework redesign is proposed. The earlier 3–5-day Stripe plan is superseded by parallel delivery against this one shared host.

1. Contract commit (complete and applied).
2. Stripe-specific adapter + isolated tests (supplied in this delta).
3. Coordinator finishes shared schema/onboarding/credential/runtime/financial-authority/health corrections and sends exact compatible commits.
4. Coordinator replays ONLY the Stripe delta after the contract on `feature/shared-payment-providers`. Do not replay `fc5c5e06d` again or merge the Stripe branch ancestry.
5. Run all-provider multi-tenant and durable-store acceptance on the composite identity; validate normal-client connect → initial import → scheduled fresh record → existing financial reports, replay/partial refund/reversal/source mirrors, recovery and legacy preservation.
6. One consolidated acceptance/deployment-readiness package. Production activation, credentials, imports and deployment remain separately unauthorized.

Stripe-specific source preparation is complete for the agreed initial contract. A functional connection within 24 hours is conditional on the coordinator's shared host and acceptance gates, not a five-day waiting period or a guaranteed delivery claim. The remaining host work must be scheduled and estimated by its owner. Report any slip immediately; do not substitute isolated test success for functional customer connectivity.

## Reproducible evidence and UAAS delta

Node v22.22.1. All HTTP transports synthetic; no live keys, provider calls, database mutations or deployment.

```sh
node --experimental-transform-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test api/src/stripe-offline-adapter.test.ts api/src/stripe-payment-adapter.test.ts api/src/stripe-shared-runtime.test.ts api/src/paypal.test.ts api/src/nmi-refunds.test.ts api/src/nmi-refund-dry-run.test.ts api/src/nmi-lifecycle-diagnostics.test.ts api/src/connector-runtime.test.ts api/src/financial-reconciliation.test.ts api/src/financial-import-monitor.test.ts api/src/gateway-classic-admin.test.ts api/src/integration-run-now.test.ts api/src/profit.test.ts
# 245 passed, 0 failed in the final run, including 28 Stripe tests (4 against the exact shared runtime).

/Users/nomadm/Projects/tracekit-main/api/node_modules/.bin/tsc --noEmit --strict --target es5 --module esnext --moduleResolution bundler --allowImportingTsExtensions --lib es2022,dom api/src/connectors/stripe/payment-adapter.ts api/src/connectors/payments/runtime.ts
# passed, including existing UI ES5 target compatibility
```

The original 82-test candidate is reused. The expanded run includes both existing Stripe fixture tests and provider bridge tests, plus broader relevant legacy suites; counts overlap and must not be added to 82.

Bridge matrix: two organizations x two merchant accounts with overlapping source IDs; repeated import, signed payments/fees, partial refunds, disputes/recoveries, restricted permission capabilities, environment/provider/identity/scope negatives, finite cursor windows, raw-evidence qualification and explicit unsupported denomination handling. The shared host is responsible for actual tenant authorization and concurrent durable persistence tests.

UAAS v1.0 at `dd6c3c420ed685d38559a149084194a9c645ae42`: UAC-01 PASS for configurable Stripe adapter scope. UAC-02/03/04/05/06/07/08 NOT VERIFIED for full connector acceptance: account verification, scope negatives, financial normalization and bounded behavior have offline evidence; actual shared onboarding, legacy adoption, authenticated tenant enforcement, concurrent mirror dedupe, durable scheduled operation, health/readiness and client/report/release outcomes require composite tests. No exceptions or waivers. Existing accepted findings are not reopened.

Actual elapsed work is recorded by the adapter delta commit after the initial `fc5c5e06d` preparation and shared contract `23850a957`; coordination and shared-dependency waiting are separate from provider restrictions. No external Stripe restriction was demonstrated. No production-connected merge, live credential activation/import, deployment or STOP change was performed.


## Exact-runtime follow-up

The coordinator's `f29ec0f70` runtime was cherry-picked to the Stripe worktree, then `stripe-shared-runtime.test.ts` executed against that exact source rather than an invented Stripe runtime. Four tests passed: two isolated organizations x two merchant accounts, overlapping identifiers, duplicate page replay and fresh incremental window, atomic-commit failure/retry, evidence retention on failed source enrichment, and unclaimed paused/foreign schedule rejection before credential access. The host in these four tests is explicitly an in-memory fixture; actual RPC/authorization integration evidence belongs to the coordinator's consolidated package.

Final focused suite: 245 passed / 0 failed; strict ES5 adapter + shared runtime typecheck passed. No full UI build is claimed. The initial BigInt-based exact formatting exposed a UI ES5 compatibility issue during coordinated integration; `c8e0f8575` replaced it with exact safe-integer string slicing and removed Set-spread iteration. The final typecheck and regression run include that correction.

Integration sequence of Stripe-owned deltas: `0f7453b1a` → `828d713f9` → `c8e0f8575` → the final Stripe runtime-test/evidence commit. Dependencies owned by the lead are contracts `a1f46f61a`, callback `f8395281f`, runtime `f29ec0f70`. The integration lead confirmed `bf6151871` already includes the first three Stripe deltas; only the final test/evidence delta remains to replay after that identity.

Recorded shared-contract application was 2026-12-22 12:33:14 UTC; exact-runtime validation completed after 14:04 UTC. This approximately 91-minute elapsed interval includes coordination/shared-dependency waiting and is not a measurement of active engineering effort or end-to-end readiness. Initial reuse assessment was completed before the contract implementation phase and inside its 60-minute ceiling. No provider-side restriction was demonstrated.

Coordinator-reported DB/RPC tests cover two organizations x two accounts x three providers, ownership denials, competing leases, replay, immutable conflicts and legacy hold. Those results were reported by the lead, not independently executed here. Their latest host disposition remains evidence-only reporting with economic projection unavailable and Dashboard Ready false. An adapter/runtime source acceptance therefore must not be described as completed qualified financial customer acceptance.


## Shared-host review corrections

Read-only review of coordinator commit `aa91b428df2432ed4165e43feebb4ae1e9ed2f8b` found two concrete integration gaps. Its schedule uses fractional-second timestamp bounds; Stripe now maps both bounds with `ceil` to preserve exactly the set of integer-second Stripe timestamps in `[from,to)`, retaining the original shared cursor strings. A valid interval containing no integer second returns explicit empty-window evidence, rather than fetching or fabricating a page. Two boundary tests cover these cases.

The shared persistence insert also omitted the existing `workspace_id` column, whose real schema defaults to `default`. This was reported directly; the lead confirmed an explicit organization workspace assignment and an extended real-schema fixture assertion. Another reported gap concerned enrichment of known-amount review-required observations; the lead confirmed shared promotion only when every previously known financial/identity field is unchanged. Those shared corrections remain coordinator-owned and require their exact final commit and combined tests; no shared files were edited here.

Final post-review run on 2026-12-22 14:13 UTC at `669cae2ba`: **247 passed / 0 failed**, including **30 Stripe tests** (4 against the exact shared runtime). The prior 245 count above is the earlier runtime handoff; do not add these overlapping counts. Strict ES5 typecheck remains passed. Stripe source and shared-runtime dependencies are committed and the worktree was clean at execution.

Review also reported that the runtime's verification capability changes were not reflected in stored health, and the onboarding route's safe error allowlist omitted Stripe error codes, producing generic rather than actionable feedback. These are shared host/UI owner tasks, not independently changed by the Stripe workstream. Existing tenant-scoped evidence view and truthful `economicProjection: unavailable` / `dashboardReady:false` remain required until stronger financial publication acceptance is demonstrated.
