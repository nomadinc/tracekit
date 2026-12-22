# Grant1A — fresh inactive-only owner approval

**Prepared only; explicit owner approval is required before execution. No roles created.**

Package ID: grant1a-post-cleanup-20261221T164344Z.
Window starts at actual generator time **2026-12-21T16:43:44.911592Z**, ends **18:43:44.911592Z**. All earlier Grant1A packages remain invalid.

Controlling decision: https://github.com/nomadinc/tracekit/issues/585#issuecomment-7919457294

## Exact unchanged accepted operation

Generated with unchanged accepted scripts/issue585/grant1/prepare_request.py and grant1-identities.sql; no source diff from accepted installation baseline6bfa1e3cc6fe8e530817d5ad3ff2090bfeabc62c. Generated owner-request.json retains the compiler's original Grant1 source provenance a4b59a33c11c259b00730c3d629644d32e6561fb; this is not a rollback of the accepted installer/controller source.

- SQL: identities-ready-for-studio.sql, SHA256 **6bf16a4fe6763100fbc381c2bc98209f8ce6928beb2a0e96e195c8a09dd1d647**.
- Bound owner-request.json SHA256 **86550ff9d5d23fadf00a8044f8b5236a6ccbe644808fc1199b7eb67d16054d8b**.
- Target project uoeosoiegatlqtzemsfv; database postgres; operator current_user=session_user=postgres OID16384, ordinary non-superuser with CREATEROLE; bootstrap grantor supabase_admin OID10.
- Responsible operator Anthony McCabe, assisted by Mac Codex through existing authorized Supabase postgres SQL channel. No new login, transport or token required for this inactive-only transaction.
- Create exactly tracekit_issue585_release, tracekit_issue585_lock_owner, tracekit_issue585_permit_writer, tracekit_issue585_permit_operator as NOLOGIN, NOINHERIT, PASSWORD NULL, NOSUPERUSER, NOBYPASSRLS, NOCREATEROLE, NOCREATEDB, NOREPLICATION.
- Exact accepted connection limits/settings; release/operator VALID UNTIL equals the expiry above; no credentials. The two NOLOGIN helper roles have no new credential lifetime.
- Accepted database-only CONNECT/TEMPORARY grant to release and CONNECT grant to permit_operator; permit_writer SET-only membership to permit_operator. No table/schema/function grants, source MAINTAIN/UPDATE, installer/helper/migration or permit issuance.
- Expected changes: four inactive role objects, their accepted settings/comments/database grants, four provider bootstrap administrative edges and one explicit permit membership. **Zero business-row changes.** No schema/table/function objects created.

VALID UNTIL and approval expiry do not delete roles or revoke existing sessions. They are not STOP controls. NOLOGIN/PASSWORD NULL remain required, and credential activation is a distinct grant.

## Actual fresh read-only observations

At2026-12-21T16:43:45.302716Z:
- CLI role set empty, obsolete OID196434 absent; **no incoming postgres memberships**.
- Four proposed role names absent; zero dedicated sessions.
- Exact existing Stem Labs tenant/provider/context authority check true.
- Databasepostgres, PostgreSQL170006; current_user=session_userpostgres; expected bootstrapOID10.
Project API read also confirms exact organization pwnnohsqotoaquarqqvr and ACTIVE_HEALTHY.
Actual query and sanitized result are precreation.sql/precreation.json.

These are PRE-CREATION facts. The four expected provider-created edges cannot be certified before role creation; mandatory postchecks below decide completion. Do not infer them from synthetic acceptance.

## Execution and verification after explicit approval

