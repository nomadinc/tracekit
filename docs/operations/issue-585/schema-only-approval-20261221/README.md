# Next owner operation — accepted UNSEEDED schema only

**PENDING explicit owner approval. No production mutation performed by this preparation.** This is the smallest executable next step, not approval for a live release.

Request issue585-unseeded-schema-20261221 SHA256 **32bf746f2c200ec985b5b2902d58145b8bd02ec1c3017e0de35eb74a214b0190**.
Actual preparation window **2026-12-21 17:01:02Z–19:01:02Z**; immediately effective for two hours.

## Exact approved-source candidate

migration.sql is a byte-identical copy of supabase/migrations/20261211200000_business_context_publication.sql, SHA256 **7349a4aa5d46f4f96ca38fe1af3e349b2797d26fac968ab11d6516da743ae1fd**. Source baseline6bfa1e3cc6fe8e530817d5ad3ff2090bfeabc62c unchanged.

Execution after separate owner approval: existing connected Supabase apply_migration, projectuoeosoiegatlqtzemsfv, name business_context_publication, query=EXACT migration.sql bytes; one attempt. Existing trusted postgres16384 is schema operator, current_user=session_userpostgres; Anthony owns the operation assisted by Mac Codex. Permit authority/publication runtime credentials are not involved. Provider migration bookkeeping may create ONE metadata row; record the actual provider-assigned version/name/SQL receipt. Do not claim it uses local filename version20261211200000 until observed; no registry renumbering/repair is included. Do not run broad db push or other pending migrations.

Expected DDL:4new empty tables,9security-invoker views,2security-invoker functions,2explicit indexes,1route latch trigger,10FKs plus their normal internal FK triggers/constraint indexes, exact accepted ACL/RLS statements. Parent-side internal FK triggers on referenced source tables are expected DDL effects; existing source business rows are not updated. Expected business DML0, route/approval/publication/journey-record rows0. Existing service-role grants explicitly present in the accepted migration are included; no new source UPDATE/MAINTAIN or release/issuer privilege grants.

The migration includes inert Journey schema objects because it is frozen accepted source; no Journey/event records, routes or producer are authorized. No source redesign or migration rewrite.

## Actual readiness

read-only-evidence.json captures production observations at16:55–17:00UTC:
- Exact four OIDs release58205502, lock_owner58205504, permit_writer58205506, permit_operator58205508; inactive flags/settings unchanged; exact five-edge graph; noCLI/incomingpostgresmembership.
- Databasepostgres,PG17.6, ordinarypostgresCREATEROLE/BYPASSRLS, database/publicCREATE and source GRANT/ownership authority; pg_monitor/read_all_stats and12/12visible backend starts.
- All12source relations owned bypostgres; no partitions/inheritance; required columns present; order-read-model rowtype/fields present; three candidate-row uniqueness guards valid/ready/immediate; composite personFK validated/nondeferrable with all4internal triggers enabled.
- Required context/provider composite unique targets and source PKs present.
- Publication tables/views/functions absent; private tracekit_issue585_lock schema absent. Therefore routes/records are **not installed**, not a counted empty installed system.
- Existing migration ledger has no matching version/name.
- SQL channelTLSv1.3; credential-free direct db.uoeosoiegatlqtzemsfv.supabase.co:5432 handshake validates hostname/chainTLSv1.2, pinnedCA700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7. This proves transport reachability, not existing direct administrator-password custody.

The accepted ordinary-postgres private installer (SHA973ef081afc979995ae1ba00af9611e5d186b755448b7583fda8289948acbf43) needs these publication tables first. **It is excluded from this request.** No second accepted-source review is requested.

## Execution, abort and postcheck

After explicit approval verify every package checksum, actual UTC and exact signed/recorded owner request. Refresh catalog-preflight.sql/source-preflight.sql, role-boundary-check.sql and preflight-additional.sql plus fixed role-OID bindings. Require all migration targets/functions absent, exact existing role graph/OIDs, schema/database CREATE, expected tenant/source/FK/index state and trusted current/sessionpostgres. Compare source metadata to captured baseline, stopping on drift. Run SELECTs separately so the tool does not hide earlier results.

Seal a private intent with SQL/request/operator/baseline hashes BEFORE dispatch. Apply the exact migration once. Do not invoke either publication function as a smoke test. Afterward execute post-installation.sql and re-run role/access checks; inspect all definitions/indexes/FK trigger states/ACLs against exact submitted SQL. Require4empty RLS tables,9security-invoker views,2invoker functions owned bypostgres,10validatedFKs, expected indexes and latch trigger, no PUBLIC/anon/authenticated data/RPC access, exact service grants, no source-policy change apart from required new parent FK triggers. Capture all generated OIDs and provider migration version/name. Check all four NOLOGIN/PASSWORDNULL roles and the five-edge graph unchanged; no private controller schema. Preserve administrator access.

A success response without exact poststate/ledger proof is insufficient. Timeout/error/partial outcome means UNKNOWN/read-only reconciliation and no blind retry or SQL fallback. New objects appearing since preflight also abort before dispatch.

Before commit normal PostgreSQL transaction rollback applies. After successful empty installation **leave the additive schema inert**; no DROP/CASCADE/uninstall is authorized. Unexpected ACLs, seeded rows or missing ledger require a separately scoped correction, never automatic mutation.

Credential activation/renewal (including expired Grant1A VALIDUNTIL), private broker/controller installation, host operations, scope/route creation, signed manual release contract, deployments, writer holds and STOP disposition are separate owner decisions. Grant1A expiry alone does not require role recreation. NoMitch functionality is claimed from empty schema installation.

## Exact owner authorization

> I authorize request issue585-unseeded-schema-20261221, SHA-256 32bf746f2c200ec985b5b2902d58145b8bd02ec1c3017e0de35eb74a214b0190, on Supabase project uoeosoiegatlqtzemsfv during December 21, 2026, 17:01:02–19:01:02 UTC. Anthony, assisted by Mac Codex through the existing authorized postgres migration channel, may apply the unchanged migration SHA-256 7349a4aa5d46f4f96ca38fe1af3e349b2797d26fac968ab11d6516da743ae1fd once as business_context_publication, including its provider migration-history record, after fresh prechecks. Verify empty publication tables, exact ACL/RLS/catalog and preserved inactive roles/administrator access. No routes, credentials, private controller installer, deployments, publication or STOP changes are authorized. Stop on drift or uncertain outcome; no blind retry or fallback mutation.

