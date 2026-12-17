# Issue 585 consolidated approval package — blocked inputs, no grant requested

This package is not submittable for release approval. No SQL, deployment, hostname change, writer release or STOP change is authorized by it. The two operator actions below supply missing evidence; they are not production release actions.

## Fixed identities and executed evidence

- Tested application: `bde346478a1cfd5233e3f54973273b15698752ca`, tree `a43dd4e6b5ece86540c58753e01ef55498c1ea95`.
- Frozen Amendment 2 tree: `e8a938bf34ba30a89566fc6d1a50c15c8672e87e`; archive SHA256 `b92daee449cae2de301ba90d042f14c7d40df3e7d69768149fff0c046e8ae23b`.
- Additive unseeded migration: `supabase/migrations/20261211200000_business_context_publication.sql`, SHA256 `7349a4aa5d46f4f96ca38fe1af3e349b2797d26fac968ab11d6516da743ae1fd`.
- Developer application replay: 326/326, ten stages including production build PASS. Separate batch operations tests: 14/14 PASS. Logs are retained unedited under `evidence/`.
- Independent migration/producer/application acceptance: NOT RECEIVED. WS022 must issue ACCEPT/AMEND/BLOCKED after actual native execution and focused source review. No developer test is called independent.

## Two existing-operator evidence actions

1. Host custodian runs the read-only discovery command supplied in the conversation in the existing authenticated `nomadadmin` session, and returns matching installed wrapper/unit metadata. The known controller launcher uses UID 65534, its CLI service uses nomadcodex, and its sole registered assignment is pilot-docs; those are not the 981:975 reviewer runner. Do not start a service, change STOP, create a runner or use ordinary sudo-u for the suite. Once the actual existing confined invocation is identified, stage the exact WS022 script SHA256 `57f3a8cbf22238164b43919e829cd5aa44ec7834773c93962ec540feda6881a7` through that authorized method. WS022 receives the actual sealed logs/receipt checksum. The source archive is already in custody and is not transferred again.
2. Existing private Storage operator executes the single read-only batch below in its existing authorized environment. Never paste credentials into GitHub/chat. It uses existing `SUPABASE_STORAGE_API_KEY` + `SUPABASE_STORAGE_BEARER`, or existing `SUPABASE_SERVICE_ROLE_KEY`; no secret lookup, creation or grants. Default mode also uses the operator's existing libpq/PGSERVICE connection for before/after metadata reads, with PostgreSQL read-only mode forced.

```bash
cd /private/tmp/tracekit-585/implementation
/Users/nomadm/.npm/_npx/fc23813621ce8aaa/node_modules/node/bin/node \
  --import ./ui/node_modules/tsx/dist/loader.mjs \
  scripts/verify-stem-historical-batch.mts \
  --output /private/tmp/tracekit-585/stem-batch-private-receipt
```

That directory must not already exist. The script starts with 106655/1560775 and 106647/1560776, then automatically checks all other prequalified records; it does not fetch pilot 100861 or its identity object. It makes authenticated GETs only to the fixed project's exact retained object paths, follows no redirects, limits each object to 2 MB, keeps payload bytes only in bounded memory, prints no contacts/credentials, writes sanitized receipts mode 0600, and never publishes. It excludes failed source runs, tests, cancelled orders, tenant/source conflicts, ambiguous/shared customers, duplicate identities, bad bytes and records changed during retrieval.

If the Storage operator has no existing libpq access, append `--metadata docs/operations/issue-585/historical-batch-current.json` to use the committed sanitized snapshot. This needs no database credential; its receipt explicitly says `current_metadata_rechecked:false`. Codex must then rerun the committed read-only metadata query through the existing connected SQL channel and reject any changed per-row guards before that receipt can qualify a current cohort. Do not create access to make default mode work. An existing private local object collection can instead be used with `--offline-root PRIVATE_ROOT`; no network is then used.

Actual attempted execution in this process stopped before any GET: existing Storage credentials absent. No additional private object was retrieved. Current exact metadata: 245 candidates ; 159 prequalified orders / 156 people / 308 distinct objects; exclusions: 47 tests, 24 failed order runs, 13 unqualified identity proofs, 1 cancelled, 1 closed pilot. These are NOT verified eligibility counts. Byte-verified additional orders/people 0/0; approved mutations 0. The output receipt supplies the exact final per-row manifest and counts after real bytes are verified.

## Consolidated release operation, after evidence is complete

Fixed target: project`uoeosoiegatlqtzemsfv`, Cloudflare account`d1517c73e346286969b2ca57d7af7abf` Worker`tracekit-api`, Vercel project`prj_vHEklwWR4NABtKnmlasXrDNbudfH`, hostname`app.trace-kit.io` only. No companion source change is proposed. Exact immutable candidate Core/UI IDs do not yet exist because deployment is unauthorized. They must be bound before requesting a traffic grant; no unspecified target is approvable.

Route scope is exact organization`8f6bb14b-2126-49b8-bfdb-c60edbc3549b`, account`4dcad1a0-48af-4c5c-8b32-15c1c89ccd1d`, connection`4e644c93-7839-4a82-8470-1c6f25825f26`, provider account`e7c2b1e5-8465-4341-8f8c-89bc05cca367`, context`stem-labs-8f6bb14b`, Next29 sales only. Shopify fulfillment remains intact; no second sales route, Journey/event, Commerce Profit/COGS grant.

