# Issue 585 — existing Supabase administrator membership investigation

Read-only investigation; no production changes or source amendment. Accepted installation baseline: `6bfa1e3cc6fe8e530817d5ad3ff2090bfeabc62c`.
Controlling decision: https://github.com/nomadinc/tracekit/issues/585#issuecomment-7914189922

## Actual findings

Project `uoeosoiegatlqtzemsfv`; database timestamp `2026-12-21T13:51:22.321927+00:00`; PostgreSQL 17.6 (170006); current_user=session_user=`postgres`. The attached SELECT and complete sanitized result are the executed evidence, not simulated tests.

| Identity | OID | Relevant authority |
|---|---|---|
| supabase_admin | 10 | Provider superuser/bootstrap grantor |
| postgres | 16384 | Non-superuser; CREATEROLE, CREATEDB, BYPASSRLS, REPLICATION |
| cli_login_postgres | 196434 | LOGIN, NOINHERIT; no superuser/BYPASSRLS/CREATEROLE/CREATEDB/REPLICATION; connection limit -1 |

Exact membership: role 16384, member 196434, grantor 10; ADMIN=false, INHERIT=false, SET=true. Ordinary postgres does not have ADMIN OPTION on the CLI role. No incoming memberships to the CLI role and no alternative direct/transitive entry into postgres were found.

The CLI role can CONNECT and SET ROLE postgres. It does not automatically inherit postgres and has no direct platform_orders SELECT, public CREATE or database CREATE privilege. Once it becomes postgres, the administrator boundary applies, including BYPASSRLS and role administration. Additional SET-capable paths reach supabase_privileged_role, pg_create_subscription, pg_signal_backend, pg_read_all_data, pg_monitor and its three monitoring roles, authenticator, service_role, authenticated and anon. The path to tracekit_migration_auditor is not SET-capable. Full paths are in receipt.json.

Zero sessions authenticated as cli_login_postgres were present, including zero active sessions. No shared object dependency rows for this role, and no current-database owned relations/functions/schemas, were found. These are snapshots, not proof that external CLI jobs do not depend on it. Four proposed Grant 1A roles remain absent.

Password VALID UNTIL is 2026-10-08T04:09:21.978848Z. This limits password authentication; it does not disable LOGIN, revoke membership, prevent non-password authentication or terminate established sessions. No password, HBA configuration, credential custody or authentication attempt was inspected. Provider-managed provenance and expiration alone do not establish exclusive owner control.

## Option A — provider-supported cleanup (recommended if passwordless CLI can be retired)

Minimum documented provider operation, NOT EXECUTED:

`DELETE https://api.supabase.com/v1/projects/uoeosoiegatlqtzemsfv/cli/login-role`

This removes existing CLI login roles (including read-only counterparts); the current snapshot found only cli_login_postgres. The endpoint is documented experimental/Beta. It requires an authorized project Management API operator with OAuth database:write or fine-grained database_write permission. Availability of that mutation capability has NOT been established by this read-only investigation. Use existing private operator credentials only; do not supply them through GitHub or ChatGPT.

Ordinary postgres cannot reliably revoke a grant made by supabase_admin, and has no ADMIN OPTION to drop this CLI role. Do not attempt REVOKE GRANTED BY, CASCADE, bootstrap impersonation or password reset. NOLOGIN alone would leave the membership conflict intact.

Before separately approved execution: owner confirms passwordless CLI consumers are retired/paused, verifies an existing independent administrator access path, and rechecks exact OIDs, memberships, dependencies and zero CLI sessions. If any differ, stop for an updated scope. Do not assume the endpoint terminates existing sessions; any required termination needs explicit separate scope. Archive the provider response and verify role/membership absence, administrator access and unchanged business objects afterward. Uncertain API outcomes require read-only reconciliation before retry. Future passwordless CLI use can recreate the role; operational policy must prevent that recurrence during the accepted installation/release.

Expected business-row changes: zero. No installer source change is needed if this exact conflict is removed. Required owner grant: finite-window approval for the exact project endpoint and its observed CLI-role scope, naming the existing authenticated provider operator; no other permissions, credentials or installation are bundled. If the endpoint is unavailable or rejects the authorized operator, request Supabase support removal rather than bypassing bootstrap controls.

## Option B — bounded installer compatibility amendment

Feasible as a proposal, not accepted or implemented here. Explicitly classify this provider-managed CLI entrypoint inside the trusted administrator boundary, never as publication/permit runtime authority. The owner must establish control of its CLI/provider credential custody. Owner/provider administrators already remain trusted; this is not independent human authorization.

Pin exactly cli_login_postgres OID196434 -> postgres OID16384, grantor supabase_admin OID10, ADMIN=false/INHERIT=false/SET=true, with exact role flags and a complete reviewed membership fingerprint. Reject recreated OIDs, different grantors/options, added CLI memberships, incoming CLI memberships, other postgres entry paths and every direct/transitive path from publication, broker or issuer roles into CLI/postgres. Preserve all accepted five post-install protected-role edges and runtime privilege checks. An expired timestamp must never substitute for this trust decision. Password/identity lifecycle drift must fail closed pending renewed binding.

Change only installer boundary/catalog predicates and checksum-bound evidence: scripts/issue585/installation/render.py; scripts/issue585/production/lock-broker-catalog.sql; scripts/issue585/controller/catalog.sql and its documented copy; regenerated installation/approval artifacts. Preserve exact accepted SQL function definitions, controller/issuer protocol, runtime ACLs and cohort. No blanket cli_login_% exception and no new runtime SET, ADMIN, INHERIT, source UPDATE or MAINTAIN authority.

Required separately authorized native PostgreSQL17 tests: exact positive installation; wrong/recreated OID, grantor, option and role-flag negatives; extra incoming/outgoing and transitive membership negatives; runtime-to-administrator path rejection; preserved broker and issuer separation, RLS and tenant isolation; atomic installation failure/cleanup; focused accepted broker/controller operation and exact rollback/UNKNOWN/no-retry regression. No new native mutation tests were executed under this read-only assignment.

Requires bounded WS-022 review of this explicit administrative trust/catalog exception and renewed owner acceptance before production use. Current catalog evidence alone is insufficient to approve Option B.

## Recommendation and next action

Prefer A to preserve the accepted installer without expanding its trust allowlist. Owner must confirm whether passwordless CLI access is still required and name/authorize the existing provider operator for the bounded cleanup. If it must remain, authorize only the B source/test amendment and independent review first. Neither alternative is authorized for execution now.

Previously expired Grant1A packages remain invalid. Do not regenerate or execute Grant1A until this conflict and the separate host-isolation gate are resolved. Accepted controller, issuer, migration, function bodies and historical cohort (158 orders /155 people /87 exclusions) are unchanged.

## Official references

- Supabase CLI-role lifecycle and supported cleanup: https://supabase.com/kb/troubleshooting/permission-denied-when-deleting-the-cli_login_postgres-role-808bae
- API operation, Beta status and exact scopes: https://supabase.com/docs/reference/api/v1-delete-login-roles
- Provider grantor limitation: https://supabase.com/kb/troubleshooting/cant-revoke-a-role-membership-granted-by-supabase_admin-d08922
- Password expiry and SET ROLE semantics: https://www.postgresql.org/docs/17/sql-createrole.html
- Membership traversal: https://www.postgresql.org/docs/17/role-membership.html

