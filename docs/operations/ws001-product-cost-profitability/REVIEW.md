# WS-001 — Product Costs to COGS and profitability

Status: source implementation and synthetic acceptance candidate; not independently accepted or deployed. No SQL, production reads/writes, provider calls, campaign discovery, credential loading, or data repair performed by this task.

## Exact baseline and scope

Parent: `71aa068189ddb759352f49e5c576871f05f4cba3`, tree `eccb99dd4408138f041e5ffedd891e399bbe6bdc`. Recovered exact accepted simple-currency Git objects from the existing local review package; source agrees with the supplied identity. This is the accepted Preview source, **not a claim of the currently serving production UI**. Later production changes must be preserved in separately reviewed release composition. No wholesale promotion of this historical tree.

Reused existing source: organization-owned Product Costs foundation `tracekit_product_cost_rules` and `tracekit_product_costs_v1`, persistent authorization gateway, Mission Control scope selection, retained commerce lines/products, canonical platform Orders and shared profit engine. The campaign-metadata branch and native suites are not dependencies of this feature. No edits to source registration, costs mutation/CSV paths, schema, credentials, SDK or provider ingestion. The participating existing count transport now applies the same modern Secret Key header rule as its request transport and rejects missing/unsafe exact-count acknowledgments; native transport parity remains a release prerequisite.

Reviewed WS-019's recovered draft `933836362aeee2ce4ae93ae93dcd039d7897298d` only as comparison evidence. It is not represented as an accepted/deployed baseline and is not merged. Its legacy-cost correction remains independently reviewable.

## Source findings and bounded implementation

The inspected legacy Core `/v1/product-costs/apply` reads global `product_cost_rules`, uses SKU/name OR matching, adds one cost per item regardless of purchased quantity, and references undefined `gross`. Those writes cannot establish organization-owned cost authority or a trustworthy cost projection. The new feature never calls that route, never consumes `applied_*`, never writes rollups, and never adds a second COGS/shipping ledger event. Existing profit-engine regression tests remain applicable and were executed. The shared exact arithmetic is exported by `api/src/profit.ts` and consumed directly by the scoped UI repository.

The active customer Mission Control path is `AuthenticatedMissionControl` -> `PersistentMissionControl` -> `MissionControlData`, not the older `PortfolioKpis` path. A separate server-side `MissionControlProfitability` section now uses the actual scoped repository. Its failures do not suppress commerce, customer activity, offers, or connector status. No acquisition/attribution is synthesized.

## Exact monetary contract

All calculation inputs/outputs are decimal **strings**. Costs and gross values are selected using PostgREST text casts; integer quantities are validated exactly, including NUMERIC trailing-zero scale. Decimal arithmetic uses BigInt scaling, not Number coercion, exponent strings, rounding or guessed FX. Input decimals support up to 24 integer and 18 fractional digits; unsupported representation/range fails unavailable. Empty or incomplete line sets cannot establish zero.

A unique active organization-owned cost rule matches the exact platform and every supplied SKU/name identifier of one scoped observed product. No global legacy rules, fuzzy/base-name matching, foreign-product fallback or arbitrary first match. Ambiguous matches remain unavailable. Provider product IDs and canonical Order IDs are preserved. Product-name/SKU duplication in another provider account of the same organization prevents ambiguous rule adoption.

Purchased line quantity counts purchased items/packages. A unique owner rule explicitly declares the cost package for that exact product: package cost is applied once for each purchased item, **not multiplied again by package_quantity**. An independently retained explicit provider package quantity, when present in normalized product metadata, must agree. If a rule is explicitly per unit (`package_quantity=1`) and `allow_unit_fallback=true`, verified provider package units may scale the unit cost. Package size is never extracted from display names or inferred from prices; invalid explicit package evidence blocks projection. An owner-declared package is configured costing evidence, not a certification of physical packing or historical fulfillment cost.

