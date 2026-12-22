# WS-001 bounded order-financial-reader

Source implementation and disposable acceptance only. Installation, production
permission decisions, hosted acceptance and deployment require separate approval.
This branch extends executive financial candidate `f78a1ac89e6c8300d259bb8657f85f97e14e3e4b`;
it does not change the standalone Product Costs release or financial calculations.

## Exact administrative contract

The existing same-origin `/api/platform/admin` POST accepts the fixed action
`order-financial-reader`. The authenticated server supplies actor, WorkOS identity
and correlation. Client-supplied authority, role and capability selectors are rejected.
`users.manage_permissions` and the persisted platform-admin boundary are both required.
The SQL routine rechecks current authority; no browser authorization claim is trusted.

Request fields: `action`, `operation` (`inspect`, `grant`, `revoke`), `accountId`,
`organizationId`, `membershipId`. Mutation additionally requires a fresh UUID
`operationId`, an exact `expectedCapabilityState` from inspection, and an approval
`reason` (1–300 trimmed characters). Inspection optionally includes the original
operation UUID for read-only receipt recovery. No other fields are accepted.

Initial supported target: an active client account, its active organization and an
active `client-read-only` membership with an active user and current validity interval.
Other target roles or ownership drift fail closed; no membership or role is changed.

Grant creates only an organization-scoped `orders.view_financials` allow with NULL
resource selectors. Existing denials of `financials.view`, `orders.view_financials`,
`orders.view` or `product_costs.view` prevent enablement. Revoke deletes only the
exact allow created by this workflow with matching original grant audit custody.
Legacy/resource/foreign/ambiguous allows require separate reconciliation. Reason
prefixes alone do not establish ownership. Unrelated overrides and all denials remain.

Each new decision, including deliberate no-op, creates one audit in the same
transaction as the override mutation. Real change requires exactly one affected row;
no-op reports zero. Audit failure rolls back both. Full immutable JSONB request
equality binds operation UUID, authenticated actor, tenant, target, preimage, operation
and reason. Replay returns the original receipt plus current state without repeating
mutation or audit. A historical grant receipt cannot regrant revoked access.

## Lost response and session behavior

The control makes no optimistic grant or automatic mutation retry. On failure it
records UNKNOWN and independently inspects the operation receipt and current state.
Recovery checks the original immutable request, not only its UUID. An absent or
contradictory receipt remains UNKNOWN: there is no authoritative NOT_COMMITTED
barrier for an undelivered request. Do not blindly retry or reuse the UUID for another
decision. New approvals require fresh inspection after independent reconciliation.

Existing persisted session resolution reads permission overrides per request. No
second session-selection writer or permission cache is introduced. Native snapshots
are passed through that resolver in the evidence script. Target sessions must refresh
before positive hosted acceptance. Cross-browser push invalidation is not claimed.
The grant does not confer portfolio entitlement or change selected-context isolation;
NULL-context financial reporting still requires the separately supported explicit
organization-portfolio authority. Grants have no automatic expiry: acceptance access
must be explicitly revoked through this audited action and restoration verified.

## Transaction, privileges and lock order

`install.sql` creates one SECURITY INVOKER function with empty search path and a
five-second lock timeout, using only existing tenancy, override and audit tables and
`ws021_assert_admin`. EXECUTE is revoked from PUBLIC, anon and authenticated, and
granted only to existing service_role. It adds no table privilege, role, table or index.
The existing server credential remains privileged: this is not a claim that service_role
cannot directly modify existing tables. Trusted server admission is required.

Supported isolation is READ COMMITTED. Order: operation advisory key, target account,
organization, membership (NO KEY UPDATE), override table SHARE ROW EXCLUSIVE gate,
then current actor/user/role shared locks. This also serializes absent-row denial
insertion and existing direct override DML. NO KEY UPDATE allows FK KEY SHARE to
finish before the table gate. Current status and real-time expiry are checked after
waits and again after audit. Native races cover both directions with the unchanged
existing Product Costs manager routine.

Use one administrative operation per transaction. Arbitrary multi-record administrative
writes or pre-held locks are outside the proven ordering; do not batch them through
this interface. There is no general administrative deadlock guarantee. Lock conflicts
abort with PT409 and require inspection, not automatic retry. Native PostgREST testing
found that application SQLSTATE 40001 caused gateway retries; logical stale preimages
and caught lock/deadlock/serialization conflicts now use PT409 (HTTP 409).

## Separate production installation prerequisites and rollback

Before authorizing installation, attest the target database, existing table definitions,
existing admin helper definition/ownership, effective service role table privileges,
and participating administrative writer ordering using read-only inspection. Verify
the installer checksum and absence of an existing exact-signature routine. The artifact
uses CREATE FUNCTION, not replacement; unexpected existing code stops installation.
No application deploy auto-runs it. Installer is a single transaction and commits only
after its ACL statements succeed.

After independent WS-022 acceptance, separately authorize the exact SQL installation,
application staging/deployment, and any individual permission decision. Hosted checks
must demonstrate an approved financial reader, preserved deny behavior, refresh-based
recovery, tenant negatives, audit readback, and audited revoke/restoration.

Rollback: disable/withhold the UI/action before removing the routine. Any live grants
must first be independently inventoried and explicitly revoked with their audit receipts
through a separately approved decision; dropping the function does not revoke grants.
Preserve audit history. If clean, separately approved removal is DROP FUNCTION with
the exact signature and without CASCADE. Never restore whole permission snapshots or
delete audit rows. No rollback SQL has been executed by this workstream.

## Reproduce native evidence

Requires non-root OS identity, Python 3, PostgreSQL **17.6** binaries and PostgREST
**14.5**. No external database URL is accepted. The runner creates its own empty
cluster and synthetic identities, binds loopback only, and stops both processes in
finally. It does not read production configuration, credentials or customer records.

```sh
PG_BIN=/absolute/path/to/pg17/bin \
POSTGREST_BIN=/absolute/path/to/postgrest \
WS001_NATIVE_OUTPUT=/absolute/new/results-directory \
python3 docs/operations/ws001-financial-reader/native/run.py
```

The generated schema extracts the dependency-closed existing table definitions and
unchanged admin/Product Costs manager functions from this repository. Synthetic
service_role is LOGIN BYPASSRLS NOSUPERUSER; ordinary roles have no table or routine
access. These fixture grants are not a production privilege installer. Real FORCE RLS,
direct/nested invocation, separate sessions, wait observations, before/after state,
HTTP receipts, SQLSTATE and installed definitions/ACLs are recorded. Synthetic JWT
fixture material is test-only and must never be used outside the disposable cluster.

From `ui/`, replay native overrides through the actual existing resolver:

```sh
node --import tsx scripts/verify-financial-reader-session-native.ts \
  /absolute/results-directory/fresh-session-overrides.json
```

The final package contains individual native results and raw logs. Synthetic native
PASS is not production target attestation or authenticated hosted session acceptance.

## WS-021 integration and WS-022 review request

The minimal control is already composed into the existing platform client membership
page for eligible read-only memberships. WS-021 should preserve its closed DTO,
inspection/preimage flow, UNKNOWN recovery, scope-generation invalidation, and fresh
target-session refresh instruction; do not add a generic capability editor or role
change. Standalone Product Costs need not include this branch.

WS-022: independently review only the fixed administrative action, routine and ACLs,
tenant/deny preservation, managed-grant custody, immutable request replay, lock order,
audit rollback, UNKNOWN UI, and current session resolution. Rerun the provided native
matrix and mounted tests. Installation and production use remain HOLD pending separate
release-owner authorization and target-specific attestation.
