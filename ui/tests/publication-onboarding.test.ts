import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import ts from "typescript";
import {createStemBetaFixture} from "./helpers/stem-beta-native";
import {publicationOnboardingScope,bindVerifiedPublication} from "../lib/commerce/publication-onboarding";
import {publishCompletedNext29Order} from "../lib/commerce/next29-order-publication";
import {next29IncrementalWindow} from "../../api/src/connectors/next29/incremental-runtime";
import {verifyNext29WebhookOwnership} from "../lib/commerce/next29-webhook-ownership";
const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,"0")}`;
const revision="b".repeat(40);
const sql=(name:string)=>readFile(new URL("../../supabase/migrations/"+name,import.meta.url),"utf8");

async function setup() {
 const f=await createStemBetaFixture({seedPublicationRoute:false,providerDefaults:true});
 await f.db.exec(await sql("20261221170900_publication_service_acl_boundary.sql"));
 await f.db.exec(`
 ALTER TABLE commerce_provider_accounts ADD COLUMN provider_account_external_id text DEFAULT 'fixture-store';
 CREATE TABLE tracekit_users(id uuid PRIMARY KEY,workos_user_id text,status text);
 CREATE TABLE tracekit_accounts(id uuid PRIMARY KEY,account_type text,status text);
 CREATE TABLE tracekit_organizations(id uuid PRIMARY KEY,owning_account_id uuid,status text);
 CREATE TABLE tracekit_roles(id uuid PRIMARY KEY,role_key text,permissions text[] DEFAULT '{}');
 CREATE TABLE tracekit_memberships(id uuid PRIMARY KEY,user_id uuid,role_id uuid,account_id uuid,organization_id uuid,status text,effective_from timestamptz,effective_until timestamptz);
 CREATE TABLE tracekit_business_context_access(membership_id uuid,organization_id uuid,business_context_id text,status text);
 CREATE TABLE tracekit_permission_overrides(membership_id uuid,organization_id uuid,capability text,effect text);
 CREATE TABLE tracekit_audit_events(actor_user_id uuid,authenticated_identity_id text,account_id uuid,organization_id uuid,action text,target_type text,target_id text,result text,permission_evaluated text,correlation_id text,metadata jsonb);
 CREATE TABLE tracekit_production_controls(account_id uuid,organization_id uuid,capability text,activation_state text,reason_code text,changed_by_context text,metadata jsonb,UNIQUE(organization_id,capability));
 CREATE TABLE commerce_connection_pauses(connection_id uuid,organization_id uuid,paused boolean);
 CREATE TABLE commerce_sync_schedules(id uuid DEFAULT gen_random_uuid(),account_id uuid,organization_id uuid,connection_id uuid,provider_account_id uuid,resource text,enabled boolean,activation_state text,next_overlap_at timestamptz,sync_frequency text,successful_through_at timestamptz,active_window_start_at timestamptz,active_window_end_at timestamptz,resume_cursor text,lease_owner text,lease_expires_at timestamptz,UNIQUE(connection_id,provider_account_id,resource));
 CREATE FUNCTION commerce_schedule_permitted(o uuid,c uuid) RETURNS boolean LANGUAGE sql AS $$
 SELECT coalesce((SELECT activation_state='enabled' FROM tracekit_production_controls WHERE organization_id=o AND capability='commerce_scheduler'),false)
 AND NOT EXISTS(SELECT 1 FROM commerce_connection_pauses WHERE organization_id=o AND connection_id=c AND paused) $$;
 INSERT INTO tracekit_roles VALUES('${id(90)}','organization-owner','{}');
 INSERT INTO tracekit_accounts VALUES('${f.account}','client','active'),('${id(102)}','client','active');
 INSERT INTO tracekit_organizations VALUES('${f.org}','${f.account}','active'),('${id(101)}','${id(102)}','active');
 INSERT INTO tracekit_users VALUES('${id(91)}','user-a','active'),('${id(92)}','user-b','active');
 INSERT INTO tracekit_memberships VALUES('${id(93)}','${id(91)}','${id(90)}',null,'${f.org}','active','2020-01-01',null),
 ('${id(94)}','${id(92)}','${id(90)}',null,'${id(101)}','active','2020-01-01',null);
 INSERT INTO tracekit_business_contexts VALUES('tenant-b','${id(101)}','${id(102)}','active');
 INSERT INTO tracekit_business_context_access VALUES('${id(93)}','${f.org}','workspace','active'),('${id(94)}','${id(101)}','tenant-b','active');
 INSERT INTO commerce_provider_connections VALUES('${id(103)}','${id(101)}','${id(102)}','next29','connected');
 INSERT INTO commerce_provider_accounts VALUES('${id(104)}','${id(101)}','${id(103)}','active','tenant-b-store');
 `);
 await f.db.exec(await sql("20261221171000_commerce_publication_onboarding.sql"));
 await f.db.exec(`INSERT INTO tracekit_publication_onboarding_runtime VALUES(true,'${revision}',true,true)`);
 const tenants=[{org:f.org,account:f.account,conn:f.conn,store:f.store,context:"workspace",user:id(91),identity:"user-a",membership:id(93)},
 {org:id(101),account:id(102),conn:id(103),store:id(104),context:"tenant-b",user:id(92),identity:"user-b",membership:id(94)}];
 function session(t:any):any{return {user:{id:t.user,status:"active"},externalWorkosUserId:t.identity,activeAccount:{id:t.account},activeOrganization:{id:t.org,accountId:t.account},availableOrganizations:[{id:t.org,accountId:t.account}],membership:{id:t.membership,status:"active"},effectivePermissions:["connectors.manage"],accessibleBusinessContexts:[{id:t.context,organizationId:t.org,name:t.context}],assurance:{impersonated:false},correlationId:"synthetic-onboarding"};}
 async function request(path:string,init?:RequestInit):Promise<Record<string,unknown>[]>{
  assert.equal(path,"rpc/tracekit_onboard_commerce_publication");const b=JSON.parse(String(init?.body));
  await f.db.exec("set role service_role");
  try{return [(await f.db.query<{value:Record<string,unknown>}>("select tracekit_onboard_commerce_publication($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) value",["p_actor","p_identity","p_membership","p_organization","p_context","p_connection","p_provider_account","p_request","p_import_from","p_runtime_revision","p_correlation","p_financial_purpose"].map(k=>b[k]))).rows[0].value as any];}
  finally{await f.db.exec("reset role");}
 }
 return {...f,tenants,session,request};
}

test("two real connect handlers bind isolated tenants without preseeded routes; customer/order ingestion and reconnect are idempotent",async t=>{
 const f=await setup();t.after(()=>f.db.close());
 assert.equal(await f.count("tracekit_context_publication_routes"),0);
 let active=f.tenants[0],connectionWrites=0;
 const before={flag:process.env.COMMERCE_PUBLICATION_ONBOARDING_ENABLED,rev:process.env.COMMERCE_PUBLICATION_RUNTIME_REVISION};
 process.env.COMMERCE_PUBLICATION_ONBOARDING_ENABLED="true";process.env.COMMERCE_PUBLICATION_RUNTIME_REVISION=revision;
 t.after(()=>{for(const [key,value] of [["COMMERCE_PUBLICATION_ONBOARDING_ENABLED",before.flag],["COMMERCE_PUBLICATION_RUNTIME_REVISION",before.rev]]){if(value===undefined)delete process.env[key!];else process.env[key!]=value;}});
 const code=ts.transpileModule(await readFile(new URL("../app/api/next29/connect/route.ts",import.meta.url),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
 const exports:any={};
 new Function("require","exports",code)((name:string)=>{
  if(name==="node:crypto")return {randomUUID:()=>id(999)};
  if(name==="next/server")return {NextResponse:{json:(b:any,i:any={})=>new Response(JSON.stringify(b),{status:i.status??200,headers:i.headers})}};
  if(name.endsWith("/application-session"))return {resolveApplicationSession:async()=>({kind:"authenticated",session:f.session(active)})};
  if(name.endsWith("/server-control-plane"))return {createCommerceControlPlane:()=>({createConnection:async()=>{connectionWrites++;return {id:active.conn};},upsertProviderAccount:async()=>({id:active.store}),credentialStatus:async()=>({status:"active"}),verifyConnection:async()=>{}})};
  if(name.endsWith("/evidence-store"))return {MemoryCommerceEvidenceStore:class {}};
  if(name.endsWith("/provider-verifier"))return {CommerceProviderConnectionVerifier:class {}};
  if(name.endsWith("/next29-verifier"))return {normalizeNext29Store:()=> "fixture-store",serializeNext29ConnectionCredential:()=> "synthetic-only"};
  if(name.endsWith("/next29-onboarding-webhook-check"))return {checkNext29OnboardingWebhook:async()=>{
   const store=active===f.tenants[0]?"fixture-store":"tenant-b-store";
   return verifyNext29WebhookOwnership({scope:{accountId:active.account,organizationId:active.org},connectionId:active.conn,providerAccountId:active.store,credential:{store,accessToken:"synthetic-only",apiVersion:"2024-04-01"},request:async path=>{
    const u=new URL(path,"https://fixture.invalid"),eq=(key:string)=>u.searchParams.get(key)?.replace(/^eq\./,"");
    if(u.pathname==="/commerce_provider_connections")return (await f.db.query("select * from commerce_provider_connections where id=$1 and account_id=$2 and organization_id=$3 and provider=$4 and status=$5",[eq("id"),eq("account_id"),eq("organization_id"),eq("provider"),eq("status")])).rows;
    if(u.pathname==="/commerce_provider_accounts")return (await f.db.query("select * from commerce_provider_accounts where id=$1 and connection_id=$2 and organization_id=$3 and status=$4",[eq("id"),eq("connection_id"),eq("organization_id"),eq("status")])).rows;
    throw Error("Unexpected ownership read");
   },fetchImpl:async(url,init)=>{assert.equal(String(url),`https://${store}.29next.store/api/admin/webhooks/`);assert.equal(init?.method,"GET");assert.equal(init?.redirect,"error");return Response.json({results:[{target:`https://app.trace-kit.io/api/next29/webhook/${active.conn}`,events:["order.created"],active:true}],next:null});}});
  }};
  if(name.endsWith("/publication-onboarding"))return {publicationOnboardingScope,bindVerifiedPublication};
  if(name.endsWith("/supabase-control-repository"))return {commercePersistenceRequest:f.request};
  throw Error(name);
 },exports);
 async function connect(tenant:any,context=tenant.context){active=tenant;return exports.POST(new Request("https://fixture.invalid/api/next29/connect",{method:"POST",headers:{"content-type":"application/json","idempotency-key":tenant.user},body:JSON.stringify({displayName:"Synthetic store",store:"fixture",accessToken:"synthetic-only",businessContextId:context,importFrom:"2026-12-01",financialPurpose:"sales",organizationId:f.tenants[1].org})}));}
 for(const tenant of f.tenants){const r=await connect(tenant);assert.equal(r.status,201,await r.clone().text());assert.equal((await r.json()).publication.state,"scheduled");}
 assert.equal(await f.count("tracekit_context_publication_routes"),2);assert.equal(await f.count("commerce_sync_schedules"),2);
 await f.ingest("onboard-a","Synthetic Alice");
 // Independent scoped provider persistence for B, followed by the unchanged producer RPC.
 await f.db.exec(`
 INSERT INTO people(id,organization_id,workspace_id,status,display_name) VALUES('${id(107)}','${id(101)}','${id(101)}','active','Synthetic Bob');
 INSERT INTO commerce_evidence_records VALUES('${id(108)}','${id(101)}','${id(103)}','${id(104)}','next29_order','onboard-b','${"a".repeat(64)}',null);
 INSERT INTO commerce_source_mappings VALUES('${id(109)}','${id(101)}','${id(103)}','${id(104)}','order','${id(110)}','next29_order','onboard-b','active','${"a".repeat(64)}');
 INSERT INTO person_source_identities(person_id,organization_id,connection_id,provider_account_id,status,source_type,source_id,evidence_id)
 VALUES('${id(107)}','${id(101)}','${id(103)}','${id(104)}','observed','provider_customer_id','b-customer','${id(108)}');
 INSERT INTO platform_orders(id,organization_id,account_id,workspace_id,connection_id,provider_account_id,canonical_order_id,source_mapping_id,evidence_id,platform,provider_order_id,platform_order_id,person_id,raw_json,created_at,order_ts,gross_amount,currency)
 VALUES(900,'${id(101)}','${id(102)}','${id(101)}','${id(103)}','${id(104)}','${id(110)}','${id(109)}','${id(108)}','next29','onboard-b','next29:onboard-b',null,'{"user":{"id":"b-customer"}}',now(),'2026-12-13',25,'USD');
 `);
 const publish=()=>publishCompletedNext29Order(async(_p,init)=>{const b=JSON.parse(String(init?.body));await f.db.query("select tracekit_publish_commerce_order($1,$2,$3,$4,$5)",Object.values(b));return [];},{organizationId:id(101),connectionId:id(103),providerAccountId:id(104),canonicalOrderId:id(110),evidenceId:id(108),publicationEligible:true});
 await publish();await publish();await f.ingest("onboard-a","Synthetic Alice");
 for(const tenant of f.tenants){assert.equal((await f.db.query<{n:number}>("select count(*)::int n from tracekit_explorer_published_orders where business_context_id=$1 and organization_id=$2",[tenant.context,tenant.org])).rows[0].n,1);assert.equal((await f.db.query<{n:number}>("select count(*)::int n from tracekit_explorer_published_people where workspace_id=$1 and organization_id=$2",[tenant.context,tenant.org])).rows[0].n,1);}
 assert.equal(await f.count("tracekit_financial_published_orders"),2);
 assert.equal((await f.db.query<{n:number}>("select count(*)::int n from tracekit_explorer_published_orders where business_context_id='workspace' and organization_id=$1",[id(101)])).rows[0].n,0);
 const count=connectionWrites;assert.equal((await connect(f.tenants[0],"tenant-b")).status,400);assert.equal(connectionWrites,count);
 await f.db.exec("update commerce_sync_schedules set enabled=false,activation_state='paused'");
 await connect(f.tenants[0]);assert.equal((await f.db.query<{n:number}>("select count(*)::int n from commerce_sync_schedules where enabled")).rows[0].n,0);
 assert.equal(await f.count("tracekit_context_publication_routes"),2);
});

