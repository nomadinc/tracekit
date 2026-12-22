# Executed service restoration

Owner-signed request `48f3b7a9bc778b98129227e73b9f4d07a7a2c4b60d19645b94597efe156dc1ea` executed. Read-only verification: 2026-12-22 02:00:48 UTC.

- Corrected UI retained: `dpl_Fo86Bahptp3ecgAcLPyBxwK3Un5L`; production aliases match. Five cron definitions preserved; preview unchanged.
- Normal Core: `1e7faf50-ae89-44c6-97b6-2496b7059d7d`, deployment `e05d9e69-0140-4cd8-bbcf-96b3a01f0e4d`.
- Exact readiness row activated; all three schedules restored using captured full postimage CAS, with cursors preserved.
- Owner published only temporary release-rule removal. Active firewall version 4 verified; release rule absent.
- Natural Orders run completed at 01:57:07 UTC: 50 seen, zero failed, no error. Next scheduled run started at 02:00:47 UTC.
- 245 canonical orders; 303 financial rows; zero duplicate provider-order or financial-event keys. Financial rows missing lineage fell from 74 before recovery to 45 at verification.
- Correct webhook endpoint responds 400 `signature_missing` to an unsigned probe. Actual signed delivery remains unproven.
- STOP unchanged. No historical retry or historical rollback performed.

## Publication disposition

The R2 UNKNOWN supervisor evidence is preserved. Separate ledger/backend/database reconciliation established NOT COMMITTED: no publication route, approvals or published rows; all 158 selected source assignments remained NULL. Full source recheck retained 158 orders / 155 people / 87 exclusions.

Provider logs locate SQLSTATE 57014 in the publisher's cross-context identity conflict predicate, inside the bulk publication DO statement. The PostgreSQL 10-second statement timeout fired; the 90-second supervisor deadline did not. This is distinct from the resolved membership-index defect.

Read-only focused planning reproduction: automatic planning cancelled after 10.251 seconds; force_generic_plan completed the fixed 158-iteration predicate loop in 2.307 seconds under the same 10-second limit. Full corrected publication and 475-record rollback have NOT yet been exercised. A function-scoped planning configuration is a candidate correction only; no production configuration change or retry is authorized or executed.

Actual Mitch historical client acceptance remains pending. Restoration does not imply publication completion or complete maintenance-gap coverage. Continue existing cursor-based ingestion; qualify additional catch-up records separately without expanding the accepted cohort.
