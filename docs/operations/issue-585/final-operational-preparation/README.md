# Final operational preparation

No production mutation in this preparation. URL-only authorization is recorded, but execution is deferred to the final cutover because only the existing READY candidate demonstrates shared webhook/scheduler compatibility. Current unsigned probe400 proves the route exists, not successful signed processing. Candidate remains `dpl_Fo86Bahptp3ecgAcLPyBxwK3Un5L`, source `c9b4af1381dfe743f506e16d0e2f52485040d29d`; no rebuild/promotion.

Provider webhook102 is INACTIVE, event order.created, API2024-04-01. The existing authorization must preserve inactive state. Enabling it requires an explicit additional owner decision. Seven-day provider display has zero events, while durable database history contains two event receipts/six deliveries under the former tenant in September. This does not prove unauthorized end-user access; no historical record is reassigned or deleted.

Maintenance-gap coverage is NOT zero: two upstream candidates after the old cutoff are absent from canonical storage. Their eligibility is not verified and they are excluded from the fixed158 publication. Normal Orders import is still stuck at its retained December10 checkpoint under the old serving code. After the corrected release, replay the preserved cursor, deduplicate using existing canonical/source keys, and qualify any pre-cutoff arrivals separately. Never move the cutoff backward, expand the cohort or imply publication authorization for unknown records.

Fresh read-only recheck:158 unchanged order guards,155 people,87 exclusions,zero new exceptions,zero Storage reads. Full source/row checks remain mandatory under final locks.

## Permanent onboarding correction (source only)

Both new Next29 connection setup and existing-account publication/reconnect now invoke the shared read-only provider registration verifier before publication binding. The verifier checks exact account/organization/connection/active store ownership, compares the credential store with the persisted provider account, and reads bounded provider webhook pages. All TraceKit destinations must equal the server-generated stable URL for that owned connection and use only supported order.created. Foreign/stale/inactive wrong targets, duplicate hooks, unsupported topics, unreadable provider state and unsafe pagination fail closed before authority/scheduler binding. Missing and inactive registrations are explicitly distinguished from active webhook readiness; no provider writes or permission changes occur. Unrelated vendor hooks are preserved.

Provider API read requires existing webhooks:read capability. Failure returns explicit webhook_destination_unverified; no automatic scope expansion. The provider response secret is not returned/logged. A later out-of-band provider-admin edit cannot be prevented by an onboarding-time read.

Focused tests36/36 PASS, including both real handler entrypoints refusing publication binding after verification failure and accepted onboarding regressions. Strict standalone verifier typecheck PASS. Full repository tsc exits2 on errors outside these changed paths; full output retained, no claim of global typecheck success. No changed-path diagnostics remain. This source correction is NOT in the existing READY deployment; request bounded review of this guard only, and a separately authorized targeted rollout before declaring future-account prevention operational. Do not rebuild the existing candidate or silently claim it contains the new guard.

Official provider read contract: https://developers.nextcommerce.com/docs/admin-api/reference/2023-02-10/webhooks/webhooksList (webhooks:read, paginated results; current stored API version is passed unchanged). Native provider API execution of the new verifier has not been claimed.
