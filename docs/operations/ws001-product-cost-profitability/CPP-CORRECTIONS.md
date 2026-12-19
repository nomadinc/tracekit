# CPP-01 / CPP-02 — bounded corrected composition

Source correction and isolated acceptance only. Hosted acceptance and production authorization remain separate. No production access, SQL installation, provider request, customer-cost write or deployment was performed.

## Inputs and preserved scope

Reviewed COGS parent: `7418590017c7016828232149f3781f14e9052ac7`, tree `e6a935b988016446ca82713a82d4ae918be61b63`.

Staged production composition parent: `84b643a49ce2926b380566165e74e3dc39740cd7`, tree `178f02d8e0b68cb36537d99ed5f28190419fa05d`. The supplied deployment reference is `dpl_6Tgy3C6Qdsv7NZka63Qko2LmgrXW`; it was not modified or inspected as part of this source correction.

The composition preserves the production parent's release document and two operational mounted tests byte-for-byte. The sole merge conflict, `ui/tests/mission-control-repository.test.ts`, retains both parents' meaningful assertions: authenticated scope selection, persistent operational assembly, owned operational read state, financial redaction, unavailable refunds/chargebacks, and the profitability section's assembly. No runtime production-parent file conflict occurred. Unknown changes beyond the exact supplied parent are not asserted preserved.

The accepted shared calculator, Core profit module, canonical Order GET, Supabase transport, existing Product Costs SQL installer, and exact SQL read predicate block are unchanged. Native parity is carried forward from the original WS-022 archive with its stated representative-schema/emulated-key limits, then re-executed for the affected JSONB adapter boundary. No financial calculation or shipping allocation change is introduced.

## CPP-01 correction

The retained server-rendered financial snapshot is removed from `MissionControlProfitability`. This existing section is now a client-owned read; no initial RSC money is accepted. It uses the existing IdentityProvider and the same protected read repository via a narrowly scoped same-origin GET. No second session-selection writer, new SQL authority, signing system or permission grant is introduced.

- Owner binding covers authenticated actor, membership, account, organization, Business Context, admin-client mode, role and exposed grants/denials. It is nonsecret display-correlation metadata, **never authorization evidence**.
- A client generation changes during render on any owner-key, session-object or server-shell scope replacement. Old amounts are hidden in that render, before passive effects, refresh completion or a Suspense fallback.
- Display also requires that the retained server shell's organization/context match current client identity. A new tenant's financial response cannot appear under a retained old tenant header.
- Every read has a fresh request UUID, active-request reference, captured generation, cleanup flag and AbortController. Late responses, reused envelopes, aborted/unmounted requests and A -> B -> A cannot resurrect a previous generation. There is no automatic write retry.
- A completed response must bind the exact UUID, actual server-authorized owner, and result organization/context. Denied, unavailable, malformed or mismatched replacement results cannot restore prior amounts.
- Current-generation positive responses remain usable; tests prove real amounts render after accepted ownership checks. The operational section and independent connector status remain mounted.

`GET /api/product-costs/profitability?request_id={uuid}` accepts only this correlation parameter. Actor, tenant, context and permissions come from the existing persistent session resolver and unchanged `readOrderProfitability`. The handler rejects malformed, duplicate or scope-hint query parameters, uses the same last-30-days calculation window as the previous server section, and returns noncacheable `{ok,ownerKey,requestId,result}` only after the existing authorization. Missing authentication or permission returns generic noncacheable 404. GET is the only exported method. The exact route is added to the existing protected-read middleware allowlist; WorkOS authentication remains active. The UUID grants no authority and is not a financial replay/admission permit.

`ProfitabilityEvidence` remains a pure presenter, consumed in the live application only by the identity-aware client owner. It does not resolve authorization or reuse server snapshots. Its financial labels and qualification remain unchanged. No live revocation push channel is claimed: the boundary responds to the existing client's identity/session updates, while every new request independently reauthenticates on the server.

