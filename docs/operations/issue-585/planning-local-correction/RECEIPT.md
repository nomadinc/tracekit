# Transaction-local planning correction

The only runtime change is in the administrator adapter's publish transaction: `SET LOCAL plan_cache_mode='force_generic_plan'`. The fixed setting is also bound into `plan_digest`. There is no ALTER FUNCTION, ALTER ROLE, ALTER DATABASE, session-wide planning change, timeout increase or publisher/kernel edit. Existing signed plans cannot authorize the new plan digest.

Native PostgreSQL 17.11: **6/6 focused tests passed**. Ordinary nonsuperuser postgres administrator; RLS-enabled source fixture; frozen migration/publisher and original candidate-row locks; 100,000 additional synthetic foreign membership rows and the accepted person-ID index. Server-observed publication settings: force_generic_plan, statement_timeout=10s, lock_timeout=2s. Full publication158, private capture475, zero-DML reconciliation, exact rollback475 completed in0.893seconds; test operation deadline60seconds is stricter than production supervisor90seconds. Rollback explicitly exercised at10seconds per statement. Transaction-local planning resets to auto after COMMIT. Exact publisher body/configuration/owner/ACL unchanged. Ownership drift, missing capture and rollback postimage drift rejected with database poststate checks. STOP blocks COMMIT; lost acknowledgment retains UNKNOWN with exactly one COMMIT dispatch and no retry.

This is synthetic native isolation/performance evidence, not a claim of production-host equivalence. Separately, the production read-only mirror uses the actual complex view: automatic planning hit the existing10second limit, while generic planning completed158predicate iterations in2.307seconds. No production publication was retried.

## Fresh eligibility and service evidence

Read-only recheck at02:07:07UTC:43of158orders differ from the prior guards.42have newly retained order evidence/hash/run pointers;43person preimages changed.115orders/114people still match the original guards exactly. Those43are NOT currently approved by their old guards; no automatic refresh or evidence substitution is permitted. Original158/155/87cohort, pilot receipt and aborted/UNKNOWN evidence remain intact.

The bounded read-only `verify-changed-evidence.mts` reuses the accepted byte proofs only when provider identity, ownership and unchanged complete identity/evidence/membership guards agree (person preimage is freshly bound). It retrieves at most42changed order objects, verifies exact bytes/hash/provider/order/customer/test/status/timestamp, and compares metadata again afterward. No unchanged object downloads, credential lookup/creation, payload retention or publication. Its local owner execution is pending; counts must not be represented as158current source-verified until its actual receipt passes and transaction-time guards are fresh.

Natural ingestion at02:08:29UTC: two completed Orders runs,50and28records seen, zero failures;248canonical orders,309financial rows,16missing lineage (previous74), zero duplicate provider-order/financial-event keys, all3schedules enabled. No signed webhook receipt yet. Current UI/Core and webhook configuration remain unchanged, STOP preserved, no hold introduced.

## Next exact production approval

Not executable yet: the changed-evidence receipt is required before checksum-binding a fresh full158publication authority. Do not sign or retry R2; its invocation was consumed and window expired. Submit only this transaction-local correction for bounded independent acceptance; no accepted architecture review is reopened.

Once qualification passes, prepare one new nonce/fresh cutoff/authority/execution SQL/plan/manifest with the exact refreshed158guards and475capture contract. Retain currently serving Fo86/normalCore, existing readiness and webhook settings. No UI build, deployment or activation is needed. Minimize the hold to capture/disable the same3schedules, exclude manual/webhook/legacy producers using the already accepted controls, drain active runs, sign fresh stage, invoke the90second supervisor once, verify capture/poststate, and immediately restore exact captured controls under the separately signed restoration grant. Keep Mitch acceptance outside the ingestion hold. Firewall publication/removal remains the owner checkpoint. Any UNKNOWN is reconciled read-only; no automatic retry. Historical rollback requires its separately signed exact new475record capture and postimage CAS. Preserve STOP.

The eventual request cannot truthfully name158fresh eligible records or its final checksum before the pending byte proof. No production mutation is authorized by this receipt.
