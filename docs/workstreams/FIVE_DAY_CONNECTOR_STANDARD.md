# Five-Day Connector Delivery Standard (FDCS)

Version: 1.1
Owner directive: 2026-12-22
Status: mandatory delivery target and planning standard for all relevant TraceKit workstreams.

## Product commitment

TraceKit must be able to rapidly integrate the systems that affiliate and performance-marketing businesses already use. For a new provider with a suitable documented API, sufficient authorized access, and a supported use case, target **functional production readiness within five elapsed calendar days of qualified intake**. Deliver sooner when ready. This is an engineering target, not an unconditional customer promise or permission to activate production.

The standard applies to current and future commerce/CRM, payment processor, affiliate network, ad platform, fulfillment and other API-based source integrations. It also applies to onboarding improvements and extensions of existing providers when relevant. Existing supported sources should onboard through the shared product without a new five-day development cycle.

Use Stripe as the first measured implementation benchmark. PayPal and NMI readiness should reuse their existing importers and verify the smallest outstanding common onboarding gaps. These initiatives are separate from any ongoing customer-specific acceptance.

## Qualify and measure

Record the customer request timestamp, provider/use case, source documentation and version, access requirements, supported endpoints, source authority, limits, provider-side costs/approvals, and qualified intake timestamp. Qualified intake means the required documentation, permitted access/test capability and supported scope are available. Start assessment immediately; report time from the initial request as well as from qualified intake, so missing prerequisites cannot disappear behind the clock.

Report elapsed time to first useful test data, accepted offline candidate, protected/staged validation, production-ready disposition, and actual authorized activation and customer acceptance. The five-day target is measured against production readiness, not merely a successful connection or source-code commit. A production-ready disposition must state which applicable live validations are completed and which are approval/access-gated; no pending applicable acceptance gate may be mislabeled passed. Measure actual activation and functional acceptance separately. Track percent of qualified requests within target and exceptions over time; do not assert a market API coverage percentage without evidence.

## Delivery milestones (targets, not waiting periods)

| Day | Outcome |
| --- | --- |
| 1 | Confirm use case, API and access, reuse inventory, source authority, scope and feasible adapter contract. Time-box initial assessment to about 60 minutes when practicable; report exact blockers promptly. |
| 2 | Implement or adapt the smallest provider-specific read-only adapter and prove initial bounded historical import using isolated fixtures or expressly authorized test access. |
| 3 | Reuse shared normalization, canonical ledger, identity/reconciliation, incremental sync and customer onboarding. Validate correct account context and truthful downstream product behavior. |
| 4 | Run focused multi-tenant, new/legacy/already-correct account, retry/replay, financial correctness, scale and operational regressions as applicable. Prepare bounded release and recovery evidence. |
| 5 | Complete applicable acceptance and production-readiness checks. Obtain separate owner authorization and actual authorized onboarding/verification when available; otherwise distinguish pending live gates and record their blocker. |

Do not wait until day five to deliver an earlier qualified outcome. Parallelize independent work only with explicit scopes and separate worktrees; integrate through one coordinated shared contract.

## Build once, adapt per provider

Reuse the existing shared services and canonical models. New provider-specific work should be limited to genuine differences: authentication, API endpoints, pagination/rate-limit semantics, source field mapping, verified financial authority and supported capabilities.

Where a shared capability is genuinely missing, add the smallest reusable improvement as part of delivering the connector, with tests. Avoid wholesale framework rewrites, duplicated ingestion pipelines or per-customer forks. The reusable connector contract/template should cover:

- Tenant, account, provider identity and Business Context binding before authorized ingestion/publication; encrypted least-privilege credential custody.
- Provider capabilities and authorization boundaries; read-only ingestion by default; no permission to execute financial actions.
- Bounded historical imports, incremental synchronization, durable checkpoints, rate limits, pagination, restart/recovery, safe retries, freshness and actionable operational health.
- Canonical immutable evidence, provider-scoped identity and deduplication, normalization, financial-source authority, consistent reporting and qualified reconciliation.
- End-to-end onboarding, multiple accounts per provider, supported existing/legacy account configurations, cross-tenant negative tests, representative workload and observable automatic new-record visibility.

