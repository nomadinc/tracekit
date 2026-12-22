import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { randomUUID, createHash } from "node:crypto";
import { onboardPaymentProvider } from "../lib/commerce/payment-service";
import { paymentRuntimeHost } from "../lib/commerce/payment-host-core";
import { paypalPaymentAdapter } from "../../api/src/connectors/payments/paypal-adapter.ts";
import { nmiPaymentAdapter } from "../../api/src/connectors/payments/nmi-adapter.ts";
import { StripePaymentAdapter } from "../../api/src/connectors/stripe/payment-adapter.ts";
import { runPaymentSchedule } from "../../api/src/connectors/payments/runtime.ts";
import { paymentHealth } from "../lib/commerce/payment-health";
import type { TraceKitSessionContext } from "../lib/identity/persistent-types";
import type { PaymentRequest } from "../lib/commerce/payment-service";
import type { CommerceEvidenceStore } from "../lib/commerce/evidence-store";
import { isolatedPaymentPostgres } from "./helpers/payment-postgres";

const file = (name: string) => readFileSync(new URL(`../../supabase/migrations/${name}`, import.meta.url), "utf8");
function table(source: string, name: string) {
  const start = new RegExp(`create table (?:if not exists )?(?:public\\.)?${name} \\(`).exec(source)?.index ?? -1;
  assert.ok(start >= 0, name);
  return source.slice(start, source.indexOf("\n);", start) + 3);
}
async function database() {
  const db = process.env.PAYMENT_TEST_PG_SOCKET ? await isolatedPaymentPostgres(process.env.PAYMENT_TEST_PG_SOCKET) : new PGlite();
  await db.exec(`DO $$ BEGIN CREATE ROLE anon; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
    DO $$ BEGIN CREATE ROLE authenticated; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
    DO $$ BEGIN CREATE ROLE service_role; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
    CREATE TABLE tracekit_accounts(id uuid PRIMARY KEY,status text);
    CREATE TABLE tracekit_users(id uuid PRIMARY KEY,workos_user_id text,status text);
    CREATE TABLE tracekit_organizations(id uuid PRIMARY KEY,owning_account_id uuid REFERENCES tracekit_accounts(id),status text,UNIQUE(id,owning_account_id));
    CREATE TABLE tracekit_business_contexts(id text PRIMARY KEY,organization_id uuid REFERENCES tracekit_organizations(id),account_id uuid REFERENCES tracekit_accounts(id),status text);
    CREATE TABLE tracekit_roles(id uuid PRIMARY KEY,role_key text,permissions text[]);
    CREATE TABLE tracekit_memberships(id uuid PRIMARY KEY,user_id uuid REFERENCES tracekit_users(id),role_id uuid REFERENCES tracekit_roles(id),organization_id uuid,account_id uuid,status text,effective_from timestamptz,effective_until timestamptz);
    CREATE TABLE tracekit_business_context_access(membership_id uuid,organization_id uuid,business_context_id text,status text);
    CREATE TABLE tracekit_permission_overrides(membership_id uuid,organization_id uuid,capability text,effect text);
    CREATE TABLE tracekit_audit_events(actor_user_id uuid,account_id uuid,organization_id uuid,action text,target_type text,target_id text,result text,permission_evaluated text,correlation_id text,metadata jsonb);`);
  const safe = file("036_financial_event_matches.sql");
  const start = safe.indexOf("create or replace function public.financial_reconciliation_metadata_is_safe");
  await db.exec(safe.slice(start, safe.indexOf("$$;", start) + 3));
  const commerce = file("039_commerce_persistence_v1.sql");
  for (const name of ["commerce_provider_connections", "commerce_provider_accounts", "commerce_provider_credentials", "commerce_sync_runs", "commerce_evidence_records"]) {
    await db.exec(table(commerce, name));
    if (name === "commerce_provider_connections") await db.exec("CREATE UNIQUE INDEX ON commerce_provider_connections(organization_id,id); ALTER TABLE commerce_provider_connections ADD setup_request_id uuid; CREATE UNIQUE INDEX ON commerce_provider_connections(organization_id,setup_request_id) WHERE setup_request_id IS NOT NULL;");
    if (name === "commerce_provider_accounts") await db.exec("CREATE UNIQUE INDEX ON commerce_provider_accounts(organization_id,connection_id,id);");
    if (name === "commerce_sync_runs") await db.exec("CREATE UNIQUE INDEX ON commerce_sync_runs(organization_id,connection_id,provider_account_id,id);");
  }
  await db.exec("CREATE UNIQUE INDEX ON commerce_provider_credentials(connection_id,credential_type) WHERE revoked_at IS NULL;");
  await db.exec(table(file("050_continuous_commerce_intelligence_v1.sql"), "commerce_sync_schedules"));
  await db.exec(`ALTER TABLE commerce_sync_schedules ADD activation_state text DEFAULT 'disabled',ADD sync_frequency text DEFAULT 'hourly',ADD lease_owner text,ADD lease_expires_at timestamptz,ADD lease_heartbeat_at timestamptz,ADD successful_through_at timestamptz,ADD active_window_start_at timestamptz,ADD active_window_end_at timestamptz,ADD resume_cursor text,ADD last_completed_at timestamptz,ADD last_failed_at timestamptz,ADD last_error_code text;
    ALTER TABLE commerce_sync_schedules ADD CONSTRAINT commerce_sync_schedules_lease_check CHECK ((lease_owner IS NULL AND lease_expires_at IS NULL AND lease_heartbeat_at IS NULL) OR (nullif(btrim(lease_owner),'') IS NOT NULL AND lease_expires_at IS NOT NULL AND lease_heartbeat_at IS NOT NULL));
    CREATE TABLE tracekit_production_controls(organization_id uuid,capability text,activation_state text);
    CREATE TABLE commerce_connection_pauses(connection_id uuid,organization_id uuid,paused boolean);
    CREATE FUNCTION commerce_schedule_permitted(p_organization_id uuid,p_connection_id uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT coalesce((SELECT activation_state='enabled' FROM tracekit_production_controls WHERE organization_id=p_organization_id AND capability='commerce_scheduler'),false) AND NOT EXISTS(SELECT 1 FROM commerce_connection_pauses WHERE connection_id=p_connection_id AND organization_id=p_organization_id AND paused) $$;`);
  await db.exec(file("20260929052158_ws016_m5_provider_account_bindings.sql"));
  await db.exec(table(file("001_tracekit_core_ledger.sql"), "payment_transactions").replace("create table public.", "create table ").replace("create table payment_transactions", "create table public.payment_transactions"));
  // Real compatibility column from 014: new writes must never fall back to default.
  await db.exec("ALTER TABLE payment_transactions ADD workspace_id text NOT NULL DEFAULT 'default';");
  await db.exec(file("20261222122632_shared_payment_provider_readiness.sql"));
  await db.exec(table(file("000_tracekit_legacy_baseline.sql"), "conversions"));
  await db.exec(`ALTER TABLE conversions ADD account_id uuid,ADD organization_id uuid,ADD connection_id uuid,ADD provider_account_id uuid,
    ADD canonical_order_id uuid,ADD evidence_id uuid,ADD reconciliation_state text DEFAULT 'unreconciled',ADD data_quality_state text DEFAULT 'legacy_unverified',ADD processor_account_id text,ADD source_event_id text;
    CREATE TABLE platform_orders(canonical_order_id uuid PRIMARY KEY,account_id uuid,organization_id uuid,business_context_id text,platform text DEFAULT 'legacy');
    CREATE VIEW tracekit_financial_published_orders AS SELECT * FROM platform_orders WHERE false;`);
  await db.exec(table(commerce, "commerce_source_mappings"));
  await db.exec(file("20261222144054_payment_canonical_evidence_links.sql"));
  await db.exec(file("20261222154713_nmi_merchant_key_access_binding.sql"));
  await db.exec(file("20261222163418_nmi_accepted_credential_scoped_contract.sql"));
  if (process.env.PAYMENT_PREDECESSOR !== "1") await db.exec(file("20261222170849_nmi_cross_assurance_key_guard.sql"));
  return db;
}
async function tenant(db: Awaited<ReturnType<typeof database>>) {
  const ids = { actor: randomUUID(), membership: randomUUID(), organization: randomUUID(), account: randomUUID(), role: randomUUID(), context: `context-${randomUUID()}`, identity: `identity-${randomUUID()}` };
  await db.query("INSERT INTO tracekit_accounts VALUES($1,'active')", [ids.account]);
  await db.query("INSERT INTO tracekit_organizations VALUES($1,$2,'active')", [ids.organization, ids.account]);
  await db.query("INSERT INTO tracekit_users VALUES($1,$2,'active')", [ids.actor, ids.identity]);
  await db.query("INSERT INTO tracekit_roles VALUES($1,'organization-admin',ARRAY['connectors.manage','imports.manage','financials.reconcile','financials.view'])", [ids.role]);
  await db.query("INSERT INTO tracekit_memberships VALUES($1,$2,$3,$4,NULL,'active',now()-interval '1 day',NULL)", [ids.membership, ids.actor, ids.role, ids.organization]);
  await db.query("INSERT INTO tracekit_business_contexts VALUES($1,$2,$3,'active')", [ids.context, ids.organization, ids.account]);
  await db.query("INSERT INTO tracekit_business_context_access VALUES($1,$2,$3,'active')", [ids.membership, ids.organization, ids.context]);
  await db.query("INSERT INTO tracekit_production_controls VALUES($1,'commerce_scheduler','enabled')", [ids.organization]);
  return ids;
}
type Tenant = Awaited<ReturnType<typeof tenant>>;
const encrypted = { keyId: "synthetic", version: 1, iv: "\\x" + "11".repeat(12), ciphertext: "\\x" + "22".repeat(32) };
async function onboard(db: Awaited<ReturnType<typeof database>>, t: Tenant, provider: string, external: string, request = randomUUID()) {
  const result = await db.query<{ value: any }>("SELECT payment_onboard_connection($1,$2,$3,$4,$5,$6,$7,'live','Synthetic merchant',$8,'2026-01-01T00:00:00Z',$9,$10) AS value", [t.actor, t.identity, t.membership, t.organization, t.context, request, provider, external, { supported: ["payments"], unavailable: ["fees", "chargebacks"], ...(provider === "nmi" ? { ownership_state: "merchant_verified", identity_method: "provider_profile", credential_fingerprint: createHash("sha256").update(`synthetic:${external}`).digest("hex"), fingerprint_key_id: encrypted.keyId } : {}) }, encrypted]);
  return result.rows[0].value;
}
async function schedule(db: Awaited<ReturnType<typeof database>>, connection: string) {
  const result = await db.query<{ id: string }>("SELECT id FROM commerce_sync_schedules WHERE connection_id=$1", [connection]); return result.rows[0].id;
}
async function claim(db: Awaited<ReturnType<typeof database>>, id: string, owner = "worker-a") {
  const result = await db.query<{ value: any }>("SELECT payment_claim_schedule($1,$2,now()) AS value", [id, owner]); return result.rows[0].value;
}
function row(id = "overlap-1", amount = "25.00") {
  return { sourceEventId: id, transactionId: "provider-overlap", parentTransactionId: null, kind: "payment", amount, currency: "USD", occurredAt: "2026-01-01T12:00:00Z", qualification: "processor_evidence", salesRevenue: false,
    fingerprint: createHash("sha256").update(JSON.stringify([id, amount])).digest("hex") };
}
async function commit(db: Awaited<ReturnType<typeof database>>, lease: any, rows = [row()], next: unknown = null) {
  return db.query("SELECT payment_commit_page($1,$2,$3,$4,$5,$6,$7,$8)", [lease.scheduleId, lease.leaseOwner, lease.runId, lease.credentialId, lease.cursor, next,
    { payloadHash: "a".repeat(64), byteSize: 2, storageReference: `commerce-evidence/${lease.scope.organizationId}/${lease.scope.connectionId}/${lease.scope.providerAccountId}/payment_page/${"a".repeat(64)}` }, rows]);
}
test("atomic shared onboarding, tenant denial, multiple accounts, replay, leases and financial facts", async () => {
  const db = await database();
  try {
    const a = await tenant(db), b = await tenant(db);
    const connections = [];
    for (const provider of ["paypal", "nmi", "stripe"]) {
      connections.push(await onboard(db, a, provider, `${provider}-a-1`));
      connections.push(await onboard(db, a, provider, `${provider}-a-2`));
      connections.push(await onboard(db, b, provider, `${provider}-b-1`));
      connections.push(await onboard(db, b, provider, `${provider}-b-2`));
      await assert.rejects(onboard(db, b, provider, `${provider}-a-1`), provider === "nmi" ? /nmi_duplicate_key_conflict/ : /payment_ownership_conflict/);
      const repeat = await onboard(db, a, provider, `${provider}-a-1`);
      assert.equal(repeat.reused, true);
    }
    assert.equal((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM commerce_provider_credentials")).rows[0].n, 12);
    await assert.rejects(onboard(db, { ...a, context: b.context }, "paypal", "foreign-context"), /payment_context_unavailable/);
    await db.query("INSERT INTO tracekit_permission_overrides VALUES($1,$2,'connectors.manage','deny')", [a.membership, a.organization]);
    await assert.rejects(onboard(db, a, "paypal", "denied"), /payment_permission_denied/);
    await db.query("DELETE FROM tracekit_permission_overrides");
    // Synthetic legacy positive control: remove only the new-path marker, then freeze it.
    const legacy = connections[0];
    await db.query("UPDATE commerce_provider_connections SET metadata='{}' WHERE id=$1", [legacy.connectionId]);
    const before = JSON.stringify((await db.query("SELECT * FROM commerce_provider_connections WHERE id=$1", [legacy.connectionId])).rows);
    await assert.rejects(onboard(db, a, "paypal", "paypal-a-1"), /payment_existing_account_held/);
    assert.equal(await claim(db, await schedule(db, legacy.connectionId)), null);
    assert.equal(JSON.stringify((await db.query("SELECT * FROM commerce_provider_connections WHERE id=$1", [legacy.connectionId])).rows), before);
    for (const connection of connections.slice(1)) {
      const id = await schedule(db, connection.connectionId);
      const claims = await Promise.all([claim(db, id, "first"), claim(db, id, "competing")]);
      assert.equal(claims.filter(Boolean).length, 1);
      const first = claims.find(Boolean)!;
      const competingCommits = await Promise.allSettled([commit(db, first), commit(db, first)]);
      assert.equal(competingCommits.filter(result => result.status === "fulfilled").length, 1);
      await assert.rejects(commit(db, first), /payment_lease_or_checkpoint_conflict/);
      // Catch-up replay from the same window converges; overlapping external event IDs stay tenant/account scoped.
      await db.query("UPDATE commerce_sync_schedules SET resume_cursor=$2,next_overlap_at=now() WHERE id=$1", [id, JSON.stringify(first.cursor)]);
      const replay = await claim(db, id); await commit(db, replay);
      assert.equal((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM payment_transactions WHERE connection_id=$1", [connection.connectionId])).rows[0].n, 1);
      await db.query("UPDATE commerce_sync_schedules SET resume_cursor=$2,next_overlap_at=now() WHERE id=$1", [id, JSON.stringify(first.cursor)]);
      const changed = await claim(db, id);
      await assert.rejects(commit(db, changed, [row("overlap-1", "99.00")]), /payment_financial_fact_conflict/);
      assert.equal((await db.query<{ amount: string }>("SELECT amount::text AS amount FROM payment_transactions WHERE connection_id=$1", [connection.connectionId])).rows[0].amount, "25.00");
    }
    assert.equal((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM payment_transactions")).rows[0].n, 11);
    assert.equal((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM payment_transactions WHERE event_type='sale'")).rows[0].n, 0);
    assert.equal((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM payment_transactions WHERE workspace_id IS DISTINCT FROM organization_id::text")).rows[0].n, 0);
    const denied = await schedule(db, connections[1].connectionId);
    await db.query("UPDATE commerce_sync_schedules SET lease_owner=NULL,lease_expires_at=NULL,lease_heartbeat_at=NULL,next_overlap_at=now(),payment_attempts=4 WHERE id=$1", [denied]);
    assert.equal(await claim(db, denied), null);
    const acl = await db.query<{ allowed: boolean }>("SELECT has_function_privilege('authenticated','payment_onboard_connection(uuid,text,uuid,uuid,text,uuid,text,text,text,text,timestamptz,jsonb,jsonb)','EXECUTE') AS allowed");
    assert.equal(acl.rows[0].allowed, false);
  } finally { await db.close(); }
});

test("all three adapters use the same encrypted onboarding, scheduled host and atomic PostgreSQL commit", async () => {
  const db = await database();
  try {
    const a = await tenant(db), b = await tenant(db);
    const request: PaymentRequest = async (path, init) => {
      if (path.startsWith("rpc/")) {
        const name = path.slice(4), body = JSON.parse(String(init?.body));
        assert.match(name, /^payment_[a-z_0-9]+$/);
        const keys = Object.keys(body); keys.forEach(key => assert.match(key, /^p_[a-z_]+$/));
        const result = await db.query<{ value: any }>(`SELECT ${name}(${keys.map((key, i) => `${key}=>$${i + 1}`).join(",")}) AS value`, Object.values(body));
        return result.rows[0].value === null ? [] : [result.rows[0].value];
      }
      if (path.startsWith("commerce_provider_accounts?")) {
        const p = new URLSearchParams(path.split("?")[1]);
        return (await db.query("SELECT metadata FROM commerce_provider_accounts WHERE id=$1 AND organization_id=$2 AND connection_id=$3", [p.get("id")!.slice(3),p.get("organization_id")!.slice(3),p.get("connection_id")!.slice(3)])).rows;
      }
      assert.ok(path.startsWith("commerce_provider_credentials?"));
      const params = new URLSearchParams(path.split("?")[1]);
      const result = await db.query<Record<string, unknown>>("SELECT encryption_key_id,encryption_version,secret_iv,secret_ciphertext FROM commerce_provider_credentials WHERE id=$1 AND organization_id=$2 AND connection_id=$3 AND revoked_at IS NULL", [params.get("id")!.slice(3), params.get("organization_id")!.slice(3), params.get("connection_id")!.slice(3)]);
      // PostgREST bytea wire representation, rather than PGlite's Uint8Array.
      const bytea = (value: unknown) => typeof value === "string" ? value : "\\x" + Buffer.from(value as Uint8Array).toString("hex");
      return result.rows.map(row => ({ ...row, secret_iv: bytea(row.secret_iv), secret_ciphertext: bytea(row.secret_ciphertext) }));
    };
    const store: CommerceEvidenceStore = {
      async putImmutable(input) { const hash = createHash("sha256").update(input.payload).digest("hex"); return { storageBackend: "test_memory", storageReference: `commerce-evidence/${input.organizationId}/${input.connectionId}/${input.providerAccountId}/payment_page/${hash}`, contentType: input.contentType, payloadHash: hash, byteSize: input.payload.byteLength }; },
      async getAuthorized() { return null; }, async markErased() {}, async verifyHash() { return true; },
    };
    const key = { id: "synthetic-key", bytes: new Uint8Array(32).fill(7) };
    const session = (t: Tenant) => ({ user: { id: t.actor, status: "active" }, externalWorkosUserId: t.identity,
      activeAccount: { id: t.account }, activeOrganization: { id: t.organization, accountId: t.account },
      availableOrganizations: [{ id: t.organization, accountId: t.account }], membership: { id: t.membership, status: "active", organizationId: t.organization },
      effectivePermissions: ["connectors.manage", "connectors.view", "imports.manage", "financials.reconcile"],
      accessibleBusinessContexts: [{ id: t.context, organizationId: t.organization }], assurance: { impersonated: false } } as unknown as TraceKitSessionContext);
    for (const t of [a, b]) for (const provider of ["paypal", "nmi", "stripe"] as const) for (const n of [1, 2]) {
      const external = provider === "stripe" ? `acct_${t.organization.replaceAll("-", "")}${n}` : `${provider}-${t.organization}-${n}`;
      const today = new Date(); today.setUTCHours(0, 0, 0, 0);
      const from = new Date(today.getTime() - 86400000).toISOString(), to = today.toISOString();
      const firstEvent = new Date(today.getTime() - 43200000);
      const freshEvent = new Date(Math.floor((today.getTime() + Date.now()) / 2000) * 1000);
      let incremental = false;
      const transport: typeof fetch = async (input) => {
        const url = String(input);
        const transaction = incremental ? "overlapping-payment-new" : "overlapping-payment";
        const stripeTransaction = incremental ? "txn_shared_new" : "txn_shared";
        const eventDate = incremental ? freshEvent : firstEvent;
        if (provider === "paypal") {
          if (url.includes("oauth2/token")) return Response.json({ access_token: "synthetic-access-token" });
          if (url.includes("customer/disputes")) return Response.json({ items: [] });
          return Response.json({ account_number: external, total_pages: 1, transaction_details: [{ transaction_info: { paypal_account_id: "COUNTERPARTY", transaction_id: transaction, transaction_event_code: "T0006", transaction_status: "S", transaction_initiation_date: eventDate.toISOString(), transaction_amount: { value: "25.00", currency_code: "USD" }, fee_amount: { value: "-1.00", currency_code: "USD" } } }] });
        }
        if (provider === "nmi") return new Response(`<nm_response><merchant><gateway_id>${external}</gateway_id></merchant><transaction><transaction_id>${transaction}</transaction_id><condition>complete</condition><currency>USD</currency><action><action_type>sale</action_type><date>${eventDate.toISOString().replace(/[-:T]/g, "").slice(0, 14)}</date><amount>25.00</amount><response_code>100</response_code></action></transaction></nm_response>`);
        if (url.includes("/account?")) return Response.json({ object: "account", id: external });
        if (url.includes("balance_transactions")) return Response.json({ object: "list", has_more: false, data: [{ id: stripeTransaction, object: "balance_transaction", created: eventDate.getTime() / 1000, amount: 2500, fee: 100, net: 2400, currency: "usd", type: "charge", reporting_category: "charge", source: { id: "ch_shared", object: "charge", balance_transaction: stripeTransaction, customer: null } }] });
        if (url.includes("/charges/ch_shared?")) return Response.json({ id: "ch_shared", object: "charge", balance_transaction: stripeTransaction, customer: null });
        return Response.json({ object: "list", has_more: false, data: [] });
      };
      const adapter = provider === "paypal" ? paypalPaymentAdapter(transport) : provider === "nmi" ? nmiPaymentAdapter(transport) : new StripePaymentAdapter({ transport });
      const secret = provider === "paypal" ? JSON.stringify({ clientId: "synthetic-client", clientSecret: "synthetic-secret" }) : provider === "nmi" ? JSON.stringify({ securityKey: `synthetic-security-key-${external}` }) : "rk_live_synthetic";
      const connection = await onboardPaymentProvider(session(t), { provider, environment: "live", displayName: "Synthetic", externalAccountId: external, businessContextId: t.context, importFrom: from.slice(0, 10), setupRequestId: randomUUID(), secret }, { request, adapters: { [provider]: adapter }, key });
      const id = await schedule(db, connection.connectionId);
      const host = paymentRuntimeHost({ request, evidence: store, key, workerId: "synthetic-worker" });
      const outcome = await runPaymentSchedule(id, { [provider]: adapter }, host);
      assert.equal(outcome.state, "completed", `${provider}: ${JSON.stringify(outcome)}`);
      const facts = (await db.query<{ qualification: string }>("SELECT qualification FROM payment_transactions WHERE connection_id=$1", [connection.connectionId])).rows;
      assert.ok(facts.length > 0); assert.ok(facts.every(row => row.qualification === "processor_evidence"));
      const replayCursor = { from, to, page: 1, after: null };
      await db.query("UPDATE commerce_sync_schedules SET resume_cursor=$2,next_overlap_at=now() WHERE id=$1", [id, JSON.stringify(replayCursor)]);
      assert.equal((await runPaymentSchedule(id, { [provider]: adapter }, host)).state, "completed");
      assert.equal((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM payment_transactions WHERE connection_id=$1", [connection.connectionId])).rows[0].n, facts.length);
      incremental = true;
      await db.query("UPDATE commerce_sync_schedules SET resume_cursor=$2,next_overlap_at=now() WHERE id=$1", [id, JSON.stringify({ ...replayCursor, from: to, to: new Date().toISOString() })]);
      assert.equal((await runPaymentSchedule(id, { [provider]: adapter }, host)).state, "completed");
      assert.equal((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM payment_transactions WHERE connection_id=$1", [connection.connectionId])).rows[0].n, facts.length * 2);
      const state = (await db.query<{ successful_through_at: string; payment_initial_through: string; last_completed_at: string }>("SELECT successful_through_at,payment_initial_through,last_completed_at FROM commerce_sync_schedules WHERE id=$1", [id])).rows[0];
      const lifecycle = paymentHealth({ provider, connected: true, credentialActive: true, scopeBound: true, enabled: true, permitted: true, watermark: String(state.successful_through_at), initialTarget: String(state.payment_initial_through), lastSuccessAt: String(state.last_completed_at), errorCode: null, unavailable: [] });
      assert.equal(lifecycle.connected, true); assert.equal(lifecycle.initialImportComplete, provider !== "paypal"); assert.equal(lifecycle.automaticSyncEnabled, true); assert.equal(lifecycle.dashboardReady, false);
      const evidence = (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM commerce_evidence_records WHERE connection_id=$1", [connection.connectionId])).rows[0].n;
      assert.ok(evidence > 0);
    }
    assert.equal((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM commerce_provider_credentials")).rows[0].n, 12);
    assert.equal((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM payment_transactions WHERE event_type='sale'")).rows[0].n, 0);
    // Standard NMI profiles can authenticate access but cannot verify a merchant Gateway ID.
    const nmi = nmiPaymentAdapter(async () => new Response("<nm_response><merchant><company>Synthetic company</company></merchant></nm_response>"));
    const scoped = await nmi.verify(JSON.stringify({ securityKey: "synthetic" }), "caller-label", "live");
    assert.equal(scoped.ownershipState, "credential_scoped"); assert.equal(scoped.externalAccountId, "caller-label", "adapter does not fabricate a merchant ID; service allocates opaque namespace"); assert.equal(scoped.claimedExternalAccountId, "caller-label");
  } finally { await db.close(); }
});

test("twelve legacy connections remain unchanged; browser RLS, controls and revoked credentials fail closed", async () => {
  const db = await database();
  try {
    const legacy = await tenant(db), fresh = await tenant(db);
    await db.exec("CREATE TABLE integrations_credentials(platform text PRIMARY KEY,password_ciphertext text); CREATE TABLE integrations_settings(platform text PRIMARY KEY,auto_import_enabled boolean);");
    await db.query("INSERT INTO integrations_settings VALUES('paypal',false)");
    for (let index = 0; index < 12; index++) {
      const provider = index === 0 ? "paypal" : "nmi", external = `legacy-${index}`, connection = randomUUID(), account = randomUUID();
      const status = index > 7 ? "degraded" : "connected";
      await db.query("INSERT INTO commerce_provider_connections(id,account_id,organization_id,provider,display_name,environment,status,external_account_id) VALUES($1,$2,$3,$4,$5,'production',$6,$5)", [connection, legacy.account, legacy.organization, provider, external, status]);
      await db.query("INSERT INTO commerce_provider_accounts(id,connection_id,organization_id,provider_account_external_id,status) VALUES($1,$2,$3,$4,$5)", [account, connection, legacy.organization, external, status === "connected" ? "active" : "degraded"]);
      await db.query("INSERT INTO commerce_provider_account_bindings(provider,external_account_id,account_id,organization_id,connection_id,provider_account_id) VALUES($1,$2,$3,$4,$5,$6)", [provider, external, legacy.account, legacy.organization, connection, account]);
      await db.query("INSERT INTO integrations_credentials VALUES($1,'synthetic-encrypted-history')", [index === 0 ? "paypal" : `nmi:${external}`]);
    }
    const snapshot = async () => JSON.stringify((await db.query(`SELECT jsonb_build_object(
      'connections',(SELECT jsonb_agg(to_jsonb(c) ORDER BY c.id) FROM commerce_provider_connections c WHERE organization_id='${legacy.organization}'),
      'accounts',(SELECT jsonb_agg(to_jsonb(a) ORDER BY a.id) FROM commerce_provider_accounts a WHERE organization_id='${legacy.organization}'),
      'bindings',(SELECT jsonb_agg(to_jsonb(b) ORDER BY b.id) FROM commerce_provider_account_bindings b WHERE organization_id='${legacy.organization}'),
      'settings',(SELECT jsonb_agg(to_jsonb(s)) FROM integrations_settings s),
      'credentials',(SELECT jsonb_agg(to_jsonb(k) ORDER BY k.platform) FROM integrations_credentials k)) AS value`)).rows);
    const before = await snapshot();
    for (let index = 0; index < 12; index++) await assert.rejects(onboard(db, legacy, index === 0 ? "paypal" : "nmi", `legacy-${index}`), /payment_existing_account_held/);
    const connection = await onboard(db, fresh, "stripe", "acct_synthetic_new");
    const id = await schedule(db, connection.connectionId), lease = await claim(db, id);
    await db.query("UPDATE commerce_provider_credentials SET revoked_at=now() WHERE id=$1", [lease.credentialId]);
    await assert.rejects(commit(db, lease), /payment_binding_or_credential_changed/);
    assert.equal((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM payment_transactions")).rows[0].n, 0);
    // A separate new account proves pause/resume never bypasses the existing org control.
    const second = await onboard(db, fresh, "paypal", "synthetic-management");
    await commit(db, await claim(db, await schedule(db, second.connectionId)));
    const manage = (t: Tenant, action: string) => db.query("SELECT payment_manage_connection($1,$2,$3,$4,$5,$6,$7)", [t.actor, t.identity, t.membership, t.organization, t.context, second.connectionId, action]);
    await assert.rejects(manage(legacy, "pause"), /payment_management_denied/);
    await manage(fresh, "pause");
    assert.equal(await claim(db, await schedule(db, second.connectionId)), null);
    await db.query("UPDATE tracekit_production_controls SET activation_state='disabled' WHERE organization_id=$1", [fresh.organization]);
    await assert.rejects(manage(fresh, "resume"), /payment_schedule_held/);
    assert.equal(await snapshot(), before);
    // Existing browser grants can still read legacy unscoped rows, never new scoped observations.
    await db.query("INSERT INTO payment_transactions(platform,account_id,transaction_id,event_type) VALUES('paypal','legacy','legacy-event','payment')");
    await db.exec("GRANT SELECT ON payment_transactions TO authenticated; SET ROLE authenticated;");
    assert.equal((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM payment_transactions")).rows[0].n, 1);
    await db.exec("RESET ROLE;");
    assert.equal((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM payment_transactions")).rows[0].n, 2);
  } finally { await db.close(); }
});

test("parallel tenants commit overlapping IDs independently and review evidence can only gain unchanged verified facts", async () => {
  const db = await database();
  try {
    const a = await tenant(db), b = await tenant(db);
    const connections = await Promise.all([onboard(db, a, "stripe", "acct_parallel_a"), onboard(db, b, "stripe", "acct_parallel_b")]);
    const ids = await Promise.all(connections.map(connection => schedule(db, connection.connectionId)));
    const leases = await Promise.all(ids.map((id, index) => claim(db, id, `parallel-${index}`)));
    const held = { ...row(), kind: "unavailable", qualification: "review_required", fingerprint: "b".repeat(64) };
    await Promise.all([commit(db, leases[0], [held]), commit(db, leases[1], [row("overlap-1", "30.00")])]);
    assert.equal((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM payment_transactions")).rows[0].n, 2);
    await db.query("UPDATE commerce_sync_schedules SET resume_cursor=$2,next_overlap_at=now() WHERE id=$1", [ids[0], JSON.stringify(leases[0].cursor)]);
    const enriched = await claim(db, ids[0]); await commit(db, enriched, [row()]);
    assert.equal((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM payment_transactions WHERE qualification='processor_evidence'")).rows[0].n, 2);
    await db.query("UPDATE commerce_sync_schedules SET resume_cursor=$2,next_overlap_at=now() WHERE id=$1", [ids[0], JSON.stringify(leases[0].cursor)]);
    const bad = await claim(db, ids[0]);
    await assert.rejects(commit(db, bad, [row("new-event"), { ...row("invalid-event"), amount: "not-money" }]), /payment_observation_invalid/);
    assert.equal((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM payment_transactions")).rows[0].n, 2);
    assert.equal((await db.query<{ state: string }>("SELECT resume_cursor::jsonb->>'page' AS state FROM commerce_sync_schedules WHERE id=$1", [ids[0]])).rows[0].state, "1");
  } finally { await db.close(); }
});

test("canonical evidence reuses one monetary event with exact lineage, isolated tenants and concurrent replay", async () => {
  const db = await database();
  try {
    const a = await tenant(db), b = await tenant(db);
    async function event(t: Tenant, provider: string, external: string, source: string, kind: string, amount: string) {
      const order = randomUUID(), id = randomUUID();
      await db.query("INSERT INTO platform_orders(canonical_order_id,account_id,organization_id,business_context_id) VALUES($1,$2,$3,$4)", [order,t.account,t.organization,t.context]);
      await db.query("INSERT INTO conversions(id,account_id,organization_id,workspace_id,canonical_order_id,ledger_type,amount,currency,platform,processor_account_id,source_event_id,transaction_id,reconciliation_state,data_quality_state) VALUES($1,$2,$3,$4,$5,$6,$7,'USD',$8,$9,$10,'provider-overlap','observed','verified')", [id,t.account,t.organization,t.organization,order,kind,amount,provider,external,source]);
      return id;
    }
    const link = (t: Tenant, c: string, observation: string, canonical: string) => db.query<{value: any}>("SELECT payment_link_canonical_event($1,$2,$3,$4,$5,$6,$7,$8,'Exact processor evidence reviewed') AS value", [t.actor,t.identity,t.membership,t.organization,t.context,c,observation,canonical]);
    const view = (t: Tenant,c: string) => db.query<{value:any}>("SELECT payment_canonical_events($1,$2,$3,$4,$5,$6) AS value", [t.actor,t.identity,t.membership,t.organization,t.context,c]);
    const canonicalIds: string[] = [];
    for (const provider of ['paypal','nmi','stripe']) {
      for (const t of [a,b]) {
        for (const suffix of ['one','two']) {
          const external = `${provider}-${t.organization}-${suffix}`, c = await onboard(db,t,provider,external);
          const lease = await claim(db,await schedule(db,c.connectionId));
          await commit(db,lease,[{...row('immutable-refund','-7.25'),kind:'refund'}]);
          const observation = (await db.query<{id:string}>("SELECT id FROM payment_transactions WHERE connection_id=$1",[c.connectionId])).rows[0].id;
          const canonical = await event(t,provider,external,'immutable-refund','refund','-7.25'); canonicalIds.push(canonical);
          const attempts = await Promise.all([link(t,c.connectionId,observation,canonical),link(t,c.connectionId,observation,canonical)]);
          assert.equal(attempts.filter(value => value.rows[0].value.reused).length,1);
          assert.equal(attempts[0].rows[0].value.economicWrites,0);
          const linked = await view(t,c.connectionId); assert.equal(linked.rows[0].value.length,1); assert.equal(linked.rows[0].value[0].amount,'-7.25');
          await assert.rejects(link(t===a?b:a,c.connectionId,observation,canonical),/payment_reconciliation_scope_denied/);
          assert.deepEqual((await view(t===a?b:a,c.connectionId)).rows[0].value,[]);
          const wrong = await event(t,provider,'different-account','immutable-refund','refund','-7.25');
          await assert.rejects(link(t,c.connectionId,observation,wrong),/payment_canonical_fact_conflict/);
          const alternate = await event(t,provider,external,'immutable-refund','refund','-7.25');
          await assert.rejects(link(t,c.connectionId,observation,alternate),/payment_canonical_mapping_conflict/);
          const changed = await event(t,provider,external,'immutable-refund','refund','-8.00');
          await assert.rejects(link(t,c.connectionId,observation,changed),/payment_canonical_fact_conflict/);
          const mirror = await event(t,provider==='paypal'?'stripe':'paypal',external,'immutable-refund','refund','-7.25');
          await assert.rejects(link(t,c.connectionId,observation,mirror),/payment_canonical_fact_conflict/);
        }
      }
    }
    assert.equal((await db.query<{n:number}>("SELECT count(*)::int n FROM conversions")).rows[0].n,60);
    // Fee lineage requires immutable fee event ID, never the parent charge alone.
    const feeConnection = await onboard(db,a,'stripe','fee-merchant');
    const feeLease = await claim(db,await schedule(db,feeConnection.connectionId));
    await commit(db,feeLease,[{...row('fee-fact','-0.30'),kind:'processor_fee'}]);
    const feeObservation = (await db.query<{id:string}>("SELECT id FROM payment_transactions WHERE connection_id=$1",[feeConnection.connectionId])).rows[0].id;
    const feeEvent = await event(a,'stripe','fee-merchant','other-fee','processor_fee','-0.30');
    await db.query("UPDATE conversions SET source_event_id=NULL WHERE id=$1",[feeEvent]);
    await assert.rejects(link(a,feeConnection.connectionId,feeObservation,feeEvent),/payment_canonical_fact_conflict/);
    await db.query("UPDATE conversions SET source_event_id='fee-fact' WHERE id=$1",[feeEvent]);
    await link(a,feeConnection.connectionId,feeObservation,feeEvent);
    await db.query("UPDATE platform_orders SET business_context_id=$2 WHERE canonical_order_id=(SELECT canonical_order_id FROM conversions WHERE id=$1)",[feeEvent,b.context]);
    assert.deepEqual((await view(a,feeConnection.connectionId)).rows[0].value,[]);
    await db.query("UPDATE platform_orders SET business_context_id=$2,platform='next29' WHERE canonical_order_id=(SELECT canonical_order_id FROM conversions WHERE id=$1)",[feeEvent,a.context]);
    await assert.rejects(link(a,feeConnection.connectionId,feeObservation,feeEvent),/payment_canonical_fact_conflict/);
    assert.deepEqual((await view(a,feeConnection.connectionId)).rows[0].value,[],'unpublished Next29 event cannot bypass the serving financial publication boundary');
    const before = JSON.stringify((await db.query("SELECT * FROM conversions ORDER BY id")).rows);
    assert.equal((await db.query<{n:number}>("SELECT count(*)::int n FROM commerce_source_mappings WHERE mapping_version='payment-canonical-v1'")).rows[0].n,13);
    const c = await onboard(db,a,'stripe','held-merchant'), lease = await claim(db,await schedule(db,c.connectionId));
    await commit(db,lease,[{...row('held'),kind:'unavailable',qualification:'review_required'}]);
    const held = (await db.query<{id:string}>("SELECT id FROM payment_transactions WHERE connection_id=$1",[c.connectionId])).rows[0].id;
    await assert.rejects(link(a,c.connectionId,held,canonicalIds[0]),/payment_reconciliation_scope_denied/);
    await db.query("INSERT INTO tracekit_permission_overrides VALUES($1,$2,'financials.reconcile','deny')",[a.membership,a.organization]);
    await assert.rejects(link(a,c.connectionId,held,canonicalIds[0]),/payment_permission_denied/);
    assert.equal(JSON.stringify((await db.query("SELECT * FROM conversions ORDER BY id")).rows),before);
    assert.equal((await db.query<{allowed:boolean}>("SELECT has_function_privilege('authenticated','payment_link_canonical_event(uuid,text,uuid,uuid,text,uuid,uuid,uuid,text)','EXECUTE') allowed")).rows[0].allowed,false);
  } finally { await db.close(); }
});


test("provider visibility delay is covered by replay without changing Stripe or NMI windows", async () => {
  const db = await database();
  try {
    const t = await tenant(db), at = new Date();
    for (const provider of ["paypal","nmi","stripe"]) {
      const c = await onboard(db,t,provider,`lag-${provider}`), id = await schedule(db,c.connectionId);
      await db.query("UPDATE commerce_sync_schedules SET successful_through_at=$2,next_overlap_at=$2 WHERE id=$1",[id,at.toISOString()]);
      const result = await db.query<{value:any}>("SELECT payment_claim_schedule($1,'visibility-proof',$2) value",[id,at.toISOString()]);
      const cursor = result.rows[0].value.cursor;
      assert.equal(Date.parse(cursor.from),at.getTime()-(provider==='paypal'?4:1)*3600000);
      if (provider==='paypal') assert.ok(Date.parse(cursor.from)<at.getTime()-3*3600000,'late-visible PayPal transaction stays in automatic replay');
    }
  } finally { await db.close(); }
});


test("standard NMI private keys use isolated access bindings, automatic reads and strict financial holds", async () => {
  const db = await database();
  try {
    const a = await tenant(db), b = await tenant(db);
    const request: PaymentRequest = async (path, init) => {
      if (path.startsWith("rpc/")) {
        const name = path.slice(4), body = JSON.parse(String(init?.body));
        assert.match(name, /^payment_[a-z_0-9]+$/);
        const keys = Object.keys(body); keys.forEach(key => assert.match(key, /^p_[a-z_]+$/));
        const result = await db.query<{ value: any }>(`SELECT ${name}(${keys.map((key, i) => `${key}=>$${i + 1}`).join(",")}) AS value`, Object.values(body));
        return result.rows[0].value === null ? [] : [result.rows[0].value];
      }
      if (path.startsWith("commerce_provider_accounts?")) {
        const p = new URLSearchParams(path.split("?")[1]);
        return (await db.query("SELECT metadata FROM commerce_provider_accounts WHERE id=$1 AND organization_id=$2 AND connection_id=$3", [p.get("id")!.slice(3),p.get("organization_id")!.slice(3),p.get("connection_id")!.slice(3)])).rows;
      }
      assert.ok(path.startsWith("commerce_provider_credentials?"));
      const params = new URLSearchParams(path.split("?")[1]);
      const result = await db.query<Record<string, unknown>>("SELECT encryption_key_id,encryption_version,secret_iv,secret_ciphertext FROM commerce_provider_credentials WHERE id=$1 AND organization_id=$2 AND connection_id=$3 AND revoked_at IS NULL", [params.get("id")!.slice(3), params.get("organization_id")!.slice(3), params.get("connection_id")!.slice(3)]);
      // PostgREST bytea wire representation, rather than PGlite's Uint8Array.
      const bytea = (value: unknown) => typeof value === "string" ? value : "\\x" + Buffer.from(value as Uint8Array).toString("hex");
      return result.rows.map(row => ({ ...row, secret_iv: bytea(row.secret_iv), secret_ciphertext: bytea(row.secret_ciphertext) }));
    };
    const store: CommerceEvidenceStore = {
      async putImmutable(input) { const hash = createHash("sha256").update(input.payload).digest("hex"); return { storageBackend: "test_memory", storageReference: `commerce-evidence/${input.organizationId}/${input.connectionId}/${input.providerAccountId}/payment_page/${hash}`, contentType: input.contentType, payloadHash: hash, byteSize: input.payload.byteLength }; },
      async getAuthorized() { return null; }, async markErased() {}, async verifyHash() { return true; },
    };
    const key = { id: "synthetic", bytes: new Uint8Array(32).fill(7) };
    const session = (t: Tenant) => ({ user: { id: t.actor, status: "active" }, externalWorkosUserId: t.identity,
      activeAccount: { id: t.account }, activeOrganization: { id: t.organization, accountId: t.account },
      availableOrganizations: [{ id: t.organization, accountId: t.account }], membership: { id: t.membership, status: "active", organizationId: t.organization },
      effectivePermissions: ["connectors.manage", "connectors.view", "imports.manage"],
      accessibleBusinessContexts: [{ id: t.context, organizationId: t.organization }], assurance: { impersonated: false } } as unknown as TraceKitSessionContext);

    const keys = new Map<string, string>(); let fresh = false;
    const transport: typeof fetch = async (_url, init) => {
      const params = new URLSearchParams(String(init?.body)), securityKey = params.get("security_key") || "";
      if (!keys.has(securityKey)) return new Response("<nm_response><error_response>Denied</error_response></nm_response>");
      if (params.get("report_type") === "profile") return new Response("<nm_response><merchant><company>Same display label</company><time_zone>UTC</time_zone></merchant></nm_response>");
      if (params.get("result_limit") === "1") return new Response("<nm_response></nm_response>");
      return new Response(`<nm_response><transaction><transaction_id>${fresh ? "fresh-fact" : "same-fact"}</transaction_id><condition>complete</condition><currency>USD</currency><action><action_type>sale</action_type><date>${params.get("start_date")!.slice(0,8)}120000</date><amount>${keys.get(securityKey)}</amount><response_code>100</response_code></action></transaction></nm_response>`);
    };
    await db.query("UPDATE tracekit_roles SET permissions=ARRAY['connectors.manage','connectors.view','imports.manage','financials.view'] WHERE id=$1 OR id=$2",[a.role,b.role]);
    const adapter = nmiPaymentAdapter(transport), connections: {t:Tenant;id:string;secret:string;claimed:string}[] = [];
    const connect = (t: Tenant, secret: string, claimed: string, confirmed = true, setupRequestId = randomUUID()) => onboardPaymentProvider(session(t), {provider:"nmi",assuranceMode:"credential_scoped",environment:"live",displayName:"Customer merchant",externalAccountId:claimed,businessContextId:t.context,importFrom:new Date().toISOString().slice(0,10),setupRequestId,secret:JSON.stringify({securityKey:secret}),merchantOwnershipConfirmed:confirmed}, {request,adapters:{nmi:adapter},key});
    for (const t of [a,b]) for (const n of [1,2]) {
      const secret = `synthetic-${t.organization}-${n}`, claimed = String(1000+n); keys.set(secret, t===a?"10.25":"20.50");
      const c=await connect(t,secret,claimed); connections.push({t,id:c.connectionId,secret,claimed});
      const row=(await db.query<{external_account_id:string;metadata:any}>("SELECT c.external_account_id,pa.metadata FROM commerce_provider_connections c JOIN commerce_provider_accounts pa ON pa.connection_id=c.id WHERE c.id=$1",[c.connectionId])).rows[0];
      assert.match(row.external_account_id,/^provisional:nmi-access:[0-9a-f-]{36}$/);assert.equal(row.external_account_id.startsWith("provisional:"),true,"existing framework must recognize this account as unverified");assert.equal(row.metadata.payment_claimed_external_id,claimed);assert.equal(row.metadata.payment_ownership_state,"credential_scoped");
      assert.equal(row.metadata.payment_merchant_confirmation,true);
    }
    assert.equal((await db.query<{n:number}>("SELECT count(*)::int n FROM commerce_provider_account_bindings WHERE external_account_id IN('1001','1002')")).rows[0].n,0,'a claimed Gateway ID never reserves or verifies merchant ownership');
    await assert.rejects(connect(b,connections[0].secret,"different_claim"),/nmi_duplicate_key_conflict/);
    await assert.rejects(connect(a,connections[0].secret,"different_claim"),/nmi_duplicate_key_conflict/);
    const before=(await db.query<{n:number}>("SELECT count(*)::int n FROM commerce_provider_credentials")).rows[0].n;
    keys.set("unconfirmed","1.00");await assert.rejects(connect(a,"unconfirmed","9998",false),/nmi_merchant_confirmation_required/);
    assert.equal((await db.query<{n:number}>("SELECT count(*)::int n FROM commerce_provider_credentials")).rows[0].n,before);
    await assert.rejects(onboardPaymentProvider(session(a), {provider:"nmi",assuranceMode:"credential_scoped",environment:"live",displayName:"Missing assurance",externalAccountId:"5555",businessContextId:a.context,importFrom:"2026-12-01",setupRequestId:randomUUID(),secret:"synthetic",merchantOwnershipConfirmed:true}, {request,adapters:{nmi:{verify:async()=>({externalAccountId:"5555",capabilities:[],unavailable:[]}),readPage:async()=>({observations:[],evidence:{},next:null})}},key}),/nmi_identity_assurance_unavailable/);
    keys.set("same-key-race","1.00"); const sameRequest=randomUUID();
    const sameKey=await Promise.all([connect(a,"same-key-race","8888",true,sameRequest),connect(a,"same-key-race","8888",true,sameRequest)]);
    assert.equal(sameKey[0].connectionId,sameKey[1].connectionId);assert.equal(sameKey.filter(x=>x.reused).length,1);
    const raceCount=(await db.query<{n:number}>("SELECT count(*)::int n FROM commerce_provider_credentials")).rows[0].n;
    await assert.rejects(connect(b,"same-key-race","8888"),/nmi_duplicate_key_conflict/);
    assert.equal((await db.query<{n:number}>("SELECT count(*)::int n FROM commerce_provider_credentials")).rows[0].n,raceCount);
    const setupCounts=async()=>JSON.stringify((await db.query("SELECT (SELECT count(*) FROM commerce_provider_credentials) credentials,(SELECT count(*) FROM commerce_provider_connections) connections,(SELECT count(*) FROM commerce_provider_account_bindings) bindings,(SELECT count(*) FROM commerce_sync_schedules) schedules")).rows);
    const noOrphans=await setupCounts();
    await db.exec("CREATE FUNCTION payment_test_abort_schedule() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic_after_credential_failure'; END $$; CREATE TRIGGER payment_test_abort_schedule BEFORE INSERT ON commerce_sync_schedules FOR EACH ROW EXECUTE FUNCTION payment_test_abort_schedule();");
    keys.set("interrupted-setup","1.00");await assert.rejects(connect(a,"interrupted-setup","8899"),/synthetic_after_credential_failure/);
    assert.equal(await setupCounts(),noOrphans,"one atomic setup rolls back credentials, connection, binding and schedule");
    await db.exec("DROP TRIGGER payment_test_abort_schedule ON commerce_sync_schedules; DROP FUNCTION payment_test_abort_schedule();");
    keys.set("contender-one","1.00");keys.set("contender-two","1.00");
    const competing = await Promise.allSettled([connect(a,"contender-one","9999"),connect(a,"contender-two","9999")]);
    assert.equal(competing.filter(value=>value.status==='fulfilled').length,1,'one pending connection per claimed merchant within a tenant');
    await db.query("UPDATE tracekit_roles SET permissions=array_append(permissions,'financials.reconcile') WHERE id=$1",[a.role]);
    const legacy = await onboard(db,a,"nmi","77777");
    await db.query("UPDATE commerce_provider_connections SET metadata='{}' WHERE id=$1",[legacy.connectionId]);
    const legacyBefore=JSON.stringify((await db.query("SELECT * FROM commerce_provider_connections WHERE id=$1",[legacy.connectionId])).rows);
    keys.set("cannot-adopt-legacy","1.00");await assert.rejects(connect(b,"cannot-adopt-legacy","77777"),/payment_existing_account_held/);
    assert.equal(JSON.stringify((await db.query("SELECT * FROM commerce_provider_connections WHERE id=$1",[legacy.connectionId])).rows),legacyBefore);
    const baseHost=paymentRuntimeHost({request,evidence:store,key,workerId:"nmi-access-proof"});const leases = new Map<string,any>();
    const host = {...baseHost,claim:async(id:string)=>{const lease=await baseHost.claim(id);if(lease)leases.set(id,lease);return lease;}};
    const ids=await Promise.all(connections.map(c=>schedule(db,c.id)));
    const results=await Promise.all(ids.map(id=>runPaymentSchedule(id,{nmi:adapter},host)));assert.ok(results.every(value=>value.state==='completed'));
    assert.equal((await db.query<{n:number}>("SELECT count(*)::int n FROM payment_transactions WHERE qualification='review_required'")).rows[0].n,4);
    assert.equal((await db.query<{n:number}>("SELECT count(*)::int n FROM commerce_sync_schedules WHERE connection_id=ANY($1::uuid[]) AND successful_through_at>=payment_initial_through",["{"+connections.map(c=>c.id).join(",")+"}"])).rows[0].n,4,"all four initial bounded histories completed independently");
    assert.equal((await db.query<{n:number}>("SELECT count(*)::int n FROM conversions")).rows[0].n,0);
    for(const id of ids) await db.query("UPDATE commerce_sync_schedules SET resume_cursor=$2,next_overlap_at=now() WHERE id=$1",[id,JSON.stringify(leases.get(id).cursor)]);
    await Promise.all(ids.map(id=>runPaymentSchedule(id,{nmi:adapter},host)));
    assert.equal((await db.query<{n:number}>("SELECT count(*)::int n FROM payment_transactions")).rows[0].n,4);
    fresh=true;
    for(const id of ids){const previous=leases.get(id).cursor;await db.query("UPDATE commerce_sync_schedules SET resume_cursor=$2,next_overlap_at=now() WHERE id=$1",[id,JSON.stringify({...previous,from:previous.to,to:new Date(Date.parse(previous.to)+86400000).toISOString()})]);}
    await Promise.all(ids.map(id=>runPaymentSchedule(id,{nmi:adapter},host)));
    assert.equal((await db.query<{n:number}>("SELECT count(*)::int n FROM payment_transactions WHERE qualification='review_required'")).rows[0].n,8);
    const firstClaim=connections[0];
    const correct=(t:Tenant,id:string,gateway:string,confirmed=true)=>db.query("SELECT payment_update_nmi_claim($1,$2,$3,$4,$5,$6,$7,$8)",[t.actor,t.identity,t.membership,t.organization,t.context,id,gateway,confirmed]);
    await assert.rejects(correct(b,firstClaim.id,"2000"),/payment_scope_denied/);
    await assert.rejects(correct(a,firstClaim.id,"77777"),/payment_existing_account_held/);
    await assert.rejects(correct(a,firstClaim.id,"2000",false),/nmi_merchant_confirmation_required/);
    await correct(a,firstClaim.id,"2000");
    const corrected=(await db.query<{metadata:any}>("SELECT metadata FROM commerce_provider_accounts WHERE connection_id=$1",[firstClaim.id])).rows[0].metadata;
    assert.equal(corrected.payment_claimed_external_id,"2000");assert.equal(corrected.payment_ownership_state,"credential_scoped");
    // Connectivity above succeeded with no financial reconciliation grant.
    await db.query("UPDATE tracekit_roles SET permissions=array_append(permissions,'financials.reconcile') WHERE id=$1",[a.role]);
    const first=connections[0], observation=(await db.query<{id:string}>("SELECT id FROM payment_transactions WHERE connection_id=$1 LIMIT 1",[first.id])).rows[0].id;
    await assert.rejects(db.query("SELECT payment_link_canonical_event($1,$2,$3,$4,$5,$6,$7,$8,'merchant confirmation is not merchant identity proof')",[first.t.actor,first.t.identity,first.t.membership,first.t.organization,first.t.context,first.id,observation,randomUUID()]),/payment_reconciliation_scope_denied/);
    // Even a caller presenting qualified rows cannot bypass the database hold.
    await db.query("UPDATE commerce_sync_schedules SET next_overlap_at=now() WHERE id=$1",[ids[0]]);
    const lease=await claim(db,ids[0]);await commit(db,lease,[row('forged-qualification')]);
    assert.equal((await db.query<{qualification:string}>("SELECT qualification FROM payment_transactions WHERE source_event_id='forged-qualification'")).rows[0].qualification,"review_required");
    assert.equal((await db.query<{n:number}>("SELECT count(*)::int n FROM conversions")).rows[0].n,0);
    const pa=(await db.query<{id:string}>("SELECT id FROM commerce_provider_accounts WHERE connection_id=$1",[first.id])).rows[0].id;
    await assert.rejects(db.query("UPDATE commerce_provider_accounts SET metadata=metadata||'{\"payment_ownership_state\":\"merchant_verified\"}'::jsonb WHERE id=$1",[pa]),/nmi_access_binding_immutable/);
    await assert.rejects(db.query("UPDATE commerce_provider_credentials SET secret_ciphertext=decode('aabb','hex') WHERE connection_id=$1",[first.id]),/nmi_rotation_requires_new_access_binding/);
    await assert.rejects(db.query("INSERT INTO commerce_provider_credentials(organization_id,connection_id,credential_type,storage_backend,encryption_key_id,encryption_version,secret_iv,secret_ciphertext) SELECT organization_id,connection_id,'webhook_secret',storage_backend,encryption_key_id,encryption_version,secret_iv,secret_ciphertext FROM commerce_provider_credentials WHERE connection_id=$1",[first.id]),/nmi_rotation_requires_new_access_binding/);
    await assert.rejects(db.query("UPDATE commerce_provider_connections SET provider='paypal' WHERE id=$1",[first.id]),/nmi_access_binding_immutable/);
    // Rotation uses a new namespace after explicit disconnection, never an assurance carry-over.
    await db.query("SELECT payment_manage_connection($1,$2,$3,$4,$5,$6,'disconnect')",[a.actor,a.identity,a.membership,a.organization,a.context,first.id]);
    keys.set("replacement-private-key","1.00"); const replacement=await connect(a,"replacement-private-key","2000");
    assert.notEqual(replacement.connectionId,first.id);
    assert.equal((await db.query<{metadata:any}>("SELECT metadata FROM commerce_provider_accounts WHERE connection_id=$1",[replacement.connectionId])).rows[0].metadata.payment_merchant_identity,"unverified");
    await assert.rejects(connect(a,first.secret,"2000"),/nmi_duplicate_key_conflict/);
    await db.query("UPDATE tracekit_memberships SET status='revoked' WHERE id=$1",[b.membership]);
    keys.set("revoked-actor-key","1.00");await assert.rejects(connect(b,"revoked-actor-key","2999"),/payment_authority_unavailable/);
    await db.exec("SET ROLE authenticated;");
    await assert.rejects(db.query("SELECT payment_onboard_nmi_access_v1(NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL)"),/permission denied/);
    await db.exec("RESET ROLE;");
  } finally { await db.close(); }
});

test("NMI-K01: sequential and concurrent cross-assurance setup cannot bypass a keyed binding",async()=>{
 const db=await database();try{
 const a=await tenant(db),b=await tenant(db);const predecessor=process.env.PAYMENT_PREDECESSOR==="1";
 const setup=async(t:Tenant,mode:string,key:string,external:string)=>{const caps={supported:["payments"],unavailable:["fees","chargebacks"],ownership_state:mode,identity_method:mode==="credential_scoped"?"merchant_query_access":"provider_profile",claimed_gateway_id:`claim-${key}`,merchant_confirmation:true,credential_fingerprint:createHash("sha256").update(key).digest("hex"),fingerprint_key_id:encrypted.keyId};return (await db.query<{value:any}>("SELECT payment_onboard_connection($1,$2,$3,$4,$5,$6,'nmi','live','Cross assurance',$7,'2026-01-01',$8,$9) value",[t.actor,t.identity,t.membership,t.organization,t.context,randomUUID(),external,caps,encrypted])).rows[0].value;};
 const scope=()=>`provisional:nmi-access:${randomUUID()}`;
 await setup(a,"credential_scoped","key-one",scope());
 if(predecessor)await setup(b,"merchant_verified","key-one","verified-one");else await assert.rejects(setup(b,"merchant_verified","key-one","verified-one"),/nmi_duplicate_key_conflict/);
 const verified=await setup(a,"merchant_verified","key-two","verified-two");
 if(!predecessor){
  await assert.rejects(setup(a,"merchant_verified","key-one","same-tenant-other-assurance"),/nmi_duplicate_key_conflict/);
  await assert.rejects(db.query("UPDATE commerce_provider_credentials SET secret_ciphertext=decode('aabb','hex') WHERE connection_id=$1",[verified.connectionId]),/nmi_rotation_requires_new_access_binding/);
  await assert.rejects(db.query("UPDATE commerce_provider_accounts SET metadata=metadata-'payment_key_fingerprint' WHERE connection_id=$1",[verified.connectionId]),/nmi_access_binding_immutable/);
 }

 if(predecessor)await setup(b,"credential_scoped","key-two",scope());else await assert.rejects(setup(b,"credential_scoped","key-two",scope()),/nmi_duplicate_key_conflict/);
 const race=await Promise.allSettled([setup(a,"credential_scoped","race-key",scope()),setup(b,"merchant_verified","race-key","race-verified")]);assert.equal(race.filter(r=>r.status==="fulfilled").length,predecessor?2:1);
 const count=(await db.query<{n:number}>("SELECT count(*)::int n FROM commerce_provider_connections")).rows[0].n;assert.equal(count,predecessor?6:3);
 assert.equal((await db.query<{n:number}>("SELECT count(*)::int n FROM commerce_provider_credentials")).rows[0].n,count);assert.equal((await db.query<{n:number}>("SELECT count(*)::int n FROM commerce_sync_schedules")).rows[0].n,count);
 }finally{await db.close();}
});

test('P-S01 denied then restored Stripe source access upgrades through actual adapter, encrypted host and native persistence',async()=>{
 const db=await database();try{
  const t=await tenant(db),key={id:'review-key',bytes:new Uint8Array(32).fill(9)};
  const request:PaymentRequest=async(path,init)=>{
   if(path.startsWith('rpc/')){const name=path.slice(4),body=JSON.parse(String(init?.body));assert.match(name,/^payment_[a-z_]+$/);const keys=Object.keys(body);const r=await db.query<{value:any}>(`SELECT ${name}(${keys.map((k,i)=>`${k}=>$${i+1}`).join(',')}) AS value`,Object.values(body));return r.rows[0].value===null?[]:[r.rows[0].value]}
   assert.ok(path.startsWith('commerce_provider_credentials?'));const p=new URLSearchParams(path.split('?')[1]);const r=await db.query<any>('SELECT encryption_key_id,encryption_version,secret_iv,secret_ciphertext FROM commerce_provider_credentials WHERE id=$1 AND organization_id=$2 AND connection_id=$3 AND revoked_at IS NULL',[p.get('id')!.slice(3),p.get('organization_id')!.slice(3),p.get('connection_id')!.slice(3)]);return r.rows.map(row=>({...row,secret_iv:typeof row.secret_iv==='string'?row.secret_iv:'\\x'+Buffer.from(row.secret_iv).toString('hex'),secret_ciphertext:typeof row.secret_ciphertext==='string'?row.secret_ciphertext:'\\x'+Buffer.from(row.secret_ciphertext).toString('hex')}));
  };
  let denied=true;const day=new Date();day.setUTCHours(0,0,0,0);const from=new Date(day.getTime()-86400000).toISOString(),to=day.toISOString(),created=(day.getTime()-43200000)/1000;
  const adapter=new StripePaymentAdapter({transport:async input=>{const u=new URL(String(input));if(u.pathname==='/v1/account')return Response.json({object:'account',id:'acct_review'});if(u.pathname==='/v1/charges'||u.pathname==='/v1/charges/ch_review'){if(denied)return Response.json({error:{}},{status:403});if(u.pathname.endsWith('ch_review'))return Response.json({object:'charge',id:'ch_review',balance_transaction:'txn_review',customer:null})}if(u.pathname==='/v1/balance_transactions'&&u.searchParams.get('limit')!=='1')return Response.json({object:'list',has_more:false,data:[{object:'balance_transaction',id:'txn_review',created,amount:2500,fee:100,net:2400,currency:'usd',type:'charge',reporting_category:'charge',source:'ch_review'}]});return Response.json({object:'list',data:[],has_more:false})}});
  const identity={user:{id:t.actor,status:'active'},externalWorkosUserId:t.identity,activeAccount:{id:t.account},activeOrganization:{id:t.organization,accountId:t.account},availableOrganizations:[{id:t.organization,accountId:t.account}],membership:{id:t.membership,status:'active',organizationId:t.organization},effectivePermissions:['connectors.manage','connectors.view','imports.manage','financials.reconcile'],accessibleBusinessContexts:[{id:t.context,organizationId:t.organization}],assurance:{impersonated:false}} as any;
  const c=await onboardPaymentProvider(identity,{provider:'stripe',environment:'sandbox',displayName:'Review',externalAccountId:'acct_review',businessContextId:t.context,importFrom:from.slice(0,10),setupRequestId:randomUUID(),secret:'rk_test_review'},{request,key,adapters:{stripe:adapter}});
  const evidence:CommerceEvidenceStore={async putImmutable(input){const hash=createHash('sha256').update(input.payload).digest('hex');return {storageBackend:'test_memory',storageReference:`commerce-evidence/${input.organizationId}/${input.connectionId}/${input.providerAccountId}/payment_page/${hash}`,payloadHash:hash,byteSize:input.payload.byteLength,contentType:input.contentType}},async getAuthorized(){return null},async markErased(){},async verifyHash(){return true}};
  const host=paymentRuntimeHost({request,evidence,key,workerId:'review-native'}),id=await schedule(db,c.connectionId);
  assert.equal((await runPaymentSchedule(id,{stripe:adapter},host)).state,'completed');
  const before=await db.query<any>('SELECT id,source_event_id,raw_json,qualification FROM payment_transactions WHERE connection_id=$1 ORDER BY source_event_id',[c.connectionId]);assert.equal(before.rows.length,2);assert.ok(before.rows.every(x=>x.qualification==='review_required'));
  denied=false;const replay=async()=>{await db.query('UPDATE commerce_sync_schedules SET resume_cursor=$2,next_overlap_at=now() WHERE id=$1',[id,JSON.stringify({from,to,page:1,after:null})]);return runPaymentSchedule(id,{stripe:adapter},host)};
  const restored=await replay();assert.equal(restored.state,'completed',JSON.stringify(restored));
  const after=await db.query<any>('SELECT id,source_event_id,raw_json,qualification FROM payment_transactions WHERE connection_id=$1 ORDER BY source_event_id',[c.connectionId]);assert.deepEqual(after.rows.map(x=>x.id),before.rows.map(x=>x.id));assert.ok(after.rows.every(x=>x.qualification==='processor_evidence'));assert.deepEqual(after.rows.map(x=>x.raw_json.provider_transaction_id),before.rows.map(x=>x.raw_json.provider_transaction_id));assert.equal((await replay()).state,'completed');assert.equal((await db.query<any>('SELECT count(*)::int n FROM payment_transactions WHERE connection_id=$1',[c.connectionId])).rows[0].n,2);assert.equal((await db.query<any>('SELECT count(*)::int n FROM conversions')).rows[0].n,0);
 }finally{await db.close()}
});

test('P-A01 native persisted same-tenant contexts are filtered before summary disclosure',async()=>{
 const db=await database();try{const t=await tenant(db),otherContext='context-'+randomUUID();await db.query("INSERT INTO tracekit_business_contexts VALUES($1,$2,$3,'active')",[otherContext,t.organization,t.account]);await db.query("INSERT INTO tracekit_business_context_access VALUES($1,$2,$3,'active')",[t.membership,t.organization,otherContext]);const visible:any[]=[],hidden:any[]=[];for(const provider of ['paypal','stripe','nmi']){visible.push(await onboard(db,t,provider,provider+'-visible'));hidden.push(await onboard(db,{...t,context:otherContext},provider,provider+'-hidden'));}
 const rows=(await db.query<any>('SELECT * FROM commerce_provider_connections WHERE organization_id=$1',[t.organization])).rows;
 const request:PaymentRequest=async path=>{const p=new URLSearchParams(path.split('?')[1]);return (await db.query<any>('SELECT id,organization_id,connection_id,metadata FROM commerce_provider_accounts WHERE organization_id=$1 AND connection_id=$2',[p.get('organization_id')!.slice(3),p.get('connection_id')!.slice(3)])).rows};
 const identity:any={user:{status:'active'},activeAccount:{id:t.account},activeOrganization:{id:t.organization,accountId:t.account},availableOrganizations:[{id:t.organization,accountId:t.account}],membership:{status:'active'},effectivePermissions:['connectors.view'],accessibleBusinessContexts:[{id:t.context,organizationId:t.organization}],assurance:{impersonated:false}};
 const {scopedPaymentConnections}=await import('../lib/commerce/payment-connection-scope');assert.deepEqual((await scopedPaymentConnections(identity,rows,request)).map(r=>r.id).sort(),visible.map(r=>r.connectionId).sort());assert.ok(hidden.every(h=>rows.some(r=>r.id===h.connectionId)));assert.deepEqual(await scopedPaymentConnections({...identity,accessibleBusinessContexts:[]},rows,request),[]);
 }finally{await db.close()}
});
