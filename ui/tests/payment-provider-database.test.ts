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
  await db.exec(`ALTER TABLE commerce_sync_schedules ADD activation_state text DEFAULT 'disabled',ADD sync_frequency text DEFAULT 'hourly',ADD lease_owner text,ADD lease_expires_at timestamptz,ADD successful_through_at timestamptz,ADD active_window_start_at timestamptz,ADD active_window_end_at timestamptz,ADD resume_cursor text,ADD last_completed_at timestamptz,ADD last_failed_at timestamptz,ADD last_error_code text;
    CREATE TABLE tracekit_production_controls(organization_id uuid,capability text,activation_state text);
    CREATE TABLE commerce_connection_pauses(connection_id uuid,organization_id uuid,paused boolean);
    CREATE FUNCTION commerce_schedule_permitted(p_organization_id uuid,p_connection_id uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT coalesce((SELECT activation_state='enabled' FROM tracekit_production_controls WHERE organization_id=p_organization_id AND capability='commerce_scheduler'),false) AND NOT EXISTS(SELECT 1 FROM commerce_connection_pauses WHERE connection_id=p_connection_id AND organization_id=p_organization_id AND paused) $$;`);
  await db.exec(file("20260929052158_ws016_m5_provider_account_bindings.sql"));
  await db.exec(table(file("001_tracekit_core_ledger.sql"), "payment_transactions").replace("create table public.", "create table ").replace("create table payment_transactions", "create table public.payment_transactions"));
  await db.exec(file("20261222122632_shared_payment_provider_readiness.sql"));
  return db;
}
async function tenant(db: Awaited<ReturnType<typeof database>>) {
  const ids = { actor: randomUUID(), membership: randomUUID(), organization: randomUUID(), account: randomUUID(), role: randomUUID(), context: `context-${randomUUID()}`, identity: `identity-${randomUUID()}` };
  await db.query("INSERT INTO tracekit_accounts VALUES($1,'active')", [ids.account]);
  await db.query("INSERT INTO tracekit_organizations VALUES($1,$2,'active')", [ids.organization, ids.account]);
  await db.query("INSERT INTO tracekit_users VALUES($1,$2,'active')", [ids.actor, ids.identity]);
  await db.query("INSERT INTO tracekit_roles VALUES($1,'organization-admin',ARRAY['connectors.manage','imports.manage','financials.reconcile'])", [ids.role]);
  await db.query("INSERT INTO tracekit_memberships VALUES($1,$2,$3,$4,NULL,'active',now()-interval '1 day',NULL)", [ids.membership, ids.actor, ids.role, ids.organization]);
  await db.query("INSERT INTO tracekit_business_contexts VALUES($1,$2,$3,'active')", [ids.context, ids.organization, ids.account]);
  await db.query("INSERT INTO tracekit_business_context_access VALUES($1,$2,$3,'active')", [ids.membership, ids.organization, ids.context]);
  await db.query("INSERT INTO tracekit_production_controls VALUES($1,'commerce_scheduler','enabled')", [ids.organization]);
  return ids;
}
type Tenant = Awaited<ReturnType<typeof tenant>>;
const encrypted = { keyId: "synthetic", version: 1, iv: "\\x" + "11".repeat(12), ciphertext: "\\x" + "22".repeat(32) };
async function onboard(db: Awaited<ReturnType<typeof database>>, t: Tenant, provider: string, external: string, request = randomUUID()) {
  const result = await db.query<{ value: any }>("SELECT payment_onboard_connection($1,$2,$3,$4,$5,$6,$7,'live','Synthetic merchant',$8,'2026-01-01T00:00:00Z',$9,$10) AS value", [t.actor, t.identity, t.membership, t.organization, t.context, request, provider, external, { supported: ["payments"], unavailable: ["fees", "chargebacks"] }, encrypted]);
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
      await assert.rejects(onboard(db, b, provider, `${provider}-a-1`), /payment_ownership_conflict/);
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
      const [first, competing] = await Promise.all([claim(db, id, "first"), claim(db, id, "competing")]);
      assert.ok(first); assert.equal(competing, null);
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
      assert.equal((await db.query<{ amount: string }>("SELECT amount FROM payment_transactions WHERE connection_id=$1", [connection.connectionId])).rows[0].amount, "25.00");
    }
    assert.equal((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM payment_transactions")).rows[0].n, 11);
    assert.equal((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM payment_transactions WHERE event_type='sale'")).rows[0].n, 0);
    const denied = await schedule(db, connections[1].connectionId);
    await db.query("UPDATE commerce_sync_schedules SET lease_owner=NULL,lease_expires_at=NULL,next_overlap_at=now(),payment_attempts=4 WHERE id=$1", [denied]);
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
        assert.match(name, /^payment_[a-z_]+$/);
        const keys = Object.keys(body); keys.forEach(key => assert.match(key, /^p_[a-z_]+$/));
        const result = await db.query<{ value: any }>(`SELECT ${name}(${keys.map((key, i) => `${key}=>$${i + 1}`).join(",")}) AS value`, Object.values(body));
        return result.rows[0].value === null ? [] : [result.rows[0].value];
      }
      assert.ok(path.startsWith("commerce_provider_credentials?"));
      const params = new URLSearchParams(path.split("?")[1]);
      const result = await db.query<Record<string, unknown>>("SELECT encryption_key_id,encryption_version,secret_iv,secret_ciphertext FROM commerce_provider_credentials WHERE id=$1 AND organization_id=$2 AND connection_id=$3 AND revoked_at IS NULL", [params.get("id")!.slice(3), params.get("organization_id")!.slice(3), params.get("connection_id")!.slice(3)]);
      // PostgREST bytea wire representation, rather than PGlite's Uint8Array.
      return result.rows.map(row => ({ ...row, secret_iv: "\\x" + Buffer.from(row.secret_iv as Uint8Array).toString("hex"), secret_ciphertext: "\\x" + Buffer.from(row.secret_ciphertext as Uint8Array).toString("hex") }));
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
      const transport: typeof fetch = async (input) => {
        const url = String(input);
        if (provider === "paypal") {
          if (url.includes("oauth2/token")) return Response.json({ access_token: "synthetic-access-token" });
          if (url.includes("customer/disputes")) return Response.json({ items: [] });
          return Response.json({ total_pages: 1, transaction_details: [{ transaction_info: { paypal_account_id: external, transaction_id: "overlapping-payment", transaction_event_code: "T0006", transaction_status: "S", transaction_initiation_date: "2026-01-01T12:00:00Z", transaction_amount: { value: "25.00", currency_code: "USD" }, fee_amount: { value: "-1.00", currency_code: "USD" } } }] });
        }
        if (provider === "nmi") return new Response(`<nm_response><merchant><gateway_id>${external}</gateway_id></merchant><transaction><transaction_id>overlapping-payment</transaction_id><condition>complete</condition><currency>USD</currency><action><action_type>sale</action_type><date>20260101120000</date><amount>25.00</amount><response_code>100</response_code></action></transaction></nm_response>`);
        if (url.includes("/account?")) return Response.json({ object: "account", id: external });
        if (url.includes("balance_transactions")) return Response.json({ object: "list", has_more: false, data: [{ id: "txn_shared", object: "balance_transaction", created: 1767268800, amount: 2500, fee: 100, net: 2400, currency: "usd", type: "charge", reporting_category: "charge", source: { id: "ch_shared", object: "charge", balance_transaction: "txn_shared", customer: null } }] });
        if (url.includes("/charges/ch_shared?")) return Response.json({ id: "ch_shared", object: "charge", balance_transaction: "txn_shared", customer: null });
        return Response.json({ object: "list", has_more: false, data: [] });
      };
      const adapter = provider === "paypal" ? paypalPaymentAdapter(transport) : provider === "nmi" ? nmiPaymentAdapter(transport) : new StripePaymentAdapter({ transport });
      const secret = provider === "paypal" ? JSON.stringify({ clientId: "synthetic-client", clientSecret: "synthetic-secret" }) : provider === "nmi" ? JSON.stringify({ securityKey: "synthetic-security-key" }) : "rk_live_synthetic";
      const connection = await onboardPaymentProvider(session(t), { provider, environment: "live", displayName: "Synthetic", externalAccountId: external, businessContextId: t.context, importFrom: "2026-01-01", setupRequestId: randomUUID(), secret }, { request, adapters: { [provider]: adapter }, key });
      const id = await schedule(db, connection.connectionId);
      const host = paymentRuntimeHost({ request, evidence: store, key, workerId: "synthetic-worker" });
      const outcome = await runPaymentSchedule(id, { [provider]: adapter }, host);
      assert.equal(outcome.state, "completed", `${provider}: ${JSON.stringify(outcome)}`);
      const facts = (await db.query<{ qualification: string }>("SELECT qualification FROM payment_transactions WHERE connection_id=$1", [connection.connectionId])).rows;
      assert.ok(facts.length > 0); assert.ok(facts.every(row => row.qualification === "processor_evidence"));
      const evidence = (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM commerce_evidence_records WHERE connection_id=$1", [connection.connectionId])).rows[0].n;
      assert.ok(evidence > 0);
    }
    assert.equal((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM commerce_provider_credentials")).rows[0].n, 12);
    assert.equal((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM payment_transactions WHERE event_type='sale'")).rows[0].n, 0);
    // Documented NMI profile without an immutable ID fails before an onboarding transaction.
    const nmi = nmiPaymentAdapter(async () => new Response("<nm_response><merchant><company>Synthetic company</company></merchant></nm_response>"));
    await assert.rejects(nmi.verify(JSON.stringify({ securityKey: "synthetic" }), "caller-label", "live"), /nmi_merchant_identity_unavailable/);
  } finally { await db.close(); }
});
