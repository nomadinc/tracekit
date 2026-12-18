# Bounded independent re-review: A01 / A02 / A03

Predecessor `1fbd66cdcaa15cd7bac1be65d3d711f837c3d82f`; authority WS-022 comment7832818735 and Development Master7833119628. Independent correction disposition: PENDING. No production connection or operation.

A01: actual PostgreSQL17.11, private Unix socket, TCP disabled. A disposable LOGIN has NOSUPERUSER/NOBYPASSRLS/NOCREATEROLE/NOCREATEDB/NOREPLICATION, CONNECT/TEMP, schema USAGE, SELECT on13relations, exact10column UPDATE grants, existing route INSERT/UPDATE and approval/publication INSERT/DELETE, unchanged RPC EXECUTE. Table MAINTAIN is granted only on7source relations;3publication relations already qualify via UPDATE/DELETE. Full unchanged candidate-row lock_sources executes successfully against158synthetic orders/155people. Assertions confirm no table UPDATE on any of7sources. REVOKE MAINTAIN on people rejects table lock; REVOKE UPDATE(last_seen_at) rejects row lock; each SQLSTATE42501. No global fallback. Table MAINTAIN is a maintenance capability, not lock-only authority: owner must explicitly review its effects/lifetime. Native fixture policies do not certify future production RLS. Exact production role and policy DDL remain separately authorized prerequisites.

A02: real production entrypoint/main in five independent CLI subprocesses, real supervisor/child processes and accepted durable custody writes. Offline harness substitutes only install/authorization gates and the child command; it exposes no production CLI bypass. Success shell0; child exit7 shell1; deadline shell1; STOP shell1; unknown COMMIT shell1. JSON equals the sealed private supervisor outcome in all cases;0600 mode checked; unknown child marker retained. Nonzero child results conservatively classify WORKER_FAILED_COMMIT_UNKNOWN_NO_RETRY. Deadline/STOP keep explicit UNKNOWN, bounded cleanup and no-blind-retry semantics. Fixture directories are disposable; sanitized disposition/checksum evidence is in cli-subprocess.log. Accepted475-record/capture/CAS code is byte-identical, not replayed.

A03: each of pg_read_all_data, pg_write_all_data, pg_maintain granted to a disposable NOLOGIN group inherited by the disposable LOGIN. Actual catalog query detects the indirect membership; validator rejects it. Memberships are revoked between cases and disposable roles removed. All prior role/ownership/replication/RLS prohibitions remain.

Executed:12authorization tests PASS;4native tests PASS (including3inherited-role subcases);1CLI test PASS (5full subprocess cases). Logs are unedited tool stdout/stderr. Accepted migration, application, historical verification and OP01/OP02 suites were not replayed. Checksums and unchanged accepted pins are in source-manifest.json/SHA256SUMS.

Reproduce from repository root:

```sh
python3 scripts/issue585/production/test_adapter.py
python3 scripts/issue585/production/test_cli_subprocess.py
python3 scripts/issue585/production/test_findings.py
```

The last command requires the existing disposable local issue585_ops cluster on private socket /private/tmp/tracekit-585/op01-native/socket:55885. It rebuilds synthetic fixture schema only. Never point this fixture at production.

Owner sequence remains: nominate execution identity/approved transport, named Supabase/Cloudflare/Vercel operators and STOP custodian; obtain WS-022 correction disposition; separately authorize Grant1 exact policy/privilege installation; Grant2 unseeded schema and protected candidates; Grant3 exact revalidated cohort publication and host-first cutover. No credentials/permissions/deployments/publication/STOP changes are authorized here. Immutable candidate IDs are outputs of Grant2, not prerequisites for authorizing their creation. No final UTC window or operator may be invented.
