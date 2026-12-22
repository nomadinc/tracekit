# Payment + Customers/Orders coordinated release preparation

Prepared 2026-12-22T17:39:07.795615+00:00. **No production operation executed.** Prefer coordinated Release B: all three provider implementations are accepted. Independent Release A remains available without NMI. Sources are overlays on accepted Customers/Orders, not replacement trees.

| Scope | Exact integrated commit | Tree |
|---|---|---|
| A: PayPal/Stripe + C/O + staging transport | 6416668b4b43392fdddabdcdf5b3e26d09a209d3 | bd60cd1f42d49722f44a990f00d22abe4adb15d1 |
| B: A + accepted NMI + staging transport | 8120c658c47fb880cb7f365670be65ab78126424 | 9932e9d8ead7bdc774282b251181ce5a83286f0d |

Both preserve7d8b ancestry and all pinned accepted C/O/release files. Only the five-file server transport/release-test delta need a **bounded delta disposition**; accepted provider/historical/security findings remain closed. [Source identities](source-identity.json), [migration whitelist/envelopes](migration-plan.json), [sequence/recovery](sequence-and-recovery.md), [client instructions](client-acceptance.md), [owner statements](owner-approval.md).

New integration results: A payment23, client182, context18; B payment31, client182, context12; transport/scope42 and exact-order16 PASS. Both production types/Node24 UI builds PASS; one compiled Core reused after64 reachable repository files compare equal. Existing accepted native8/19 and234-migration rehearsal are reused, not rerun; no accepted SQL bodies changed. Existing known financial/Commas exceptions stay bounded. Actual protected and client acceptance remains NOT VERIFIED.

Fresh read-only state: UI9Ti/f8bc, Core1e7 at100%, five unchanged cron targets; schema SHA256 d7ba829bb03e18a38a08a0ad13ce876c9779a4be63f3ce8f1495be7edb6b8622,228 ledger entries. Twelve NH payment connections retained; zero new shared connections. Required production environment names are present; values not exported. Release A has2 pending migrations; B has3 additional (5total). Do not deploy all repository migrations because older separately installed publication files have different ledger names.

Remaining prerequisites: narrow transport/integration review; existing Cloudflare administrator's preview-only Access setup/authorization (current OAuth cannot establish Zero Trust admin); exact staged provider IDs/schema readback and two actual clients' mandatory pre/post acceptance; explicit owner staging and promotion/normal-client activation grants. Access protects only version URLs for this Worker and never production routes. The channel uses production bindings, so only read acceptance is allowed. No public preview or0percent workaround.

No global hold is planned. First migration's accepted nonconcurrent index/ALTER requires brief payment/schedule table locks (currently32.5MB payment table);2s lock and30s statement limits fail closed. Preserve legacy statuses and paused controls. Unknown outcomes require exact read-only reconciliation, not retry. Retain additive schema during recovery.

Expected operator time once prerequisites/actual clients are available: roughly20–40minutes for protected setup, one hosted UI build, acceptance and cutover. Initial credential verification is typically seconds/minutes after authorized promotion; bounded history and natural sync depend on provider volume/limits. PayPal reporting can lag3hours; no promise of complete economics or Dashboard Ready. Original FDCS intake remains 2026-12-22T12:13:47.936000+00:00; elapsed recorded in source-identity.json, not reset.

Safe credential replacement is truthful: NMI access has the documented disconnect/new-binding model; PayPal/Stripe in-place shared replacement is NOT VERIFIED and not invented. Initial accepted connectivity can proceed; full lifecycle acceptance is not claimed until that item is demonstrated.

Final mandatory test command now includes both protected transport suites: **182/182 per release variant**, retaining the50 Mission Control group. The six native installation-envelope tests and six package-rendering/negative tests also pass. No unchanged234-migration rehearsal was repeated.

Read-only17:46:57UTC controls confirm commerce_scheduler enabled in both positive-control organizations; no organization-control write is required. Existing per-connection pauses and permissions remain authoritative.