Missing/invalid cost is null/unavailable. A valid owner-entered numeric zero remains zero. Different currencies are never summed. Supported initial rule currencies are USD, GBP, EUR; no FX lookup. Current rules lack effective-date history, so outputs are explicitly **current configured cost applied to retained purchases**, not certified historic ledger costs.

Shipping is an outbound expense, never the customer shipping charge. Zero configured shipping is usable regardless of allocation. The existing storage contract has no per-order/per-package basis for nonzero shipping. The shared calculation supports explicitly qualified per-package shipping, but the installed-rule adapter does **not invent this qualification**: nonzero shipping and contribution remain unavailable until a reviewed allocation binding exists. It never adds both configured shipping and a ledger/order shipping field. Per-order allocation and hybrid/freight bundles are not silently guessed.

`grossContribution = gross_order_value - configured_COGS - qualified_outbound_shipping`. It is shown only for complete eligible source lines and known operands. It is explicitly **before tax, refunds, chargebacks, fees, affiliate payouts and advertising**, not certified net profit. Net profit remains null until an existing authoritative financial coverage contract can establish all required inputs. Do not label contribution as reconciled net profit, margin, ROAS or certified gross profit. COGS remains usable independently of unknown shipping/fees/refunds.

## Read and permission contract

`GET /api/orders/{canonical-uuid}/profitability?from={ISO-instant}&to={ISO-instant}` returns `{ok:true, scope, order, coverage:"observed_records_only"}`. It accepts no tenant, connector or provider-account claims. Bare provider order numbers are rejected. Time interval is `[from,to)`; canonical Order must be in the authenticated selected scope. Unknown/foreign/denied requests return a generic noncacheable 404, with no cost body. GET is the only exported method. The existing authentication middleware remains active; only this exact canonical route is exempted from the generic legacy-proxy block.

Required existing permissions: `organizations.view`, `orders.view`, `orders.view_financials`, `financials.view`, `product_costs.view`. Effective persistent membership, active account and organization must agree. This intentionally does not expand the client-read-only role, which lacks `orders.view_financials` in this baseline. No extra grants are made. Existing guarded SQL catalog-read RPC independently revalidates actor, WorkOS identity, membership, owning account and Product Costs view permission. Direct exact-text reads follow that authorization and use explicit organization filters.

Business Context is the existing authorized selection and authoritative `platform_orders.business_context_id` column. SQL NULL is excluded; it is never filled from metadata, customer identity, provider account or session. This feature does not implement BC-ORD-01 or assign historical Orders to a context. Missing authoritative allocation may therefore yield no eligible Orders until separately resolved.

Nested line validation checks organization, canonical Order, connection, provider account, currency and evidence ID. Completeness additionally checks the current retained Order raw source order ID and the complete source-line key/quantity set against persisted lines sharing that evidence. The historically inflated `commerce_order_lines.gross_amount` is not used as price or cost. It is not repaired. Original source payloads remain server-side and are never returned in this DTO.

Each source read is bounded to 500 rows with an exact-count acknowledgment; truncation, ambiguous canonical rows and foreign envelopes fail closed. This is an observed read-time projection, not a repeatable-read transaction or period-completeness certification. Separate statements can observe concurrent changes; no claim of atomic authorization/revision certification is made. Authenticated hosted/native review must address the intended read-isolation guarantee before stronger financial certification. Existing RPC ID set is compared with the exact-text rule read; this detects ID-set changes, not a universal revision lock.

## WS-021 integration

`ProfitabilityRead` contains `status`, optional sanitized `reason`, exact `scope`, per-Order `orders`, per-currency `currencies`, and `coverage`. `Money` contains `amount:string|null`, `state:available|unavailable`, `reasons:string[]`. Each Order returns canonical `orderId`, currency, COGS, shipping, gross contribution, net profit (unavailable), used rule IDs, configured-at-read basis and qualification text. No aggregate across currencies exists. Null and `"0"` are different.

