# Universal Account Acceptance Standard (UAAS)

Version: 1.2
Owner decision: 2026-12-22; reporting performance and automated historical onboarding additions: 2026-12-23
Status: mandatory for all new TraceKit work and the next change to existing work.

## Purpose and scope

TraceKit is one multi-tenant, platform-agnostic product, not a collection of custom implementations for individual merchants. A customer-specific incident is evidence of a potential platform defect. Solve its root cause through the shared product and prove that the solution works for other eligible accounts.

This standard applies to every current and future workstream, human or automated contributor, feature, integration, bug fix, migration, UI, API, MCP tool, operational workflow, release and acceptance decision. It supplements the Product Blueprint, canonical architecture, security controls and explicit owner authorization. It never grants production authority, expands supported integrations, or replaces a stricter existing requirement.

## Mandatory acceptance criteria

| ID | Requirement | Required evidence when affected |
| --- | --- | --- |
| UAC-01 | Shared, configurable implementation. Do not hardcode a customer, organization, connection, Business Context, provider-account identifier, domain, currency or special-case financial rule into reusable product logic. Provider-specific behavior must be an explicit supported capability or verified configuration, not a tenant-specific branch. | Root cause and shared code path; different eligible accounts and configurations succeed. |
| UAC-02 | Complete onboarding lifecycle. Verify ownership, permissions, provider-account identity and supported capabilities; establish authorized Business Context, publication bindings and import/sync configuration transactionally or with equivalent fail-safe recovery before ingesting/publishing to that context. Preserve existing paused/disabled controls. Automatically trigger authorized historical onboarding and forward sync under AHOS; distinguish Connected, Initial Import Complete, Automatic Sync Enabled and qualified Dashboard Ready. | New connection from zero to visible eligible customer/order data; interrupted/repeated setup safely resumes; no orphan or cross-account setup. |
| UAC-03 | Existing-account compatibility. Identify affected legacy accounts, missing bindings, partially onboarded accounts and existing routes. Provide a reusable, idempotent, bounded migration/reconciliation path where required; preserve existing authority, controls, historical evidence and unrelated account data. Automatically discover and recover eligible missing/partial historical onboarding through AHOS; already-correct accounts are no-ops. Routine manual DB repair or per-client engineering is not an onboarding requirement. | Legacy upgrade and already-correct account regression, repeated execution/no duplicate changes, explicit recovery and rollback evidence when writes are needed. |
| UAC-04 | Tenant isolation and authorization. Resolve organization, Business Context, connection and provider identity from verified server-side authority in every relevant ingress, import, publication, read, write, report and action. Preserve least privilege and permission-projected surfaces, including customer, support and administrator contexts. Reject ambiguity, unauthorized rebindings and foreign tenant references. | Two or more distinct synthetic tenants with overlapping provider identifiers; authorized positive results and negative cross-tenant/permission tests, including direct object access and webhook routing when relevant. |
| UAC-05 | Truthful, consistent reporting. Use shared canonical business rules and source provenance across applicable Home, Mission Control, Customers, Orders, details, exports, API and MCP, with identical scope, period, currency, qualification and permissions when comparing. Missing attribution must not block otherwise valid raw ingestion. Do not invent lineage, silently publish unqualified data or double-count sales, refunds, commissions, disputes or fulfillment mirrors. Financial source authority is verified and configurable per eligible connection; unsupported combinations fail safely with actionable status. | Reconciled positive and negative examples, distinct authoritative sales vs fulfillment mirror, replay/deduplication, missing/partial/stale evidence and explicit qualification. |
| UAC-06 | Continuous, resilient operation. Verify an eligible new event/order flows from the configured provider through authenticated ingress or scheduled sync to the correct authorized client-facing surface automatically. Maintain durable progress, idempotency, replay handling, bounded retries and known/UNKNOWN distinction. Preserve normal ingestion and existing authorized controls; never blindly retry an uncertain mutation. | End-to-end fresh event plus backfill/catch-up, repeated delivery, interrupted sync/recovery and no duplicate canonical keys. For live claims, actual authorized provider/client evidence is separate from synthetic tests. |
| UAC-07 | Operational scale and health. For affected paths, define measurable workload, freshness, latency and error budgets appropriate to the supported account population; exercise representative larger datasets and concurrent tenants; avoid per-customer manual procedures or unbounded work. Surface missing bindings, wrong destinations, stale/failed sync, publication lag, exceptions and reconciliation gaps to the appropriate authorized operator. | Relevant load/latency and health-check tests; observable actionable failure; explicit unsupported limits and recovery instructions, no credentials/PII in shared receipts. |
| UAC-08 | Safe release and customer outcome. Show compatibility of relevant schema, Core, UI, connectors and deployment configuration, verification under normal client permissions, migration/rollback and noninterference where applicable. Separate source acceptance, staging, production deployment, live data reconciliation and actual client acceptance; do not claim one proves another. | Exact candidate identity, relevant test results and provenance, pre/post verification, release/rollback plan, and actual client/eligible live ingestion evidence if claiming production readiness. Preserve explicit approval and STOP controls. |

## Mandatory reporting performance (UAC-05, UAC-07, UAC-08)

