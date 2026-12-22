# OP01 capture/rollback and OP02 locking candidate

This is a nonproduction operational kernel with an explicit private local Unix-socket adapter. There is no production CLI, credential lookup, deployment, STOP control or release grant. `commit=True` is exercised only on synthetic records in the isolated cluster. It must not be treated as a production execution adapter. The accepted application, migration, historical cohort and original noncommitting review SQL are unchanged.

`guarded-apply.sql` contains the exact reviewed guard/application block, without rewriting the original review SQL or swapping its ROLLBACK. `private_operation.py` owns a separate transaction lifecycle: acquire locks, build expected guard/preimage tables, apply the guarded block, read actual transaction-visible rows, validate all 475 records, durably seal private evidence, read it back, revalidate the same transaction state, persist decision intent, then explicitly commit or dry-run rollback. Every failure before commit rolls the entire database operation back. A post-COMMIT channel/outcome failure is UNKNOWN, never a retry instruction; explicit `reconcile_commit` reads all 475 postimages under locks before recording COMMITTED, and refuses divergence.

## Private evidence and rollback

One private receipt contains exactly 158 order pre/postimages, 158 approval postimages (preimage absent), 158 publication postimages (preimage absent), and one activated route postimage (preimage absent). PostgreSQL JSON text is preserved verbatim, including arbitrary-precision numeric values; Python does not reconstruct or round the authoritative data. Each original order preimage hashes to its guard, and each postimage is checked for exact scope, identity and lineage. Order mutation is limited to business_context_id. The directory is owner-only 0700; files are owner-only 0600, created exclusively without following symlinks, fsynced with the parent directory, then read back and checksummed. The external returned receipt SHA must be supplied for rollback; a locally edited SHA256SUMS alone is insufficient.

Raw database output and raw errors never enter public logs or GitHub. Database child output is consumed privately; stderr is a 0600 file with SQLSTATE-only verbosity. Public results contain counts/checksums/status only. Private receipts remain under `/private/tmp/tracekit-585/op01-native/private-*`; do not copy their contents into GitHub. Synthetic data is used in all tests.

Rollback validates checksum, ownership/modes, record identities/counts and confirmed commit outcome before starting. It then locks the scope and checks every current postimage BEFORE its first write. It refuses an additional uncaptured publication on the route. It disables the route without deleting its sticky activation marker, deletes exactly 158 publications / 158 approvals, restores exactly 158 NULL contexts, verifies full original order JSON, and durably captures 475 rollback outcomes before committing. Missing capture, disk failure, any stale postimage or inconsistent result aborts the whole restoration. No people/mapping/evidence/run/Journey/event/financial writes are performed. New forward publications require separately reviewed rollback scope; they are never silently hidden by this procedure.

The filesystem and PostgreSQL are not one atomic resource. Durable write-ahead evidence precedes COMMIT; a later outcome-ack failure cannot be labeled an abort. Retain intent/receipt, keep writers held, reconcile once against actual database state, and never blindly retry. Hardware failure beyond successful OS fsync is not modeled.

## OP02 candidate versus unchanged fallback

Default mode remains `global`: the same ten-table SHARE ROW EXCLUSIVE locks. These block ordinary unrelated INSERT/UPDATE/DELETE, not just the target tenant, until transaction end. The old review artifact retains its 5 s lock / 60 s statement bounds. The isolated kernel uses 750 ms lock / 15 s statement / 30 s idle transaction limits; these are test bounds, not an approved production window. The transaction has multiple statements, so these timeouts are NOT a total wall-clock bound; an independently supervised execution deadline remains a production prerequisite.

The separately reviewable `candidate-row` mode:

- Takes the same scope advisory transaction lock and SHARE UPDATE EXCLUSIVE schema-protection locks on the ten tables. These allow ordinary DML but serialize maintenance such as VACUUM/ANALYZE/concurrent index changes and block incompatible DDL across tenants.
- Refuses to run without exact, valid, ready, immediate canonical/provider unique indexes, the provider-customer unique partial index and validated immediate composite identity-to-person foreign key. All four internal FK triggers must be enabled for origin sessions, and replication bypass is rejected.
- Locks exact order rows and 155 people FOR UPDATE, then every existing identity membership FOR UPDATE, referenced mapping/evidence/run rows FOR SHARE, and the exact schedules FOR UPDATE. Authority context/connection/provider rows are held FOR SHARE in both modes.
- Uses READ COMMITTED so guards and capture are read AFTER lock acquisition. A child identity INSERT must acquire FK KEY SHARE on the person; parent FOR UPDATE blocks it. Unique indexes prevent canonical/provider phantoms and duplicate provider-customer identities. Existing memberships/source rows cannot change under their locks. SUE locks protect those schema assumptions from concurrent removal. External approved writer hold/drain and all original full guards remain mandatory.

FOR SHARE on people alone is demonstrably insufficient: the test allows a concurrent child identity insert. The candidate does not substitute an advisory lock or snapshot assertion for that FK/row-lock protection. Privileged trigger/FK bypass is forbidden and outside the safety model. Production must revalidate the exact catalog assumptions and restricted writer roles before any proposed use. Candidate safety here is demonstrated for the inspected constraints and tested interleavings, not a universal proof of hosted concurrency. It remains pending WS022 independent review and is NOT silently selected for release.

## Reproduction

Requires already installed PostgreSQL 17 and Python 3; no dependencies are downloaded. Use an isolated cluster at `/private/tmp/tracekit-585/op01-native/data`, 0700 socket directory at `.../socket`, no TCP listener, port 55885, database `issue585_ops`, and fixture roles anon/authenticated/service_role. The test intentionally drops/rebuilds ONLY that disposable database's public schema. Never point it at a shared database.

```bash
PYTHONDONTWRITEBYTECODE=1 python3 scripts/issue585/test_private_operation.py
```

Tests execute unchanged migration definitions in synthetic setup; this is not a rerun of WS022's existing native acceptance suite. They cover dry-run 475-record capture, actual local commit/rollback, every publication relation's postimage CAS, absent/corrupt evidence, disk faults, stale source, late trigger-like changes, unknown-outcome reconciliation, uncaptured new publications, narrow/global round trips, unrelated writers, membership/source races, missing catalog preconditions, duplicates and concurrent index DDL. Sanitized logs/summary and source checksums are committed under `docs/operations/issue-585/evidence/op01-op02/`. Raw captures are not.
