# Bounded executive financial data and merchant fees — independent candidate

Based on WS-021 executive candidate `ae84b20117cb617dd3f5831edd2a6b0843e1ffd3`, whose parent is frozen Product Costs/COGS `f7d710b1`. This branch is NOT a replacement for that frozen release. No production configuration, deployment, SQL, cost or permission writes.

## Working binding

`GET /api/mission-control/financial-series` accepts exactly one each of `from`, `to`, `mode`, `granularity`, `platform`, `request_id`; unknown or duplicate parameters fail closed. UTC, half-open bounds, maximum 366 days, hour granularity maximum two days. `platform` is `next29` or `shopify`: never add unverified cross-platform sales together. Requests derive organization, account and active selection from the authenticated application session. No browser tenant override.

The actual Mission Control data component now mounts `FinancialPeriodDashboard` instead of filtering a latest-100 sample for its chart. Operational customer/order/offer panels remain independent. Financial ownership includes the accepted principal/membership/scope key, session identity, generation, source, window and request UUID. Scope changes hide old money during render; late or reused envelopes cannot restore it, including A -> B -> A. Fresh authorized responses recover automatically.

Response types are exported by `ui/lib/mission-control/financial-series.ts`: per-currency totals, UTC daily/hourly points, equal-duration prior-window totals, per-metric availability and reasons, independent-read consistency and test/cancelled/unresolved exclusions. Money is decimal text. AOV is explicitly half-up rounded to six decimals. Unknown source periods have no invented zero or percentage comparison. Previous totals are observed comparisons only; certified complete-period change is withheld until completeness is proved.

Metrics: explicit `observed_order_value`, Order count, AOV, configured product COGS, supported shipping and gross contribution, canonical observed refund amounts/counts, independently bound Everflow baseline commission obligations, governed chargeback and actual fee ledger effects. Net profit remains unavailable without complete inputs. Known cost subtotals have explicit qualified/eligible Order counts and never become a full-cohort total.

Complete bounded retained reads use exact count/body parity, stable primary-ID pagination, duplicate detection, a 20,000-row safety bound and post-read counts. Failure never certifies a truncated period. Separate reads are not MVCC snapshot certification; same-count changes can escape count drift detection and remain an explicit limitation. Optional refund/ledger/cost failure cannot certify zero or suppress independent supported Order metrics.

## Explicit portfolio authorization and NULL Context

The existing organization portfolio contract (`readMissionControlPortfolio`) authorizes organization financial reads through server-derived organization access and `financials.view`. This adapter additionally requires orders.view and orders.view_financials. Portfolio mode is an explicit request, never an automatic fallback from denied/empty selected Context. It requires organization-bound active membership, matching organization owning account and no resource-scoped permission overrides. NULL membership.accountId is permitted only through that verified organization binding, matching existing organization memberships; a conflicting non-NULL account is rejected. Product Costs retains its independent view permission and SQL read-RPC checks.

Selected Context mode uses exact stored `business_context_id`. Portfolio scope is explicitly `businessContextId:null`, mode `authorized_organization_portfolio`; it does not assign Contexts or mutate Orders. The shared calculator extension preserves original selected-Context behavior and validates NULL only in this explicit portfolio mode. Independent review must verify this reuse of existing organization entitlement; a browser mode string alone is not authority.

Current hosted Preview uses client-read-only Test Test. Stem lacks detailed financial permission; NH additionally has explicit financials.view and orders.view_financials denies. Existing owner membership does not prove an accessible organization financial session: platform mode and Admin Client View do not substitute for the reader's organization-bound membership. No positive hosted financial acceptance is claimed.

## Concrete retained-evidence correction

`retainedLineCoverage` previously required raw.id. Next29OrderSummary defines authoritative `number`; production read-only counts found 98 Stem and 60 NH retained Next29 Orders with no raw.id and exact raw.number == provider_order_id. The validator now checks explicit Next29 number, retaining the accepted historical id-only envelope when number is absent. Explicit contradictory, NULL, boolean or unsafe numeric number cannot fall back to id. Retained source-line IDs, quantities and evidence references must still match. No raw payload or canonical identity changes.

