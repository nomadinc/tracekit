# A01-only independent acceptance request

Exact predecessor a136a18abef9833b02b4d16351a236b78e5dbf4d; WS-0227845017100 and Development Master7845048645. A01 disposition PENDING. A02/A03 ACCEPT preserved. Proposed lock authority: ../../LOCK-AUTHORITY.md; no production action authorized.

## Actual execution

- PostgreSQL17.11, issue585_ops, private Unix socket, TCP disabled, synthetic158orders/155people. Sixteen native A01 tests PASS. Disposable LOGIN uses exact proposed Grant1 column privileges and zero direct source MAINTAIN/table UPDATE/DELETE/TRUNCATE; NOLOGIN helper owner cannot connect, has no source SELECT/DML or inherited role privileges. Separate NOLOGIN permit-writer uses actual SELECT/INSERT/UPDATE(active) grants in the fixture.
- Full accepted candidate-row kernel sequence succeeds; actual pg_locks contains exactly the ten expected ShareUpdateExclusiveLock relation names. COMMIT and ROLLBACK release them; a new transaction cannot replay the old permit.
- Unauthorized caller, missing EXECUTE, missing or forged ACK, missing row privilege, wrong organization/purpose/action/nonce/digests, absent/inactive/expired/stale/STOP/holds/host permits, wrong relation OIDs and transaction replay reject. Wrong transaction isolation rejects. Permit revoked while a helper waits for an incompatible lock is reread and rejected after acquisition. Public EXECUTE, helper-owner membership, publication permit-writer membership, changed function configuration and inheritance fail catalog checks. Wrong or missing fingerprint rejects.
- Arbitrary relation/mode arguments have no matching function. Direct source table locks, REINDEX, CLUSTER and blanket UPDATE reject. VACUUM warns/skips without MAINTAIN. Temporary pg_temp relation shadowing does not redirect locks. Caller cannot SET ROLE helper owner/permit writer or read/write private permits.
- RLS excludes a different synthetic tenant from SELECT/UPDATE. All memberships for a candidate person, including another connection, remain visible and locked. Concurrent candidate source/identity updates, new membership FK insertion and incompatible DDL hit55P03; unrelated DML succeeds. Removing the accepted canonical unique constraint still triggers the unchanged kernel guard.
- Twelve authorization tests PASS, including broker fingerprint failures. Eight existing adapter lifecycle regressions PASS because engine publish/rollback/reconcile now call a different A01 boundary: the existing owner-session capture/CAS fixture explicitly substitutes only that boundary with accepted kernel.lock_sources. Test assertions and full catalog query are unchanged; actual restricted LOGIN/broker/permit/RLS behavior is separately exercised by the16native tests. These regressions are not production-role certification. They preserve475capture/rollback, precommit failure and UNKNOWN reconciliation evidence; accepted OP01/OP02 suites were not rerun.

Unedited stdout/stderr logs accompany this file. Source manifest hashes all runtime/test/SQL sources and accepted unchanged pins, including A02 source/tests and the exact A03 role query. No Storage/source-verification/application/migration-acceptance rerun, real customer data, production connection or service change.

Commands from repository root:

```sh
python3 scripts/issue585/production/test_lock_broker.py
python3 scripts/issue585/production/test_adapter.py
python3 scripts/issue585/production/test_native_adapter.py
```

Native commands require the explicit existing local issue585_ops fixture endpoint; they rebuild synthetic schema and disposable roles only. Never direct these fixtures at production.

## Exact unresolved prerequisites

Independent A01-only acceptance; named production publication role/direct transport/provider operators/STOP custodian; explicit helper installer and permit authority execution identity/membership/transport/audit; separately reviewed scoped RLS and actual installed catalog fingerprint. Grant1 approves configuration/identity scope; helper SQL requires additive migration tables and is installed only under separately authorized schema installation, normally Grant2. Grant3 needs current signed exact source/targets/window/holds/STOP and a fresh live-transaction permit. No existing authority authorizes installation or permits.

Native A01 identity tests also prove the existing cleanup matcher expects73byte application_name while PostgreSQL stores63. A01 binds the full nonce independently and compares the stored name representation. A02 source is unchanged; the pre-existing cleanup identity mismatch requires separate Development Master disposition before claiming production targeted termination. This request seeks A01-only review, not reopening accepted A02 shell-status or A03 privilege decisions.

The broker does not verify SSH signatures or inspect host STOP itself: a named independently controlled custodian must verify the original signed bytes and fresh authoritative STOP/holds/host/backend metadata before inserting a protected <=90s permit. A session variable or local ACK alone cannot authorize locks. No automatic permit writer is part of the publication CLI. No global-lock fallback or expanded publication-role permissions.
