# NMI security-key connectivity — focused implementation acceptance

Accepted contract: [`54c8910c766b4df2c45f2c269b9ff2548761be5c`](https://github.com/nomadinc/tracekit/blob/54c8910c766b4df2c45f2c269b9ff2548761be5c/docs/connectors/NMI_CREDENTIAL_SCOPED_PROPOSAL.md), accepted by the owner/WS-022 in this assignment. This receipt applies [UAAS v1.0](../../workstreams/UNIVERSAL_ACCOUNT_ACCEPTANCE.md) at `dd6c3c420` and the [Five-Day Standard](../FIVE_DAY_CONNECTOR_STANDARD.md).

**Disposition: implemented and PASS for the bounded offline credential-scoped connectivity contract.** Merchant identity remains **UNVERIFIED**. This is not production, deployment, live-import or customer acceptance. No production operation, live key, provider request, deployment, merge, WorkOS mutation or STOP change occurred.

## Exact candidate and reuse

- Branch: `feature/shared-payment-providers`.
- Code: `8f3791914` (native execution source `b26ff6e93`; subsequent delta is status copy only, typecheck/lint repeated).
- Reused completed optional NMI implementation `ec31851c2` as `5cffeed88`; no replacement importer, credential vault, scheduler, reporting engine or product table.
- Reused the existing Gateway Account Wizard, shared Connections panel, Classic Query reader/certified refund classifier, encrypted credential envelope, provider accounts/bindings, schedule leases, page persistence and health services.
- Frozen PayPal/Stripe candidate `73c94695a` remains unchanged and independently eligible under its existing acceptance/release gates. Stripe/PayPal adapter files have no delta from the preceding shared checkpoint. NMI is not their prerequisite.

The shared branch retains its historical baseline. Do not blindly deploy it over the currently serving release. The previous [staging release package](STAGING_RELEASE_PACKAGE.md) remains the deployment compatibility proposal; integrate this bounded NMI delta onto the accepted serving-compatible candidate and refresh drift before any future NMI release. The old optional NMI branch is a preserved checkpoint, superseded by this accepted-contract implementation.

## Contract implementation

1. **Normal merchant key:** Gateway Wizard now exposes the shared `credential_scoped` NMI form. User selects tenant/Workspace, endpoint/environment, label, portal Gateway ID claim and import floor, then confirms authority. Profile and a one-record transaction Query probe establish read access, including an empty successful transaction report. Only the existing allowlisted HTTPS `/api/query.php` endpoints are used. No Partner API, transaction-processing endpoint or test charge is used.
2. **Identity separation:** server allocates random `provisional:nmi-access:<UUID>` access namespace. It is not derived from a merchant label, claimed ID or key digest. Existing strict provider-profile identity verification remains separate. A known provider-returned Gateway ID mismatch still fails. Claim correction never promotes assurance.
3. **Tenant/context authorization:** normal actor requires `connectors.manage` and `imports.manage`, plus actual membership and exact context access. Reconciliation permission is not required for credential-scoped setup/import. `financials.reconcile` remains required for canonical confirmation, which is nevertheless denied for these unverified accounts. Actor/membership/context are revalidated in the database; impersonation and browser-selected capability/assurance upgrades are denied.
4. **Atomic setup and duplicate keys:** `payment_onboard_nmi_access_v1` uses the same atomic setup transaction. A server-keyed HMAC covers normalized provider/environment/canonical endpoint/key bytes. It is private account metadata, never a merchant identity or browser response. Supported live endpoint aliases normalize together; sandbox is distinct. A unique index plus transaction locks enforce concurrent duplicate protection. Only the same authorized request/context/floor/claim can reuse the established binding. Other same-key attempts return an opaque conflict without owner details. Injected failure after credential insertion rolls back connection, key, binding and schedule together.
5. **Credential safeguards:** host checks the decrypted key against its protected access fingerprint before any provider read. Generic credential replacement, in-place ciphertext alteration, reactivation of a revoked key and assurance/context/namespace reassignment are blocked by database triggers. The actual existing rotation RPC rolls back atomically on denial. Changing the server fingerprint/encryption key requires an explicit rekey plan; new setup refuses silent fingerprint-key version drift.
6. **History and automatic sync:** existing shared durable leases/checkpoints, bounded pages, retry controls and scheduler handle initial history, overlap, fresh observations and replay. Paused/disabled/revoked/context-lost scopes cannot silently resume. Exact payment/refund event IDs, signed amounts, currency, timestamps and raw evidence remain retained. All observations are `salesRevenue=false`.
7. **Database financial hold:** host and page RPC force unverified NMI observations to `review_required`, even when the caller submits qualified rows or a forged verification result. Database canonical-link/report guards deny unverified accounts; direct assurance promotion and connection-provider reassignment fail. The framework's existing provisional prefix remains visible to its publication guards. No canonical financial event, revenue, refund or fee is originated by this path.
8. **Truthful status:** Connected, Initial Import Complete and Automatic Sync remain distinct; initial success is not inferred from an empty connectivity probe. Merchant identity is UNVERIFIED, unsupported fees/chargebacks are unavailable, and Dashboard Ready remains false. A disconnected account is not described as connected.

The additive SQL file is `20261222163418_nmi_accepted_credential_scoped_contract.sql`, after the three existing offline payment migrations. Hashes are in the [manifest](evidence/nmi-accepted/manifest.json). No legacy row rewrite or automatic migration of NH credentials is included.

## Executed native acceptance and regressions

| Required contract case | Executed evidence/result |
| --- | --- |
| Standard profile without Gateway ID; empty valid permission probe | PASS through actual adapter, encrypted setup and shared host |
| Bounded history completion and fresh scheduled-page simulation | PASS for two tenants × two NMI accounts; distinct completion/watermarks |
| Invalid/denied keys, malformed XML, redirects/off-host response | PASS; failed connectivity never invokes setup persistence |
| Same event IDs in different scopes; payment/refund provenance | PASS; scoped observations/replay and exact negative refund/parent/evidence |
| Same-key race/retry, cross-tenant opaque conflict | PASS with independent PostgreSQL sessions; one connection/key/binding per accepted request |
| Cross-tenant/context, revoked membership, paused/revoked scopes | PASS; shared actor/context/lease checks preserved |
| Failure after credential insert | PASS; zero orphan connection, credential, binding or schedule |
| Rotation and direct assurance manipulation | PASS; real existing rotation RPC denied atomically, original active key retained; metadata promotion denied |
| Direct browser RPC and forged financial qualification | PASS; execution denied to authenticated role, page qualification forced held |
| Canonical link/publication | PASS negative gates; zero new canonical monetary events, four full-schema NMI canonical denials |
| Legacy compatibility | PASS synthetic preimages: **eleven NMI configurations and one PayPal**, including seven connected/four degraded NMI. No assumed fixture-to-production identity mapping |
| PayPal/Stripe independence | PASS inherited full-schema eight-account proof, replay/corroboration/publication-fence cases and unchanged adapters |

Receipts are [native acceptance](evidence/nmi-accepted/native-acceptance.tap), [provider regressions](evidence/nmi-accepted/provider-regression.tap), [full-schema replay](evidence/nmi-accepted/full-schema-replay.json), [NMI native proof](evidence/nmi-accepted/nmi-full-schema-proof.json) and [PayPal/Stripe proof](evidence/nmi-accepted/paypal-stripe-native-proof.json).

- **14/14** native acceptance/health/key-binding cases; seven database groups use independent native PostgreSQL sessions.
- **44/44** bounded NMI/refund/Stripe/legacy provider regressions.
- Representative serving schema plus exact payment overlays: **233 migrations, 189 application tables + one rehearsal ledger, 207 functions**, PASS. Inert Storage/cron catalogs and explicit Supabase-role fixtures do not prove hosted delivery or live authentication.
- Application-only production typecheck, focused lint and Node 24 offline production build PASS. Broad repository typecheck also ran and reports preexisting test/ES5 diagnostics; it is not claimed green. The build/native source was `b26ff6e93`; the final status-copy-only change was checked again with application typecheck/lint.
- The prior serving-source financial assertion (`null` versus `-10`) and its paired untouched-baseline receipt remain recorded in the consolidated package. No unrelated financial waiver or rewrite is implied; this focused suite does not rerun that unchanged reporting claim.

Native commands: from `ui`, `PAYMENT_TEST_PG_SOCKET=/private/tmp/tracekit-shared-payment-pg-20261222 node_modules/.bin/tsx --test tests/payment-provider-database.test.ts tests/payment-provider-health.test.ts tests/nmi-key-binding.test.ts`; API command runs `nmi-merchant-key-adapter`, `nmi-refunds`, `stripe-payment-adapter`, `stripe-shared-runtime` and `payment-legacy-boundary` tests. All transports are injected synthetic readers. The private local test cluster was stopped after proof collection.

## UAAS disposition

| UAC | Bounded disposition and evidence |
| --- | --- |
| 01 | PASS: shared Wizard/service/importer/runtime, configurable tenants/accounts; no customer patch |
| 02 | PASS offline connectivity/import lifecycle under accepted credential-access contract; merchant identity UNVERIFIED, Dashboard claim NOT VERIFIED/held |
| 03 | PASS synthetic eleven-NMI/one-PayPal preimages, already-correct/paused cases; future live preservation NOT VERIFIED |
| 04 | PASS two tenants, two NMI accounts each, direct RPC/context/membership negatives, keyed concurrency |
| 05 | PASS source observations, financial holds, canonical denial and zero monetary effects; authoritative NMI publication NOT VERIFIED/unavailable |
| 06 | PASS synthetic backfill/fresh/replay/interruption/rotation recovery; live automatic ingestion NOT VERIFIED |
| 07 | PASS existing bounded pages, retries, isolated leases and truthful statuses; provider quotas, production freshness SLO and hosted cron NOT VERIFIED |
| 08 | PASS focused offline implementation/native/schema/build receipt; production deployment, normal live keys and actual client acceptance NOT VERIFIED |

## Owner/client next steps and remaining prerequisites

No new ownership-proof dependency is required for this limited connectivity mode. Stronger merchant evidence is required only before authoritative financial publication; a portal label, checkbox or possession of a key cannot qualify it.

After separately authorized release/activation: normal user opens **Gateway Account Wizard → NMI merchant security key** (or **Connections → Payment providers → NMI**), selects the authorized Workspace/environment, enters the merchant portal Gateway ID claim and private Query key, chooses the real historical floor, confirms authority and connects. Repeat for each account. Inspect independent connection/import/sync states and naturally scheduled live events; do not manufacture charges or invoke a global production cron for proof.

To replace a key: explicitly disconnect the affected new access connection, then onboard the new key into a new unverified namespace. Prior evidence is retained; merchant continuity is not inferred and no totals are summed as distinct verified merchants. Correct Gateway ID changes only the claim. Existing NH legacy accounts continue their existing setup/ingestion; do not route them through a new-access rotation or automatic migration.

Remaining release gates: bounded implementation review against the accepted contract, serving-source/PR drift reconciliation, separately authorized application of reviewed SQL/Core/UI configuration and any exact deployment callback, then normal-client scoped live proof by the existing acceptance session. Comprehensive financial reporting is not a connectivity prerequisite. Deployment/STOP controls are unchanged.

Original intake remains **2026-12-22 12:13:47.936 UTC**. The manifest records cumulative elapsed wall seconds (approximately **4 hours 36 minutes** at receipt preparation), within the accelerated 24-hour and Five-Day targets for offline preparation. This does not claim completed production/customer acceptance; active engineer-hours and waiting were not separately measured. No provider delay is invented.
