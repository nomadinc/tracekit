# Merchant Fees — isolated executive UI preparation

Extends the executive dashboard candidate ae84b201, not the hosted COGS candidate f7d710b1. No deployment, permission, SQL, provider, credential or customer-cost operations.

## Implemented presentation

Merchant Fees KPI and selectable chart category. Actual, Forecasted and Reconciled modes each disclose unavailability until qualified data is connected. Estimated and reconciled net profit are labeled separately and remain unavailable. No actual amount is inferred from configured rates.

`/settings/merchant-fees` presents merchant-account-specific percentage, fixed transaction, monthly and additional-category fields, account currencies and effective dates. A separate month-end tab presents statement month/fee total and forecast/actual/difference/reconciled slots. Reuses the existing dark shell, links and AccessBoundary. Existing financials.view plus orders.view_financials protect the page and permission-aware client/agency navigation. financials.reconcile only controls local draft input eligibility; it does not establish future fee-specific write authority. No permissions are added or granted.

This is an unconnected preparation interface, not a working persistence feature. No API adapter, fee RPC, account enumeration, persistence, arithmetic, localStorage or fee calculator exists. Accounts default to unavailable. Account selection permits only supplied same-organization accounts; account changes clear draft inputs. Currency is explicit and comes from the selected verified account; it never defaults missing currency. Owner-keyed page remounting clears draft state when scope/principal/permission ownership changes. Save/reconcile remain disabled even for otherwise authorized users.

## WS-001 Prompt 126 handoff

An accepted Merchant Fees contract was not supplied or recovered in the available artifact lookup. Before wiring, WS-001 must provide exact existing transport/contract and permission decisions for scoped verified merchant accounts, currency/effective-dated rate schedules, actual/forecasted/reconciled fee states, dated metric coverage/freshness, month-end statement identity and authoritative differences, revisions/idempotency and audit/rollback. Backend calculations remain exclusively WS-001's responsibility. Do not authorize writes from the UI model or reinterpret financials.reconcile as a new fee-management grant. No competing metadata or calculation system was implemented.

## Tests

Mounted settings tests cover scoped account filtering, no default currency, unavailable source, reconciliation denial, month-end labels, draft clearing and absence of transport/storage/calculations. Chart test covers selectable Merchant Fees modes and unavailable forecasts. Existing ownership/operational tests are retained. TypeScript and Next production build logs accompany the source package.

## Not authorized / not claimed

No hosted acceptance of this branch. No server/database enforcement is claimed for an unimplemented fee endpoint. No fee settings or statements were saved. No positive fee amounts or qualified net profit are fabricated. Executive and merchant UI deployment is not authorized by current COGS release work.
