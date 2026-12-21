# Fresh owner approval — obsolete CLI-role cleanup R2

**PENDING explicit owner approval. No DELETE executed.** This is a replacement request, not a renewal by implication.

- Request: `issue585-option-a-cli-cleanup-20261221-r2`.
- SHA-256 of request.json: `90e5d79683db68fbfee920e5341903f1ff6d95a80c1cc07e2e519dd82367e348`.
- Validity: **2026-12-21 16:30:00Z–18:30:00Z**, only after explicit approval.
- Prior request `issue585-option-a-cli-cleanup-20261221`, SHA `6767860ba7ed28113012c8a2f255f0d7fd06f5b77c4b5a6938943e8ea37df501`, is superseded/invalid and MUST NOT execute, regardless of any old artifact timestamp.

## Fresh actual checks

Database evidence at **15:26:37–45Z December21**:
- Exact project `uoeosoiegatlqtzemsfv`, organization `pwnnohsqotoaquarqqvr`, ACTIVE_HEALTHY; PostgreSQL17.6.
- Sole CLI role: cli_login_postgres OID196434, LOGIN/NOINHERIT; no superuser, CREATEROLE, CREATEDB, BYPASSRLS or REPLICATION.
- Exact membership into postgres16384, grantor supabase_admin10; SET=true, INHERIT=false, ADMIN=false.
- Zero sessions, shared object dependencies, current-database owned relations/functions/schemas, memberships granted by this role, database-role settings and pg_cron jobs.
- Independent authorized database queries succeed with current_user=session_user=postgres. Administrator flags and membership baseline captured in read-only-evidence.json. No direct password authentication test is claimed.

Three existing-credential HTTPS GETs at **15:26:28Z** returned200: profile, organization members and exact production project. Account is Anthony, userID `5af5ca3e-c4b4-416f-a95d-1089308752a1`, organization's sole Owner. Existing Mac CLI Keychain credential was used only in process memory; no token value logged or new credential created. Owner confirms passwordless CLI database access is unused.

Read access and Owner status do not prove this token has database_write scope. The documented endpoint requires OAuth database:write or fine-grained database_write. A denial must stop; it does not authorize credential creation, replacement or scope expansion.

## Exact proposed execution

Operator: Mac Codex delegated under Anthony's verified existing owner account on the existing owner Mac. Release owner: Anthony /nomadinc.

One fixed request, no body:
```http
DELETE https://api.supabase.com/v1/projects/uoeosoiegatlqtzemsfv/cli/login-role
```

Existing credential supplied privately in process memory; HTTPS certificate verification; no redirects; at most one request; 30-second timeout; no automatic retries. No SQL REVOKE/DROP/ALTER fallback, CASCADE, session termination, password reset or role recreation.

Expected effect: remove one obsolete CLI role and its single postgres membership; zero business-row changes. The provider endpoint also encompasses read-only CLI counterparts, has no OID/CAS parameter, and is experimental/Beta. Therefore any extra CLI role or catalog drift aborts. Owner must exclude concurrent CLI-role lifecycle/passwordless CLI activity.

Immediately before execution, within60seconds, recheck the supplied catalog and dependency queries, including **each SELECT separately** because the SQL tool returns only the last statement's result. Require exact OIDs/grantor/options, one CLI role, all zero dependency/session/settings/job counts, unchanged administrator flags/memberships, matching authenticated Owner/project and independent postgres read access. Preparation evidence does not replace execution-time checks.

Run administrator-access-check.sql before AND after the operation; it remains valid when the CLI role is absent. Require zero cli_login_% roles, OID196434 absent, zero associated memberships, unchanged postgres16384/bootstrap10 flags and other admin memberships, zero Grant1A roles and continued independent postgres access. A successful HTTP status alone is insufficient.

Before sending, seal a private intent receipt binding explicit approval, request checksum, operator, UTC and fresh evidence hashes. Seal response/status/provider correlation ID and poststate receipts, excluding authorization headers. Timeout, disconnection,5xx or ambiguous acknowledgment is UNKNOWN until exact read-only reconciliation. 401/403/429 or any denial stops this grant. No blind retry, including manual retry under this same request.

No automatic rollback: role deletion has no client transaction rollback, and the unused credential must not be recreated. Unexpected administrator-access loss or collateral changes require separately owner-authorized provider recovery; preserve existing access.

## Exact owner authorization

> I authorize request issue585-option-a-cli-cleanup-20261221-r2, request.json SHA-256 90e5d79683db68fbfee920e5341903f1ff6d95a80c1cc07e2e519dd82367e348, for one DELETE https://api.supabase.com/v1/projects/uoeosoiegatlqtzemsfv/cli/login-role during December 21, 2026, 16:30–18:30 UTC. Mac Codex may act under Anthony’s verified existing Management API identity only after all fresh read-only preconditions pass. I confirm no concurrent passwordless CLI or CLI-role lifecycle activity. No redirects, retries, fallback SQL, credential changes or other mutations are authorized. Stop on drift, denial or uncertain outcome; reconcile read-only.

No credentials should be supplied through GitHub or ChatGPT. Approval is the remaining owner action. If the window expires before execution, prepare another fresh bound request; do not alter this request after approval.

Accepted source `6bfa1e3cc6fe8e530817d5ad3ff2090bfeabc62c`, installer, controller, issuer and cohort158orders/155people/87exclusions remain unchanged. No Grant1A, installation, publication, deployment, writer hold, hostname or STOP operation is included.

Provider reference: https://supabase.com/docs/reference/api/v1-delete-login-roles

