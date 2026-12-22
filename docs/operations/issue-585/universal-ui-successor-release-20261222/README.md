# Refreshed UI release — preparation only

Exact corrected UI candidate: **f8bc5d4dec90f94a0610fc0b7585baf36fed2cb7**. Supersedes a625 and prepared request issue585-universal-ui-release-r1; neither may be deployed under the superseded package. One bounded WS-022 F-P01/F-P02/R-P01 successor disposition is pending. No new broader review is requested.

The accepted no-hold strategy remains compatible: existing unique-index ownership plus a single atomic pair INSERT replaces separate pair writes. No schema/helper/index/permission change, process lock or maintenance hold is needed. Preserve normal schedules, leases/cursors, current Core, webhook102, historical publication and STOP. The previous all-five-org [onboarding matrix](../universal-release-preparation-20261222/ONBOARDING.md), [monitoring proposal](../universal-release-preparation-20261222/HEALTH-MONITORING.md) and [Mitch checklist](../universal-release-preparation-20261222/MITCH-ACCEPTANCE.md) remain applicable; no configuration write is bundled. New diagnostic scope negatives supplement them, and the pause-aware predicate is unchanged.

## Exact minimal sequence after acceptance and owner authorization

1. Recheck request/manifest/source/tree against source-receipt.json; preserve exact source in an isolated archive. Read current project/team, serving UI/cron target, protection and effective nonsecret configuration. Stop on incompatible drift.
2. Using existing CLI69.6.1 and operator anthony-6363, create one protected production-target staged candidate using vercel-command.json (skip-domain, identical per-deployment runtime/build settings). This command is not executed by preparation. No global settings or authentication callbacks change.
3. Capture newly assigned immutable deployment ID, READY and exact-source readback. Validate protection, existing schema/Core and read-only tenant-scoped surfaces. Do not invoke ingestion cron, replay webhook, create a real order or submit onboarding as a staged test. If a new WorkOS callback actually proves necessary, obtain only its exact URI consent; no wildcard/protection bypass or speculative callback grant.
4. Promote only that same verified staged build. Five unchanged cron route definitions follow its production target. No schema transaction, Core activation, writer hold or historical signature is required. Preserve existing original-reference/event uniqueness and database ACLs.
5. Observe natural corrected financial catch-up, replay/deduplication and eligible forward publication. Actual Mitch session acceptance remains separate. Invalid lineage/precision remains a conflict; never mark unsupported data qualified.
6. On a demonstrated release regression, the proposed owner grant allows UI/cron-target-only rollback to dpl_Fo86Bahptp3ecgAcLPyBxwK3Un5L. Keep financial records and schema intact; an old writer may resume its known fail-closed reference conflict. Unknown deployment/promotion/rollback outcomes require exact provider reconciliation before any further operation; no blind retries.

Current serving/rollback identity was freshly read as READY Fo86 / c9b4af1381dfe743f506e16d0e2f52485040d29d. Core remains unchanged 1e7faf50-ae89-44c6-97b6-2496b7059d7d from the prior verified receipt; no redundant upload/readiness review was performed. Existing Vercel CLI whoami now succeeds as anthony-6363 and matches the connected read identity. No credential reset, new key or permission was activated. This establishes read authentication, not permission proven by a forbidden deployment test.

## Focused evidence and standard delta

[Implementation evidence](../ws022-bounded-successor-20261222/README.md): 156/156 relevant tests, 7/7 native PostgreSQL17 tests, production UI build PASS, actual predecessor counterexamples preserved. Native tests are synthetic Unix-only local sessions with an INSERT-only actor, not production-host isolation or actual production PostgREST validation. Source/evidence hashes are bound in source-receipt.json.

Pinned UAAS1.0/FDCS1.0 dispositions from STANDARDS.md remain scoped: UAC01/04 offline shared/isolation evidence gains concurrent same-account rejection and independent-account identical-event-ID success; UAC05 gains complete retained-group/exact raw precision negatives and immutable legacy anchor tests; UAC06 gains constraint rollback/replay/lost-ack tests; UAC07 gains ownership/context diagnostics with all original pause cases. Live corrected-path recovery, high-volume scale, staged/production/client acceptance remain NOT VERIFIED. No new connector intake/deadline, unsupported provider claim or account-specific repair is introduced.

## Remaining actual gates

Bounded WS-022 acceptance, explicit owner approval of fresh request r2, protected same-build validation and promotion, then natural ingestion/Mitch checks. Existing account onboarding still needs explicit role/import-floor decisions through normal authorized UI and remains outside this deployment grant. No production operation has occurred.
