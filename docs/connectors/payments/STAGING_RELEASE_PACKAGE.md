# Payment providers — consolidated staging and release package

**CURRENT EXECUTABLE SUCCESSOR: a8fef17102050080c58ed7236b31222e04ec4bca**, correcting P-P01/P-S01/P-A01 from exact73c94695a. Bounded successor review pending. [Before/after native evidence](evidence/review-successor/README.md). Previous88b6/73c packages are superseded and must not be staged. The existing full-schema rehearsal below is inherited evidence: no PayPal/Stripe SQL changed. Current API23/23, UI8/8, native8/8 and typecheck PASS. The independently classified financial assertion remains nonblocking for connectivity.

Do not deploy this older whole application tree over the forthcoming Customers/Orders release. Final integrated release must preserve **7d8b1391bf928df07b802e547632343f9f1ab906**, including negotiated exact-order projection and complete immutable Core/UI/schema + identical client/context pre/post Mission Control gates. PayPal/Stripe source and activation remain independent of NMI. Freeze combined scope before any candidate creation. No deployment, merge, live import, credentials or STOP change is authorized by this package.

Prepared offline from `21b779a1c`. **No production migration, credential activation, deployment, live import, branch merge, WorkOS mutation or STOP change was performed.** This package is reviewable preparation, not execution authorization. [Pinned receipts and hashes](evidence/staging/manifest.json).

## Independent activation dispositions

| Provider | Candidate and disposition | Supported activation scope | Remaining gate |
| --- | --- | --- | --- |
| PayPal | **a8fef17102050080c58ed7236b31222e04ec4bca**, `assess/shared-payment-staging-20261222`: executable correction, bounded successor review pending | Tenant-authorized account connection, encrypted credentials, history, automatic ingestion and supported reconciliation observations | Bounded WS-022 disposition, separately authorized deployment/callback registration and normal-client live proof. Three-hour reporting delay remains explicit |
| Stripe | Same corrected executable candidate: successor review pending, independent of NMI | Restricted-read account connection, history, scheduled principal/actual-fee observations and scoped replay protection | Same scoped release/live gates; unsupported sources/currencies remain unavailable |
| NMI | **Historical ec31851c / package8de05777 — AMEND/HOLD**, `feature/nmi-merchant-key-onboarding`: requires the separate existing keyed-contract/XML/context corrections; not a release candidate | Normal merchant private security key + portal Gateway ID claim + explicit merchant confirmation; multiple accounts, encrypted reads, historical/incremental ingestion. **No partner/reseller access required** | NMI-specific bounded assurance review and authorized live Query-permission proof. Merchant ownership and canonical financial publication remain pending for standard profiles |

The NMI candidate is a regular descendant of the frozen PayPal/Stripe candidate and uses the **same** tables, services, Classic importer, host, schedules and UI. It is not a replacement architecture. PayPal/Stripe can activate first; neither NMI identity qualification nor comprehensive economic reporting is a prerequisite. The NMI extension can follow through an additive migration and compatible UI update. The Core entry point is unchanged by that extension, so its prepared Core artifact can be reused.

**Do not deploy the earlier `21b779a1c` migration copies.** Full-schema rehearsal found a missing lease-heartbeat contract; corrected, hash-pinned copies are included in these candidates. Original assessment, Stripe, PR #586 and main branches/worktrees were preserved. `feature/shared-payment-providers` remains the coordination/history branch; use the serving-source candidates above for release preparation rather than blindly deploying its older baseline.

## Serving-release and PR #586 compatibility

Read-only observations pinned the current UI to `dpl_9Ti7Vf12pUfWJgU37eYcETEQYg7g`, host `tracekit-fhx9yke3d-tracekit.vercel.app`, recorded source `f8bc5d4dec90f94a0610fc0b7585baf36fed2cb7`. This CLI deployment's Git metadata is provenance, not independent verification of every deployed file.

