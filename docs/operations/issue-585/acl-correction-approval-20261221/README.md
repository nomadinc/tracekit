# Exact ACL correction — PENDING explicit owner authorization

Committed frozen schema installation exposed provider default-privilege overlay; production follow-up is HELD. No corrective production SQL has run.

RequestSHA256 **68c7af6b0f1d4cf72ef91c14a3d2e8ba37ff030a38bd1d4fcd4719f85ac45afb**.
SQLSHA256 **e5a54f7e4330e37ec66fffc6970dace123aecf12e3ca627f659c00ef3a5b6556**.
Window actual preparation **2026-12-21 17:35:26–19:35:26UTC**.

## Fixed scope

13exact new publication relation OIDs and both frozen function hashes/ACLs are bound in request.json. Existing postgres operator; single Supabase apply_migration name publication_service_acl_boundary; exact correction.sql bytes plus one provider history row. New runtime onboarding migration is NOT included.

Remove excess service_role object rights and restore only accepted intended rights: SELECT on all13relations; INSERT/UPDATE additionally on published_orders; publisher RPC EXECUTE retained; extra latch EXECUTE removed. No default ACL change, source table permission change, function-body change, customer/order/route mutation, membership/credential/host/service/STOP operation.

Generic correction source is a NEW migration; original frozen migration is unchanged. Its guards require exact trustedpostgresoperator,13expected objects owned bypostgres and both exact frozen function bodies; final effective-privilege check aborts if inherited broad privileges would defeat the boundary. One transaction; failed guards roll back all ACL changes. Native positive and negative tests use disposable PG17 ordinarypostgres and synthetic158-order fixture only.

Actual executed focused tests: native4/4PASS (positive exact boundary/default+source preservation; untrusted caller; inherited broad authority; changed function identity); PGlite2/2PASS (real provider default ALL before frozen migration, intended ACL normalization and atomic negatives). Logs are unedited; no customer payloads/credentials. Test fixture option only adds synthetic default grants/unseeded mode; accepted implementation functions remain byte-identical.

## Execution and evidence after approval

Verify all hashes, actual UTC and explicit approval. Fresh reads must match the13object OIDs/ACL preimages, frozen function bodies, four empty publication tables, inactive Grant1A graph/OIDs and independentpostgresaccess. Verify global default/sourceACL snapshots and no concurrent adminDDL/publication. Any mismatch stops, no adoption.

Seal private intent and preimages, apply exact correction once, capture provider result and actual generated ledger version/name. Independently inspect every object ACL and effective privileges: no route/approval/journey writes, no published-order DELETE/TRUNCATE/REFERENCES/TRIGGER/MAINTAIN, SELECT retained, publisherINSERT/UPDATE/EXECUTE retained; anon/auth/PUBLIC denied; global defaults/sourceACLs/frozen bodies/role graph unchanged. Tables must remain empty.

Unexpected/error/unknown outcome stops; read-only reconcile exact ACLs and ledger, never blind retry. On successful correction retain the intended narrow ACL; automatic restoration of excessive privileges is forbidden. No DROP/revocation/other recovery mutation is bundled.

## Owner authorization

> I authorize request issue585-publication-acl-correction-20261221, SHA-256 68c7af6b0f1d4cf72ef91c14a3d2e8ba37ff030a38bd1d4fcd4719f85ac45afb, on project uoeosoiegatlqtzemsfv during December 21, 2026, 17:35:26–19:35:26 UTC. Anthony, assisted by Mac Codex through the existing postgres migration channel, may apply correction.sql SHA-256 e5a54f7e4330e37ec66fffc6970dace123aecf12e3ca627f659c00ef3a5b6556 once after fresh exact OID/ACL/empty-state prechecks, including its provider migration record. Only the listed service_role ACLs may be normalized. No global defaults, source privileges, function bodies, routes, credentials, onboarding activation, deployment, publication or STOP may change. Stop on drift or uncertainty without retry.

Package checksum is SHA256 of SHA256SUMS returned separately. Bounded WS022 ACL-only independent review is requested; no reopening accepted migration/function-body or historical evidence reviews.