Proposed UTC window: 2026-12-18T09:00:00Z–10:00:00Z; proposed forward cutoff 09:00:00Z. Neither is authorized. The final route-authority digest must bind accepted code/migration, exact verified cohort and preimages, immutable deployment IDs, named existing operators, UTC window/cutoff and holds. It cannot be computed honestly while those inputs are absent. Earlier-created or earlier-order-timestamp records require separate historical proof; a new ingestion timestamp does not make them forward-eligible.

Sequence selected: **host first**. Existing serving deployment has a matching shared scope-validator content identifier, but complete active-route behavior is unproven. Do not activate a route while it serves. Install the exact additive unseeded schema after current catalog/ACL/trigger preflight and independent acceptance; routes remain 0. Deploy compatible immutable Core and protected UI; validate before switching only the application hostname. Accept the explicitly approved temporary empty state while routes remain 0. Only then activate the exact route/cohort transaction with writers held. No route-first shortcut.

Enforced holds must cover all three existing schedules for this connection, Vercel webhook runtime and privileged manual ingestion. Current observed schedules: subscriptions`25690c9f-e251-4716-b75f-3b8f789a7a48`, orders`5cd312a5-8905-4fbc-a748-b79030a21e58`, disputes`e03a8074-049b-4cda-9388-c8b670d47bff`; all 3 enabled, no leases, no queued/running runs at 05:42:44UTC. These are observations, not an enforced hold. Future exact owner-authorized changes disable these 3 schedules, preserve activation states/preimages, set existing `TRACEKIT_NEXT29_WEBHOOK_RUNTIME_ENV` to a nonmatching fail-closed mode in serving/protected environments, verify 404 ingress, and drain to two stable zero-inflight observations. Core maintenance mode alone does not stop Vercel handlers. Resumption restores exact preimages only under the final grant. Do not enable concurrent webhook processing while the accepted scheduler canary guard requires disabled schedules; scheduled Next29 order ingestion is the selected automatic path.

For a verified final cohort of N orders / M people, database mutation inventory is:one route insert plus one activation update on that same row, N historical approval inserts, N context updates from exactNULLpreimages, N publication inserts through the unchanged RPC, zero people/mapping/evidence/run writes, zero Journey/event/finance writes. Actual N/M remain 0/0 pending bytes; no cohort DML is generated or approval requested now. The future transaction must lock the exact scope, reject existing routes/publications/approvals or altered full preimages, verify all order/mapping/evidence/run/person/identity/membership guards and unchanged source multiplicities, require every RPC result true and exact final row counts, then atomically commit. A partial or unknown result stops; no blind retry.

Before any commit, store exact sensitive rollback preimages privately and capture transaction-returned postimages. Never publish raw people/order rows. Rollback: hold/drain writers; disable the activated route (retain sticky marker); restore exact publication/approval/order preimages with postimage CAS; preserve people/mappings/evidence; verify database state; restore full immutable Core version/bindings, then only the application hostname; retain additive schema. Alias-only rollback is insufficient.

## Immutable rollback and acceptance

Read-only current provider observations supersede old notes:

- Core`tracekit-api`: version`9d782887-c00a-4799-a772-b5f3ead0518f`, 100%; deployment`e1955c47-2b78-4017-bf2a-4ed8a1634195`.
- Companion`tracekit-continuous-runtime`: version`a26c12df-0922-4da6-baac-1ea1d3dd2f9f`, 100%; no change proposed. Core's service binding points to its production environment.
- Vercel`dpl_FWCkRWM6LihXNjEK2zzU1hQ8uYbE`, serving`app.trace-kit.io`. Preserve all other aliases.

Revalidate these identities and bindings at the execution window. Source-history retention checks found no deleted main files, no missing 103 literal Core paths, no removed exported runtime symbols in changed API/UI library files. This is bounded static retention, not complete semantic equivalence; the documented ours bridge itself proves no integration behavior. Main merge could trigger automatic deployments, so merge remains unauthorized.

Protected acceptance must use actual authorized client and signed Admin View, not synthetic fixtures:customer/order lists and details agree across Home/Mission Control; totals reconcile to verified rows; supported financial metrics reconcile to retained qualified evidence; unavailable metrics stay unavailable; ordinary/Orders Only/private financial restrictions and foreign direct APIs deny; A→B→A responses remain fenced; Shopify fulfillment does not duplicate sales. After separately authorized writer release, an eligible real newly synchronized order must appear without manual publication, replay or dummy purchase. Actual Mitch login/relogin is mandatory and cannot be replaced by Admin View. No current hosted/PostgREST/concurrency/native-browser/real-client PASS is claimed.

Final missing inputs for ONE owner grant: WS022 acceptance; verified current cohort receipt; exact reviewed DML/preimages/counts and authority digest; candidate Core/UI IDs; named existing Supabase/Cloudflare/Vercel operators; agreed UTC window/cutoff; enforced holds; protected acceptance; authorized emergency-stop custodian decision. Controller remains`emergency_stop=true`; it is not reset or bypassed. Do not ask the owner to approve blank entries.
