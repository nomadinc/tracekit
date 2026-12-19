# WS-021 — Product Costs PC-01 / PC-02 corrective handoff

Disposition: **Native correction PASS — WS-022 independent re-review pending.**
Parent: `56a289a468bcb1623012a577fbe743ce6789de5c`.

## Bounded correction

Only the installation SQL changes executable application/database behavior. All application runtime files, existing 45 application tests, function signatures, table definitions, authorization predicates, return contracts, legacy cost data and `native-acceptance.sql` remain unchanged.

- **PC-01:** Prefix all PL/pgSQL locals with `v_`; qualify all SQL source/predicate columns with relation aliases. Examples: `o.capability=v_capability`, `c.provider=v_provider`. No conflict-policy setting is changed. Tenant, active-identity, membership, permission-override and denial predicates are preserved.
- **PC-02:** A newly inserted management override now includes a nonempty `reason`. The guarded workflow constructs it with the permission reference `users.manage_permissions`, actor UUID, target membership UUID, organization UUID and the request's audit correlation. Actor/target/correlation audit fields remain intact. Existing allows retain their original reason on idempotent calls. Explicit denials and unrelated permissions remain untouched.

Corrected installer SHA-256: `1b7b8f9b1b034a12770389e78beade53aaa5f567f2d661df34fb4f9c6e652ad3`.
Unchanged supplied native SQL SHA-256: `072f114baaacb8793f1566c2043ea7e1b73ebf2b9ad9e2f7d61a0a147a93cbfd`.

## Before / after evidence

| Check | Original candidate | Corrected SQL |
|---|---|---|
| Independent native harness | 13 PASS / 7 FAIL reproduced unmodified | Extended runnable matrix: 42 PASS / 0 FAIL |
| Supplied native SQL | exit 3, ambiguous `capability` / 42702 | Same file, exit 0; test transaction rolled back |
| Normal scoped read | 42702 | Correct tenant products/rules |
| Intended identity/read/write denials | Some reached 42702 | SQLSTATE 42501 and unchanged state |
| Fresh manager grant | 23502, missing `reason` | One attributed allow and success audit |
| All application tests | 45 PASS in independent review | 45 PASS rerun here |

Native server: PostgreSQL **16.2**, actual PostgreSQL binaries from pinned `pgserver==0.1.4`; driver `psycopg==3.3.9`, `psycopg-binary==3.3.9`. Disposable database: `ws021_product_cost_acceptance`, loopback-only server, no external database connection or production credentials. Both test servers shut down after execution. Each runtime RPC uses a new connection with `current_user=service_role`. Stock `plpgsql.variable_conflict=error` was verified, never changed.

Fixtures use the exact R1 identity migration 038 (only optional pgcrypto extension creation omitted because native PG16 already provides `gen_random_uuid`) and the exact R1 platform-admin provisioning dependency. Their hashes match WS-022's supplied copies. Commerce fixtures are representative typed synthetic dependencies, as in the independent review, **not a full production migration-chain compatibility certification**.

The extended harness covers all required positive and negative operations, fresh/idempotent grants, revoke/denial refusal, attributed grant reasons, create/edit/delete, zero and missing/negative/NaN/Infinity costs, no-write CSV preview, valid/repeated imports, invalid-last-row rollback, grant/revoke/create/edit/delete/import audit-failure rollback, foreign organization IDs, identical SKU/title isolation, concurrent two-connection import uniqueness, preservation of roles/unrelated permissions, and four unchanged synthetic legacy rows. It exits nonzero if any case fails.

The original independent harness contains expectations tied to the broken candidate (e.g. fresh grant leaves zero overrides, zero scoped rules even after a nominal successful create). Its original 13/7 result is preserved rather than relabeled as corrected acceptance. The new harness asserts corrected committed state and failure rollback explicitly. The **supplied SQL acceptance file itself is unchanged and rerun**.

One initial extended-harness run had 41 PASS / 1 harness-only FAIL: a fresh connection queried the PL/pgSQL GUC before loading that language, returning 42704. Initialization now executes an empty PL/pgSQL block before SHOW; it does not set the GUC or change any business state. Both that result and the final 42/0 run are retained under clearly distinct evidence paths. No remaining test failures.

## Reproduction

Use an expressly authorized local disposable environment. These commands do not target a hosted backend:

```sh
python -m pip install --target /absolute/private/pc-python pgserver==0.1.4 psycopg==3.3.9 psycopg-binary==3.3.9
python docs/operations/ws021-product-costs/native-review.py \
  --run-root /absolute/private/fresh-pc-run \
  --python-root /absolute/private/pc-python
```

`--run-root` must not exist; the runner refuses reuse. Fixed targets are local port 55441, user postgres for fixture setup, service_role for application RPC execution, and the reserved disposable database. The runner creates only synthetic identities, accounts, permissions and products. Do not run against production. Native driver/server logs and JSON results are written inside that run directory. No automatic request retry is used in cost operations.

Rerun the same application commands as the original candidate from `ui`:

```sh
node --import tsx --test tests/ws021-product-costs-admin.test.cjs tests/ws021-product-costs.test.ts tests/identity-authorization.test.ts
node --test tests/ws021-product-costs-mounted.test.cjs
```

Application runtime source did not change; no rebuild or deployment was needed for this SQL-only correction. The original build/type evidence is retained as historical evidence, not presented as a new native result.

## Re-review scope and boundaries

WS-022 should independently verify the two SQL changes, artifact hashes, canonical NOT NULL reason contract, default conflict policy, unchanged predicates/signatures, and rerun the included harness plus unchanged SQL suite. No production installation, permission grants, database writes, real-customer access, credential provisioning, WorkOS operation or deployment occurred. All writes were confined to the authorized disposable native fixtures. No legacy unowned cost rules were modified.

Customer-browser acceptance, production compatibility/preflight and release/install authorization remain separate gates. Native/synthetic PASS is not customer-browser acceptance. The original REVIEW.md is preserved as the historical candidate handoff; this correction report supersedes its statement that native PostgreSQL was unavailable.
