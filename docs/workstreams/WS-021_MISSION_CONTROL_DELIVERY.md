# WS-021 Mission Control delivery candidate

Status: implemented locally; customer acceptance is NOT complete. No deployment or customer-data access was performed.

## Source mappings

| Section | Existing authorized source | Fields and qualification |
| --- | --- | --- |
| Order sample count and activity chart | GET /api/customer-orders → scopedCoreGet /v1/customer-orders → tracekit_customer_order_read_model | Latest 100; orders[].order; order_ts buckets; next_offset indicates more. Organization evidence, never asserted as Business Context allocation. |
| Gross order value | Same redacted order response | gross_amount grouped by currency; requires both orders.view_financials and financials.view. Absent, invalid, or currency-less values excluded with partial coverage, never zero-filled. This is the loaded sample, not booked revenue or a portfolio total. |
| Customer sample and navigation | GET /api/customers → scopedCoreGet /v1/customers | Latest 50; customers[].customer.id/display_name, last_activity_at; existing server sensitive-data projection retained. |
| Journey coverage | Same customer response | journey_count, summed only if each loaded row supplies a numeric count. |
| Attribution coverage | Same customer response | has_attribution; true/false counts only with complete boolean coverage. False is labeled Unmatched; no order match is inferred. |
| Active offers | GET /api/offers | Existing organization-authorized canonical_offers projection; name/status. |
| Connectors | loadConnectionsOverview | Existing connectors.view authorization; displayName, status, lastVerifiedAt. |
| Latest import | Same loader | syncRuns[0].status and lastSyncAt, rendered only with imports.view. |

Each client section loads independently with a 20-second timeout and explicit HTTP/contract error states. Scope changes abort old reads and hide stale client results. Persisted organization and Business Context switches refresh server components.

## Unavailable metrics and dependencies

- Business Context order totals: BC-ORD-01 allocation contract remains unavailable. Existing organization-scoped order evidence is explicitly labeled.
- Gross order values: unavailable without both detailed-financial permissions or valid amount/currency evidence.
- Product/SKU cost gaps: exact missing entries cannot be established from the selected authorized dashboard contracts. COGS configuration is labeled unverified, not asserted missing. Existing product-cost settings are linked.
- Fees, refunds, chargebacks, profit, ROAS and margins: unavailable here until a qualified authorized financial projection supplies the required evidence. No inferred zero or profitability is displayed.
- Product associations: no new assertion beyond the existing active canonical offer catalog.

## Validation

Targeted regressions: 17/17 passing across mission-control-order-evidence, mission-control-repository, mission-control-portfolio, ws020-ws021-integration-boundary, ws020-core-read-projection, ws020-scoped-core-gateway.

Final production build: PASS (`npm run build`, exit 0). Existing WorkOS Edge Runtime, hook dependency and stale browser-data warnings remain. A sandbox attempt failed fetching the configured Google font; the authorized network-enabled retry passed. Build log: /private/tmp/ws021-mission-control-build.log. `git diff --check`: PASS.

## Remaining acceptance gate

No screenshot of populated real data is claimed. The supplied acceptance address is https://app.trace-kit.io/, while the task expressly requires separate authorization before deployment or real-customer access. The changed revision must run in an authorized environment with a normal Stem Labs customer session (not Admin Client View). Then verify populated sections, chart, navigation, refresh scope persistence, timeout/error handling, and negative tenant/financial controls before marking complete.
