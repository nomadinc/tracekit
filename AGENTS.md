# TraceKit implementation and release instructions

Read the Product Blueprint, [UAAS](docs/workstreams/UNIVERSAL_ACCOUNT_ACCEPTANCE.md), [Five-Day Connector Standard](docs/connectors/FIVE_DAY_CONNECTOR_STANDARD.md) and [mandatory release acceptance](docs/operations/MANDATORY_RELEASE_ACCEPTANCE.md). Owner authorization and STOP controls always take precedence; these documents grant no production authority.

- Every production-affecting UI, Core, schema, authentication, permission, connector, ingestion or reporting release requires Mission Control acceptance BEFORE promotion and AFTER promotion, tied to the exact candidate/live identities.
- Run `cd ui && npm run test:release-client`. Applicable Customers/Orders changes additionally require isolated browser regression evidence and details/navigation acceptance. Preserve the existing Mission Control 50-test group.
- Actual authorized client sessions in two distinct organizations with qualified reporting data are required. Stem Labs and NH Discounts are current positive controls, never application special cases. Admin support access, login, HTTP 200 or a page shell is insufficient.
- Use identical reporting period/currency/provider/scope selections; reconcile inventory and calculations. Preserve explicit denials, tenant/context boundaries and truthful unavailable states. External outages are BLOCKED, not PASS.
- Post-promotion verify the same immutable deployment and normal natural ingestion. Stop subsequent release operations on demonstrated regression; use only separately authorized scoped recovery. No blind retries or unrelated rollback.
- Every workstream/handoff/review includes gate applicability, exact source, evidence checksums, pre/post dispositions, operational authorization and outstanding live prerequisites. Never claim prepared enforcement is active.
- Coordinate shared connector/financial changes with the existing payment workstream. Do not overwrite another worktree or introduce competing shared infrastructure.
