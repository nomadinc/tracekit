# C01 bounded independent review request

Exact predecessor4a594d823e079f2697fc96d69a245bcabe1a0531; controlling Development Master7845908576. C01 independent disposition PENDING. Pending A01 architecture/capabilities and accepted A02 shell status/A03 remain preserved. No production operation.

## Correction and exact authority binding

New backend_identity.py supplies one canonical61byte ASCII name: i585- plus first56lowercase hexadecimal characters of SHA256 of tracekit.issue585.backend.v1:<full64hex nonce>:<full64hex authorization SHA256>. The224bit digest commitment includes both complete values, including their suffixes. A synthetic Python/PostgreSQL vector is in environment.json. Full release nonce and authorization checksum are also retained in private backend-identity.json, existing grant/supervisor custody and protected A01 permits; the short name alone grants no authority.

Transport sets this value. Catalog captures actual current_setting(application_name); preflight compares it exactly and captures same-role identity before durable private write. Cleanup rejects mismatched full nonce/checksum/role/canonical name before SQL and matches exact native PID/backend_start/role/name, additionally excluding control/self, nonclient and privileged-flag sessions. No wildcard/prefix/PID-only/role-wide fallback. Missing identities, SQL/custody errors and unsuccessful cleanup retain reconciliation/UNKNOWN semantics. New SQL grants/roles are not needed by C01.

The pending broker changes only its application_name comparison expression to the identical PostgreSQL SHA256 derivation over its protected full nonce/authorization fields. Its caller, transaction, scope, authority, freshness, permit, ACL, RLS, ten-lock and row-guard requirements remain unchanged. No helper installation or catalog fingerprint is fabricated. Runtime/helper fingerprints must be rebound under future explicit authorization.

## Actual executed results

- Eight native C01 tests PASS on PostgreSQL17.11, private Unix socket, TCP disabled. Disposable NOSUPERUSER/NOBYPASSRLS/NOCREATEROLE/NOCREATEDB/NOREPLICATION logins, no pg_signal_backend membership/grant. Transport's actual configuration/SET code is exercised with a test-only Popen redirect to this private socket (no production TLS certification).
- Exact61byte stored-name equality, determinism and changed full nonce/authorization suffix separation pass; malformed values reject. Native identity capture retains full source fields and rejects a different stored name.
- A same-role nonprivileged control session terminates exactly the captured backend. PID swapped to a real unrelated session, wrong start, wrong role, wrong supplied/stored name, nonce and authorization reject without terminating targets. Self, unrelated role and privileged-flag sessions survive. The protected-role predicate is also tested with the local fixture administrator as controller, proving rejection rather than relying solely on permission failure.
- The actual CLI main/cleanup callback reads private backend-identity.json and targets the native session; shell1 and durable UNKNOWN remain. Native STOP/deadline callbacks also terminate only exact targets, preserve sealed UNKNOWN and leave unrelated sessions alive. Test-only install/owner gates and child commands are mocked, as in the accepted CLI fixture; no production bypass flag is added.
- Worker failure and synthetic lost-acknowledgement UNKNOWN stay nonzero/no-retry. A real local COMMIT to a temporary marker precedes the synthetic UNKNOWN worker; one row remains and no retry is attempted. Actual CLI nonce replay is rejected with shell1/BLOCKED_OR_UNKNOWN/retry:false, leaving the prior sealed outcome unchanged.
- Accepted unchanged CLI subprocess test PASS in all five cases: success0; failure/deadline/STOP/UNKNOWN1, JSON equals private outcome and receipt hashes recorded. Supervisor and seal/entrypoint source are unchanged.
- Twelve authorization tests PASS, including a stored-name mismatch. Sixteen pending A01 broker integration tests PASS after adapting only canonical-name setup/assertion. This validates Python/PostgreSQL name equivalence without changing isolation/authority design or claiming A01 acceptance. Accepted migration/application/OP01/OP02/historical evidence suites are not replayed.

Unedited stdout/stderr logs and source/evidence SHA256 commitments accompany this file. Local fixture roles are removed; no live customer data, provider credentials or production SQL/permission/deploy/hold/publication/hostname/STOP action.

Reproduce from repository root:

```sh
python3 scripts/issue585/production/test_backend_cleanup.py
python3 scripts/issue585/production/test_lock_broker.py
python3 scripts/issue585/production/test_adapter.py
python3 scripts/issue585/production/test_cli_subprocess.py
```

Native tests require only the existing explicit local issue585_ops endpoint; never direct them at production.

## Remaining gates

Request WS-022 C01-only independent acceptance of exact commit/source/evidence identity. A01 review remains separately pending; no earlier acceptance is reopened or presumed. Exact production role/direct TLS transport, named provider operators/STOP and permit custodians, installation/ACL/RLS/catalog proof and sequential Grants1–3 remain unresolved as documented in the single APPROVAL-PACKAGE.md. C01 does not establish credentials, install helpers, grant termination authority, release STOP or authorize production operations.