Cloudflare read-only metadata still identified Core deployment `71386d78-3e6a-4005-af09-48f5259b910c`, version `1e7faf50-ae89-44c6-97b6-2496b7059d7d`, at 100%. That is the immutable version assessed previously, with accepted downloaded bundle SHA-256 `a03afae75114f92f8adf988ff87a3057714a38b4901c2b6d8a2cfbe9751b3d83`. Its recorded Core source `9631c339e40e82d3b54a58e9b5ee7c683aa3bc40` has an identical `api` tree to UI source `f8bc5d4d`.

PR #586 was first observed at `add1507934`, with identical Core/UI/schema/workflow application files to the serving source. It advanced to **e5ae1536607c142a68ff5ffed54fc93273dc6d75** during preparation. Its subsequent application-tree delta was a test command, mounted outage/recovery tests and a test-only CI workflow. Those exact changes are preserved in the staging candidate. The mandatory applicable Mission Control group passed **50/50**. Refresh drift before actual authorization; this observation is not permission to merge PR #586.

The payment overlay had two source overlaps: Core `index.ts` and Connections overview. Core received only the existing bounded legacy-payment admin fence. Connections retained serving behavior and added the shared panel; a comparison after removing that import/render matched serving content apart from whitespace. No WorkOS middleware/callback, publication-kernel or commerce-authority rewrite was introduced.

PR #586's incident receipt records intermittent Supabase Data API availability and a later 503, without a proven infrastructure root cause. Do not treat transport failure as an empty account or zero financial totals. The payment panel now has explicit list-loading failure and Retry states. Healthy backend responses and normal existing-account Mission Control checks remain live acceptance prerequisites; no production outage fix or rollback was attempted here.

## Full-schema rehearsal and demonstrated corrections

Both payment migrations replayed against the **entire 231-file application migration chain** on isolated PostgreSQL 17, based on the serving/PR #586 schema. There were **189 application tables, one rehearsal ledger table, and 204 public functions**. Earlier progress messages counted the test ledger as an application table and misstated the file count by one; these pinned counts supersede them.

Docker was unavailable. Storage bucket/object catalogs and cron scheduling contracts were explicit **inert host fixtures**; cron never executed a job. Supabase API roles/default ACLs were represented, including its existing non-superuser service role's RLS behavior. No application RLS-bypass function was added. The historical M15 prerequisite fixture remained test-only. This proves application DDL, constraints, policies, grants and function execution; it does **not** certify hosted Storage, cron delivery, production migration-ledger convergence or live client authentication.

The real-schema proof exposed and corrected:

1. `commerce_sync_schedules_lease_check` requires owner, expiry and heartbeat together. Claims now set all three; commits/failures clear all three. The actual constraint was added to focused regression fixtures.
2. Canonical payment corroboration now respects PR #586's existing `tracekit_financial_published_orders` boundary. Unpublished 29Next orders cannot appear through the payment report, even if a raw same-context financial row exists.

The full-schema native proof ran as the real service role: two tenants × two merchant accounts per provider for PayPal/Stripe, eight scoped observations, eight replay denials, eight existing canonical-event corroborations and eight unpublished-29Next denials. Twelve pre-migration synthetic NH-style connections/accounts/bindings/configuration preimages and a legacy financial row remained identical. **Payment imports and links originated zero monetary rows.** Canonical fixture rows were inserted by the test, not by the payment pipeline.

The optional NMI candidate separately replayed **232 migrations** on the full application schema, with **205 functions**, then proved four normal-key access accounts across two tenants, provisional identity, financial holds, foreign-key/legacy-claim denial and self-service claim correction. Its inherited PayPal/Stripe native proof also passed.

## Shared financial publication: implemented slice and limits

Qualified payment evidence corroborates existing `conversions` events through existing `commerce_source_mappings`, audit services and permission-projected reporting. It checks tenant, account, context, canonical order/publication eligibility, exact processor account, immutable reference, kind, amount and currency. A fee needs its own event identity; a parent charge is insufficient. Concurrent confirmations converge. No new reporting engine, sales row, financial adjustment, revenue or profit rollup is created.

