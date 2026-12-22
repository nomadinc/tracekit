# Executable closure — NMI-Q01, P-A01, NMI-K01; independent PayPal/Stripe

Predecessor: **`1b258df1f3eafbd2d8cde7ddb2448098a90cd8b6`**. Combined implementation: **`acc104004`**, `feature/shared-payment-providers`. This is focused offline source/native acceptance, not production or live customer acceptance. [Hash-pinned receipts](evidence/finding-closure/manifest.json).

## Finding dispositions

| Finding | Executable correction and evidence | Disposition |
| --- | --- | --- |
| NMI-Q01 | Reused existing `saxes` 5.0.1 strict document parser; promoted its already-installed version to direct Core/UI dependency. Validate a complete non-fragment document with exactly one `nm_response` root before the unchanged Classic transaction parser. Reject parser errors, invalid/mismatched closing tags, undefined entities, multiple roots, DTDs and truncation. Valid empty/self-closing reports, declarations and predefined entities pass. | PASS offline |
| P-A01 | One existing `payment-connection-scope.ts` helper shared by payment GET and overview/connection-detail/summary/sync-run loaders, before credential/run/evidence hydration. Require the exact account, organization and single authorized Business Context; exclude missing/ambiguous bindings and revoked context access. Numeric/string version markers cannot become a legacy escape. | PASS offline |
| NMI-K01 | Existing protected keyed fingerprint now covers **all new NMI assurance modes**, including merchant-verified setup. Same transaction locks and unique index prevent sequential and concurrent cross-assurance adoption. Binding assurance, context, merchant ID and same authorized replay are checked. New verified fingerprints/credentials receive the same immutability/rotation safeguards; existing verified and legacy accounts without fingerprints are not backfilled or reassigned. | PASS native PostgreSQL |
| PayPal P-P01 | Reused exact completed `a8fef1710` provider correction: reporting envelope/balance identity establishes ownership; payer/counterparty IDs do not. Empty-account connectivity and immutable identity mismatch guards preserved. | PASS independently |
| Stripe P-S01 | Reused exact completed `a8fef1710` provider correction: stable immutable balance source reference survives denied/restored source-resource permissions. Actual adapter + encrypted host + native page transaction upgrades the same observation rows, then replays without new monetary effects. | PASS independently |

The intermediate authorization helper introduced in `b5be99b8b` was removed in `45b1a7abe`. Final source converges on the helper already present in release preparation; there is no second authorization implementation. Existing legacy connector behavior remains unchanged. The independently releasable PayPal/Stripe source and combined NMI source contain byte-identical shared helpers, with their hash recorded in the manifest.

## Reproduced predecessor behavior

These are executed counterexamples, not hypothetical review notes:

- NMI documents containing two roots, illegal closing-tag attributes and undefined entities were accepted as credential-access evidence. The previously corrected truncated-document case stayed rejected; that accepted correction was preserved. [Predecessor XML](evidence/finding-closure/predecessor-xml.tap).
- Actual payment GET and actual summary/detail modules returned hidden-context metadata in the same organization. The test injects only session/persistence dependencies; provider/summary authorization source executes unchanged. [Predecessor context exposure](evidence/finding-closure/predecessor-context.tap).
- Native PostgreSQL allowed both sequential directions and a concurrent credential-scoped/merchant-verified race to create multiple bindings for the same keyed credential. [Predecessor cross-assurance](evidence/finding-closure/predecessor-cross-assurance.tap).
- Correct-behavior PayPal tests failed 4/5 on an isolated source archive of exact `1b258df1f`. Stripe permission recovery failed through that predecessor's actual encrypted host/native persistence. These failures reproduce P-P01/P-S01 rather than represent failures in the corrected candidate. [PayPal before](evidence/finding-closure/predecessor-paypal.tap), [Stripe before](evidence/finding-closure/predecessor-stripe-native.tap).

For reproduction, use an isolated archive/worktree of the predecessor and apply only the focused test files. `PAYMENT_PREDECESSOR=1` selects the expected vulnerable outcomes in Q01/A01/K01 fixtures and skips the successor migration. No live keys/provider requests are used. The tests deliberately assert the observed predecessor defect; their passing TAP is **not** a security acceptance of that predecessor.

## Corrected results