Apply the [Universal Account Acceptance Standard (UAAS v1.2)](UNIVERSAL_ACCOUNT_ACCEPTANCE.md). The five-day target does not waive tenant isolation, financial correctness, authorization, existing controls, required review or real client acceptance. Reuse valid previous evidence, keep independent review focused on the changed boundary, and avoid unrelated review cycles. Unsupported functionality remains explicitly unavailable. No production changes, live credentials, live imports, provider mutations, deploys, STOP changes or cohort expansion are authorized by this standard.

## Automated historical onboarding — required shared capability

All supported connectors must implement the [Automated Historical Onboarding Standard (AHOS v1.0)](AUTOMATED_HISTORICAL_ONBOARDING.md), including existing-account discovery, automatic authorized historical import/qualification/publication, forward catch-up and recovery. Existing supported connections must use the routine product flow rather than start a new engineering cycle. Include the pinned AHOS revision and AHO-01–06 dispositions in handoffs. Provider limits and unresolved financial/ownership status remain explicit; no new authority is implied.

## Exceptions and accountability

External blockers may include undocumented or unsuitable APIs; provider app approvals, account permissions or contract/licensing limits; lack of safe test/account access; upstream outage, missing required source evidence, or genuinely unsupported data. Record the exact blocker, evidence, affected scope, owner, next action and revised target. Track external blocked time distinctly while retaining the original elapsed timing; never reset the clock or disguise an internal delay as a provider exception.

Internal gaps (manual binding, missing reusable adapter support, weak test harness, duplicate architecture, delayed handoffs) are platform improvement work, not ordinary external exceptions. Escalate likely misses early and choose the smallest shared remediation. Do not bypass controls or claim readiness to meet the target.

## Workstream responsibilities

- MASTER / coordination (including WS-024): put the pinned FDCS and UAAS revisions in connector assignments; record intake, target date, bounded acceptance, dependencies and deviations; keep reviews and handoffs proportional.
- Core / connector / Edge / data / payment / marketing / UI / MCP implementation (including WS-001 and future applicable workstreams): use shared services and provider adapter contract; demonstrate reusable onboarding and qualification across supported accounts.
- Independent review and regression (including WS-022 and WS-023): validate applicable UAAS evidence, exact candidate, source authority and meaningful negative tests; reuse valid evidence and return precise bounded findings without reopening unrelated work.
- Production readiness, product UI and customer acceptance (including WS-019, WS-020 and WS-021): verify all applicable lifecycle gates (Connected, Initial Import Complete, Automatic Sync Enabled, Dashboard Ready); distinguish actual client acceptance and observed eligible new records from offline tests and staging.
- WS-025 / automation: carry the pinned standard and milestone/exception fields into relevant assignment and review templates, and separately test any automated enforcement. Do not represent documentation alone as installed runtime enforcement.

## Required handoff

- Provider / use case / workstream / exact candidate and policy revisions (FDCS + UAAS + AHOS + RPAS as applicable).
- Requested and qualified-intake timestamps; target date; time to each observed outcome.
- Reusable services and provider-specific delta; supported account types and limits.
- Applicable UAAS gate outcomes, focused tests and evidence provenance.
- Current scoped disposition: assessment, offline candidate, staged validation, production-ready, or actual functional acceptance; remaining authorized live gates.
- Genuine external exceptions vs internal delays, owner, evidence, revised target and next step.
- Explicit production authorization and rollout/recovery status, if applicable.

Treat faster onboarding as a product capability. Documentation sets the standard; measured connector deliveries prove it.

New and existing connectors also inherit mandatory [RPAS v1.0](REPORTING_PERFORMANCE_ACCEPTANCE.md) for applicable reports, ingestion-overlap and scale. Include its pinned revision and RP-01–04 dispositions in the handoff; five-day targets cannot waive qualified end-to-end reporting latency, actual client acceptance or safety.
