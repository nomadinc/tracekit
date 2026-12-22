# Universal Commerce Hierarchy and Campaign Performance

**Status:** Owner-directed planned initiative — deferred until current release work is complete. Not implemented and not release authorization.

**First implementation:** 29Next. **Product scope:** universal commerce dimensions and client-level Mission Control reporting, reusable for other providers where their source capabilities support equivalent dimensions.

## Product intent

A customer with one connected commerce account and multiple stores and campaigns must be able to view the whole business, drill into a provider account, store or campaign, and understand each campaign's financial performance without connecting each campaign separately. The user has described a 29Next account → store → campaign relationship. Verify actual API resources, IDs, cardinality, account coverage and historical relationships before implementing; do not assume every provider or record has that strict hierarchy.

- Discover available provider-account, store and commerce-campaign identities automatically through authorized account-level ingestion when supported. Preserve stable opaque IDs, source mappings, labels, lifecycle/history, timestamps and evidence. Labels and customer-entered names are not identities. Renames must not split historical totals.
- Model commerce campaigns separately from advertising/affiliate campaigns and attribution; link to canonical Offers only by verified mapping. Business Context remains an authorized scope, not a synonym for a store or campaign. Discover and map into existing context/Offer structures, never infer cross-tenant ownership.
- Reuse provider adapter, evidence, canonical ledger, ingestion, read-model, permission and health infrastructure. Do not create separate schedulers or databases per campaign unless the provider genuinely requires scoped ingestion. Do not rebuild existing connectors or add customer-specific patches.

## Client Mission Control — required first deliverable

Add **Campaign Performance** directly to the normal client experience. Provide account/store/campaign filters and drill-down (entire authorized business → connected provider account → store → campaign → permitted underlying records). Show a comparison/summary and a trend graph for each authorized campaign, scalable via search/filter/pagination or lazy loading. Support consistent date range, time zone, currency and granularity selection (e.g. day/week) and accessible series labels, tooltips and keyboard use. Charts must remain interpretable without reliance on color alone.

Mandatory four financial series:

| Series | Meaning |
| --- | --- |
| Sales revenue | Qualified commerce-origin revenue, existing sales definition; do not count gateway/fulfillment mirrors as separate sales |
| Refunds | Qualified refund principal; preserve partial refunds and actual lifecycle |
| Chargebacks | Qualified chargeback principal; preserve reversals as distinct facts; no double-counting with refunds |
| Affiliate payouts | Qualified actual payouts; clearly distinguish accrued/approved commissions from actual paid amounts, and disclose when payout evidence is not available |

Use shared financial definitions and source authority, not an extra reporting engine. Label sign/net conventions and whether periods use event timestamps or a separately labeled sale-cohort view; late financial events must be assigned to the verified originating campaign without silently rebasing the original sale. Payouts that cannot be linked to an authorized campaign (e.g. aggregate settlement) remain unallocated, not guessed. Show known zero only for a qualified complete scope with no events; otherwise **Unavailable**, **Incomplete**, **Unassigned**, **Held**, or **Temporarily unavailable / Retry** as applicable. Do not imply these four series alone represent profit; optional AOV, orders, refund/chargeback rates, fees, COGS, accrued commissions, contribution profit and ROAS follow qualified existing semantics and do not block the first deliverable.

## Reconciliation and lifecycle

- Use stable source identity scoped by tenant, provider/account and applicable store/campaign relationships. Do not duplicate revenue when one order appears in commerce, payment and fulfillment systems. Preserve per-event reconciliation and reversals.
- Compare authorized business totals with mutually exclusive drill-down groups plus explicit unassigned/unallocated amounts at the same period/currency/metric basis. If a relationship is overlapping, reconcile without additive duplication or falsely presenting mutually exclusive totals.
- Backfill available historically retained dimensions with guarded, separately authorized evidence-based operations; do not automatically republish history or widen eligibility. Historical unknown dimensions must stay unknown. Automatic forward ingestion discovers new verified stores/campaigns without customer-specific code or manual database fixes.
- Existing and new accounts may have one or many provider accounts/stores/campaigns, including omitted IDs, changed relationships, inactive stores and duplicate labels. Preserve existing correct integrations, schedules, financial authority, permission projections and historical records.

## Definition of done

1. Provider capability assessment and reusable normalized dimension contract; actual 29Next discovery and mapping evidence, including representative multiple stores/multiple campaigns in one account. Unsupported capability explicitly reported.
2. Normal client can choose permitted scopes and see accessible campaign-level comparison and time-series graphs for all four required metrics, with truthful partial/unavailable states and drill-down into authorized Orders/Customers.
3. Native/scoped reconciliation proves campaign/store/account roll-ups plus unassigned bucket, late refunds/disputes/reversals, payout-vs-commission distinction, replay/idempotency, multiple currencies, source authority and no duplicated economics.
4. UAAS UAC-01–08 dispositions: two isolated tenants, multiple stores/campaigns and accounts, restricted contexts within one tenant, existing and new accounts, identical external IDs/labels across scopes, rename/new discovery, revocation/paused state, pagination and high-volume performance; no per-account exception. Apply Five-Day Connector Standard when adding a new qualified connector, not as a restarted clock for this reporting enhancement.
5. Real client pre/post-promotion checks on exact immutable release targets for Mission Control and applicable Customers/Orders, with at least two authorized client accounts and consistent reporting selections. Verify that normal ingestion and previously accepted financial visibility remain working. Use the current mandatory release-gate contract as accepted/activated at implementation time; no unsupported all-green claim.

## Deferred workstream handoff

Proposed ownership: WS-001 Core and shared reporting, coordinate WS-024/Development Master for scheduling and integration, WS-023 for client UI regressions, WS-022 for bounded independent review, and authorized release/client-acceptance owners. Existing workstreams and approved source baselines take precedence. Do not start implementation, allocate an executable assignment or request credentials until the owner confirms current Customers/Orders/Mission Control and PayPal/NMI/Stripe tasks have reached their agreed release/client acceptance or explicitly reprioritizes. Do not delay today's releases for this initiative. When ready, re-read serving artifacts and accepted branches, qualify API capabilities and pick the minimum shared implementation slice. No production change, deployment, source expansion or historical replay is authorized by this specification.

**Backlog tracking:** [TraceKit Issue #588](https://github.com/nomadinc/tracekit/issues/588).