Read-only retained Stem projection for `[2026-11-01T00:00Z,2026-11-25T00:00Z)`, excluding known tests/cancelled/voided Orders: 38 eligible Orders; original validator qualified 0. Corrected validator qualifies 37 for COGS, known subtotal USD 395.20. Full-cohort COGS remains unavailable; nonzero saved shipping lacks a supported allocation basis, so no shipping or contribution is asserted. This executes the shared projector over sanitized management-read snapshots. It is not a signed customer session, original-blob custody proof or hosted API PASS.

Read-only observed Order totals for that same window, kept separate by source: Stem Next29 38 / USD 3281.70; Stem Shopify 41 / USD 3485.97; NH Next29 USD 36 / 5116.56, GBP 3 / 257.89, EUR 4 / 399.81. Canonical observed non-test Next29 refund snapshots: Stem one / USD 349.87; NH one / USD 73.98. These are diagnostic retained-data subtotals, not newly certified complete provider totals or proof all downstream qualification succeeds.

## Financial event qualification

Refunds require canonical ownership, matching commerce connection/provider account, evidence and source mapping, exact currency, valid occurrence and decimal amount. Contradictory duplicate refund identities fail closed. Payments/captures and Everflow conversion revenue are never additional sales. Only one commerce platform is aggregated per request.

Everflow baseline obligations require verified/reconciled ledger identity, exact canonical mapping, original conversion mapping, idempotency key, retained event evidence, matching payload hash/status and exact negative payout. Changed or unverified baseline history stays unavailable. State-transition obligations need separately verified historical evidence and are intentionally withheld rather than inferred. Commission obligation is not cash-paid accounting.

Chargebacks and fees require independently governed canonical-linked verified/reconciled ledger effects with evidence; no default-zero fee fields qualify. Dispute count is a count of governed chargeback operations, not a certified portfolio dispute rate. Currency mismatches and unverified mappings are withheld. Source/ledger completeness is not inferred from HTTP success or an empty result.

## Merchant fee implementation boundary

`shared/merchant-fee-forecast.ts` is a tested pure forecasting/reconciliation engine, not a production configuration writer or provider capture endpoint. Exact org/connection/provider-account/MID/currency identities; effective schedules and immutable IDs/revisions; percentage, transaction, gateway, authorization, refund, chargeback, monthly fees/minimums and additional expenses. Missing/ambiguous schedules are unavailable. Monthly allocation is withheld for partial months; a minimum requires explicitly complete operation coverage. Percentage forecasts are half-up rounded per operation to supported currency cents, without binary floating-point money.

Actual statements supersede only matching merchant/operation/category/month forecasts. Originals and adjustments are retained in returned records; duplicate actual identities are idempotent, contradictory or ambiguous observations fail. Reserve, reserve-release and transfer movements are not expenses. Summaries separate actual and remaining forecast costs, effective rate and estimated status; no net-profit certification.

The protected configuration/custody caller must verify schedules and original statement evidence before invoking this pure engine. No durable fee-schedule store, statement import UI, live NMI binding or provider capture has been installed. Production-ready configuration publication and statement custody remain explicitly gated. Scoped retained payment inspection found no qualified actual fees for the two demo organizations; Next29 default zeros are unavailable, and no other scoped processor observation was adopted.

## Independent acceptance / deployment boundaries

Review the actual API handler, portfolio entitlement, default selected-Context isolation, NULL-account organization membership, real number-envelope defect, exact decimal values, bounded pages, equivalent-window semantics, source dedup policy and mounted recovery. Verify native read parity and a real enrolled financial session on a separately authorized hosted candidate before claiming hosted PASS. Preserve current NH denies; do not grant financial access to prove tests without owner authorization.

Minimum optional permission request for a later hosted acceptance: temporarily allow only orders.view_financials on existing Stem test membership `a8a1a824-7c5e-42d8-a4ce-d8f3aa77214e`; existing permissions cover the other read requirements. No role change or NH deny removal. Use supported permission controls and restore prior state afterwards. Not executed or needed to inspect/ship the independently accepted Product Costs forms.

No schema installer or financial persistence migration is required for this reader. New hosted deployment, positive session access, fee configuration/statement custody and production promotion all remain separate. Product Costs form corrections may proceed under their independent release authorization; this candidate must not be substituted into their accepted source inventory.
