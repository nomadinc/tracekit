# Owner approval request — Option A obsolete CLI-role cleanup

**Inactive package. DELETE has not been executed.** Owner confirmation that passwordless CLI database access is unused is recorded; it is not approval to delete the role.

Accepted installer baseline remains `6bfa1e3cc6fe8e530817d5ad3ff2090bfeabc62c`. No compatibility exception or accepted runtime/source modification is proposed.

## Completed read-only gates

At 2026-12-21 13:59:04Z, production PostgreSQL17.6 confirmed cli_login_postgres OID196434 -> postgres OID16384, grantor supabase_admin OID10, SET=true/INHERIT=false/ADMIN=false. Exactly one cli_login_% role exists; zero sessions, shared object dependencies, owned relations/functions/schemas and proposed Grant1A roles. Supplemental checks at 13:59:16–19Z found zero memberships granted by this role, zero database-role settings and zero pg_cron jobs using it. No cron commands or customer payloads were read.

Current_user and session_user are postgres through the existing authorized database connection. This is independent of a session authenticated as cli_login_postgres; direct password-based PostgreSQL login was not tested or claimed.

Existing Mac Supabase CLI authentication successfully listed production. Three direct HTTPS GETs using the existing Keychain token returned 200: /v1/profile; /v1/organizations/pwnnohsqotoaquarqqvr/members; /v1/projects/uoeosoiegatlqtzemsfv. The authenticated account matches Anthony, user ID 5af5ca3e-c4b4-416f-a95d-1089308752a1, the organization's sole Owner. Project is ACTIVE_HEALTHY.

No token value was logged, persisted or sent to GitHub/ChatGPT. No token or permission was created. GET success proves identity and read access, not database_write authority. No documented safe permission dry-run was established. Existing token may deny the approved request; denial must stop without creating/replacing credentials or expanding scopes.

## Exact bounded authorization

Owner: Anthony / nomadinc. Operator: Mac Codex acting under Anthony's verified existing Mac Keychain-backed Management API account, not the publication or permit runtime identity.

Validity: **2026-12-21 14:00:00Z through 16:00:00Z**, only after explicit owner approval; expiry requires a refreshed approval window. Scope is exactly request.json and this package's checksum manifest.

One HTTPS request, no body:
```http
DELETE https://api.supabase.com/v1/projects/uoeosoiegatlqtzemsfv/cli/login-role
Authorization: Bearer <existing credential supplied privately in process memory>
```

The provider operation removes CLI login roles, including potential read-only counterparts, and has no per-role OID parameter or provider-side compare-and-swap. Preconditions therefore require exactly the observed one-role scope and no concurrent passwordless CLI or CLI-role lifecycle activity. Stop if another role appears. Recheck metadata/session/dependency/cron gates within 60 seconds before the request, owner account/project match and independent postgres read access. A catalog check cannot eliminate an uncoordinated provider race.

Documented endpoint is experimental/Beta and requires database:write (OAuth) or database_write (fine-grained PAT); existing account role is Owner. Use only the existing credential, TLS certificate verification, fixed API host/path, no redirect following, 30-second timeout, **one request with no retries**. Do not run any passwordless database command, link or CLI login-role creation flow.

Expected effect: one obsolete login role and its single incoming postgres membership removed; **zero business-row changes**, no postgres/supabase_admin changes, no application, installation, runtime credentials or permission grants. No SQL REVOKE, DROP, ALTER, CASCADE, session termination or fallback mutation is approved.

## Execution, evidence and stop rules

1. Verify package SHA256SUMS and explicit approval against the exact request.json checksum and window.
2. Re-run the included read-only queries plus the three identity/project GETs. Require exact role OIDs/options, one CLI role, zero dependencies/settings/jobs/grants/sessions, unchanged administrator flags and working independent postgres query. Pause if the owner cannot exclude concurrent CLI-role lifecycle operations.
3. Privately record a durable request-intent receipt (request ID, UTC, operator ID, fixed method/URL, preflight checksums, approval), with no token. Send at most one approved DELETE.
4. Seal HTTP status, response body and provider correlation identifier if returned; omit authorization headers. Treat timeout, disconnect, 5xx or any ambiguous response as UNKNOWN until read-only reconciliation. A 401/403 stops this grant; do not rotate/upgrade tokens. Never repeat DELETE automatically, including after 429.
5. Run administrator-access-check.sql before and after the operation (its actual initial result is administrator-access-before.json). Unlike catalog-query.sql, it safely handles an absent CLI role. Regardless of acknowledgment, require cli_login_% role set empty, OID196434 absent, its memberships absent, postgres16384 and bootstrap10 identities/flags/admin memberships unchanged, and independent postgres current/session query still successful. Recheck zero proposed Grant1A roles and unchanged accepted installer SHA. Record unexpected deltas and STOP; do not call cleanup successful merely because HTTP200 returned.
6. Capture catalog/API before and after receipts and SHA-256 manifest. Publish sanitized disposition only. This closes only the administrator-membership conflict, not host isolation or any release grant.

Deletion is not transactional from this client and has no automatic rollback. **Do not recreate this unused credential/role** as rollback. On unexpected administrator-access failure or collateral change, preserve remaining access and request owner-authorized Supabase provider recovery. No password reset, role recreation or recovery mutation is bundled.

## Copy-and-paste owner authorization

After reviewing this package and its request checksum:

> I authorize request issue585-option-a-cli-cleanup-20261221, request.json SHA-256 6767860ba7ed28113012c8a2f255f0d7fd06f5b77c4b5a6938943e8ea37df501, for one DELETE of the obsolete CLI login roles on project uoeosoiegatlqtzemsfv during 2026-12-21 14:00:00Z–16:00:00Z. Mac Codex may execute under Anthony's existing verified Management API identity only after every listed read-only precondition passes. I confirm no concurrent passwordless CLI or CLI-role lifecycle activity. Stop on drift, denial or uncertain outcome; no retry, credential changes or other production mutation is authorized.

No owner command containing credentials is needed. Approval is the remaining action; no token should be pasted into GitHub or ChatGPT. If the existing token denies access, the grant stops and the exact capability requirement is returned.

## References

- Provider-supported cleanup/lifecycle: https://supabase.com/kb/troubleshooting/permission-denied-when-deleting-the-cli_login_postgres-role-808bae
- Endpoint and exact scopes/Beta status: https://supabase.com/docs/reference/api/v1-delete-login-roles
- Account/organization checks: https://supabase.com/docs/reference/api/v1-get-profile and https://supabase.com/docs/reference/api/v1-list-organization-members
- Token permissions can narrow Owner authority: https://supabase.com/docs/guides/platform/personal-access-tokens

No source/migration/controller/issuer/function changes; no native mutation tests under this read-only task. Verified cohort remains 158 orders /155 people /87 exclusions. Previously expired Grant1A approvals remain invalid.