- **51/51 API regressions**: strict XML negatives and valid empty reports, unchanged Classic refund semantics, P-P01 ownership, Stripe adapter/runtime and legacy fences. [API receipt](evidence/finding-closure/corrected-api.tap).
- **19/19 acceptance/context/health cases**, including **10 native PostgreSQL database groups**. Persisted same-tenant two-context negatives cover **PayPal, Stripe and NMI**, plus no-access/revocation, cross-assurance races in both directions, same-tenant conflicts, protected credential/assurance mutation, page replay and existing financial holds. [Native receipt](evidence/finding-closure/corrected-native.tap).
- **234-file full application-schema rehearsal PASS**, with 189 application tables, one rehearsal ledger table and 207 functions. Only the additive cross-assurance SQL required renewed migration evidence; prior accepted migration files are unchanged. UTF-8 disposable database and isolated Unix socket; Storage/cron catalogs and API-role host contracts are explicit inert fixtures. [Replay](evidence/finding-closure/full-schema-replay.json).
- Full-schema proofs retain four held NMI access accounts, canonical-link denial and atomic real rotation-RPC rejection, plus the inherited eight-account PayPal/Stripe corroboration/publication-fence matrix and twelve unchanged legacy preimages. Zero monetary events originated. [NMI proof](evidence/finding-closure/nmi-full-schema-proof.json), [PayPal/Stripe proof](evidence/finding-closure/paypal-stripe-full-schema-proof.json).
- Combined application typecheck, ES5 adapter typecheck, focused lint, offline Node 24 production build and Worker `--dry-run` PASS. No Worker upload or deployment occurred.

The new SQL file is **`20261222170849_nmi_cross_assurance_key_guard.sql`**. It replaces the setup/guard functions while retaining existing grants/indexes and accepted financial enforcement. There is no new product table, importer, credential store or reporting engine. Existing NH credentials are never read to compute fingerprints; no fingerprint migration is required for their continued operation. New setup cannot silently adopt or alter their verified/legacy bindings.

## Independent release handoff and coordination

Independent PayPal/Stripe branch: **`assess/payment-context-release-20261222`**, product source **`62204bbe7`**, based on the already completed release candidate `9a6a3f02a` / provider corrections `a8fef17102050080c58ed7236b31222e04ec4bca`. It contains the same shared helper and stronger actual-loader/native tests, **without NMI-Q01/K01, the strict-parser dependency promotion or new NMI SQL**.

Its independently executed receipts: **22/22 API**, **8/8 native database groups**, **5/5 actual-loader/context cases**. The native persisted two-context case covers all three providers. Typecheck passes with explicit `--target es2017`; the default ES5 configuration reports inherited `financial-series`/`retained-financial-reconciliation` diagnostics. These are recorded, not silently described as a green default-config build or fixed through unrelated financial changes. [Independent receipts](evidence/finding-closure/manifest.json).

Coordination confirmed: preserve **Customers/Orders `7d8b1391bf928df07b802e547632343f9f1ab906`** and its immutable UI/Core/schema and account/context pre/post gates. Original release-preparation worktree/commits were preserved; only this session's conflicting cherry-pick was aborted. No Stripe-session worktree was edited. Final application integration and protected Core transport checks remain in that release workstream. Core-first/UI-second sequencing and separately authorized exact callback configuration remain unchanged. Do not deploy an older whole application tree.

NMI amendments do not gate otherwise accepted PayPal/Stripe connectivity. Shared code acceptance, WS-022 implementation review, authorized staging/deployment, live credential activation/import and actual client acceptance remain separate gates. No merge/integration into production-connected branches was performed.

## UAAS and preserved acceptance

[UAAS v1.0](../../workstreams/UNIVERSAL_ACCOUNT_ACCEPTANCE.md) at `dd6c3c420` and the [Five-Day Standard](../FIVE_DAY_CONNECTOR_STANDARD.md) continue from original intake **2026-12-22 12:13:47.936 UTC**; elapsed wall seconds are in the manifest. The clock was not restarted.

| UAC | Focused disposition |
| --- | --- |
| 01 | PASS: existing strict parser and shared account/configuration paths; no tenant-specific patch |
| 02 | PASS offline supported onboarding/import lifecycle and atomic setup; merchant identity remains UNVERIFIED in access mode, Dashboard claim unavailable |
| 03 | PASS eleven NMI + one PayPal synthetic preimages, legacy/no-fingerprint and already-correct/paused controls; production post-release preservation NOT VERIFIED |
| 04 | PASS exact tenant/account/context checks, all-provider persisted two-context denial, native cross-assurance races and RPC negatives |
| 05 | PASS retained signed observations, canonical holds/no duplicate monetary effects; unsupported financial publication remains unavailable |
| 06 | PASS synthetic history/fresh/replay/recovery including stable Stripe permission recovery; live automatic ingestion NOT VERIFIED |
| 07 | PASS bounded existing readers/leases/retries and truthful statuses; hosted scheduling/provider quotas and production SLOs NOT VERIFIED |
| 08 | PASS exact source/native/schema/build handoff; full Customers/Orders integration, independently authorized staging/live/customer gates NOT VERIFIED |

Previously accepted keyed fingerprint construction, original truncation correction, normal onboarding permissions and financial holds are preserved. Earlier broad reporting assertions/diagnostics remain documented in their original receipts; no broad review was reopened or unrelated waiver introduced.

No production changes, live imports, credential activation, deployments, merges, WorkOS mutation or STOP modifications were made. Test clusters and dependency symlinks are task-local; only the findings-owned cluster is stopped after collection. The earlier cluster's stale lock was left untouched.