test("SQL rejects forged identity, foreign membership, denied capability, disabled runtime and raw route writes",async t=>{
 const f=await setup();t.after(()=>f.db.close());const a=f.tenants[0],b=f.tenants[1];
 const scope=publicationOnboardingScope(f.session(a),{businessContextId:a.context,importFrom:"2026-12-01",financialPurpose:"sales",requestId:a.user});
 await assert.rejects(bindVerifiedPublication(f.request,{...scope,identityId:"forged"},a.conn,a.store,revision),/authority unavailable/);
 await assert.rejects(bindVerifiedPublication(f.request,{...scope,organizationId:b.org,businessContextId:b.context},b.conn,b.store,revision),/tenant unavailable/);
 await f.db.exec(`insert into tracekit_permission_overrides values('${a.membership}','${a.org}','connectors.manage','deny')`);
 await assert.rejects(bindVerifiedPublication(f.request,scope,a.conn,a.store,revision),/authority unavailable/);
 await f.db.exec("delete from tracekit_permission_overrides;update tracekit_publication_onboarding_runtime set enabled=false");
 await assert.rejects(bindVerifiedPublication(f.request,scope,a.conn,a.store,revision),/runtime not approved/);
 await f.db.exec("set role service_role");
 await assert.rejects(f.db.exec("update tracekit_publication_onboarding_runtime set enabled=true"),/permission denied/);
 await assert.rejects(f.db.exec("delete from tracekit_context_publication_routes"),/permission denied/);
 await f.db.exec("reset role");assert.equal(await f.count("tracekit_context_publication_routes"),0);
});

