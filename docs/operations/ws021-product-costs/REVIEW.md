# WS021 — Product Costs correction candidate

Status: **HOLD — source prepared; database and hosted acceptance not complete.**

Base: accepted R1 `872d51f50b1eecdd9831c522bda903b5e594009e`. This is a bounded patch for integration onto the current accepted release, not an attestation that R1 is today's serving deployment. Do not deploy the older parent wholesale.

## Reproduced and verified

- Actual production browser: `/settings/product-costs`, Stem Labs selected; account menu `spongant@mac.com`, `client-read-only`. Missing-permission denial and no Product Costs navigation reproduced. Anthony was not signed into that inspected tab.
- Source cause: parent Settings layout requires `organizations.manage`; actual client navigation uses `identity/navigation-policy.ts`, not the legacy `app-navigation.ts` list (which already includes Product Costs).
- Page uses direct browser Core reads and a mutation helper with a hard-coded production Worker fallback. Inspected legacy Core queries do not restrict product catalog/rules by organization.
- Read-only production inspection of `uoeosoiegatlqtzemsfv`: 63 legacy catalog rows, 4 legacy rules; neither table has organization ownership. RLS enabled, no policies. Four rules are CheckoutChamp rules (IDs 2–5); none is verified as a Stem Labs rule. No ownership inferred or changed.
- Actual organization-scoped `commerce_provider_products`: 13 Stem Labs rows (10 Next29, 3 Shopify). Next29 product 8 is observed UUID `498c8cb0-56d1-42fe-80bb-cddfb4abcea0`, title `20 Treatments (5)`. No product mapping or Offer changes.
- `anthony@nomadinc.net`: active user `763b414f-b890-46e3-b871-8c6c73adadf6`; active Stem membership `a8a1a824-7c5e-42d8-a4ce-d8f3aa77214e`, client-read-only; owning account `4dcad1a0-48af-4c5c-8b32-15c1c89ccd1d`. Owner designated this identity as cost manager in this conversation. No grant executed.

## Correction

- Explicit `product_costs.view` and `product_costs.manage`; client-read-only gets viewing, never automatic management, organization/financial administration or order financials.
- Only exact Product Costs path uses the cost-view gate in place of the broader Settings-management gate. Other Settings routes retain their existing permission.
- Actual client navigation exposes Product Costs based on the view capability.
- Same-origin API resolves persistent identity and active organization, verifies capability and exact membership, rejects conflicting scope and caller actor hints, and dispatches one server-only RPC. Query organization is an expected-scope precondition, never authority. No automatic retries. The real-data middleware exemption is limited to the six exact authenticated cost handlers; unknown and legacy routes stay blocked.
- Scope-keyed mounted page clears previous tenant state. API failures display unavailable, not empty/zero. Blank COGS cannot become zero; explicit zero is supported. Product expense inputs are shown without unsupported revenue/profit totals. Existing package/SKU/name matching and shipping/CSV form retained.
- Proposed SECURITY INVOKER RPC validates active WorkOS-mapped identity, exact active organization membership, overrides/denials and product evidence inside the database. Import and audit are transactional. New org-owned `tracekit_product_cost_rules` storage avoids changing or guessing ownership of the four global legacy records.
- Existing Core/global cost calculations are untouched. New inputs are **not** asserted to feed the legacy financial engine. Financial integration remains a separate explicit dependency; no profit certification is introduced.
- Extends existing guarded `/api/platform/admin` workflow with only `product-cost-manager`; platform authority + `users.manage_permissions` required, exact org/account/customer-membership validated again in SQL. No role change, financial grant, or impersonation. Existing denials are preserved.

## Verification and limits

Focused tests execute actual mounted page handlers with a synthetic persistence adapter; actual API and admin handlers with synthetic identities. They cover create/edit, blank/zero costs, readonly denial, cross-scope rejection, CSV dispatch, no retry and safe errors. These are not native database or production-save evidence.

`install-review.sql` is a proposed installation artifact, **not installed or independently accepted**. Native PostgreSQL is unavailable locally. `native-acceptance.sql` contains a partial runnable reserved-database suite plus explicit remaining cases; it is not a completed native acceptance package. Database schema/security acceptance remains HOLD.

Production browser still shows the original denied page because no release was deployed. No production API write, SQL installation, permission change, provider operation or deployment occurred.

## Separately authorized release sequence

1. WS-022 independently review all runtime changes and SQL; complete native database isolation/privilege/atomicity tests on an authorized disposable backend. Do not authorize production from these mocked tests.
2. WS-024 integrate this bounded diff onto the current accepted source, preserving later corrections; rerun focused tests/TypeScript/build.
3. After approval, install the exact reviewed SQL transaction in the intended backend. Creates table and two RPCs only, no customer grants or legacy ownership changes. Dependencies: canonical identity/tenancy/audit tables, commerce provider products/connections and existing `ws021_assert_admin` function. Stop on any mismatch; no automatic retry.
4. Separately authorize protected candidate deployment and authenticated acceptance. Use existing sessions, not platform impersonation.
5. Separately authorize one supported admin request:

```http
POST /api/platform/admin
Content-Type: application/json

{"action":"product-cost-manager","accountId":"4dcad1a0-48af-4c5c-8b32-15c1c89ccd1d","organizationId":"8f6bb14b-2126-49b8-bfdb-c60edbc3549b","membershipId":"a8a1a824-7c5e-42d8-a4ce-d8f3aa77214e","enabled":true}
```

Refresh identity/session through the supported flow, verify exact effective permission and unchanged role/financial denials. No manual live override edit.

6. Verify Anthony's actual page, all scoped catalog products, existing **organization-owned** rules, one authorized create/edit/import in an approved test environment, foreign organization/foreign rule rejection, and no unsupported financial totals. Four legacy unowned rules require separate evidence-backed attribution before any migration; never label them Stem Labs costs.
7. Mission Control is still an open customer acceptance requirement. This patch adds no cost prerequisite to it and does not change its calculations, permissions or metrics. Missing COGS must remain unavailable while independently sourced metrics continue; actual runtime verification is pending.

## Rollback

Application rollback uses the verified pre-release deployment once identified at release time; preserve new scoped cost records and all audit evidence. Do not delete the new table or legacy data after writes. Disable management using the guarded operation with `enabled:false` if separately authorized; it preserves override/audit records. Do not automatically re-enable over an existing denial. For an uncommitted installation, transaction failure rolls back all objects. Do not roll back roles, WorkOS credentials or unrelated grants.

## Executed verification

- 45 passing tests: 22 cost API/permission/middleware cases, 4 actual guarded admin-handler cases, 8 existing identity authorization cases, 11 mounted page/Settings-layout cases. Zero failures.
- Application TypeScript: `./node_modules/.bin/tsc --noEmit -p tsconfig.application.json` — PASS.
- Production build: `npm run build` — PASS. Existing WorkOS Edge-runtime, browser-data, unrelated hook and chart-size warnings remain in the captured build log.
- `git diff --check` — PASS.
- No native SQL installation/execution or database-write tests were performed. No authenticated corrected hosted page/save acceptance is claimed. SQL review and native isolation/atomicity acceptance remain HOLD.

Evidence: `evidence/tests.log`, `evidence/build.log`, `evidence/typescript.json`, `manifest.json`. The manifest excludes its own digest to avoid a circular checksum.
