# WS-021 — Simple manual Product Costs currency dropdown

Release-owner decision: manual USD/GBP/EUR dropdown replaces automated campaign currency discovery for this delivery.

Parent: `6f87a4f8dcd3719dfbc8a2a73fe754f31a32b2b1`, tree `c5b770ea7e9c0d380b90a2d1f2cdd153b8db2c80`. This candidate branches directly from the previously working application; none of the campaign metadata implementation is composed into it.

## Change

Three choices only: USD — US Dollar ($), GBP — British Pound (£), EUR — Euro (€). New rules always start at USD. Editing loads the exact saved currency; opening the form never updates a record. A legacy unsupported currency remains visible and unchanged; the user must explicitly select a supported currency to save an edit. There is no exchange-rate conversion or cross-currency aggregation.

A shared pure allowlist drives both the styled dropdown and server-side validation. Create/edit/CSV preview/import require an explicit supported currency; every CSV row is checked before the single existing RPC dispatch. Missing/invalid/unsupported currency returns 422 without dispatch. Duplicate CSV headers are rejected. The CSV template now includes currency. Read and authorized delete preserve existing behavior, including access to legacy currency records. Mutation validation errors render inside the modal.

No campaign selector, metadata capture/publication, provider call, credential requirement, operator enrollment, refresh scheduler, SQL installer, Core recovery or BC-ORD-01 change is introduced. Existing matching, quantity, COGS/shipping inputs and permissions remain intact. Blank shipping still saves as zero under the existing contract; this correction does not change it.

## Database compatibility — PASS, read-only live verification

Project `uoeosoiegatlqtzemsfv`, checked `2026-11-24T23:10:14.205727+00:00`.

- Existing signature: `tracekit_product_costs_v1(p_operation text,p_actor uuid,p_identity text,p_membership uuid,p_organization uuid,p_rows jsonb,p_correlation text)`.
- SECURITY INVOKER; service_role EXECUTE true; anon/authenticated EXECUTE false.
- Existing currency column is TEXT NOT NULL; its check permits three uppercase letters. USD, GBP and EUR require no schema change.
- No campaign-generation field or v2 campaign-validator dependency in the installed RPC.
- Installed RPC body MD5 `492c99bf17be8227e692ccbb9044ab8a` matches the exact body extracted from the accepted installer. Installer SHA-256 remains `be16b9bbd41101a323f2b5042f519c03d690b308abf56402b083af6f8383da36`.
- Only system-catalog metadata was read. No customer records/cost values were retrieved or modified, and no installed cost RPC was invoked.

The application server restricts the three choices before persistence; the database's existing broader uppercase-currency constraint is deliberately unchanged. No migration, grant or database installation is needed for this candidate.

## Tests and build

Focused command: `cd ui && node --import tsx --test tests/ws021-product-costs.test.ts tests/ws021-product-costs-admin.test.cjs tests/ws021-product-costs-mounted.test.cjs tests/ws021-simple-currency-route.test.cjs`.

74 PASS / 0 FAIL / 0 SKIP. Mounted create/edit/saved-currency persistence, unsupported legacy handling, all three labels/default, actual route exports, supported and invalid CSV batches, missing currency, read-only and foreign-organization denial, single dispatch/no retry and existing guarded admin behavior are covered with synthetic fixtures.

Production TypeScript: `cd ui && ./node_modules/.bin/tsc --noEmit -p tsconfig.production.json` — PASS.
Production build: `cd ui && npm run build` — PASS, exit 0; full log supplied in package.
Locked dependencies restored without changing package versions. Mission Control runtime code, financial calculations, navigation and installed SQL are byte-unchanged from the requested baseline. No new live customer-browser acceptance is claimed; this task does not repeat Product Costs viewing acceptance or unrelated Mission Control investigations.

## One protected Preview deployment approval request — not executed

Authorize exactly one non-production Preview deployment of the exact commit/tree in the companion identity manifest to existing project `tracekit-product-costs-preview`, ID `prj_K5w3e1z5NYstXSSKKo9flusb1K8Q`, team `team_QFcd7GbqA7MfBH9bPM0kAqG9`, root `ui`.

Use existing approved Preview bindings and Vercel Authentication. From the verified clean repository root and project link: `npx --yes vercel@63.0.0 deploy --target preview --scope tracekit`. Reconfirm protection and no existing production/staging/custom alias movement. No `--prod`, `--skip-domain`, automatic retry, domain/configuration changes, SQL or credential transfer. Record actual Preview target, immutable URL and source identity. If the generated host needs a new exact staging WorkOS callback, obtain separate authorization; preserve existing callbacks.

After protection/authentication gates pass, check the dropdown and default/preserved selections in the legitimate Stem/NH sessions. Customer COGS writes/CSV imports require direct customer entry or separate authorization. No grants, production promotion or campaign metadata prerequisites are part of this release.