test("authorized initial history advances in bounded windows instead of silently clipping to the last seven days",()=>{
 const now="2026-12-21T00:00:00Z",floor="2026-09-01T00:00:00Z";
 const first=next29IncrementalWindow({now,successfulThrough:null,importFrom:floor});assert.equal(first.start,new Date(floor).toISOString());assert.equal(first.end,"2026-09-08T00:00:00.000Z");
 const next=next29IncrementalWindow({now,successfulThrough:first.end,importFrom:floor});assert.equal(next.start,"2026-09-07T00:00:00.000Z");assert.equal(next.end,"2026-09-14T00:00:00.000Z");
 assert.throws(()=>next29IncrementalWindow({now,successfulThrough:null,importFrom:"2027-01-01Z"}),/future/);
 assert.throws(()=>publicationOnboardingScope({} as any,{businessContextId:"foreign",importFrom:"2026-12-01",financialPurpose:"sales",requestId:id(1)}));
});

test("audit failure rolls back route, binding and scheduler creation atomically",async t=>{
 const f=await setup();t.after(()=>f.db.close());const a=f.tenants[0];
 await f.db.exec("alter table tracekit_audit_events add constraint synthetic_audit_failure check (false)");
 const scope=publicationOnboardingScope(f.session(a),{businessContextId:a.context,importFrom:"2026-12-01",financialPurpose:"sales",requestId:a.user});
 await assert.rejects(bindVerifiedPublication(f.request,scope,a.conn,a.store,revision),/synthetic_audit_failure/);
 for(const table of ["tracekit_context_publication_routes","tracekit_publication_onboarding_bindings","tracekit_publication_financial_sources","commerce_sync_schedules","tracekit_production_controls"])assert.equal(await f.count(table),0);
});

