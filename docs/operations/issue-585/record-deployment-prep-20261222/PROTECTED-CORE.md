# Exact inactive Core testing: verified limitation and minimum proposed scope

No change applied. Do not use this document as execution authority.

## Current verified state

Worker `tracekit-api`, tag `31573ad90dc34277b780da162ce97a2c`, account `d1517c73e346286969b2ca57d7af7abf`. Live1e7 at100%; `workers_dev=false`, `previews_enabled=false`; account subdomain `anthony-d15`. Access application enumeration returned an empty list. Existing operator can read it; the Zero Trust organization endpoint returned403, so organization setup/management authority is not established. Do not infer that Zero Trust is absent from that403.

There is no verified current protected URL for an arbitrary uploaded inactive version. This is the concrete release prerequisite, not a request for generic runner information.

## Mechanisms evaluated

- A version override only selects a version in the current deployment, including a0% member. Upload alone is insufficient. Adding a0% member changes the active deployment; a header is not an authorization boundary. No zero-percent deployment or public override channel is authorized or proposed as a silent workaround.
- Version URLs execute the exact uploaded version with its bindings/resources. They are not an isolated database and must be restricted to read-only acceptance. They are public unless protected; do not enable them first and add protection later.
- The installed Wrangler4.63 remote-development preview uploads a separate temporary script. It does not prove execution of the uploaded immutable version. A cloned Worker or source-only local test likewise cannot be represented as exact-version acceptance.
- The exact reviewed UI `scoped-core-runtime.ts` forwards only `accept` and `x-tk-secret` for GET. It has no Cloudflare Access credential transport. Per-deployment environment values alone cannot add those headers. A human Access login in the browser does not authenticate Vercel's server-to-server request. A UI staged against the old production Core can test fallback compatibility, but cannot pass the changed-Core combination gate.

## Minimum supported proposed protected channel

Subject to separate explicit authorization and focused transport acceptance:

1. Existing owner manages **one preview-only Access application** for worker tag31573ad90dc34277b780da162ce97a2c. Scope destination `preview_worker`, never `worker`, `all_workers` or all-account previews. Keep production routes and workers.dev disabled. Establish default-deny protection and read it back **before** enabling any Version URL. Existing authenticated owner dashboard can establish the actual Zero Trust prerequisite; no new administrator account or broader API token is presumed.
2. Permit one dedicated short-lived **Service Auth** identity for the staged server and optionally Anthony's exact existing identity for read-only diagnostics. No Everyone, bypass, email-domain wildcard or IP-range allowance. Request token duration2h and verify returned expiry; reject a longer/unbounded token. Store the token directly in owner-controlled secret custody and only candidate-specific server environment. Never place it in NEXT_PUBLIC values, source, command arguments, public receipts or global production environment. Current credentials are neither repurposed nor decrypted. Token name: `issue585-record-staging-r1`. Authorization for credential creation must be explicit.
3. After policy readback and an unauthenticated-denial test, enable only `previews_enabled=true` for this Worker while `enabled=false` remains. No traffic/routes/cron/queue update. An actual version URL is derived from the returned version identity under `anthony-d15.workers.dev`, never guessed before the upload. Protect all its paths, including public tracking/write paths. Acceptance itself only sends approved GETs; the Access layer authenticates, it does not make production resources a sandbox.
4. **Necessary minimal integration, not implemented by this preparation:** a server-only staging transport must send the two Access headers only to the pinned exact version URL and only for the applicable scoped GETs. Restrict selection to the exact immutable staged UI hostname (validated Vercel deployment identity), preserve normal live-host routing to the existing Core hostname, reject redirects and invalid/mismatched version/configuration. Never trust browser headers/query settings to select another backend. Preserve existing session, tenant and permission projection. This lets the same staged production-target UI build move to the production hostname without retaining a dependency on an expiring staging credential. Pin the new transport-only source and test missing/invalid credentials, host/redirect/tenant rejection and live-host behavior. It necessarily changes the exact UI source; do not falsely label it unchanged reviewed source or create a disposable UI first that must be rebuilt later.
5. Verify anonymous403, valid staged-server read, direct unauthorized Core/write rejection, and exact version/configuration execution. Protecting a URL or obtaining200 does not prove the candidate identity: bind the provider version URL, metadata/code digest and observed changed projection, with no fallback to old Core. Capture only sanitized receipt hashes publicly.
6. After separately authorized activation and post acceptance: disable Version URLs first, verify readback, revoke the staging service identity and remove only the created preview Access application if desired. Never expose URLs by deleting the policy first. No production permissions, data or STOP change. Keep useful deny protection if cleanup cannot be verified; do not retry blindly.

## Exact proposed API scope (NOT EXECUTED)

- Read/one create `POST /accounts/d1517c73e346286969b2ca57d7af7abf/access/apps`, `type=self_hosted`, name `issue585-record-staging-r1`, destinations only `[{"type":"preview_worker","worker_id":"31573ad90dc34277b780da162ce97a2c"}]`; Service Auth policy bound to the single actual returned service-token ID. An unresolved token ID is not an executable approved body.
- One service-token create in `/accounts/.../access/service_tokens`, name above, duration `2h`; no new general API token or admin grant. IDs/secret material remain private; permit only the exact staged deployment and expiry. Independently verify API availability/authorization before issuing a mutation request.
- Worker subdomain update body `{"enabled":false,"previews_enabled":true}` only after the protection precondition, then exact reversal `{"enabled":false,"previews_enabled":false}` on authorized cleanup. No domain/traffic changes.
- Candidate-specific Vercel server environment only for the protected version URL and service credentials, after the minimal transport correction is accepted. No global environment mutation. No additional Worker, DNS, tunnel, queue, database or importer.

These are a precise proposal, not a fully bound production request: the current reviewed source lacks the transport and no actual service-token/app IDs exist. The smallest next owner action, if no existing protected channel is supplied, is to authorize the **offline transport-only amendment**, followed by its bounded check and a checksum-bound provider setup/staging grant. Do not stage a UI known to require rebuilding, or waive exact-candidate client acceptance. The inactive Core artifact and all unchanged test evidence can be retained.

Official references, inspected2026-12-22:
- https://developers.cloudflare.com/workers/versions-and-deployments/version-overrides/
- https://developers.cloudflare.com/workers/versions-and-deployments/version-urls/
- https://developers.cloudflare.com/workers/configuration/cloudflare-access/
- https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/
