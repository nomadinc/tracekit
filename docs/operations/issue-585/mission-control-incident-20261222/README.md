# Mission Control incident — 2026-12-22

Reporting recovered in authorized Stem Labs client and NH Discounts support sessions without rollback or a runtime code change. The immediate failure was shared Supabase Data API/origin availability: identity and multiple connector paths returned HTTP 521, with 520/522/525 also observed at the provider edge. The underlying provider infrastructure cause remains unestablished. A later identity HTTP 503 means uninterrupted recovery is not claimed.

The serving and prior UI builds have no Mission Control or identity source delta. Preserve the serving UI, Core, schedules, webhook, permissions and STOP. If a session retains the failed request, use the existing **Retry financial report**, or refresh/re-authenticate normally after backend recovery. Do not substitute zero totals, replay history or widen permissions.

The exact owner-approved WorkOS sign-out root was added and read back; 21 existing entries and the production default remain. No callbacks or secrets changed.

## Evidence and limits

See receipt.json for observed times, filters, successful natural runs and sanitized inventory. All 159 publication rows and 158 historical approvals remain. One refreshed historical record no longer matches current evidence guards, so current visibility is 158 orders / 156 people. This is a separate reconciliation exception, not an explanation for the entire blank dashboard; do not republish it under this incident.

Both accounts rendered real qualified financial observations. Stem Labs also rendered customer/order activity; unqualified profit and fee states remained unavailable. These checks do not replace Mitch’s complete actual-session usability acceptance. Exact prior-period total comparison could not be completed because the expanded read-only Management API query timed out. No unchanged evidence downloads occurred.

## Mandatory applicable-release checks

Run `cd ui && npm run test:mission-control` before candidate acceptance. The dedicated CI workflow runs the same regression group on relevant UI, API and schema changes, without production credentials or deploy permissions. Current result: **50/50 passed**. Mounted tests exercise 521 failure/retry for existing and new organization fixtures, plus scope changes, denied reads, stale response rejection, timeout and truthful unavailable states.

Before promotion and after promotion, record an authorized existing-account Mission Control check for Stem Labs and another eligible account: exact session/context, period/currency/source/scope, successful financial response, customer/order reads, and truthful unavailable metrics. Check provider request status and a naturally completed ingestion run; failed transport is never an acknowledged empty dataset. No promotion is complete solely because Customers or Orders works. Do not create a test order, trigger a scheduler or edit onboarding in production for this check.

This patch changes tests, a test command, CI and evidence only. No application rebuild or deployment is necessary to restore this incident.
