# Issue585 consolidated production readiness / Grant1A — 2026-12-21

Accepted implementation source6bfa1e3cc6fe8e530817d5ad3ff2090bfeabc62c; controlling Development Master decision7912929131. All accepted files remain unchanged. This directory is evidence/preparation only. No production mutation, role/credential/helper activation, deployment, hold, publication, alias, merge or STOP change. Historical158orders/155people/87exclusions remains a point-in-time accepted cohort; no Storage retrieval or requalification in this assignment.

| Gate | Actual result |
|---|---|
| Authorized provider SQL read context | PASS: current_user=session_user=postgres, DBpostgres, OID16384, PostgreSQL170006 (17.6). NOSUPERUSER, CREATEROLE/CREATEDB/BYPASSRLS/REPLICATION. This confirms DB role, not the human behind a future operator session. |
| Database/schema/source authority | PASS: DBownerpostgres, public ownerpg_database_owner, CREATE available; all10required source/authority tables owned bypostgres, SELECT and SELECT/UPDATE/MAINTAIN grant options available. |
| Metadata and source RLS visibility | PASS for installer: row_security=on; all10source tables RLS enabled, no forced RLS, owner can read through existing BYPASSRLS; pg_monitor membership and pg_read_all_stats USAGE confirmed;13/13client backend starts visible. Runtime-role RLS/full-membership behavior is NOT tested in production because roles do not exist. |
| Pre-creation Grant1A checks | PASS: all4exact role names absent, tenant/provider/context join exists; createrole_self_grant is empty. Provider supabase_admin OID10 verified. Actual future ADMIN-only edges require post-creation observation, not prediction labeled as PASS. |
| Existing role graph vs accepted later installer | **BLOCKED:** provider-granted cli_login_postgres→postgres, grantor supabase_admin/OID10, SET TRUE, INHERIT FALSE, ADMIN FALSE. The accepted predicate rejects every incoming postgres edge. Its role is LOGIN with password-validity timestamp2026-10-08T04:09:21.978848Z (expired), but SET path still exists. Expired password validity does not remove membership or prove all authentication/assumption paths disabled. No revocation/exemption/source amendment performed. |
| Publication installation | NOT INSTALLED: all4publication tables, inspected route/current views, publication RPC/latch and private broker/guard schema/objects absent. Routes/publications cannot be counted in absent relations: counts N/A, not a claim that canonical source orders are absent. |
| Provider SQL transport | Observed TLS1.3 in connected SQL context. This is provider query access, not approved direct publication identity/transport. |
| Mac direct transport feasibility | PASS: db.uoeosoiegatlqtzemsfv.supabase.co:5432 resolves34.233.229.137; native PostgreSQL SSLRequest accepted; TLS1.2 ECDHE-RSA-AES256-GCM-SHA384 chain+hostname validation PASS against pinned public CA700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7. No credentials/startup username/SQL sent. Does not certify Hetzner reachability or authenticated runtime logins. Compare CA with project Dashboard before actual trust activation. |
| Actual authorized-operator host evidence | **BLOCKED:** fresh existing-key nomadadmin SSH attempt exit255, Permission denied(publickey),0remote commands. No new key/account/permission/firewall repair attempted. Prior restricted nomadcodex receipt7872291285 is not an administrative host acceptance. |
| Actual controller/issuer confinement | UNVERIFIED: active supervisor, UID/mount/network/peer mappings, secret/FD/proc/ptrace denial, immutable runtime, independent issuer/audit and STOP event serialization require actual operator evidence. No active synthetic host test or service setup was executed. |

Actual catalog observations:13:08:21Z and13:08:54Z; TLS13:10:28Z. Raw parsed metadata and exact read-only query texts are under evidence, with no customer rows/passwords/verifiers. No SELECT called publication/writer functions or changed session authority. Supabase changelog/docs checked; no relevant breaking change was identified for these catalog reads. Membership observation is a new production incompatibility to resolve explicitly before installation, not authority to reopen or weaken accepted source.

## One exact existing-operator host action

In the already authenticated **nomadadmin** shell on **nomad-agent-01**, from its existing TraceKit checkout root (no checkout/access changes required; script bytes are independently pinned):

```bash
( set -eu; test "$(id -un)" = nomadadmin; test "$(hostname -s)" = nomad-agent-01; p=scripts/issue585/grant1/host_probe.py; printf '%s  %s\n' 2f14c22ee61e015384bfd189ffb0b1b0da14fcdf5b0b9ac30364f66223d8ff28 "$p" | sha256sum --strict -c -; umask 077; r=$(mktemp /tmp/issue585-host-receipt.XXXXXXXX.json); sudo -n /usr/bin/python3 -I -B - < "$p" > "$r"; sha256sum "$r" )
```

Return the sanitized JSON/checksum, operator and UTC via the existing handoff. Probe reads capability/STOP metadata and performs DNS/TCP only; it does not modify STOP/services/namespaces/credentials. If sudo/session access is unavailable, report that exact denial; do not grant new access. Mere presence of bubblewrap or unprivileged_userns_clone=1 does not prove the controller contract.

No blanket privileged synthetic test approval is requested without actual operator capabilities/profile. The next separately reviewable active test, if needed, must name a checksum-pinned harness, exact existing execution identity and namespace/mount/peer profile, temporary private paths and UTC deadline; scope it to synthetic credentials/ledger/STOP markers, ephemeral processes, denial/revoke/crash tests and read-only real STOP observation. No real STOP writes, production DB traffic, persistent services/accounts/firewall/permissions or deployment. A real STOP custodian must participate in serialized issuer acknowledgment before that contract can be accepted. The existing Mac-only synthetic evidence is not a production-host substitute.

