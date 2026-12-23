# TraceKit repository instructions

All contributors, workstreams and automated agents must follow the [Codex Playbook](docs/blueprint/CODEX_PLAYBOOK.md), the [Product Blueprint](docs/blueprint/TRACEKIT_PRODUCT_BLUEPRINT.md) and the [Universal Account Acceptance Standard](docs/workstreams/UNIVERSAL_ACCOUNT_ACCEPTANCE.md) before planning or reviewing changes.

Every assignment and acceptance handoff must reference UAAS and record applicable UAC-01–UAC-08 dispositions with evidence. Build shared configurable behavior for current and future eligible accounts, not one-off customer logic; test new and legacy accounts and distinct tenants as applicable. Preserve canonical financial evidence, verified provider ownership, automatic ingestion and truthful client readiness. Document supported limits and justified non-applicability.

Follow existing scope, security, owner approval and STOP rules. Documentation changes are not production authorization. Do not repeat closed reviews absent a demonstrated change or regression; reuse evidence and keep verification proportional. Refer to the standard for the required handoff and exceptions.

For every provider integration or connector-onboarding change, also follow the [Five-Day Connector Delivery Standard (FDCS)](docs/workstreams/FIVE_DAY_CONNECTOR_STANDARD.md). Target qualified production readiness within five elapsed calendar days; reuse shared services, record milestones and exceptions, and never treat the target as authority to deploy or waive UAAS. Keep independent reviews bounded.

All releases and assignments must apply the [Reporting Performance Acceptance Standard (RPAS v1.0)](docs/workstreams/REPORTING_PERFORMANCE_ACCEPTANCE.md) under UAAS v1.1. Pin the revision, record RP-01–04 applicability and evidence, and block promotion/completion on failed or unverified applicable gates. Ordinary reports p95 <=5s, no ordinary report reaching the existing 20s financial UI deadline; prove representative scale and actual client pre/post results. Do not substitute a timeout increase, HTTP 200, or incomplete economics for rendered results.
