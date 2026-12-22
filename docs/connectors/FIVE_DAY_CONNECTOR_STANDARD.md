# Universal Five-Day Connector Standard

Status: proposed implementation standard, demonstrated first by the bounded Stripe offline candidate.
Applies to new providers with suitable documented APIs after necessary documentation and authorized access are available. Target functional production readiness within five days. Milestones are maximum targets; advance as soon as gates pass. Production deployment/customer onboarding always require their separate authorization.

UAAS v1.0 [exact revision](https://github.com/nomadinc/tracekit/blob/dd6c3c420ed685d38559a149084194a9c645ae42/docs/workstreams/UNIVERSAL_ACCOUNT_ACCEPTANCE.md) governs acceptance.

| Maximum milestone | Required output and gate |
| --- | --- |
| Day 1 | Time-box first feasibility assessment to 60 minutes. Inspect existing adapters/services, official API, auth/identity, source authority, pagination/history/updates, capability/permission manifest and gaps. Select smallest slice; stop expansion for a major architecture blocker and report shortest alternative. |
| Day 2 | Provider-specific reader/adapter, account verification, evidence retention and bounded historical import with restart-safe progress. Synthetic contract tests and failure cases. |
| Day 3 | Shared normalization, exact reconciliation, tenant/account identity, duplicate prevention, incremental sync and durable checkpoints. No heuristic financial values or unsupported links. |
| Day 4 | Multi-tenant new/legacy/correct account matrix, authoritative financial validation, representative load, retries/recovery, health and normal-user scope. Run focused regressions for existing providers. |
| Day 5 | Review exact candidate and readiness evidence. Functional readiness only when all applicable UAAS gates are satisfied. Customer onboarding and production activation are separately authorized; offline source acceptance is a distinct claim. |

The five-day target does not waive failed gates. Raise threatened deadlines immediately with precise evidence, owner, shortest recovery and revised estimate. Report engineering elapsed time and blocked time separately; do not label internal wiring, tests or review as external provider delay. External restrictions require evidence (permission unavailable, provider approval, missing history, unsupported API, measured quota limit). Do not assume any restriction merely because access is not authorized in the current task.

## Adapter contract: reuse first

The existing Commerce Provider Framework is the universal conceptual contract. Do not introduce a second generic runtime. Reuse authorization, credentials, account mappings, evidence-first ingestion, identity, canonical normalization, reconciliation, durable jobs and health.

A provider adapter supplies verified account identity, documented supported/unsupported capabilities, bounded pages, source references, request diagnostics and next-cursor/window semantics. Authentication/endpoints/source mappings/capabilities are provider-specific. Tenant authorization, evidence retention, idempotent canonical commit, leases, retry policy and publication readiness belong to existing host services.

For Stripe, `api/src/connectors/stripe/offline-adapter.ts` provides an executable example. `OfflinePageStore` is a minimal preparation seam, not a new production repository: authorize the entire binding; retain evidence; atomically commit observations and a scope-bound checkpoint under a lease. Reuse the production evidence-first lifecycle when wiring it. Full page failure must not advance progress; a repeated commit must converge, and changed immutable financial facts require review. Raw evidence hashes and retention/access policy belong to the existing evidence store.

## Provider onboarding / implementation template

Copy this checklist into each provider handoff; fill evidence links rather than checking unsupported assumptions.

- Provider, official documentation/version, assessment start/end, owner, exact base/candidate/worktree and bounded scope.
- Provider family and source authority: sales, fulfillment mirror, payment lifecycle, actual fees, refunds, disputes, settlements; unsupported combinations and explicit qualification rules.
- Account identity method, least-privilege read permission manifest, environment distinction, secret storage/rotation/audit path and authorization gateway.
- Organization/connection/provider account/Business Context/publication bindings; setup request idempotency, interrupted setup recovery, existing-account upgrade and paused/disabled behavior.
- Resource endpoints, page size, request/response limits, cursors, created/updated semantics, finite historical windows, overlap/deep refresh, late evidence handling, selected API version.
- Raw evidence retention/hash/schema version; normalized mappings, signed minor units/currency semantics, missing vs zero, immutable financial keys and mutable snapshots.
- Exact identity/order relationships, ambiguity policy, dedupe across provider observations and commerce mirrors, report authority rules.
- Durable checkpoint transaction/CAS/lease, capped retries/Retry-After, pacing, recovery/rollback and classified safe errors.
- Automated harness: at least two isolated organizations x multiple accounts, overlapping IDs, new/legacy/correct accounts, permission negatives, historical + fresh incremental events, duplicate deliveries, partial refunds, debit/reversal, multiple currencies, unsupported evidence, existing order reconciliation and interrupted recovery.
- Proposed initial operating budgets: at most 100 source records/page; one active page/account; start at <=5 requests/second/account with backoff and configured quota; incremental freshness p95 <=15 minutes when eligible; alert at >30 minutes lag or any auth/binding failure; bounded attempt budget of 4 then operator-visible failure. Measure import throughput and scale to account population; do not claim synthetic timing proves network/production SLOs. Adapt these budgets to documented provider limits before readiness.
- UAC-01 through UAC-08 disposition/evidence; source vs staging vs production vs actual customer acceptance; external blocker evidence and internal remaining tasks separately; actual elapsed work and separately authorized next step.

Readiness labels must remain separate: Connected; Initial Import Complete; Automatic Sync Enabled; Dashboard Ready. Each needs evidence. An existing connection with an API key does not imply the other three. No fixed waiting period is required when all gates pass early.

## Reusable automated harness

Use the Stripe fixture as the initial small harness pattern: injected transport, synthetic binding matrix, strict unexpected-request rejection, in-memory idempotent store/CAS simulation and injected failures. Replace provider fixtures and source expectations for each adapter. Do not replace existing test frameworks or add a generic harness engine without a second demonstrated need. Durable-store and authorization integration tests supplement these simulations before production claims.