## CPP-02 correction

The real adapter now maps only absent/undefined/null package evidence to the accepted owner-configured fallback. Present malformed values remain invalid markers for the unchanged shared validator; they are never converted to absence by `|| null`.

Boolean false/true, fractional numbers, unsafe integers, empty strings, objects, arrays and invalid nonempty strings produce unavailable COGS and contribution. Valid integer numbers/strings retain their accepted behavior. Null remains unobserved evidence under the existing null-based fallback; it is not an inferred physical package size. Source records, raw evidence and financial values are not changed.

Both new actual-adapter tests and fresh PostgreSQL JSONB -> PostgREST -> adapter executions cover this distinction. No change to NUMERIC casts, quantity calculations, native query/role contract or database schema was required.

## Reproductions and verification

The exact original WS-022 probes were replayed against the unmodified reviewed parent. The old mounted RSC model exposes prior money after context/organization changes, and the old actual adapter accepts six malformed values. Outputs and original archive are preserved; probe location rebinding is recorded, not represented as unchanged script bytes.

Corrected mounted tests execute the actual persistent shell, operational data component, client owner, owner-key helper and presenter with synthetic identity/network. They cover immediate pre-effect hiding, retained RSC shell, organization/context/session/actor/membership/account/permission changes, A -> B -> A, unseen late responses, reused response IDs, denial/unavailability, mismatched owner/scope, and unmount/remount. These are mounted React/network models, not hosted authenticated browser acceptance.

The new GET is tested with the actual read repository and synthetic authenticated session/persistence. The original ten canonical Order GET probes are rerun without weakening assertions. Production operational mounted tests remain unchanged and pass.

Fresh native tests use PostgreSQL 17.6 and PostgREST 14.5 under OS uid 1000. They reuse the accepted identity/representative-commerce fixture and unchanged existing installer, and retain exact NUMERIC strings, counts, foreign denial, application permission denial, modern-key header emulation, legacy JWT, and unchanged rule/audit read counts. Nine invalid JSONB cases and four absent/null/valid controls are added. Synthetic product metadata is changed only in the fresh disposable fixture and restored; no existing retained fixture or production database is touched. A synthetic API-key gateway still emulates Supabase key routing; this does not certify real hosted Secret Key acceptance or the full production migration chain.

## Reacceptance commands

From `ui/`, with the unchanged locked dependencies:

```
node --import tsx --test tests/ws001-cogs-ownership-mounted.test.cjs tests/ws001-cogs-read-route.test.cjs
node scripts/run-tests.mjs ws001-product-cost-profitability.test.ts ws001-profitability-mission-control.test.ts ws001-profitability-transport.test.ts ws021-mission-control-financial-qualification.test.ts mission-control-portfolio.test.ts mission-control-repository.test.ts ws021-product-costs.test.ts
node --import tsx --test tests/ws021-simple-currency-route.test.cjs tests/ws021-product-costs.test.ts tests/ws021-product-costs-mounted.test.cjs tests/ws021-product-costs-admin.test.cjs tests/ws021-mission-control-production.test.cjs
node node_modules/typescript/lib/tsc.js --noEmit --incremental false -p tsconfig.application.json
node node_modules/typescript/lib/tsc.js --noEmit --incremental false -p tsconfig.production.json
node scripts/next-lifecycle.mjs build
```

The source bundle's evidence package includes the separately executable native harness, actual version/identity/HTTP logs, raw before/after reproductions, source commitments and composition diffs. No native executable is silently substituted or bundled as a production binding.

## Disposition requested

GO for focused independent WS-022 reacceptance of CPP-01 and CPP-02 on this exact composed commit. Retain accepted arithmetic, tenant read authorization, native-parity qualifications and operational behavior. Hosted acceptance and production deployment authorization remain HOLD/separate. Nonzero shipping qualification, unavailable net profit and existing historical/context coverage limitations remain unchanged; no stronger certification is requested.