## Fresh Grant1A owner decision — prepared, NOT executed

Proposed sole operator: **Anthony McCabe / nomadinc**, existing owner-admin Supabase project session, DBcurrent/session user **postgres**, project **uoeosoiegatlqtzemsfv**. Use the existing authenticated project SQL Editor; do not substitute the read-only connector as a publication transport or request credentials through ChatGPT/GitHub. Owner must confirm the actual executing session/person and explicitly approve the exact SQL/hash/window below.

**UTC window:2026-12-21T13:11:35.813768Z through2026-12-21T14:11:35.813768Z.** No automatic renewal. After expiry rerender offline and obtain a new decision/hash. The accepted builder's accepted_source=a4b59a33 is historical template provenance; current accepted release source is6bfa1e3c and template/compiler bytes are unchanged from it. The wrapper records current source separately; no false update of the accepted builder.

| Role | Exact inactive scope |
|---|---|
| tracekit_issue585_release | NOLOGIN/PASSWORD NULL, NOINHERIT, no elevated flags, CONNECT/TEMP, limit3, exact expiry above |
| tracekit_issue585_lock_owner | NOLOGIN/PASSWORD NULL, NOINHERIT, no elevated flags, no source/broker privileges |
| tracekit_issue585_permit_writer | NOLOGIN/PASSWORD NULL, NOINHERIT, no elevated flags, no permit-table privileges |
| tracekit_issue585_permit_operator | NOLOGIN/PASSWORD NULL, NOINHERIT, no elevated flags, CONNECT, limit2, expiry above; permit_writer membership ADMIN FALSE/INHERIT FALSE/SET TRUE |

Only4roles, stated DB grants/defaults/comments and SET-only group membership. **Zero business rows, no customer/table/RLS/helper/permit privileges, no LOGIN/password/transport/service activation.** Provider-created creator ADMIN-only edges are expected but must be verified afterward; they are not immediate assumption rights and do not certify the later installer.

Exact generated SQL: grant1a/identities-ready-for-studio.sql SHA256 **586a3b7098c1699c2fdf2492b2bab48a96f4c330acdc12d49a1cac3a129a7997**.
Owner request JSON SHA256 **617c3a63d493ab4f839c5853520e191ff6910c199010e1f0e8440a3c5df5ce3f**, authorized:false.
Template SHA256 **fffc063469895d879b52e4fc8fa39a24ac7a508a8663051a1d16049b88b9ea73**; compiler **cd01d1df2425cc49b3af5edf0f8e65c36c2b88a9a7cefd48d30e66b32751e089**. Original generated manifest preserved; PACKAGE-SHA256SUMS covers supplemental verification/revocation too.

Review/checksum from repository root:

```sh
shasum -a 256 -c docs/operations/issue-585/readiness-20261221/SHA256SUMS
cd docs/operations/issue-585/readiness-20261221/grant1a
shasum -a 256 -c SHA256SUMS
shasum -a 256 -c PACKAGE-SHA256SUMS
```

Explicit owner grant text available for review: “Authorize Anthony/nomadinc, as existing postgres operator on project uoeosoiegatlqtzemsfv, to execute only Grant1A SQL SHA586a3b7098c1699c2fdf2492b2bab48a96f4c330acdc12d49a1cac3a129a7997 within the UTC window above,4NOLOGIN roles and exact scoped grants,0business-row changes, followed by the pinned read-only verification; no installation or activation.” This text is a proposed approval, not a recorded decision. Given the known later-installation graph blocker, owner may defer creating inert stubs; approval is not represented as unblocking release.

Before any later approved execution, recheck project/operator/version/role absence/self-grant setting/UTC; wrong context, existing names or expired window abort—no adoption. Save exact SQL checksum, owner decision, operator, UTC and transaction outcome privately. SQL is one transaction;0or4new roles expected.

After approved creation: run grant1a/verify-identities.sql and postcreation-check.sql. Verify4inactive/nonprivileged roles, exact release/operator expiry, provider grantor10 ADMIN-only edges and exact issuer SET-only membership. Full installation-boundary result is expected to remain false while cli_login_postgres→postgres exists: do not confuse that with role-creation failure or bypass it. Runtime RLS/installed helper/login/TLS tests remain future grants.

End/failure cleanup requires explicitly covered owner authority and only the roles created by this transaction: grant1a/revoke-identities.sql disables login/password and removes CONNECT/TEMP and issuer membership; it does not DROP business records or schema and inert stubs may remain. Existing sessions survive NOLOGIN/VALID UNTIL. If any dedicated sessions exist, capture private exact PID/backend_start/role/application-name receipt, use the accepted prepare_revocation.py with approved receipt hash, review its checksum and obtain the required exact-session termination authority; never terminate by role alone. Do not run cleanup against unowned preexisting names if creation aborted. Original evidence/cohort stays untouched.

## Consolidated disposition

Read-only **Grant1A pre-creation capability/absence checks pass**; inactive approval packet is current and complete. **Production installation/release stays BLOCKED** on the actual incoming CLI delegation and actual host boundary. Next owner-authorizable database action is only the exact inactive Grant1A transaction above, if the owner chooses it despite later blockers; it has not been approved or executed. Immediate non-mutating owner action is the existing-session host command. Development Master must disposition the concrete incoming CLI-role incompatibility before any installation: no unrequested revoke, role deletion, trusted exception or code change. Future login/installation/deployment/publication remains separately authorized, with fresh cutoff/window, live158record revalidation, host-first/rollback and Mitch/new-order acceptance.