test("explicit verified Shopify mirror references the tenant's sales origin without duplicate revenue",async t=>{
 const f=await setup();t.after(()=>f.db.close());const a=f.tenants[0];
 const scope=publicationOnboardingScope(f.session(a),{businessContextId:a.context,importFrom:"2026-12-01",financialPurpose:"sales",requestId:a.user});
 await bindVerifiedPublication(f.request,scope,a.conn,a.store,revision);await f.ingest("origin-sale","Synthetic Origin");
 await f.db.exec(`INSERT INTO commerce_provider_connections VALUES('${id(201)}','${a.org}','${a.account}','shopify','connected');
 INSERT INTO commerce_provider_accounts VALUES('${id(202)}','${a.org}','${id(201)}','active','mirror-store');`);
 const result=await bindVerifiedPublication(f.request,{...scope,financialPurpose:"fulfillment",requestId:id(203)},id(201),id(202),revision);assert.equal(result.state,"bound");
 const config=(await f.db.query<{purpose:string;origin_connection_id:string}>("select * from tracekit_publication_financial_sources where connection_id=$1",[id(201)])).rows[0];
 assert.equal(config.purpose,"fulfillment");assert.equal(config.origin_connection_id,a.conn);
 await f.db.exec(`INSERT INTO commerce_evidence_records VALUES('${id(204)}','${a.org}','${id(201)}','${id(202)}','shopify_order','mirror-1','${"a".repeat(64)}',null);
 INSERT INTO commerce_source_mappings VALUES('${id(205)}','${a.org}','${id(201)}','${id(202)}','order','${id(206)}','order','mirror-1','active','${"a".repeat(64)}');
 INSERT INTO platform_orders(id,organization_id,account_id,workspace_id,connection_id,provider_account_id,canonical_order_id,source_mapping_id,evidence_id,platform,provider_order_id,raw_json,created_at,order_ts,gross_amount,currency)
 VALUES(901,'${a.org}','${a.account}','${a.org}','${id(201)}','${id(202)}','${id(206)}','${id(205)}','${id(204)}','shopify','mirror-1','{}',now(),now(),100,'USD');
 SELECT tracekit_publish_commerce_order('${a.org}','${id(201)}','${id(202)}','${id(206)}','${id(204)}');`);
 assert.equal(await f.count("commerce_sync_schedules"),1);assert.equal(await f.count("tracekit_published_orders"),2);assert.equal(await f.count("tracekit_financial_published_orders"),1);
 await f.db.exec("set role service_role");await assert.rejects(f.db.exec("update tracekit_publication_financial_sources set purpose='sales'"),/permission denied/);await f.db.exec("reset role");
});