29Next remains Stem Labs' sales authority; Shopify remains fulfillment. New unmatched refund/fee/dispute origination still requires verified source authority and exact cross-source financial-fact identity. It remains unavailable rather than guessed or duplicated. **Dashboard Ready stays false.** That is an economic-publication limitation, not a reason to delay supported credential connectivity and ingestion.

The serving-source API run is **206/207**, with one `null` versus `-10` expectation in `financial impact keeps ledger types separate and calculates signed net totals`. The identical failure was reproduced on untouched serving financial source (**21/22** cases). The NMI extension is **210/211**, including four new adapter cases, with the same sole baseline failure. It is not presented as a passing suite or silently waived. WS-022 should record its bounded applicability/disposition; no unrelated financial rewrite is included or required by this package's connectivity scope.

## NMI: normal merchant-key solution

The owner clarified that individual merchant keys are available, not partner/reseller access. Normal onboarding therefore does not depend on partner APIs.

The [Classic Query contract](https://docs.nmi.com/reference/query) supports the existing security-key reader; its documented profile does not guarantee an immutable Gateway ID. The new optional path verifies a readable merchant profile **and a bounded transaction-query permission probe**. If a provider-returned Gateway ID is available, an explicit mismatch still fails; the code never hides a known mismatch by falling back to a claim.

For standard profiles without that ID:

- The normal user supplies their private Query-capable key, environment, Gateway ID copied from the merchant portal, authorized workspace and explicit confirmation of their right to connect it.
- The server creates a **credential-derived provisional access identity**, independent of display label, company name and claimed Gateway ID. It uses the existing framework's `provisional:` prefix, including sandbox, so older publication checks also recognize the account as unverified.
- Credentials, ownership of this access binding and Business Context commit atomically. The same newly registered key cannot be reused in another tenant or disguised through supported endpoint aliases. Within a tenant, concurrent duplicate claims for the same pending merchant/environment converge or reject safely.
- The claimed Gateway ID is metadata, **not a verified global merchant binding**. A claim cannot adopt an existing registered merchant or modify any NH connection. Distinct keys with overlapping unverified claims do not establish global merchant identity. Untouched legacy credentials are not silently fingerprinted, reassigned or certified; aliases do not supply proof of which key belongs to which actual Gateway ID.
- Historical/fresh observations flow through the existing shared runtime. Both host and database force them to `review_required`; caller-supplied qualification cannot bypass the hold. Unknown NMI assurance is never defaulted to merchant-verified.
- Matching later metadata does not automatically promote a provisional binding. Conflicting provider-returned Gateway ID metadata fails safely. Financial publication, new monetary rows and canonical links remain held for these access accounts.
- A user can **Correct Gateway ID** with renewed confirmation. This changes only the pending claim/audit record—not the key, binding identity, assurance, context, schedule controls or financial authority. No routine SQL repair is needed for a typo. Revoked/disconnected access is not silently reactivated.

Supported Query endpoints are the existing fixed NMI live/secure/sandbox hosts. A private-label gateway requiring another host needs its exact provider-supported URL qualified into the allowlist; arbitrary customer URLs are not accepted. Fees and chargebacks remain explicitly unavailable. Existing certified refund parsing is reused unchanged.

### Minimum stronger proof and information still needed

For **read connectivity**, the normal merchant key, Query-read permission, portal Gateway ID claim and authorized tenant confirmation are sufficient for the explicitly limited mode above. No key should be supplied in this report or chat; enter it only through the released encrypted Connections flow.

For **merchant-verified canonical publication**, provide either:

1. Provider documentation and a sanitized response showing a supported read-only operation that binds **that exact merchant key** to its immutable Gateway ID, including empty-account and environment semantics; or
2. An existing **verified 29Next NMI gateway relationship**, under TraceKit's authorized 29Next connection, with the actual NMI Gateway ID, exact processor transaction reference and provenance proving that relationship. A 29Next gateway object ID/name, company label or equal amount/date alone is insufficient.

Current 29Next expansion exposes `gatewayName`; that label alone cannot establish the required association. Raw transaction metadata can corroborate exact facts but must not be invented into a verified merchant relationship. We did not read 29Next's stored keys, make live requests or assume an undocumented identifier meaning. NMI's [merchant key documentation](https://docs.nmi.com/docs/getting-your-api-keys) and [API authentication contract](https://docs.nmi.com/reference/authentication) support merchant-generated keys; partner lookup is an optional stronger path, **not a prerequisite for normal onboarding**. The documented MCP readiness tool is feature readiness, not a guaranteed key-to-Gateway-ID proof; no MCP installation is required.

A bounded merchant-side alternative can be qualified later: the merchant signs into the actual provider portal, an authorized reviewer verifies Gateway ID/account context, and a dedicated read-only Query key is generated/selected under that account and entered directly into TraceKit's encrypted flow through a trusted custody process. Record only the proof reference, actor, time and key fingerprint, with no key in screenshots/chat/shared receipts. A key name, screenshot or merchant checkbox alone must not promote assurance. Any promotion needs an audited, conflict-checked binding transaction and preserved event identity. **That promotion workflow is a proposal, not an implemented automatic upgrade.** It is unnecessary for provisional read connectivity.

## Proposed deployment and WorkOS authorization — not execution

1. **Bounded WS-022 review:** exact code/SQL hashes; lease heartbeat correction; publication fence; preserved PR #586 outage checks; recorded baseline test failure; optional NMI assurance/provisional/claim-correction guards. Reuse accepted provider normalization evidence rather than reopening unrelated architecture reviews.
2. **Read-only preflight:** use `scripts/payments/release-preflight.sql` with exact authorized organization/context IDs. It is wrapped in a read-only transaction and reports registry/configuration hashes, counts, existing controls, lease constraint and RPC source/privilege metadata. No secrets or credential values are selected. Stop if unreviewed payment objects already exist; do not force a migration-history repair.
3. **Database release, when separately authorized:** apply the two corrected hash-pinned payment files with the approved schema mechanism, lock/statement budgets and backups. Do not apply the entire historical replay to production. Preserve the publication kernel, grants, all twelve NH bindings/configurations, legacy data and paused controls. For optional NMI, apply the additive third file only after its own acceptance.
4. **Core:** prepare/release only the reviewed `tracekit-api` artifact if authorized. Do not invoke a broad workflow that also deploys the unchanged continuous worker. Preserve existing secrets/bindings/routing/flags and STOP. The legacy admin fence must continue to permit existing authorized server jobs; verify their established admin-header configuration without exposing values.
5. **UI:** use an isolated exact-source archive, the existing TraceKit project and Node 24. Preserve current PR #586 publication/runtime settings and authentication environment. A protected staged deployment/promotion is a future authorization, not something already created here. Do not change aliases or retry a cancelled build under this preparation grant.
6. **Cron:** preserve the five existing cadence entries and add only `/api/cron/payment-providers` at `*/5 * * * *`, protected by the existing `CRON_SECRET`. The route has a 300-second budget, up to twelve due targets, bounded pages, leases and four-attempt visibility. Existing org/connection controls remain authoritative. [Vercel cron targets the production deployment](https://vercel.com/docs/cli/deploying-from-cli); a staging build does not prove delivery. Do not invoke the shared production cron as an ad hoc test.
7. **Normal-client staging and activation:** verify authenticated existing-account Mission Control/Customers/Orders under normal scope, successful backend transport and truthful unavailable metrics. Then separately authorize intended provider credentials and bounded live acceptance. Do not require complete profit reporting before safe connectivity proceeds.

### Exact per-deployment WorkOS callback

Existing serving callback: **`https://tracekit-fhx9yke3d-tracekit.vercel.app/auth/callback`**, with existing WorkOS client **`client_01KZ1RW7ZH5X45Y1A8M3YAYDP5`**. Prior owner receipts recorded its addition and provider acceptance. This is not a new registry inspection or Mitch acceptance.

No new payment deployment was created, so a new exact hostname/ID does **not** yet exist. Do not reuse the old deployment callback, invent a URL or register a wildcard. The prepared **non-executing** helper `scripts/payments/prepare-release-authorization.mjs` takes the actual future deployment ID/origin, reviewed source SHA, known project/client and a fresh redirect-list snapshot. It emits exactly:

```json
{"uri":"https://<actual-created-deployment-host>/auth/callback","default":false}
```

The placeholder above is explanatory, not an executable grant. The helper rejects placeholders/untrusted origins in an actual proposal, outputs no action until identities and registry snapshot are complete, and proposes no write if the exact callback already exists. [Current PayPal/Stripe proposal](evidence/staging/proposed-authorization.json) and [optional NMI proposal](evidence/staging/nmi/proposed-authorization.json) are explicitly **pending**, with `authorized:false`.

Include the resolved **single exact URI and client** in the release authorization/supplement before authentication testing. Preserve every existing redirect, the production default, existing sign-out roots, client/environment, cookies, secrets and project settings. The middleware already derives `/auth/callback` from the request origin; no global redirect override is needed. WorkOS documents [matching callback configuration](https://workos.com/docs/sdks/authkit-nextjs) and [additive redirect registration](https://workos.com/docs/reference/authkit/redirect-uri). Do not change the default or bulk-replace the registry. Any still-needed Ignored Build Step exception must be separately authorized for that one exact deployment; preserve the project default and do not retry implicitly.

PayPal Client Credentials and Stripe restricted-key reads do not add provider OAuth callback flows. NMI key onboarding likewise requires no partner OAuth callback.

## Mitch's normal connection and bounded live acceptance steps

These steps apply **after** the exact release and activation are separately authorized; they are not instructions to activate anything today.

1. Sign in normally through the approved deployment/production origin. Select Stem Labs and the intended Workspace. Verify the real, non-impersonated session has `connectors.manage`, `imports.manage` and `financials.reconcile`; record viewing also requires `financials.view`. If grants are absent, obtain a separately authorized scoped correction rather than use support/admin impersonation or a database workaround.
2. Open **Connections → Payment providers**. Choose the intended final historical start date, not an artificially shortened proof floor. The default thirty days is bounded; PayPal cannot supply arbitrary history beyond its supported horizon. Background catch-up can remain pending while the first bounded page is inspected.
3. **PayPal:** enter the actual merchant account ID, Client ID and secret for the selected environment, with reporting permissions and the account/balance identity read needed for empty-account verification. Choose **Verify and connect**. Repeat for additional merchant accounts.
4. **Stripe:** enter the actual `acct_…` account ID and restricted read key for the selected environment. Account/balance-transaction reads are required; source-resource read permissions determine qualified payment/refund/dispute coverage. Optional unsupported coverage remains unavailable rather than blocking other safe reads. Choose **Verify and connect** for each account.
5. **NMI, only after its optional release:** enter the merchant portal Gateway ID, private security key with profile/Query reporting access, matching endpoint/environment and workspace; confirm authority in the form. No partner account is needed. Each account uses its own key. Read access can connect while merchant verification remains pending. Use **Correct Gateway ID** for a claim typo; this never verifies ownership or changes financial totals.
6. Inspect each label for **Connected**, **Initial Import Complete**, **Automatic Sync**, errors and unavailable coverage. An enabled credential is not proof of initial completion. PayPal requires a completed post-delay sweep; its reporting can lag three hours and the reader replays four hours. Dashboard Ready remains false. If transport fails, use the normal Retry flow; failure is not a zero/empty dataset.
7. After activation consent, observe a **naturally scheduled** bounded historical page and a naturally occurring fresh eligible event. Record scope, provider/event IDs, period/currency, retained evidence reference, cursor advance and replay result. Do not create a charge/order/refund or invoke an unrelated/global scheduler to manufacture proof. Check 29Next sales/Shopify fulfillment authority and no new duplicate monetary recognition. Complete history continues under the existing controls.

The existing Mac acceptance session retains Mitch's actual production client acceptance. Synthetic receipts, a registered callback and a successful build do not substitute for that session.

## Acceptance summary and UAAS

| Check | PayPal/Stripe candidate | Optional NMI combined candidate |
| --- | --- | --- |
| Full application replay | 231 migrations, native proof PASS | 232 migrations, native PP/Stripe + NMI proofs PASS |
| UI/service/database | 19/19 | 20/20 |
| Independent-session PostgreSQL groups | 6/6 | 7/7 |
| Mission Control applicable regressions | 50/50 | 50/50 |
| API focused regressions | 206/207; one paired baseline failure | 210/211; same failure, four new adapter cases pass |
| Typechecks/lint/build | PASS, including local Node 24 production build | PASS, including ES5 adapter/runtime and Node 24 production build |
| Core | Worker dry run PASS; no upload/deploy | Same unchanged Core entry-point artifact reusable |
| Live credentials/imports/WorkOS writes/deployment | None | None |

UAAS v1.0 at `dd6c3c420ed685d38559a149084194a9c645ae42` and the Five-Day Standard apply. No exception waives production/client gates.

| UAC | Disposition |
| --- | --- |
| 01 shared configuration | PASS offline: reused infrastructure, no tenant-specific importer or partner requirement for NMI read access; supported endpoints/capabilities explicit |
| 02 lifecycle | PASS bounded connection/import/sync slice offline; NMI merchant verification and all comprehensive Dashboard gates NOT VERIFIED/held; no full-UAAS READY claim |
| 03 compatibility | PASS full-schema twelve-connection preimages plus inherited legacy regressions; future live post-release preservation NOT VERIFIED |
| 04 isolation | PASS offline actor/context/credential/lease/binding negatives and concurrent replay; provisional NMI claims are not certified merchant ownership |
| 05 authority/reporting | PASS supported corroboration/publication fence/no duplicate monetary writes; comprehensive new economic origination unavailable |
| 06 continuous operation | PASS synthetic historical/fresh/replay/recovery proofs and real-schema persistence; actual live client flow NOT VERIFIED |
| 07 operations/health | PASS bounded pages, retries, heartbeat, delay and truthful failure status; hosted delivery, quotas and production SLOs NOT VERIFIED |
| 08 release/customer outcome | PASS offline exact-source evidence and preparation; WS-022, actual deployment/auth/live/customer acceptance pending |

## Elapsed time, remaining work and rollback

The clock starts at original intake **2026-12-22 12:13:47.936 UTC**, not at the staging or NMI follow-up. [Manifest](evidence/staging/manifest.json) records capture time and cumulative wall seconds, including coordination, implementation and test time; active engineer-hours and external waiting were not separately measured. The merchant-key clarification arrived at **15:37:04 UTC**; full-schema key-mode and correction proof passed by **16:14:15 UTC**, within the sixty-minute assessment window.

The prepared source remains within the accelerated 24-hour and Five-Day windows. This does not assert completion of production/client acceptance. No fixed five-day wait is necessary. Estimated bounded authorized deployment/normal-client proof is **2–4 engineering hours**, subject to actual permissions/backend availability; PayPal visibility/history may extend elapsed acceptance time. These are estimates, not a claimed external delay or permission to execute. Comprehensive economic origination is a separate previously estimated **8–16-hour supported slice after authority/lineage fixtures are qualified**; it does not gate connectivity. Stronger NMI merchant proof has no guaranteed completion estimate until the supported proof or witnessed process is qualified.

Rollback preparation: retain records, evidence, fingerprints, audits and security fences. Under future authorization, pause only the affected new connection schedules; do not alter global STOP or existing NH ingestion. If optional NMI is rolled back, hold its provisional schedules and return to the frozen PayPal/Stripe UI; the additive schema remains compatible with those providers. Do not delete evidence, reactivate revoked keys, reopen global customer credential mutation or apply a destructive down migration. Revalidate current production/PR drift immediately before any later authorization.
