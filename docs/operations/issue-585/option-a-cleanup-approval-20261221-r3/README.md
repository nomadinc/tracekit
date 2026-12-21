# Immediately effective R3 owner request

Prepared at actual clock UTC **2026-12-21 15:52:19Z**, valid for exactly two hours through **17:52:19Z**. Pending explicit owner approval. No DELETE executed.

Controlling decision: https://github.com/nomadinc/tracekit/issues/585#issuecomment-7917917950

Request SHA-256: `e82e4784d519384be40e4001907fae7de089f67cb1df0ad0e2ed3db4bba4be1d`.

R2 is superseded/invalid and cannot execute concurrently or afterward. All preceding cleanup requests remain invalid. R3 changes only request identity, window, preparation timestamp and predecessor binding; exact operation/project/operator/preconditions/safeguards are preserved. No investigation or independent review is repeated.

Execution uses the existing operator-check procedure and read-only queries in ../option-a-cleanup-approval-20261221-r2/. Query each dependency SELECT separately. Revalidate all gates within60seconds of dispatch: exact owner user5af5ca3e-c4b4-416f-a95d-1089308752a1, sole organization Owner, projectuoeosoiegatlqtzemsfv ACTIVE_HEALTHY; cli_login_postgres196434 -> postgres16384 grantor10 SETtrue/INHERITfalse/ADMINfalse; sole CLI role; zero sessions/dependencies/owned objects/CLI grants/settings/cron jobs; unchanged independent postgres access and admin graph. Preparation evidence is not execution-time approval.

Fixed HTTPS DELETE endpoint in request.json; no body, existing private Keychain credential only, verified TLS, no redirects, max1attempt,30second timeout, no retries. GET success does not prove database_write; denial stops without credential/scope changes. Provider endpoint is experimental/Beta and has no OID/CAS parameter; owner excludes concurrent CLI-role lifecycle activity. No SQL fallback/CASCADE/session termination/role recreation. Seal durable private intent before sending; preserve response and poststate/checksums. Use administrator-access-check.sql after dispatch to verify removal and unchanged administrators. Ambiguous outcome is UNKNOWN pending read-only reconciliation; no blind retry. No automatic rollback or credential recreation; unexpected collateral change requires separately owner-authorized provider recovery.

Accepted installer/controller/issuer/cohort remain unchanged. No Grant1A, installation, deployment, publication, writer hold, hostname or STOP operation included.

## Exact authorization

> I authorize request issue585-option-a-cli-cleanup-20261221-r3, request.json SHA-256 e82e4784d519384be40e4001907fae7de089f67cb1df0ad0e2ed3db4bba4be1d, for one DELETE https://api.supabase.com/v1/projects/uoeosoiegatlqtzemsfv/cli/login-role during December 21, 2026, 15:52:19–17:52:19 UTC. Mac Codex may execute immediately under Anthony’s verified existing Management API identity after all fresh read-only preconditions pass within 60 seconds of dispatch. I confirm no concurrent passwordless CLI or CLI-role lifecycle activity. R2 is superseded and must not execute. No redirects, retries, fallback SQL, credential changes or other mutations are authorized. Stop on drift, denial or uncertain outcome; reconcile read-only.