Apply the [Reporting Performance Acceptance Standard (RPAS v1.0)](REPORTING_PERFORMANCE_ACCEPTANCE.md) to every production-affecting release and current/future assignment. Ordinary reporting p95 must be at most five seconds on representative small, growth and large account workloads, with no ordinary request reaching the existing 20-second financial UI deadline. Verify actual rendered qualified results under two authorized client memberships before and after promotion, including matching immutable UI/Core/schema and scope, period, filters, currency, timing and normal ingestion. An applicable FAIL or NOT VERIFIED blocks the affected promotion or release-complete claim; a justified documentation-only non-applicability or reuse of valid unchanged benchmark evidence does not waive live gates. Record RP-01–04 dispositions, pinned standard and benchmark/pre/post timing evidence. No timeout increase to conceal latency or financial/security/freshness compromise. Automation enforcement must be separately implemented and verified.

## Mandatory automated historical onboarding (UAC-02–UAC-08)

Apply [AHOS v1.0](AUTOMATED_HISTORICAL_ONBOARDING.md) to every existing and future eligible account and affected assignment/release. An authorized supported connection automatically starts or safely resumes its configured historical lifecycle; legacy missing/partial bindings are discovered and recovered by the same shared service, while complete accounts are no-ops. Bound scope/history and work, maintain live ingestion overlap, durable checkpoints, canonical eligibility, financial authority, privacy and tenant isolation. Publish only qualified facts; hold ambiguity and unsupported data explicitly. No routine one-off customer engineering or database repair. Pin AHOS and record AHO-01–06 dispositions and actual coverage, integrity, recovery, scale and client outcomes before claiming readiness; applicable FAIL/NOT VERIFIED blocks the affected claim. Reuse unchanged evidence and keep existing release/STOP authority intact. Documentation is not runtime activation.

## Minimum regression matrix

For account-affecting changes, use isolated fixtures with at least two distinct tenants, overlapping external identifiers, a newly connected account, an eligible legacy account and an already-correct account. Cover applicable supported provider/capability combinations, permission levels, configured Business Contexts, first import, new-event ingestion, duplicate/replayed delivery, partial/failing sources, and recovery. Verify both successful outcomes and denied/isolated outcomes, including no unintended change to the other tenant. Use realistic representative volume and concurrency when changing scalable paths.

Tests must demonstrate the underlying shared behavior, not merely the reported customer's exact data. Do not create real orders, modify production records, use live credentials, expand a historical publication cohort or change controls merely to satisfy this matrix. Production validation uses separately authorized operations and real observed data. Adapt the matrix to the change: a copy-only change does not require ingestion tests.

## Required workstream handoff and decision

Every assignment and review links to this standard and identifies its version or exact Git revision. For **each UAC**, record PASS / FAIL / NOT APPLICABLE / NOT VERIFIED, with a brief reason and reproducible evidence for each applicable gate. Identify affected account types, provider capabilities, existing-account impact, shared paths, signed-off exceptions, tests and verified deployment identities where relevant.

- Development Master / coordination: incorporate UAAS into all assignment briefs, acceptance requirements and release decisions; keep scope bounded and prioritize customer outcomes.
- Implementation (Core, Edge, UI, integrations, MCP, admin, data and other workstreams): implement the shared fix, build relevant tests, provide migration/health evidence as applicable.
- Independent security/QA review: check applicable gates, inspect negative tests, validate test provenance, and distinguish evidence inspected from tests independently executed.
- Release/readiness/customer acceptance: verify actual authorized client and automated-ingestion outcomes when claiming functional readiness; never substitute administrator view for the actual client session.
- Automation/controller operations: bind the UAAS version to assignment and review instructions; preserve the existing independent review, approval, confinement and STOP rules.

An applicable FAIL or NOT VERIFIED prevents acceptance of the affected claim; a justified NOT APPLICABLE is not a failure. Offline source may be accepted with separately listed live gates pending, but must not be presented as production-ready. Unsupported functionality stays explicitly unsupported. Any narrowly approved temporary exception needs owner authorization, affected scope, risk, compensating controls, accountable owner, expiration/exit criteria, and a tracked shared remediation. No exception permits cross-tenant access, fabricated financial evidence or bypass of required authorization.

For work already underway, adopt the standard at the next handoff without reopening unchanged, previously accepted evidence or disrupting production. Reuse valid evidence, run only applicable delta/regression tests, and address demonstrated gaps. Apply the standard to all future work, including non-code work, with justified scope-specific applicability.

## Assignment / acceptance checklist

- Standard revision:
- Workstream / objective / exact candidate:
- Shared approach and affected account types:
- New/legacy/already-correct account and tenant-isolation matrix:
- UAC-01 through UAC-08: disposition, rationale, evidence for each:
- AHOS revision, AHO-01 through AHO-06 dispositions, affected historical/forward coverage, status, reconciliation, recovery and client evidence:
- RPAS revision, RP-01 through RP-04 dispositions, applicable workload/baseline and candidate latency, errors, scale and pre/post rendered-result evidence:
- Relevant tests, results, execution provenance and known limitations:
- Operational/rollout impact, explicit permissions and recovery:
- Remaining live validation and/or time-bounded owner exceptions:
- Final scoped disposition and next action:

Documentation establishes the requirement; automated enforcement and live customer outcomes must be independently demonstrated.
