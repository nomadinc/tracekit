# Universal account readiness — 2026-12-22

Production observations were read-only. No deployment, writer hold, business-row write, historical replay, permission change or STOP operation occurred during this audit. Historical publication remains complete. Mitch's actual authenticated acceptance remains pending.

## Verified live behavior

At 12:11 UTC, 159 published orders / 156 scoped customers were visible: the accepted 158-order / 155-person historical cohort plus one automatic forward publication. The additional order was created at 05:00:05 UTC and published at 05:00:13 UTC, after the approved 02:18:13 cutoff, without historical approval. Exact tenant, source mapping, retained-evidence metadata and completed source-run lineage match. The source run is labelled `historical_backfill`; this observation proves automatic forward publication, not a different run-mode classification. Two natural signed webhook deliveries completed; delivery success alone does not certify provider registration inventory. No unchanged Storage objects were downloaded again.

Customers, Orders and financial order inventory reconcile to 156 / 159 / 159. The private baseline has 39 UTC day/currency buckets; amounts remain private. Home and Mission Control use the same scoped Mission Control implementation (`/overview` redirects to `/`) and financial-series path. Compare aligned date ranges and currency, not lifetime list totals against date-filtered cards or capped recent lists. Mitch has one active membership in this scope and no explicit financial denial; this is not a substitute for his actual session or full effective-permission acceptance.

## All-account inventory and exceptions

Six accounts were audited: five active client organizations and one platform account. All five client organizations have active Business Contexts. Inventory: 31 connections, 31 provider accounts, 23 schedules, one publication route, zero onboarding bindings and zero explicit financial-source configuration records. Zero invalid explicit Business Context assignments and zero duplicate financial event-key groups were found. Neither result proves absence of all economic duplication or validates unmapped legacy ownership.

The initial health snapshot reports two ingestion errors, 17 warnings and 22 deliberately inactive/held states. The errors are Stem Labs Orders catch-up failure and another client's overdue ingestion. Warnings include missing onboarding adoption/configuration, degraded connections, unverified webhook registrations and shared upstream identities across accounts. Disabled/revoked connections and deliberately held schedules are not automatically enabled. Public per-account identifiers are pseudonymous; see health.json.

Stem Labs source inventory: 343 orders, 159 published, 47 test, 41 incomplete/failed source-evidence records and 92 historical metadata candidates requiring separate qualification/approval. No unpublished forward metadata candidates were observed. Another active Next29 connection has 145 records without publication authority; these are not certified eligible and must not be silently assigned or published. Counts overlap where explicitly documented by the query; metadata is not retained-byte verification.

Two active Next29 provider registration inventories remain unverified. Database receipts cannot establish all registered destinations or rule out duplicate registrations. Existing Stem Labs signed deliveries demonstrate that its corrected destination works. No provider secrets were retrieved, permissions expanded or registrations changed.

## Deployed versus source-only

| Component | Actual state |
| --- | --- |
| Serving UI | `dpl_Fo86Bahptp3ecgAcLPyBxwK3Un5L`, source `c9b4af1381dfe743f506e16d0e2f52485040d29d` |
| Serving Core | `1e7faf50-ae89-44c6-97b6-2496b7059d7d`, 100% traffic; deployment `71386d78-3e6a-4005-af09-48f5259b910c` |
| Universal onboarding SQL, existing-route adoption and explicit source roles | Installed; function body SHA-256 `edaa3588b1e772ce09fce80ea0ab7e88ec9e1c67320d633f8f0ad3609e1d6de4` matches migration |
| Shared new/legacy UI onboarding implementation | Deployed, but no existing account has registry bindings yet |
| Additional provider webhook ownership verifier | Source-only; not in serving c9b4af138 UI |
| Shared debit/refund collision correction and readiness checks in this change | Offline/source-only; no production activation |

The accepted Stem Labs legacy financial policy remains 29Next sales / Shopify fulfillment. Explicit configuration is required for other accounts; provider name alone is not revenue authority. Shopify-originating guarded sales publication is unsupported and rejected, not advertised as operational. Legacy organization read mode remains explicit. No automatic historical backfill, cross-account ownership inference, or removal of the accepted legacy policy is proposed.

## Demonstrated remaining Orders defect and bounded correction

The current failing order contains a succeeded debit and its parent-linked succeeded refund sharing a provider external reference. An existing refund already occupies that reference. The missing debit conflicts with the existing external-reference unique index (native production log SQLSTATE 23505). Replaying the actual metadata snapshot against both indexes reproduces the writer guard failure. Production retained bytes for this order were not downloaded or claimed qualified.

The prepared shared writer correction qualifies only an exact two-event, same-currency succeeded debit/refund pair against retained bytes and all existing tenant/canonical/lineage guards. New events use deterministic scoped event references; the original provider reference is retained in provenance. Existing rows, references, financial enrichments and both uniqueness constraints remain intact. Foreign ownership, forged parentage, missing bytes or additional ambiguous events fail closed. This applies across tenants and is not an account-specific repair. It requires focused review and separately authorized candidate/rollout before affecting ingestion.

## Isolated lifecycle and regression evidence

The six focused suites cover real shared onboarding handlers and SQL using disposable databases: multiple tenants, new and legacy accounts, missing bindings/import floors/audit/scheduler state, reconnect idempotency, conflicting ownership, explicit revenue source/fulfillment roles, Shopify lifecycle, webhook ownership, financial persistence and readiness detection. External provider/auth boundaries are synthetic. This does not claim production-host isolation or real client acceptance.

Final combined suites passed 139/139, including the consistent-snapshot CLI subprocess test (health coverage 12/12). UI production build passed. The initial build's font DNS failure and the initial stale WS021 test fixture are preserved in private evidence; the fixture now models actual active context and scoped API response. No application auth bypass was added. No Core code changed; the accepted Commas exception is unchanged.

## Reusable health check

Run from ui with existing dependencies: `node --import tsx ../scripts/audit-account-readiness.mts --service EXISTING_PGSERVICE --output NEW_PRIVATE_DIRECTORY`.

The service must already be authorized; do not provide credentials in arguments. The CLI uses a single repeatable-read, read-only transaction, bounded statement/lock timeouts and two fixed metadata queries. It never publishes, activates a scheduler or qualifies private bytes. Reports are mode 0600 in a new mode 0700 directory; errors return nonzero shell status. Offline fixtures use `--snapshot PRIVATE_JSON` instead. No cron, alert integration or production automation has been installed.

Detection includes missing contexts/bindings/configuration, foreign routes, unverified/wrong webhook inventory, failed/stale ingestion, duplicate financial keys, published visibility gaps and unpublished forward metadata candidates. Historical candidates do not become automatic publication authority. Registration observations require a separately authorized provider read collector; signed delivery is deliberately insufficient.

## Next actions

1. Bounded review of the demonstrated shared financial-reference correction; prepare an authorized UI candidate/rollout including the already source-only ownership verifier. No change to the accepted publisher or historical cohort.
2. Read-only provider inventory for the two active Next29 registrations when existing operator access permits; retain UNKNOWN until then.
3. Existing clients adopt explicit verified source configuration through the shared onboarding path; no inferred roles or manual account-specific SQL repairs.
4. Mitch performs the attached real-session checklist. Historical republication and further production holds are unnecessary for that acceptance.