test("existing organization STOP/paused scheduler control is never reactivated by onboarding",async t=>{
 const f=await setup();t.after(()=>f.db.close());const a=f.tenants[0];
 await f.db.exec(`insert into tracekit_production_controls(organization_id,capability,activation_state) values('${a.org}','commerce_scheduler','disabled')`);
 const scope=publicationOnboardingScope(f.session(a),{businessContextId:a.context,importFrom:"2026-12-01",financialPurpose:"sales",requestId:a.user});
 const result=await bindVerifiedPublication(f.request,scope,a.conn,a.store,revision);assert.equal(result.state,"scheduler_held");
 assert.equal(await f.count("commerce_sync_schedules"),0);
});

test("legacy route without binding adopts authorized catch-up and audit while preserving paused state and every route field",async t=>{
 const f=await setup();t.after(()=>f.db.close());const a=f.tenants[0];
 await f.db.exec(`INSERT INTO tracekit_context_publication_routes(organization_id,account_id,business_context_id,connection_id,provider_account_id,purpose,enabled,forward_from,authority_sha256)
 VALUES('${a.org}','${a.account}','${a.context}','${a.conn}','${a.store}','sales',true,'2026-12-01','${"c".repeat(64)}');
 INSERT INTO tracekit_production_controls(organization_id,capability,activation_state) VALUES('${a.org}','commerce_scheduler','enabled');
 INSERT INTO commerce_sync_schedules(connection_id,provider_account_id,resource,enabled,activation_state,successful_through_at) VALUES('${a.conn}','${a.store}','next29_orders',false,'paused','2026-12-20');`);
 const before=(await f.db.query("select to_jsonb(r) value from tracekit_context_publication_routes r")).rows[0];
 const scope=publicationOnboardingScope(f.session(a),{businessContextId:a.context,importFrom:"2026-09-01",requestId:a.user});
 const result=await bindVerifiedPublication(f.request,scope,a.conn,a.store,revision);
 assert.equal(result.state,"scheduler_held");assert.equal(result.historical_publication_requires_approval,true);
 const binding=(await f.db.query<{import_from:Date}>("select import_from from tracekit_publication_onboarding_bindings")).rows[0];
 assert.equal(next29IncrementalWindow({now:"2026-12-21Z",successfulThrough:null,importFrom:new Date(binding.import_from).toISOString()}).start,"2026-09-01T00:00:00.000Z");
 const schedule=(await f.db.query<{successful_through_at:Date|null;enabled:boolean;activation_state:string}>("select * from commerce_sync_schedules")).rows[0];
 assert.equal(schedule.successful_through_at,null);assert.equal(schedule.enabled,false);assert.equal(schedule.activation_state,"paused");
 assert.ok((await f.db.query<{prior_schedule_checkpoint:unknown}>("select prior_schedule_checkpoint from tracekit_publication_onboarding_bindings")).rows[0].prior_schedule_checkpoint);
 assert.equal(await f.count("tracekit_audit_events"),1);assert.equal(await f.count("tracekit_publication_onboarding_bindings"),1);
 await bindVerifiedPublication(f.request,{...scope,requestId:id(220)},a.conn,a.store,revision);
 assert.equal(await f.count("tracekit_audit_events"),1);assert.equal(await f.count("commerce_sync_schedules"),1);
 assert.deepEqual((await f.db.query("select to_jsonb(r) value from tracekit_context_publication_routes r")).rows[0],before);
 await assert.rejects(bindVerifiedPublication(f.request,{...scope,importFrom:"2026-08-01T00:00:00.000Z"},a.conn,a.store,revision),/import authority conflict/);
 assert.deepEqual((await f.db.query("select to_jsonb(r) value from tracekit_context_publication_routes r")).rows[0],before);
 assert.equal(await f.count("tracekit_published_orders"),0);
});

