# TraceKit Connector Backlog

This backlog records connector priorities and validation expectations. It does not assert that listed capabilities are already implemented.

## Standard Connector Lifecycle

A connector is not fully onboarded until it completes the standard lifecycle:

Connected  
→ Initial Import Complete  
→ Automatic Sync Enabled  
→ Dashboard Ready

See the [TraceKit Product Blueprint](../blueprint/TRACEKIT_PRODUCT_BLUEPRINT.md) for product intent and the [Product Decision Log](../blueprint/PRODUCT_DECISIONS.md) for approved connector decisions.

Apply the [Five-Day Connector Delivery Standard](../workstreams/FIVE_DAY_CONNECTOR_STANDARD.md) to every qualified new API source and relevant onboarding extension. Record request/qualified intake, delivery milestones, reusable components, applicable UAAS evidence, actual readiness, internal delays and genuine provider exceptions.

## Tier 1 — Launch Critical

### Shopify

Shopify must support the standard connector lifecycle:

Connected  
→ Initial Import Complete  
→ Automatic Sync Enabled  
→ Dashboard Ready

Expected validation areas:

- Orders
- Sales
- Revenue
- Products
- Quantities
- Customers
- Transaction IDs
- Source timestamps
- Refunds
- Status changes
- Pagination completeness
- Processor relationship
- Fee source or configured fee model

### Commas

Commas must support the standard connector lifecycle:

Connected  
→ Initial Import Complete  
→ Automatic Sync Enabled  
→ Dashboard Ready

Expected validation areas:

- Orders
- Sales
- Revenue
- Products
- Quantities
- Customers
- Transaction IDs
- Source timestamps
- Refunds
- Status changes
- Pagination completeness
- Processor relationship
- Fee source or configured fee model

### Next29

Next29 must support the standard connector lifecycle:

Connected  
→ Initial Import Complete  
→ Automatic Sync Enabled  
→ Dashboard Ready

Expected validation areas:

- Orders
- Sales
- Revenue
- Products
- Quantities
- Customers
- Transaction IDs
- Source timestamps
- Refunds
- Status changes
- Pagination completeness
- Processor relationship
- Fee source or configured fee model

## Next planned reporting initiative — deferred

- [#588: Universal Commerce Hierarchy and Campaign Performance (29Next first)](https://github.com/nomadinc/tracekit/issues/588). [Canonical specification](COMMERCE_HIERARCHY_CAMPAIGN_REPORTING.md). Discover account/store/campaign dimensions automatically where supported, retain provenance and authorized mappings, deliver client Mission Control graphs of sales revenue, refunds, chargebacks, actual affiliate payouts, COGS and net revenue per campaign, plus comparative refund/chargeback percentages and qualified contribution profit/margin, and reconcile scoped totals to entire business without duplication. Planned WS-001 lead with WS-024/Development Master coordination, WS-023 UI regression and WS-022 review. Start only after current Customers/Orders/Mission Control and PayPal/NMI/Stripe work is complete or explicitly reprioritized. No new executable assignment; no per-campaign connection or separate ingestion pipeline unless source requirements prove it necessary.

## Tier 2 — Financial Truth

Tier 2 work strengthens authoritative financial-event coverage and the path from Operational Profit to Reconciled Profit:

- PayPal
- NMI Snapshot Mode
- Stripe — planned first measured FDCS benchmark (read-only financial reconciliation connector; not yet production-ready)
- NMI contract-calculated processing fees
- Authoritative NMI financial-event mappings
- Month-end reconciliation

These items require validated source provenance and financial semantics. Missing values or mappings must not be silently estimated.

## Tier 3 — Deferred / Existing Compatibility

### WowBoost

Status: Deferred

Current findings:

- The Executive Dashboard reconciles to `platform_orders`.
- WowBoost exports may include duplicate receipt rows.
- Test orders are intentionally excluded.
- Export pagination and UI revenue semantics need additional investigation.
- WowBoost is not widely used enough to remain launch-critical.
- Existing support should be preserved, but launch-critical development time should no longer be spent on source-specific edge cases.

### WowPay

Status: Hidden from customer-facing v1 UI.

- Backend routes remain temporarily.
- WowPay is not an authoritative Executive Dashboard commerce source.
- WowPay can be removed or repurposed later after a dependency review.

- [Traffic source, affiliate and sub-ID economics, Intelligence and consent-aware attribution](TRAFFIC_SOURCE_SUBID_CONSENT_REPORTING.md), part of deferred #588. Specify AOV and full financial comparisons, shared read-only Intelligence charts, consent-aware ingestion separation, permitted attribution evidence and coverage. Requires scoped tenant/consent negative tests and approved privacy policy before live instrumentation. No active assignment or production change.

  - Provider attribution acceptance: Mandatory 29Next/Everflow order/conversion-level attribution whenever independently verified and permitted, independent of browser Journeys; accepted/declined/no-decision/withdrawn CMP test matrix in authorized isolated environment, actual provider field population and no optional consent bypass; retain authorized financial totals and truthful unknown attribution. See sections 3.1–3.2 of the linked specification. No production test authorization.

## P0 — Shared automated historical onboarding (all supported accounts)

Mandatory [Automated Historical Onboarding Standard (AHOS v1.0)](../workstreams/AUTOMATED_HISTORICAL_ONBOARDING.md). Immediate legacy validation: NH Discounts; preserve all existing connections, financial rules and pause states. Discover and classify eligible history under verified scope; implement the shared automatic new/legacy/partial/already-correct lifecycle with checkpoints and qualified publication, not an NH-only script. Coordinate through [Issue #585](https://github.com/nomadinc/tracekit/issues/585) in parallel with bounded performance work; do not duplicate existing implementation or open unrelated reviews. All new connectors inherit the same lifecycle (FDCS v1.1). Completion requires AHO-01–06 applicable evidence, UAAS/RPAS preservation and separately authorized live acceptance; no production onboarding authorized by this backlog.
