import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import ts from "typescript";
import {createStemBetaFixture} from "./helpers/stem-beta-native";
import {publicationOnboardingScope,bindVerifiedPublication} from "../lib/commerce/publication-onboarding";
import {publishCompletedNext29Order} from "../lib/commerce/next29-order-publication";
import {next29IncrementalWindow} from "../../api/src/connectors/next29/incremental-runtime";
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
 CREATE TABLE commerce_sync_schedules(id uuid DEFAULT gen_random_uuid(),account_id uuid,organization_id uuid,connection_id uuid,provider_account_id uuid,resource text,enabled boolean,activation_state text,next_overlap_at timestamptz,sync_frequency text,UNIQUE(connection_id,provider_account_id,resource));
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
  try{return [(await f.db.query<{value:Record<string,unknown>}>("select tracekit_onboard_commerce_publication($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) value",["p_actor","p_identity","p_membership","p_organization","p_context","p_connection","p_provider_account","p_request","p_import_from","p_runtime_revision","p_correlation"].map(k=>b[k]))).rows[0].value as any];}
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
  if(name.endsWith("/publication-onboarding"))return {publicationOnboardingScope,bindVerifiedPublication};
  if(name.endsWith("/supabase-control-repository"))return {commercePersistenceRequest:f.request};
  throw Error(name);
 },exports);
 async function connect(tenant:any,context=tenant.context){active=tenant;return exports.POST(new Request("https://fixture.invalid/api/next29/connect",{method:"POST",headers:{"content-type":"application/json","idempotency-key":tenant.user},body:JSON.stringify({displayName:"Synthetic store",store:"fixture",accessToken:"synthetic-only",businessContextId:context,importFrom:"2026-12-01",organizationId:f.tenants[1].org})}));}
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
 const scope=publicationOnboardingScope(f.session(a),{businessContextId:a.context,importFrom:"2026-12-01",requestId:a.user});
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
 assert.throws(()=>publicationOnboardingScope({} as any,{businessContextId:"foreign",importFrom:"2026-12-01",requestId:id(1)}));
});

test("audit failure rolls back route, binding and scheduler creation atomically",async t=>{
 const f=await setup();t.after(()=>f.db.close());const a=f.tenants[0];
 await f.db.exec("alter table tracekit_audit_events add constraint synthetic_audit_failure check (false)");
 const scope=publicationOnboardingScope(f.session(a),{businessContextId:a.context,importFrom:"2026-12-01",requestId:a.user});
 await assert.rejects(bindVerifiedPublication(f.request,scope,a.conn,a.store,revision),/synthetic_audit_failure/);
 for(const table of ["tracekit_context_publication_routes","tracekit_publication_onboarding_bindings","commerce_sync_schedules","tracekit_production_controls"])assert.equal(await f.count(table),0);
});

test("Shopify onboarding remains fulfillment-only and creates no sales schedule",async t=>{
 const f=await setup();t.after(()=>f.db.close());const a=f.tenants[0];
 await f.db.exec(`update commerce_provider_connections set provider='shopify' where id='${a.conn}'`);
 const scope=publicationOnboardingScope(f.session(a),{businessContextId:a.context,importFrom:"2026-12-01",requestId:a.user});
 const result=await bindVerifiedPublication(f.request,scope,a.conn,a.store,revision);assert.equal(result.state,"bound");
 assert.equal((await f.db.query<{purpose:string}>("select purpose from tracekit_context_publication_routes")).rows[0].purpose,"fulfillment");
 assert.equal(await f.count("commerce_sync_schedules"),0);assert.equal(await f.count("tracekit_financial_published_orders"),0);
});

test("existing organization STOP/paused scheduler control is never reactivated by onboarding",async t=>{
 const f=await setup();t.after(()=>f.db.close());const a=f.tenants[0];
 await f.db.exec(`insert into tracekit_production_controls(organization_id,capability,activation_state) values('${a.org}','commerce_scheduler','disabled')`);
 const scope=publicationOnboardingScope(f.session(a),{businessContextId:a.context,importFrom:"2026-12-01",requestId:a.user});
 const result=await bindVerifiedPublication(f.request,scope,a.conn,a.store,revision);assert.equal(result.state,"scheduler_held");
 assert.equal(await f.count("commerce_sync_schedules"),0);
});
