# Disabled administrator-supervised release candidate

This is the offline implementation of the owner's administrator-supervised trust contract. It does not activate, replace or modify the accepted Option B controller/issuer, installation functions, frozen migration or historical evidence. Dedicated controller/issuer services can be deferred only for a separately authorized manual release under this contract.

The trusted administrator owns the postgres credential, connection, fixed SQL and commit decision. The ephemeral decision subprocess is **not an independent issuer** and is not isolated from that administrator. No second human is assumed. Ordinary runtime identities receive no additional authority. The unsafe mutation guard remains DO NOT INSTALL; this lane requires the private guard schema to be absent. It installs no replacement SQL guard because its trusted connection owner, rather than an untrusted release-role session, controls COMMIT.

## A-S01 correction

The disabled template has23files and no executable historical SQL. Offline builder specialization adds a24th immutable artifact with the exact owner-approved UTC cutoff; it changes only the one timestamp literal from the hash-pinned guarded predecessor. Signed authority, manifest, transaction plan and decision identity bind that artifact and cutoff. Publication rejects cutoffs more than five minutes before its immediately effective signed window, future cutoffs, stale windows, altered SQL or mismatched plans. Rollback/reconcile verify the original captured cutoff. The accepted kernel and predecessor SQL remain byte-identical.

## Fixed operation and decision boundary

`scripts/issue585/admin_release` exposes inspect, supervise, and restrictive stop/revoke commands. Worker and decision modes require exact parent/custody binding. There is no arbitrary SQL, relation selection, credential export, connection forwarding or STOP-release endpoint. The publisher supplies only a signed publish, rollback or reconcile grant bound to the immutable 24-file cutoff-bound execution candidate, full nonce, authority, exact cohort and operation plan.

The unchanged kernel acquires the ten accepted candidate-row locks, revalidates all 158 records, performs the 476 transitions and seals 475 transaction-returned private preimages/postimages before authorization. The worker rechecks exact transaction-visible capture, backend PID/start/xid/role/application name, source catalog, writer holds, STOP and deadline. The ephemeral administrator decision helper independently observes the backend identity using the same trusted administrator access; this is defense against mistakes, not independence from that owner.

The unchanged fenced FULL-synchronous decision ledger is the authorization linearization point. Effective STOP/revocation/expiry before its decision aborts. Concurrent control requests are serialized there; late revocation is reported TOO_LATE_OR_UNKNOWN and cannot promise prevention of physical COMMIT. An external STOP-file observation also interrupts the supervisor, but a file timestamp alone is not a serialized ledger revocation or physical-COMMIT guarantee. The custodian must explicitly accept this operational handoff. No existing emergency STOP is cleared by this implementation.

COMMIT is dispatched once. Lost acknowledgment, helper failure after decision, deadline or uncertain backend state yields nonzero status and UNKNOWN/no retry. The supervisor terminates its own worker process group; it never terminates postgres/protected sessions. Cleanup observes the exact backend only. Signed zero-persistent-DML reconciliation compares every captured image; exact CAS rollback preserves source values and leaves the route disabled. A completed nonce is never re-dispatched. Reconciliation provides the idempotent response to a duplicate/uncertain publication request.

## Inactive setup and commands

Build only (no installation or connection):

```sh
python3 scripts/issue585/admin_release/builder.py /private/tmp/issue585-admin-reviewed-candidate
python3 -I /private/tmp/issue585-admin-reviewed-candidate/admin_release/cli.py inspect
python3 scripts/issue585/admin_release/test_offline.py
```

Production execution is disabled without all of: bounded independent acceptance of this lane; separately approved root-owned source/executable/CA/owner-signature anchors; fixed `/private/etc/tracekit-owner-release/issue585-admin.json` on macOS (`/etc/tracekit-owner-release/issue585-admin.json` on Linux); an owner-private signed grant; exact direct libpq TLS verify-full postgres transport; named operators; immutable Core/UI and rollback targets; catalog fingerprint; host-first evidence; three-schedule/webhook/manual-ingestion holds; and an authoritative STOP-custodian decision. The activation environment acknowledgment alone supplies none of those authorities. No bootstrap, root installation, credential, service or key has been created.

The Mac implementation is synthetic isolation evidence, not a claim about Hetzner or production-host confinement. The root-owned bootstrap and STOP handoff still require explicit review and setup authorization. The four Grant 1A roles remain inactive; expired validity is not renewed. Source MAINTAIN/UPDATE grants and broker installation are unnecessary in this manually trusted postgres lane and are not added.

## Focused evidence and review request

See `offline-recovery-20261221/` for exact source, logs and hashes. Native PostgreSQL 17 tests use ordinary non-superuser postgres and synthetic 158/155 data. They verify complete publication, captured 475-record rollback, zero-DML reconciliation, duplicate rejection, pre-decision STOP/revocation/expiry, late revocation, forged dispatch, lost COMMIT acknowledgment, read-only catalog execution and disabled CLI shell status. The production TLS/role graph/catalog/host gates are deliberately not substituted with local success.

Request WS-022 review of this administrator-supervised lane and the new onboarding boundary only. Previously accepted components need no repeated review. No production publication or adapter activation is approved by this document.
