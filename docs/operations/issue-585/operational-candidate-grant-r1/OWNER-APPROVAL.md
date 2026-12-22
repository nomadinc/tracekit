# Minimum next grant — inactive helper and one protected UI candidate

Source commit c9b4af1381dfe743f506e16d0e2f52485040d29d contains only the two targeted shared operational corrections and focused evidence. API/Core source tree is unchanged from the accepted 9631c339 candidate, so no Core build/upload is needed. All accepted customer/onboarding, publication kernel, rollback, migration and cohort components remain preserved.

Approve the exact request/package checksums below, effective immediately upon recorded approval for two hours. This creates one unused function (EXECUTE only for existing service_role) with one migration-ledger record and one protected production-target UI candidate without assigning any domain or cron. The corrected signed webhook requires the new function and explicit production setting. Old immutable candidate configuration cannot be changed in place; this single replacement candidate is necessary.

Use the existing verified postgres direct TLS service and private password file; no new credentials. Fresh preflight must confirm exact project/operator, expected old scheduler function, helper/ledger absence, source/schema ownership and source row state. Execute install.sql once; its function and ACL/ledger changes are one transaction. No business rows are touched. Record identity, exact SQL hash, backend/outcome and function/ACL/ledger poststate. Uncertain result => read-only reconciliation only, never retry.

Export exactly the source commit to an isolated private build directory; verify git UI/API tree identities. Use the exact Vercel argv in vercel-command.json, existing project identity and auth. Preserve all existing configuration/secrets. Fresh readback must show same Current, production/preview aliases and five cron targets before/after. Record returned immutable candidate deployment ID, URL, source, protection, final build status and environment overrides. No actual provider event or scheduler trigger is sent to this staged candidate. The existing runtime-readiness row must remain empty, so the new production-configured webhook remains inert (404) until separately authorized final activation.

No traffic/hold/publication permission is included. The source installation command, only after preflight and approval, is:

```sh
PGSERVICEFILE=/private/tmp/tk585/pg_service.conf PGPASSFILE=/private/tmp/tk585/pgpass /private/etc/tracekit-owner-release/bin/psql -X --no-password -v ON_ERROR_STOP=1 service=issue585-admin -f docs/operations/issue-585/operational-candidate-grant-r1/install.sql
```

Then the final publication/cutover grant must bind the actual READY candidate ID, any exact necessary callback URI, fresh authority/cutoff and 158 source guards, current schedule preimages, exact temporary holds and separately signed private grant. It is prepared in publication-successor.json and is NOT executable authority. This avoids asking approval for an unidentified deployment.
