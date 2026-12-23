# Executive Dashboard Validation Checklist

Use this checklist before launching or materially changing the Executive Dashboard. Do not mark a section complete until the dashboard values have been compared against the relevant source systems or accepted reconciliation records.

## Commerce

- [ ] Orders match source.
- [ ] Sales match source.
- [ ] Revenue matches source.
- [ ] AOV matches source.
- [ ] Products and brands match source.

## Attribution

- [ ] Affiliate conversions match source.
- [ ] Affiliate commission matches source.
- [ ] Source/campaign attribution matches source.

## Financial

- [ ] PayPal payments match.
- [ ] Refunds match.
- [ ] Partial refunds match.
- [ ] Chargebacks match.
- [ ] Chargeback fees match.
- [ ] Processing fees match.
- [ ] Reversals match.
- [ ] NMI snapshot totals match.
- [ ] NMI configured fee model matches contract.

## Profit

- [ ] Operational Profit formula verified.
- [ ] No duplicate deduction.
- [ ] Missing cost behavior verified.
- [ ] Snapshot Mode verified.
- [ ] Stale-source behavior verified.
- [ ] Reliable Through verified.
- [ ] Incomplete mapping behavior verified.

## Reconciliation

- [ ] Calculated amount preserved.
- [ ] Statement amount preserved.
- [ ] Variance calculated.
- [ ] Adjustment preserved.
- [ ] Closed period behavior verified.

## UI

- [ ] Loading state.
- [ ] Empty state.
- [ ] Partial data state.
- [ ] API failure state.
- [ ] Mobile layout.
- [ ] Accessibility.
- [ ] Filters.
- [ ] Navigation.
- [ ] Timestamps and timezone.

## Performance — mandatory release gate

- [ ] Pin [RPAS v1.0](../workstreams/REPORTING_PERFORMANCE_ACCEPTANCE.md); record RP-01–04 dispositions.
- [ ] Ordinary 30-day qualified report p95 <=5 seconds across representative supported workloads (cold/warm), no ordinary request reaching the current 20-second UI deadline; valid baseline comparison and scale/ingestion evidence.
- [ ] Actual authorized client pre/post timing and correct rendered results for at least two organizations, matching exact scope/filter/period/currency and target identities. No shell, spinner or HTTP 200-only PASS.
- [ ] No loss of financial correctness, qualified coverage, tenant isolation or freshness; fail closed on timeout or unverified gate. No production authorization implied.

## Historical onboarding and coverage acceptance

- [ ] Apply [Automated Historical Onboarding Standard (AHOS v1.0)](../workstreams/AUTOMATED_HISTORICAL_ONBOARDING.md) and record AHO-01–06 applicable dispositions for account/data changes.
- [ ] Verify actual authorized historical and current qualified inventory, legacy and new-account coverage, correct financial authority and no duplicate canonical effects. A raw import or empty context is not positive client-detail acceptance.
- [ ] Show coverage/freshness/held gaps truthfully, observe eligible new data and preserve RPAS latency and ingestion during backfill. Do not mark Dashboard Ready when applicable output gates remain held.