The actual Mission Control section renders exact strings and currency labels without binary money conversion. Existing unrelated metrics are independent. Order Detail may consume the canonical endpoint after WS-021 integration review; a drawer implementation is not part of this patch. Scope change must discard cached responses; no automatic financial mutation/retry is introduced.

## Reproduction and initial acceptance

Use the existing locked UI dependency set. No source or dependency versions changed. In `ui/`:

```
node --import tsx --test tests/ws001-product-cost-profitability.test.ts tests/ws001-profitability-mission-control.test.ts tests/ws021-mission-control-financial-qualification.test.ts tests/mission-control-portfolio.test.ts tests/ws021-product-costs.test.ts
node --import tsx --test tests/ws021-simple-currency-route.test.cjs tests/ws021-product-costs.test.ts tests/ws021-product-costs-mounted.test.cjs tests/ws021-product-costs-admin.test.cjs
node node_modules/typescript/lib/tsc.js --noEmit --incremental false -p tsconfig.application.json
node node_modules/typescript/lib/tsc.js --noEmit --incremental false -p tsconfig.production.json
node --conditions=react-server --import tsx --test tests/ws001-profitability-transport.test.ts
node scripts/next-lifecycle.mjs build
```

Run existing `api/src/profit.test.ts` using the same tsx loader from repository root. Raw outputs are supplied separately. Existing installed dependencies were reused; the source and supplying UI package-lock hashes match. A fresh npm install was not performed. Synthetic observations are not production customer evidence or native PostgREST proof.

## Exact remaining release prerequisites / WS-022 request

1. Independently review shared arithmetic, package interpretation, ambiguity, scope and zero/unavailable behavior; reexecute fixtures from the self-contained bundle.
2. Execute actual GET text casts, scoped counts and existing catalog-read RPC on a disposable schema corresponding to the installed foundation; confirm returned DTOs and physical privileges. No new SQL is required by this source change, but no native target parity is claimed from mocks.
3. Verify target read contracts, exact installed RPC body, canonical/context scope, source-line/evidence completeness and applicable organization-owned rules using separately controlled read-only runtime acceptance. No real Stem/NH financial result was read or asserted here.
4. Establish an accepted nonzero shipping allocation basis before exposing affected contribution totals. Do not guess it or bypass unavailable.
5. WS-021 must compose the reviewed changes into the authoritative production UI while preserving later accepted work, then perform hosted authenticated permission/tenant/customer acceptance. Do not promote the baseline Preview tree wholesale.
6. Any separately deployed Core must continue to exclude/fence unsafe legacy cost writers; this UI read feature requires neither legacy cost apply nor the deferred automatic metadata installer. No Core deployment or broad historical source recovery is included.
7. Profit net of unknown financial inputs remains unavailable; qualified financial reporting requires its existing independent completeness gate. Do not create financial zeros from absence.

Release/rollback: separate authorization only. Stage the reviewed UI composition unaliased; verify scoped Order API and Mission Control with approved identities, wrong tenant/canonical IDs, currencies, zero and unavailable states. Promote only after acceptance. Roll back UI to its actual pre-release deployment if needed; no data rollback, migration, replay or cost repair exists because this feature performs read operations only. Deployment IDs must be freshly verified at release time, not copied from historical conversation.

## Existing Mission Control assertion exception

The existing `mission-control-repository.test.ts` third test fails identically on the pinned parent and the candidate before its test-only correction: it asserts an older portfolio-reader invocation and direct permission check in `AuthenticatedMissionControl`, which were already replaced by the accepted persistent path. Raw baseline and pre-correction candidate outputs are preserved. The assertion now verifies the actual persistent organization/context composition plus independently loaded profitability section. No production authorization was weakened to satisfy the stale assertion. Remaining baseline behavior is not relabeled as newly passing; this one observed exception is explicitly corrected.
