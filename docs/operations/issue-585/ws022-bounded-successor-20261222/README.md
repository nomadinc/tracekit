# F-P01 / F-P02 / R-P01 successor — offline only

Controlling WS-022 AMEND: https://github.com/nomadinc/tracekit/issues/585#issuecomment-7950748122.
Predecessor implementation a6256977f; pause-aware preparation predecessor 577877a1c. Only the three findings are addressed. No production database/provider/permission/STOP operation occurred. Historical publication, controller, Core, onboarding design and previously accepted financial paths remain closed.

## F-P01 — transaction and concurrent ownership

The predecessor is reproduced under disposable native PostgreSQL17: two conflicting same-account pairs synchronize their pre-reads; both calls reject but two distinct debit rows remain and no refund does. Original test output is retained under before-fp01-native.log.

The successor reuses the existing PostgREST array INSERT and both existing unique indexes, rather than introducing a new schema/helper/role or process-only lock. One member of every pair holds the ORIGINAL external reference, which is protected by existing `(platform,account_id,external_record_id)` uniqueness. A fresh pair uses its debit as anchor; an existing qualified legacy refund/debit anchor remains unchanged. Only the other new member uses the scoped event reference. Original reference provenance is retained for new rows.

All retained group and existing peer/event-key ownership checks run before this exception writes. Every missing member is sent in ONE atomic INSERT request, with uniform keys. No merge/upsert, PATCH, new ownership relation or rekeying of existing rows occurs. Concurrent foreign orders must compete for the same original-reference unique key; losing INSERT leaves zero rows. A same-pair unique violation is reconciled by exact read of the complete two-member group; no second INSERT or partial completion is attempted. Other constraint errors propagate, and unknown/lost acknowledgment is never retried inside this operation. Read reconciliation preserves the original underlying transport error rather than claiming an unobserved result.

Already complete qualified pairs are read-only replays. A derived-only partial group cannot manufacture reference authority. Existing legacy row ID, external reference, amounts, fee/net and enriched raw JSON remain byte-for-byte intact in native tests. Unrelated accepted nonshared payment/refund persistence remains on its existing path.

Documented transport contract: https://docs.postgrest.org/en/stable/references/api/tables_views.html#bulk-insert — a uniform JSON array uses a single backend INSERT. The existing commercePersistenceRequest already supports an array body and `return=representation`; no API transport change is necessary. Native tests exercise the actual production payment function through a synthetic SQL-backed transport, not a live production PostgREST instance. Protected candidate compatibility remains a separate release gate.

## F-P02 — retained completeness and exact raw monetary validation

The exception checks BOTH the complete normalized retained reference group and the raw retained group contain exactly two unique matching debit/refund events. Caller-selected subsets, retained extra/duplicate members and forged parentage are denied before financial DML. Every selected normalized tuple must exactly match retained normalization.

Raw monetary values must be decimal strings whose exact decimal representation equals the normalized amount. The new exception rejects unsafe integer strings, excess decimal precision and numeric JSON tokens that cannot certify their original lexical precision after JSON.parse. It does not change the accepted normalizer or silently round amounts. Existing accepted refund/legacy monetary contracts are unchanged. Unsupported precision is a conflict, not an invented correction.

## R-P01 — diagnostic scope

Binding and financial-source diagnostics validate account/organization/connection/provider-account ownership, an active owned Business Context, and matching route account/context. Schedules validate account/organization/provider-account scope before being classified as active or held. Fulfillment origin matching also requires matching owned account/context. Findings remain pseudonymous and metadata-only; no automatic repair or write is added.

The 577877a1c connection-pause predicate and all original 13 health cases are preserved. The diagnostic fixture now supplies the actual account/context/provider-account fields that production snapshots already contain; eight new foreign/inactive/mismatched-context negatives fail against 577877a1c and pass against the successor.

## Executed evidence

- Baseline F-P01 native counterexample: reproduced two partial debits in different orders, both calls rejected.
- Baseline F-P02: retained-extra-member and raw precision negative tests fail against a6256977f; existing retained-duplicate rejection is preserved.
- Baseline R-P01: all eight scope negatives fail against 577877a1c.
- Successor focused six suites: **156/156 PASS** (financial persistence, readiness, shared onboarding, ownership verifier, WS021 permissions, Shopify lifecycle).
- Native PostgreSQL17: **7/7 PASS** including parent test and six subcases: synchronized conflicting-pair race, same-pair concurrent replay, independent accounts sharing original reference AND provider event IDs, later-member constraint rollback, legacy anchor/enrichment preservation, lost acknowledgment/no retry with exact complete poststate.
- Native disposable actor has SELECT and payment INSERT, no UPDATE; private Unix socket only, listen_addresses empty. This is synthetic local isolation, not proof of production-host confinement or a newly installed production permission.
- UI production build: PASS. No Core rebuild/deployment, historical evidence rerun or production test order.

See committed TAP/build logs and source/evidence sha256.json. Failed baseline evidence is intentionally preserved and is not a failed successor run. No new global timeout or planning setting was introduced.

## Release impact

No schema change is necessary: existing original-reference uniqueness provides concurrent ownership, and existing atomic PostgREST bulk INSERT provides all-or-nothing missing-pair writes. No extra grants, new locks or writer hold is required. Existing lease/idempotency controls remain compatible with the no-hold staged-then-promote strategy. Old in-flight writers may still encounter their known conflict; corrected natural replay can complete a qualified original anchor without rewriting it. Do not manually retry or clear a lease.

Request one focused WS-022 successor review of F-P01/F-P02/R-P01 only. Source acceptance, protected staging, production promotion and actual client acceptance remain distinct. The superseded a625 UI release request must not be executed. Fresh exact-source release request is prepared separately after this implementation commit is identified.
