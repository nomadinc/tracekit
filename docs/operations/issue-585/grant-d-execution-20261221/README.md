# Grant D actual execution receipt

Owner approved request`issue585-compatible-candidates-20261221-r1`, request SHA256`998e28307d1c8046478a2064703ed38c71f8c10af496f57f41bbefed5fe18685`, package SHA256`f20c926109e3138e2e1d6ab08a98d030ad4164946198448c05a585c02342a864`, accepted source**9631c339e40e82d3b54a58e9b5ee7c683aa3bc40**. First recorded processingUTC20:05:08Z; authorized two-hour window ends22:05:08Z. All four mutating operations completed20:07–20:17UTC on December21. No mutation was retried. Independent source acceptance is WS-022 comment7924835840; no new general source review was performed.

| Authorized operation | Actual result |
| --- | --- |
| Inactive onboarding SQL, once | Committed ledger**20261221200721 /commerce_publication_onboarding**; exact SQL SHA256`8a4a7bea3e09e601b3f2a2ab58d288097b04fafae1f7b8a5decb5bcfda05fcc7` |
| Protected production-target UI, once | **dpl_GGRza8XMAPVZebFJSK5u4eXfHk4V**, READY/STAGED, `autoAssignCustomDomains=false`, source9631c339e, Node24 |
| Normal inactive Core, once | **1e7faf50-ae89-44c6-97b6-2496b7059d7d**, exact reviewed bundle and preserved binding values |
| Held inactive Core, once | **f583da46-f31b-4099-b7ec-2cf180775b3b**, only its inactive manual-gate value differs |

Protected UI: **https://tracekit-1u9l3bjn6-tracekit.vercel.app**. No production domain points to it. The live app/production target/cron target remain**dpl_FWCkRWM6LihXNjEK2zzU1hQ8uYbE**. Project protection and global ignored-build rule are unchanged. The provider's generic`aliasAssigned:true` completion field does not indicate a custom hostname move: actual`readySubstate=STAGED`, custom alias listempty, auto-assignmentfalse and live hostname/current production target are independently verified unchanged.

The SQL postchecks prove three empty tables owned bypostgres, RLSenabled, serviceSELECTonly/no table writes, restricted serviceRPCEXECUTE, PUBLIC/anon/authenticated ACL entrieszero, exact accepted function bodySHA`edaa3588b1e772ce09fce80ea0ab7e88ec9e1c67320d633f8f0ad3609e1d6de4`, four validated FKs and ready/valid unique financial-origin index. Existing four inactive roles/OIDs/five-edge graph and administrator access preserved. Publication routes/approvals/orders/journeys and all onboarding rows remainzero after protected probes. The existing three Stem schedules remainenabled/hourly/unleased; no writer hold or readiness activation occurred.

Core still serves**9d782887-c00a-4799-a772-b5f3ead0518f at100%**, deployment`e1955c47-2b78-4017-bf2a-4ed8a1634195`. Its full version metadata/configuration digest remains`20690e638cf931fed585640d284d6e0b11845366b749763c92ce3e449bf9c4e2`. Continuous runtime stays**a26c12df-0922-4da6-baac-1ea1d3dd2f9f**. Final reads verify unchanged serving configuration, domains, cron, queue settings and disabled worker subdomain/previews. Both inactive candidates use bundle SHA256`a03afae75114f92f8adf988ff87a3057714a38b4901c2b6d8a2cfbe9751b3d83`.

## Initial Core observer stop and exact reconciliation

The first upload returned exit0/new versionID. The strict whole`GET /settings` hash observer initially stopped on`LIVE_CONFIGURATION_OR_TRAFFIC_DRIFT`. Its original outcome is retained. Read-only reconciliation proved the ONLY changed key was the new version's tag/message annotations returned by that endpoint; actual serving version metadata, traffic, bindings, runtime and schedules were identical to prestate. No upload was replayed and no fallback mutation occurred. Only after that proof was sealed did the second separately authorized upload run. `GET /settings` now describes the latest held draft's bindings/annotations; it must not be mistaken for the deployed version's maintenance flag. The actually serving version remainsunchanged with gatefalse; heldtrue is inactive. Full initial outcome, reconciliation and final provider evidence are included.

## Protected observations and precise remaining block

Using an EXISTING automation bypass (no key/share-link creation): signed-out page200; unauthenticated onboarding API307toWorkOS; empty unsigned request to the explicitly disabled reviewed webhook returns404`webhook_runtime_unavailable` before processing. Subsequent database counts remainzero. OAuth state, cookies, bypass secrets and query strings are withheld from public evidence.

The real WorkOS authorize endpoint redirects to**`/redirect-uri-invalid`**. Protected login is therefore not accepted. Exact required future owner-authorized allowlist addition: **https://tracekit-1u9l3bjn6-tracekit.vercel.app/auth/callback**, existing client**client_01KZ1RW7ZH5X45Y1A8M3YAYDP5**. No WorkOS client/key/environment/redirect was changed here. Mitch's actual authenticated list/detail/report/new-order acceptance is not yet performed and his beta is not declaredfunctional.

Existing OAuth sessions renewed normally using their existing refresh state; no new account/key/database credential or permissions were activated. The initial local Vercel read403was resolved by its standard existing-session refresh before any deployment attempt. Both migrations and deployment actions remainone-shot, not retries.

The158orders/155people/87exclusions cohort is unchanged and unpublished. No Storage download, traffic switch, source-data mutation, account permission change, private installer, credential activation, schedule/STOP modification or merge occurred. The accepted inactive DDL and staged provider artifacts are the complete authorized production changes.

See `../grant-p-preparation-20261221/` for exact next immutable targets, affected-row/capture/rollback requirements and genuinely unbound final-authority prerequisites. The owner selected a minimal offline Mac path correction; its six tests and source pins are in`../mac-bootstrap-path-20261221/`. That change requires bounded review of the path selection only, not renewed Core/UI deployment or review of closed findings.
