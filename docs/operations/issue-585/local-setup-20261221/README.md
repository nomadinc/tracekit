# Authorized Mac setup: execution receipt pending private owner prompts

Owner authorized accepted local bundle/root trust/TLS setup at7ccbd762512c71c100ab62ddf2f69fd1bb4e1053. This is local setup only, not publication/traffic/STOP authority.

Completed: exact23-file disabled template rebuilt with accepted manifest SHA256 e877847e043717f5af85ca59bd2de1cd519af7f570637a1af552af3e09c2d82b; existing signing key fingerprint exactly matched; private0700 /private/tmp/tk585 created; exact service and CA0600 installed; direct PostgreSQL SSLRequest/TLS certificate/hostname validation PASS without credentials. No global libpq profile changed.

Root installation fixed precheck PASS (27 files,0 root writes). Both setup scripts syntax PASS. The actual sudo check reports password required. No root install is claimed until owner runs the command below and installed receipt is verified. Mac signing private key was not opened or used. No new infrastructure or permissions.

## One private owner Terminal command

```sh
cd /Users/nomadm/Projects/tracekit-main/.issue585-release && sudo /usr/bin/python3 -I docs/operations/issue-585/local-setup-20261221/install-local.py && /usr/bin/python3 -I docs/operations/issue-585/local-setup-20261221/private-tls.py
```

The first prompt is the existing Mac sudo password; the second is the existing Supabase postgres password. Neither goes into chat, tool stdin, shell history or public receipts. No password rotation, new DB login or provider permission. Root installer has fixed paths and hash-pinned bytes; no overwrite/reinstall. All inputs are checked before writes. It copies existing psql bytes under the root-owned local trust directory (does not change Homebrew ownership); its existing shared-library dependencies remain within the trusted administrator boundary. It installs only the disabled23-file template; no fresh cutoff SQL is generated. It runs only psql --version and offline CLI inspect. Root/bootstrap enabled:false; STOP/catalog fields remain null and cannot authorize execution.

Private TLS helper requires an interactive owner Terminal, refuses an existing passfile, writes0600 using a non-echoing prompt and runs one read-only identity/SSL query with default_transaction_read_only=on. Failure retains private evidence and stops without retry or fallback. No output contains the password. Expected identity postgres/postgres OID16384 and SSLtrue. Receipt /private/tmp/tk585/authenticated-tls-receipt.json. Root receipt /private/etc/tracekit-owner-release/setup-receipt.json. After the command, Codex verifies all installed hashes/custody and runs the accepted read-only catalog SQL; writer_hold=false is expected before separately authorized Grant P and must never be called a passed publication preflight.

## STOP: actual blocker, no new infrastructure request

Recorded custodian is Anthony via existing nomadadmin/controller authority, host nomad-agent-01, path /etc/nomad-control/STOP. Current connected controller dashboard emergency_stop=true. Mac local marker absent; this is NOT authority. Existing SSH inability is recorded; not repeated. Remote file metadata has not been freshly observed. No claim of fresh remote file inspection.

Owner must confirm applicability/handoff; proposed JSON is not an accepted STOP contract. If STOP applies to this manual operation, publication stays blocked. If its actual documented scope permits manual recovery separately, bind that precise owner/custodian decision to a root-owned contract before final signing. No implicit exemption/clearing/replacement, relay daemon or second human. The accepted adapter requires the confirmed authority host to match execution host; this must be an explicit handoff rather than silently replacing the remote authority with an absent Mac file. If that cannot be established without changing accepted semantics, stop and report the exact incompatibility.

After private setup and confirmed STOP contract, bind actual read-only catalog fingerprint, exact final24-file cutoff artifact, root config, nonce, immediate<=1hour window, current immutable deployment/rollback targets and stage/hold evidence in final Grant P. Do not mint an expiring grant now while the required password and STOP handoff are pending. Final operations remain those in ../grant-p-preparation-20261221/README.md, with source/deployments/cohort unchanged.
