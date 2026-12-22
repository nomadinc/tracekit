# NMI merchant security-key connectivity — bounded contract proposal

Status: proposed offline amendment; **not activated**. Owner direction: 2026-12-22. Applies UAAS and the Five-Day Connector Standard. Coordinate implementation on `feature/shared-payment-providers`; do not introduce another importer or change the accepted ownership guard silently.

## Demonstrated blocker and minimum alternative

Inspected shared-payment worktree at `818e6dedd9f7abe47d4ec6977aaed8a53301be70` without editing it; it has concurrent staging/UI work. Existing `nmiPaymentAdapter.verify` requires a `merchant.gateway_id` from Classic `report_type=profile`. Ordinary merchant profiles do not guarantee that field, so `onboardPaymentProvider` stops before saving the key. Classic transaction reading already exists in the same adapter. The current failure is the immutable-merchant verification contract, not a missing importer or need for Partner API connectivity.

NMI documents merchant security-key authentication for Classic Query (`https://docs.nmi.com/reference/query`) and merchant key management (`https://docs.nmi.com/docs/creating-and-managing-security-keys`). Use only the existing allowlisted HTTPS Classic query transport, response/error validation, bounded reads and existing credential encryption. Never use a transaction-processing endpoint or create a charge to prove connectivity. No partner/reseller credential is required for this proposed mode.

**Accept key-scoped connectivity as a distinct assurance level.** An authorized tenant operator explicitly selects the organization, authorized Business Context, environment, connection label and import floor, and attests authorization to connect the supplied merchant key. A successful bounded authenticated Query request proves that the key can read its credential-scoped dataset. It does not independently establish a merchant's legal or immutable gateway identity. Empty successful reports are valid connectivity evidence, not completed imports or financial authority.

## Exact separation

- `credential_access`: verified only by the supported authenticated Query result; bind provider, environment, allowlisted endpoint, encrypted credential version and setup request.
- `merchant_identity`: **unverified** unless the existing independent immutable verification succeeds. Merchant label or caller-entered ID is a claim only.
- `connection_namespace`: server-generated opaque connection identity, not a fabricated merchant ID or a trusted alias. Read/import deduplication includes tenant, connection, credential binding and exact provider event identity.
- Connected / Initial Import Complete / Automatic Sync Enabled are separately evidenced shared lifecycle states. Merchant identity and Dashboard Ready remain separate; Dashboard Ready is not granted by connectivity.
- Retain source observations, exact event IDs, signed amounts/currency/timestamps, evidence and replay fingerprints using the shared page transaction, leases, checkpoints and scheduler. All observations remain `salesRevenue=false`.
- **No authoritative canonical financial publication or canonical corroboration from an unverified identity binding.** Enforce that in the existing database canonical-link/publication guard as well as the service; direct RPC attempts must fail. No new sales recognition, fee/refund origination or relaxed matching.

## Minimum bounded implementation delta

1. Existing Gateway Wizard: add explicit NMI assurance mode `credential_scoped`, normal security-key entry and the clear unverified-merchant label. Keep existing legacy NMI setup behavior untouched. Do not route users around the reviewed guard using the legacy wizard.
2. `api/src/connectors/payments/contracts.ts` and `nmi-adapter.ts`: discriminated verification result separating credential read capability from verified external merchant identity. Preserve the current strict identity result/path. Reuse Classic Query `readPage`, not a standalone importer.
3. `ui/lib/commerce/payment-service.ts`: authorize the real actor and exact context using the shared permission checks; do not require financial reconciliation authority merely to connect/import when publication is withheld. Keep `financials.reconcile` on canonical confirmation. Encrypt via the existing credential envelope and perform one atomic setup RPC.
4. Existing shared readiness migration/RPC: minimum additive protected assurance/binding fields and a versioned credential-scoped setup path. Database authorization revalidates actor/membership/context; the credential-scoped path can only create **unverified** merchant bindings. Existing verified and legacy records are not rewritten. No browser-selected assurance upgrade.
5. Duplicate credentials: reuse an existing fingerprint mechanism if one exists; inspection did not establish a shared exact-key onboarding guard. Otherwise add a server-side keyed fingerprint of normalized provider/environment/endpoint/security-key bytes, with atomic uniqueness and generic conflict responses. Never store/display a raw key or unkeyed short-key digest. Same key replays converge only for the same authorized connection; cross-tenant duplicate attempts reveal no owner details. Two different keys for one unverified merchant cannot be assumed distinct merchants or safely summed; keep financial publication withheld. Credential rotation must not implicitly prove merchant continuity.
6. `payment-host-core.ts`, page persistence, health and canonical evidence-link RPC: carry the protected assurance and opaque binding through existing scope checks; maintain event identity/fingerprints, immutable conflict rejection and no duplicate monetary effects. Recheck revoked credentials, context loss and paused controls. Do not replace `payment_external_id` with an unverified claim in a verified path.

No production SQL, keys, permission changes, schedules or host changes are included. Existing NH Discounts connections remain on their current adapter/configuration with no auto-migration. Owner reports eleven NMI accounts; the earlier shared receipt covers twelve total legacy configurations. Those are different quantities and must be enumerated separately in acceptance.

## Focused independent acceptance proposal

Review only the new assurance contract and its enforcement before production use. Required synthetic/native cases:

- Normal merchant profile without gateway ID connects in explicit credential-scoped mode, retains `merchant_identity=unverified`, completes bounded historical import and naturally scheduled fresh-page simulation through the shared host.
- Invalid/denied keys, invalid XML, off-host/redirect responses and missing capabilities fail without saving partial setup. No partner request or payment-processing call occurs.
- Two tenants and two NMI connections per tenant; identical provider transaction IDs in separate authorized scopes; cross-tenant/context denial and revoked membership; unchanged already-correct/paused accounts.
- Same-key duplicate/race/replay and cross-tenant opaque conflict; changed-key rotation cannot silently retain merchant assurance; no orphan credentials, schedules or bindings on failure.
- Direct SQL/RPC attempts to promote assurance, link canonical events or publish financial effects from an unverified binding are rejected. Forged merchant IDs, key possession and caller labels cannot substitute for immutable verification.
- Payments/refunds retain exact event identity and evidence; page retries do not duplicate observations; unverified observations never enter financial totals. Verified existing paths retain their strict checks.
- Preserve each of the eleven owner-identified NMI configurations and all other legacy configurations; no assumed mapping between fixture count and production count.
- PayPal and Stripe tests/releases remain independent. Do not wait for NMI acceptance to release an otherwise eligible provider.

Required disposition: bounded WS-022 acceptance of this changed trust/authorization contract, followed by the smallest implementation review and separately authorized staging/live connection proof. This proposal is concrete source preparation, not a claim that new NMI connectivity or automation is already operational.