test("legacy route adopts missing permitted scheduler controls without route mutation; disabled route stays held",async t=>{
 const f=await setup();t.after(()=>f.db.close());
 for(const [i,a] of f.tenants.entries()){
  await f.db.exec(`INSERT INTO tracekit_context_publication_routes(organization_id,account_id,business_context_id,connection_id,provider_account_id,purpose,enabled,forward_from,authority_sha256)
  VALUES('${a.org}','${a.account}','${a.context}','${a.conn}','${a.store}','sales',${i===0},'2026-12-01','${"c".repeat(64)}');`);
  const scope=publicationOnboardingScope(f.session(a),{businessContextId:a.context,importFrom:"2026-09-01",requestId:a.user});
  const r=await bindVerifiedPublication(f.request,scope,a.conn,a.store,revision);assert.equal(r.state,i===0?"scheduled":"scheduler_held");
 }
 assert.equal(await f.count("tracekit_publication_onboarding_bindings"),2);assert.equal(await f.count("tracekit_audit_events"),2);
 assert.equal((await f.db.query<{n:number}>("select count(*)::int n from commerce_sync_schedules where enabled")).rows[0].n,1);
 assert.equal((await f.db.query<{n:number}>("select count(*)::int n from tracekit_production_controls where activation_state='enabled'")).rows[0].n,1);
});