1. Verify PACKAGE-SHA256SUMS and exact SQL/owner-request hashes; verify actual UTC is inside the interval. Capture owner approval and private execution-intent receipt.
2. Refresh precreation.sql immediately before execution. Require exact project/database/operator/tenant, all four names absent, no CLI role or incoming postgres membership, zero dedicated sessions. Capture complete existing role/membership/security baseline as in the R3 read-only receipt. If any drift occurs, stop; do not clean it automatically.
3. Send the **complete unchanged** identities-ready-for-studio.sql once through the existing authorized postgres session with abort-on-error behavior. It contains its own BEGIN/COMMIT; do not split it, wrap it in conflicting transaction control or convert to an upsert. No need to run a new installer or change credentials.
4. Seal actual transaction result and run verify-identities.sql, postcreation-check.sql and exact-postcreation-evidence.sql. Each SELECT is independent; capture every result. Do not report completion until all expected booleans are true, dedicated_sessions=0, and raw role/graph evidence matches exactly.
5. Compare unaffected role/membership and schema/ACL/RLS baselines, excluding only the explicitly authorized four role objects and five membership edges; verify independent postgres access preserved. Capture OIDs, settings, exact expiry, correlation/outcome, checksum-bound sanitized receipt. No password/verifier/customer payload logging.
6. If failure/unknown acknowledgment occurs, read-only reconcile by exact new-role OIDs/attributes and captured graph before any further action. No blind rerun, IF NOT EXISTS, automatic permission correction or fallback SQL.

## Mandatory exact post-creation boundary

For EACH of the four new roles, expected incoming edge:
member postgres16384; grantor supabase_admin10; **ADMINtrue, INHERITfalse, SETfalse**.

The sole additional protected-role edge:
member tracekit_issue585_permit_operator; role tracekit_issue585_permit_writer; grantor postgres16384; **ADMINfalse, INHERITfalse, SETtrue**.

Require exactly these five relevant edges, no incoming postgres edge, no CLI role, no extra direct/transitive runtime administrator or publication-to-permit path. All four remain NOLOGIN/NOINHERIT/nonprivileged with exact connection limits/settings; release/operator expiry exact. SQL issues PASSWORD NULL; never read or disclose stored password material. No source ownership or object privileges are installed.

postcreation-check.sql is the previously prepared accepted boundary check with only its expiry substituted. exact-postcreation-evidence.sql additionally captures OIDs/grantors/options/NOINHERIT/settings for explicit comparison. Missing/different provider graph means **BLOCKED, not Grant1A complete**, even if CREATE committed. Leave roles inactive and seek separately bounded correction/revocation authority; do not broaden permissions or silently accept drift.

## Revocation and audit

revoke-identities.sql is the unchanged previously accepted revocation proposal; SHA256 **876e91d09497262f5ffc7e9890a439e523753b796b906ee18fa665c5d7662218**. It is **not authorized by this creation-only approval**. After separate approval and exact created-role/OID custody verification, it keeps runtime roles NOLOGIN/PASSWORD NULL, removes permit_operator SET membership and explicit database CONNECT/TEMP grants; inactive stubs/provider administrative edges remain. It does not DROP roles, business data or helpers. PUBLIC-derived database privileges can remain; NOLOGIN is the access hold.

Do not apply revocation to preexisting/uncustodied same-name roles. Sessions survive NOLOGIN/expiry: if any appear, capture private exact PID/start/role/application-name evidence and obtain separately authorized exact-session handling; never terminate by role alone. No credential creation/reset, provider bootstrap REVOKE or DROP/CASCADE fallback.

## Owner authorization

> I authorize Grant 1A inactive-only creation on Supabase project uoeosoiegatlqtzemsfv using identities-ready-for-studio.sql SHA-256 6bf16a4fe6763100fbc381c2bc98209f8ce6928beb2a0e96e195c8a09dd1d647, bound to owner-request.json SHA-256 86550ff9d5d23fadf00a8044f8b5236a6ccbe644808fc1199b7eb67d16054d8b, during December 21, 2026, 16:43:44.911592–18:43:44.911592 UTC. Anthony, assisted by Mac Codex through the existing authorized postgres SQL session, may execute this transaction once after fresh prechecks. Require the exact five-edge provider/permit membership poststate before declaring completion. No credentials, installation, activation or other release operation is authorized; stop on drift or uncertain outcome without blind retry.

Package checksum is the SHA256 of PACKAGE-SHA256SUMS (returned separately; no circular self-hash). Host/controller isolation remains a separate release gate and is neither certified nor activated here. Accepted controller/issuer/functions, migration and158orders/155people/87exclusions unchanged.

