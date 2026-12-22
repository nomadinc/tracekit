# Independent payment-provider release readiness

**Historical checkpoint — superseded:** use [Consolidated staging release package](STAGING_RELEASE_PACKAGE.md). It pins the serving-compatible candidate, corrected lease contract, current PR #586 tests and normal NMI merchant-key read-access extension. Earlier all-or-nothing NMI holds do not describe that explicit provisional mode.

This is the current consolidated owner package, continuing `bbb62543a` without restarting. Branch: **feature/shared-payment-providers**. Tested code: **58f208fd64a59cc1a6d73c0b5a01cb7b68e5d76b**. Follow-up commits: `ba3cb958e` (canonical corroboration and isolated push guards), `58f208fd6` (PayPal reporting-delay correction). Earlier Stripe `bd8288fab` and its compatible corrections remain integrated. [Earlier acceptance and reproduction package](ACCEPTANCE.md) and its receipts remain historical evidence; the dispositions below supersede their open-gate descriptions.

## Release decision

**PayPal and Stripe can proceed independently to a connectivity-only release review. Neither requires NMI or canonical economic origination to become functional.** No demonstrated remaining source-code blocker was found for that bounded scope after the PayPal delay correction. This is conditional source acceptance, **not authorization to deploy or proof of production readiness**. Full representative-schema staging and authorized live initial/fresh-event acceptance remain release gates for each provider.

| Provider | Disposition | Minimum supported release | Independent remaining prerequisites |
| --- | --- | --- | --- |
| PayPal | MINOR AMENDMENT completed; conditional GO for connectivity | Verified account, tenant-encrypted key, multiple accounts, authorized context binding, historical imports, durable automatic ingestion, supported payment/refund/actual-fee evidence and exact canonical corroboration | Staging rehearsal; read permissions and actual account verification; authorized initial/fresh-event proof. Reporting visibility may lag three hours. Disputes and unmatched economic origination remain unavailable |
| Stripe | READY for bounded offline connectivity; conditional GO for release | Exact delivered restricted-read adapter on the same onboarding/host/schedules/persistence; supported principal/fee evidence, replay and canonical corroboration | Staging rehearsal and authorized restricted-key/client proof. Unsupported sources/categories/currencies remain held. No claim of comprehensive financial coverage |
| NMI | DEVELOPMENT REQUIRED for universal new-account ownership verification; HOLD new standard-Classic onboarding | Existing NH legacy connections remain operational under their current controls. Conditional identity-bearing fixtures exercise the shared importer, but are not a supported universal identity contract | Prove a provider-authorized binding between an immutable gateway identity and the exact credential/read path. Ordinary Classic profiles do not supply that identity; no key is saved when verification fails |

NMI failure does not gate PayPal/Stripe setup or schedules. Missing canonical reporting does not erase their connection/import/synchronization status. Dashboard Ready remains **false** for all providers; unavailable financial categories are not zero-valued metrics.

## Minimum compatible release unit

1. Preserve the baseline UAAS revision and the exact integrated Stripe adapter. Use the tested shared branch; do not merge an old baseline blindly over unrelated main changes or PR #586.
2. Rehearse both new migration files, in order, against the representative authoritative staging schema:
   - `20261222122632_shared_payment_provider_readiness.sql`: shared scoped onboarding, ownership, credential versions, evidence, lease/atomic persistence, health/control RPCs.
   - `20261222144054_payment_canonical_evidence_links.sql`: exact canonical corroboration plus required PayPal four-hour overlap correction. No new tables, legacy row rewrite or monetary event insertion.
3. Release the existing shared UI/server, protected evidence store, new cron route and relevant legacy Worker authorization fences together in reviewed fail-closed order. The cron runs every five minutes, at most twelve due accounts per invocation, one bounded leased page per account. Existing organization/connection controls continue to govern activation. No STOP or scheduler control is enabled by this package.
4. Use existing server-only `COMMERCE_CREDENTIALS_ENC_KEY`, `COMMERCE_CREDENTIALS_KEY_ID`, Supabase service-role configuration and `CRON_SECRET`. Confirm the protected commerce-evidence store. No global credential fallback or new secret store is introduced.
5. Independently authorize and validate PayPal and Stripe account activation. Leave NMI standard-Classic onboarding held; financial completeness is a separate gate. No credential or production activation is performed by reviewing or pushing this branch.