test("Shopify originating sales and unconfigured roles reject explicitly across tenants; no silent mirror or second revenue origin",async t=>{
 const f=await setup();t.after(()=>f.db.close());const [a,b]=f.tenants;
 const aScope=publicationOnboardingScope(f.session(a),{businessContextId:a.context,importFrom:"2026-12-01",financialPurpose:"sales",requestId:a.user});
 await bindVerifiedPublication(f.request,aScope,a.conn,a.store,revision);
 await f.db.exec(`update commerce_provider_connections set provider='shopify' where id='${b.conn}'`);
 const bScope=publicationOnboardingScope(f.session(b),{businessContextId:b.context,importFrom:"2026-12-01",financialPurpose:"sales",requestId:b.user});
 await assert.rejects(bindVerifiedPublication(f.request,bScope,b.conn,b.store,revision),/Unsupported financial-source publication configuration: shopify sales/);
 await assert.rejects(bindVerifiedPublication(f.request,{...bScope,financialPurpose:null},b.conn,b.store,revision),/Explicit verified financial-source configuration required/);
 await assert.rejects(bindVerifiedPublication(f.request,{...bScope,financialPurpose:"fulfillment"},b.conn,b.store,revision),/originating sales source unavailable/);
 await assert.rejects(bindVerifiedPublication(f.request,{...aScope,organizationId:b.org,businessContextId:b.context},b.conn,b.store,revision),/tenant unavailable/);
 await assert.rejects(bindVerifiedPublication(f.request,{...aScope,financialPurpose:"fulfillment"},a.conn,a.store,revision),/configuration conflict/);
 assert.equal(await f.count("tracekit_context_publication_routes"),1);assert.equal(await f.count("tracekit_publication_financial_sources"),1);
 assert.equal(await f.count("tracekit_financial_published_orders"),0);
});

test("legacy adoption never resets a live import lease; audit failure restores its prior checkpoint and route",async t=>{
 const f=await setup();t.after(()=>f.db.close());const a=f.tenants[0];
 await f.db.exec(`INSERT INTO tracekit_context_publication_routes(organization_id,account_id,business_context_id,connection_id,provider_account_id,purpose,enabled,forward_from,authority_sha256)
 VALUES('${a.org}','${a.account}','${a.context}','${a.conn}','${a.store}','sales',true,'2026-12-01','${"c".repeat(64)}');
 INSERT INTO commerce_sync_schedules(connection_id,provider_account_id,resource,enabled,activation_state,successful_through_at,lease_owner,lease_expires_at)
 VALUES('${a.conn}','${a.store}','next29_orders',false,'paused','2026-12-20','synthetic-worker',now()+interval '1 hour');`);
 const scope=publicationOnboardingScope(f.session(a),{businessContextId:a.context,importFrom:"2026-09-01",requestId:a.user});
 await assert.rejects(bindVerifiedPublication(f.request,scope,a.conn,a.store,revision),/import lease is active/);
 assert.equal(await f.count("tracekit_publication_onboarding_bindings"),0);assert.equal(await f.count("tracekit_publication_financial_sources"),0);
 await f.db.exec("update commerce_sync_schedules set lease_owner=null,lease_expires_at=null;alter table tracekit_audit_events add constraint fail_adoption_audit check(false)");
 const before=(await f.db.query("select to_jsonb(s) value from commerce_sync_schedules s")).rows[0];
 await assert.rejects(bindVerifiedPublication(f.request,scope,a.conn,a.store,revision),/fail_adoption_audit/);
 assert.deepEqual((await f.db.query("select to_jsonb(s) value from commerce_sync_schedules s")).rows[0],before);
 assert.equal(await f.count("tracekit_publication_onboarding_bindings"),0);assert.equal(await f.count("tracekit_publication_financial_sources"),0);
});

test("new account classification requires financial authority and allows only one originating source per context",async t=>{
 const f=await setup();t.after(()=>f.db.close());const a=f.tenants[0];
 const scope=publicationOnboardingScope(f.session(a),{businessContextId:a.context,importFrom:"2026-12-01",financialPurpose:"sales",requestId:a.user});
 await f.db.exec(`insert into tracekit_permission_overrides values('${a.membership}','${a.org}','financials.reconcile','deny')`);
 await assert.rejects(bindVerifiedPublication(f.request,scope,a.conn,a.store,revision),/Financial-source configuration authority unavailable/);
 assert.equal(await f.count("tracekit_context_publication_routes"),0);await f.db.exec("delete from tracekit_permission_overrides");
 await bindVerifiedPublication(f.request,scope,a.conn,a.store,revision);
 await f.db.exec(`insert into commerce_provider_connections values('${id(231)}','${a.org}','${a.account}','next29','connected');
 insert into commerce_provider_accounts values('${id(232)}','${a.org}','${id(231)}','active','second-origin');`);
 await assert.rejects(bindVerifiedPublication(f.request,{...scope,requestId:id(233)},id(231),id(232),revision),/tracekit_publication_single_financial_origin/);
 assert.equal(await f.count("tracekit_context_publication_routes"),1);
});
