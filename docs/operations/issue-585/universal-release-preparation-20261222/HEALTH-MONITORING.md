# Reusable read-only health monitoring — proposed, not activated

Use the existing fixed-query readiness CLI, an already authorized read-only database service, owner-private output and the current 10s statement / 2s lock limits. No new framework, host, credentials, service or production schedule is required for preparation. Running it periodically, creating a read-only principal, installing cron or sending notifications requires explicit authorization; none occurred here.

## Corrected diagnosis

At 12:22:22 UTC the second account's old Everflow schedule `720c5740-ceab-4048-a524-83bf4e5dee90` was enabled/hourly with a September 29 next-due timestamp, but its connection pause was TRUE. `commerce_schedule_permitted` was FALSE; the native claim function rejects it. The account control, connection and provider account were otherwise enabled/connected/active. This is an enforced existing pause, not an ingestion timeout or reason to unpause. Last observed connection runs completed September 29. The global Everflow cron is still being invoked; recent outcomes were 500/200/500, so do not claim all Everflow processing is healthy from this paused target or change unrelated controls.

The original health report lacked the connection-level claim predicate and misclassified this as the second error. A minimal offline health-only correction now reads the existing stable SELECT predicate for Next29/Everflow and classifies FALSE as held. The original report and private evidence remain intact. At 12:23 UTC the corrected six-account inventory reports **1 error / 17 warnings / 23 held**. The remaining error is the demonstrated Stem Labs shared-reference financial failure, addressed by the pending a625 UI candidate. Health-specific regressions pass **13/13**; no runtime application change or candidate rebuild is needed for this health-tool correction.

## Proposed observation budget

- Population: all five client orgs, currently 31 connections/23 schedule rows; platform account exempt from client-context requirements. Preserve all paused/disabled/revoked states.
- Initially run every 5 minutes through an existing approved operator runner; one read-only consistent snapshot per run, no overlapping invocations. Cap query time at existing limits; failure produces UNKNOWN/stale-monitor status, never an automatic mutation/retry loop.
- Error immediately for foreign ownership/route conflicts, duplicate financial event keys, current-published visibility gaps and a new failure after last success. Account- and connection-pseudonymous output only.
- Stale active schedules: compare actual provider cadence and durable completed progress; proposed threshold two expected cycles plus 10 minutes (Next29 orders: 20 minutes; hourly resources: 130 minutes). Current CLI's fixed ten-minute due-date grace is a baseline detector, not a fully provider-calibrated SLA. Cadence calibration remains proposal work before unattended alerts.
- Forward publication candidates: alert after 10 minutes of matching evidence metadata, with tenant scope and authority; this remains a candidate alert, not byte qualification or permission to publish.
- Warn on absent bindings/verified source configuration only for supported active paths, UNKNOWN external webhook registration inventory, degraded provider connections and shared external identities requiring explicit ownership evidence. A natural signed delivery never substitutes for registration inventory.
- Aggregate one incident per account/connection/code; deduplicate repeated unchanged findings. Owner Anthony is the proposed receiver. Prepare a daily sanitized summary and immediate critical alert through an owner-selected existing channel; no messages have been sent and no alert integration is installed.
- Keep run timestamp, source commit, query hashes, counts, exit code and checksum. Suggested private raw-metadata retention 7 days / sanitized aggregate retention 30 days, subject to owner approval; no customer payloads or credentials. Never publish monetary totals.
- No auto-unpause, binding repair, provider edit, data publication, schedule retry or STOP modification. Failure must point to the shared repair/configuration action.

## Existing command and limits

From ui: `node --import tsx ../scripts/audit-account-readiness.mts --service EXISTING_PGSERVICE --output NEW_PRIVATE_DIRECTORY`.

Single repeatable-read READ ONLY transaction, fixed SQL only, mode0700 output directory/mode0600 report; nonzero process exit on errors. Offline `--snapshot` mode is available. Provider registration inventory needs an independently authorized provider read collector; no credentials are extracted by this CLI. Amount-level economic deduplication, provider-specific latency budgets and high-volume shared-reference throughput remain NOT VERIFIED; zero duplicate canonical event keys alone does not prove economic correctness.