### PayPal reporting delay correction

The official [Transaction Search contract](https://developer.paypal.com/api/transaction-search/v1/search-get) permits up to three hours before transactions become visible and exposes a limited history horizon. A one-hour replay window could skip an event first visible later. The follow-up migration retains **four hours of PayPal overlap**; NMI/Stripe retain their existing one hour. Retry/checkpoint identity is unchanged.

PayPal Initial Import Complete requires durable coverage and a successful completed window through the original setup target **plus the three-hour visibility delay**. An elapsed clock, a successful partial page, or a connected credential alone is insufficient. The UI explains the lag while Automatic Sync can remain enabled. Stripe is not delayed by PayPal's timing. Tests prove the lookback includes a three-hour-old late-visible event and that a missing post-delay completed sweep keeps initial import pending. Actual provider freshness is still a live acceptance gate; a five-minute poll is not a five-minute source-visibility promise. Requested PayPal history must be within the provider's supported horizon (the default thirty days is bounded); unsupported history is not fabricated.

## NMI initial assessment: precise blocker and reuse

Assessment started with the follow-up request at **14:39:33 UTC** and reached its initial conclusion by **14:47:33 UTC**, approximately **eight minutes**, within the sixty-minute limit. Investigation used current source, preserved read-only metadata receipts and official documentation only. No NMI credentials, imports, account mutations or production rechecks were used.

### What NH Discounts proves

The accepted positive control remains one PayPal account and eleven NMI accounts: seven NMI connected, four degraded, with all twelve active organization-owned bindings. `commerce_provider_account_bindings` and its scope guard prove the stored TraceKit organization/connection/account/external-identity relationship. They remain the reusable ownership/routing registry; all twelve configurations are preserved.

The legacy Classic importer in `api/src/index.ts::runGatewayClassicImportPage` resolves an exact platform credential and queries `/api/query.php`. The wizard historically saved a platform key/label. The prior metadata receipt found ten exact named encrypted NMI credentials, a generic alias and one registered account without an exact named credential match. **A stored registration, an accepted nickname or a working credential does not independently prove a new credential's immutable gateway identity.** The generic alias must not be assigned to the unmatched account by inference. No original NH binding is revoked, relabeled, adopted or migrated here; no previously accepted ownership finding is reopened.

### Supported provider capabilities

| Capability | Official contract | Consequence |
| --- | --- | --- |
| Classic `report_type=profile` | [Classic Query](https://docs.nmi.com/reference/query) documents business/contact/profile information without a guaranteed immutable gateway ID | Company/email/address, nickname and credential possession cannot verify merchant identity. Current standard profiles fail closed before persistence |
| Partner merchant lookup | [Get Specific Merchant](https://docs.nmi.com/reference/get-specific-merchant-information) takes a gateway ID and a Partner-portal v4 key | This is a supported provider-authorized identity capability, not a merchant Classic-key introspection endpoint |
| Partner-owned merchant enumeration | [Get Merchant List](https://docs.nmi.com/reference/get-merchant-list) enumerates merchants under that partner | Reusable if an authorized partner relationship is established. It does not establish TraceKit tenant ownership by a submitted merchant label |
| Partner merchant key provisioning | [Create Merchant API Keys](https://docs.nmi.com/reference/create-merchant-key) provisions a key under a specified gateway identity | Could establish an exact identity-to-key chain under future explicit authorization; it is a provider mutation and was neither invoked nor enabled |

A partner key that can look up merchant A does **not** prove an independently submitted Classic key belongs to A rather than merchant B. Accepting both without an exact association would defeat multi-account verification. The existing shared adapter's optional identity-bearing profile fixture is an executable negative/positive seam, not documentation that every merchant has that response.

**Shortest supported path:** retain Classic ingestion and the existing binding/credential/runtime infrastructure. Qualify a provider-supported exact credential-to-gateway association, either through an authorized partner-mediated identity/key chain or an independently verified existing ownership/credential registration with explicit provenance. Validate a sanitized response/contract and a two-tenant/two-account negative matrix before enabling new NMI onboarding. A new v4 transaction importer is not required merely to solve identity. No partner relationship or proof has been assumed available. Estimated bounded implementation/test work is **4–8 engineering hours once the exact proof contract and necessary authority are available**; external completion time is not known or claimed. A key-only merchant without such a supported association remains held.

## Qualified evidence and the canonical ledger

The follow-up now connects qualified observations to **existing `conversions` canonical financial events** using existing `commerce_source_mappings` and audit services. `payment_link_canonical_event` reauthorizes the real actor's `financials.reconcile` permission and Business Context in PostgreSQL, locks the observation, checks its active ownership binding, and requires:

- Qualified amount, currency and timestamp, same tenant/account/context, an existing canonical order and qualified canonical event.
- Exact processor and external merchant account, event kind, amount and currency, plus the immutable source event or a qualified transaction reference. A fee requires its own immutable event reference; the parent charge is insufficient.
- A stable existing mapping/fingerprint on replay. Conflicting rebindings fail; concurrent identical confirmations converge to one source mapping.

The Connections detail permits an authorized operator to enter the observation ID, existing canonical financial-event ID and reconciliation reason. This is an explicit evidence confirmation with strict server checks, not an amount/date match. `payment_canonical_events` projects the linked **existing canonical rows**, under `financials.view` and context authorization. Existing financial reporting remains the monetary calculation engine. The corroboration list is not an additive financial total.

**There are zero conversions inserts/updates and zero extra monetary impacts in this bridge.** A sale remains recognized only by its existing commerce authority. Replayed provider evidence cannot add another refund or fee. 29Next remains Stem Labs' sales authority; Shopify remains fulfillment. Missing cross-provider or commerce-adjustment lineage cannot be established from order, equal amount/date, parent charge or credentials; it remains held. Two partial refunds are never collapsed by parent charge alone.

**Remaining economic limitation:** unmatched processor fees/refunds/disputes are retained as evidence but are not automatically originated as new canonical economic events. That still requires verified source authority and exact cross-source fact identity, rather than a guessed duplicate key. Comprehensive canonical economic publication and Dashboard Ready are not complete. This limitation does not block verified account connectivity or automatic ingestion. Estimated further bounded origination work is **8–16 engineering hours after its authority/lineage fixtures are qualified**, with unsupported classes still explicitly unavailable; this is internal remaining work, not a demonstrated provider outage.

## Verification and UAAS

[Current receipt manifest](evidence/release/manifest.json) pins source identity, intake/capture clocks and hashes. [UI/service/PGlite receipt](evidence/release/ui.tap): **19/19**. [Independent-session PostgreSQL receipt](evidence/release/postgres.tap): **6/6 groups**. Application typecheck, focused lint, production Next build and diff check passed. The build retains unrelated preexisting warnings. Earlier **207/207 API regressions**, provider ES5 typecheck and Worker dry run are inherited unchanged-code evidence, not falsely claimed reruns.

The database tests cover two tenants, two merchant accounts per provider, concurrent imports/replays and canonical confirmations, cross-tenant denial, same external IDs in isolated scopes, immutable conflicts, rejected cross-provider/account/amount links, missing fee identity, context revocation, no monetary mutation and twelve preserved legacy fixtures. NMI successes remain conditional identity-bearing synthetic fixtures; the standard-profile negative fails before saving a key. Real PostgreSQL uses a private temporary Unix socket; the server was stopped after testing. This does not replace full authoritative migration-chain staging or actual client acceptance.

UAAS v1.0 at `dd6c3c420ed685d38559a149084194a9c645ae42` and the [Five-Day Standard](../FIVE_DAY_CONNECTOR_STANDARD.md) apply without waived gates.

| Criterion | PayPal | Stripe | NMI |
| --- | --- | --- | --- |
| UAC-01 configurable reuse | PASS offline | PASS offline | PASS shared implementation; identity prerequisite unresolved |
| UAC-02 full lifecycle | PASS bounded synthetic connectivity with post-delay initial-completion unit proof; live NOT VERIFIED; economic completeness held | PASS bounded synthetic connectivity; live NOT VERIFIED; economic completeness held | FAIL standard-Classic new identity; conditional fixture lifecycle only |
| UAC-03 existing compatibility | PASS offline legacy preservation; live NOT VERIFIED | PASS scoped replay/compatibility; live NOT VERIFIED | PASS twelve-connection preservation fixture; live NOT VERIFIED |
| UAC-04 tenant authorization | PASS offline service/SQL/RLS negatives | PASS offline service/SQL/RLS negatives | PASS same shared negatives; no new key-only bypass |
| UAC-05 reporting/authority | PASS bounded corroboration/no extra monetary effects; FAIL comprehensive economic origination | PASS bounded corroboration/no extra monetary effects; FAIL comprehensive economic origination | PASS conditional evidence/no invented fees; FAIL comprehensive economic origination |
| UAC-06 continuous resilience | PASS historical/fresh/replay/recovery and delay-window proofs offline; live NOT VERIFIED | PASS historical/fresh/replay/recovery offline; live NOT VERIFIED | PASS conditional importer fixtures; universal verified onboarding FAIL |
| UAC-07 operational scale/health | PASS bounded windows/status; production SLO/load NOT VERIFIED | PASS bounded windows/status; production SLO/load NOT VERIFIED | PASS bounded shared controls; production SLO/load NOT VERIFIED |
| UAC-08 safe client release | PASS source receipts/rollout plan; staging/production/client NOT VERIFIED | PASS source receipts/rollout plan; staging/production/client NOT VERIFIED | HOLD new activation; legacy unchanged; production/client NOT VERIFIED |

There is no all-UAAS READY claim. First three connection states, financial coverage and Dashboard Ready remain separate.

## Elapsed time and next owner action

Original intake was **2026-12-22 12:13:47.936 UTC**, recovered from the original P0 message timestamp in this task's rollout. The receipt capture at **14:52:13 UTC** records cumulative elapsed time of **2h 38m 25s** from that intake, including the first assessment, coordination, implementation and tests. Earlier first-contract timing is retained only as a historical narrower measurement. No clock was restarted and no unmeasured period was labeled external provider delay. Active engineer-hours were not separately timed.

This source candidate remains inside the accelerated 24-hour and Five-Day windows. It is not a claim that full three-provider production/customer acceptance or comprehensive financial coverage is complete. The 24-hour intake anniversary is December 23 at 12:13:47 UTC. Advance PayPal/Stripe staging/client authorization independently; do not wait for NMI or for five days to elapse. Remaining staging and bounded live proof is estimated at **2–4 engineering hours**, excluding approvals and actual provider conditions; no live availability or permissions delay has been demonstrated.

After a separately authorized release, Mitch can use **Stem Labs → intended Workspace → Connections → Payment providers → Connect PayPal / Connect STRIPE**. Enter the label, environment, actual merchant ID, workspace, bounded import start and required provider read credentials; choose **Verify and connect**, repeating for each account. Open each label for distinct connection/import/sync statuses and unavailable financial coverage. PayPal initial completion includes the documented reporting delay; neither provider declares Dashboard Ready. Authorized reconciliation operators can confirm an exact existing canonical event as described above. The existing Mac acceptance session retains responsibility for Mitch's real production acceptance. Do not instruct him to bypass NMI's hold with the legacy wizard or an alias.

## Push and deployment safeguards

This candidate is pushed only to the isolated **feature/shared-payment-providers** branch, never main or another session's branch. The currently configured GitHub deployment workflow, inspected read-only, triggers on pushes to main or explicit workflow dispatch. No workflow was dispatched. Root and UI `vercel.json` explicitly disable Git deployments for this exact review branch; commits also carry `[skip ci]`. Other branch deployment settings are unchanged. No PR merge or deployment is part of this push.

Before any later production authorization: review main drift and the exact candidate; rehearse both migrations against the full staging chain and normal client roles; verify twelve legacy configurations/bindings and unchanged financial behavior; verify service-only RPC grants, storage, encryption key ID and cron authorization; retain existing pauses and STOP controls; then separately authorize each provider's bounded credential/live proof. For rollback, pause only new opt-in schedules under authorization and retain history/security fences; do not perform a destructive down migration or reopen global customer credential mutation. The canonical link adds provenance only and requires no financial reversal on rollback.
