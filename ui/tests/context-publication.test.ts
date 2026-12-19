import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { createNext29HistoricalPersistence } from "../../api/src/connectors/next29/repository.ts";
import { financialContextOrderRelation } from "../lib/commerce/context-publication-reader";
import { publishedExplorerRepository } from "../../api/src/context-publication.ts";

test("publication is exact, idempotent and invisible on partial evidence change", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const ids = Array.from({length:14}, (_,i)=>`00000000-0000-4000-8000-${String(i+1).padStart(12,"0")}`);
  const [org,account,conn,store,order,map,proof,person,journey,event,foreignOrg,otherEvent,nextProof,secondOrder]=ids;
  const digest="a".repeat(64), changed="b".repeat(64);
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create table tracekit_business_contexts(id text primary key,organization_id uuid,account_id uuid,status text,unique(organization_id,id));
    create table commerce_provider_connections(id uuid primary key,organization_id uuid,account_id uuid,provider text,status text);
    create table commerce_provider_accounts(id uuid primary key,organization_id uuid,connection_id uuid,status text,unique(organization_id,connection_id,id));
    create table people(id uuid primary key,organization_id uuid,workspace_id text,status text);
    create table platform_orders(id bigint primary key,organization_id uuid,account_id uuid,workspace_id text,
      business_context_id text,connection_id uuid,provider_account_id uuid,canonical_order_id uuid,
      source_mapping_id uuid,evidence_id uuid,platform text,provider_order_id text,platform_order_id text,
      person_id uuid,raw_json jsonb,created_at timestamptz default now(),order_ts timestamptz default now());
    create view tracekit_customer_order_read_model as select *,person_id as resolved_person_id,'linked'::text as identity_resolution from platform_orders;
    create table person_source_identities(person_id uuid,organization_id uuid,connection_id uuid,provider_account_id uuid,
      status text,source_type text,source_id text,evidence_id uuid);
    create table commerce_source_mappings(id uuid primary key,organization_id uuid,connection_id uuid,provider_account_id uuid,
      canonical_object_type text,canonical_object_id uuid,source_object_type text,source_object_id text,state text,payload_hash text);
    create table commerce_evidence_records(id uuid primary key,organization_id uuid,connection_id uuid,provider_account_id uuid,
      source_object_type text,source_object_id text,payload_hash text,deleted_at timestamptz);
    create table journeys(id uuid primary key,person_id uuid,workspace_id text);
    create table journey_events(id uuid primary key,person_id uuid,journey_id uuid,workspace_id text,platform_order_id text);
    insert into tracekit_business_contexts values ('workspace','${org}','${account}','active'),('other','${org}','${account}','active');
    insert into commerce_provider_connections values ('${conn}','${org}','${account}','next29','connected');
    insert into commerce_provider_accounts values ('${store}','${org}','${conn}','active');
    insert into people values ('${person}','${org}','${org}','active');
    insert into commerce_source_mappings values ('${map}','${org}','${conn}','${store}','order','${order}','next29_order','order-1','active','${digest}');
    insert into commerce_evidence_records values ('${proof}','${org}','${conn}','${store}','next29_order','order-1','${digest}',null),
      ('${nextProof}','${org}','${conn}','${store}','next29_order','order-1','${changed}',null);
    insert into platform_orders values (1,'${org}','${account}','${org}',null,'${conn}','${store}','${order}','${map}','${proof}','next29','order-1','native-order-1',null,'{"user":{"id":"customer-1"}}');
    insert into person_source_identities values ('${person}','${org}','${conn}','${store}','observed','provider_customer_id','customer-1','${proof}');
    insert into journeys values ('${journey}','${person}','${org}');
    insert into journey_events values ('${event}','${person}','${journey}','${org}','native-order-1'),
      ('${otherEvent}','${person}','${journey}','${org}',null);
  `);
  await db.exec(await readFile(new URL("../../supabase/migrations/20261211200000_business_context_publication.sql",import.meta.url),"utf8"));
  const rows = async (sql:string) => (await db.query(sql)).rows;
  const publish = (evidence=proof) => rows(`select tracekit_publish_commerce_order('${org}','${conn}','${store}','${order}','${evidence}') as ok`);
  assert.deepEqual(await publish(),[{ok:false}]);
  const routeColumns = "(organization_id,account_id,business_context_id,connection_id,provider_account_id,purpose,enabled,forward_from,authority_sha256)";
  const insertRoute = (context:string) => db.exec(`insert into tracekit_context_publication_routes ${routeColumns}
    values ('${org}','${account}','${context}','${conn}','${store}','sales',false,'2100-01-01','${digest}')`);
  const marker = () => rows("select business_context_id from tracekit_context_publication_routes where activated_at is not null");
  const approve = (authority:string) => db.exec(`insert into tracekit_historical_publication_approvals
    select id,'${org}','workspace',evidence_id,
      encode(sha256(convert_to(to_jsonb(o)::text,'UTF8')),'hex'),'${authority}' from platform_orders o where id=1
    on conflict(order_id) do update set evidence_id=excluded.evidence_id,
      order_preimage_sha256=excluded.order_preimage_sha256,authority_sha256=excluded.authority_sha256`);
  assert.deepEqual(await marker(),[]);
  await insertRoute("workspace");
  assert.deepEqual(await marker(),[]);
  assert.deepEqual(await publish(),[{ok:false}]);
  await assert.rejects(insertRoute("other"));
  await db.exec("update commerce_provider_connections set status='disabled'");
  await assert.rejects(db.exec("update tracekit_context_publication_routes set enabled=true"),/route authority unavailable/);
  assert.deepEqual(await marker(),[]);
  await db.exec("update commerce_provider_connections set status='connected'");

  await db.exec("update tracekit_context_publication_routes set enabled=true");
  assert.deepEqual(await marker(),[{business_context_id:"workspace"}]);
  assert.deepEqual(await rows("select id from tracekit_explorer_published_orders"),[]);
  await assert.rejects(publish(nextProof));
  assert.deepEqual(await rows("select business_context_id from platform_orders"),[{business_context_id:null}]);
  assert.deepEqual(await publish(),[{ok:false}]);
  await approve(changed);
  assert.deepEqual(await publish(),[{ok:false}]);
  await approve(digest);
  await db.exec("update person_source_identities set source_type='email'");
  assert.deepEqual(await publish(),[{ok:true}]);
  assert.deepEqual(await rows("select person_id from tracekit_published_orders"),[{person_id:null}]);
  assert.deepEqual(await rows("select id from tracekit_explorer_published_people"),[]);
  await db.exec(`update person_source_identities set source_type='provider_customer_id',evidence_id='${foreignOrg}'`);
  assert.deepEqual(await publish(),[{ok:true}]);
  assert.deepEqual(await rows("select person_id from tracekit_published_orders"),[{person_id:null}]);
  await db.exec(`update person_source_identities set evidence_id='${proof}'; update people set organization_id='${foreignOrg}' where id='${person}'`);
  assert.deepEqual(await publish(),[{ok:true}]);
  assert.deepEqual(await rows("select person_id from tracekit_published_orders"),[{person_id:null}]);
  await db.exec(`update people set organization_id='${org}' where id='${person}';
    insert into person_source_identities values ('${person}','${org}','${foreignOrg}','${store}','verified','provider_customer_id','shared','${proof}')`);
  await assert.rejects(publish(),/identity conflict/);
  await db.exec("delete from person_source_identities where source_id='shared'");
  assert.deepEqual(await publish(),[{ok:true}]);
  assert.deepEqual(await publish(),[{ok:true}]);
  await db.exec(`insert into people values ('${foreignOrg}','${org}','${org}','active');
    insert into person_source_identities select '${foreignOrg}',organization_id,connection_id,provider_account_id,status,source_type,source_id,evidence_id from person_source_identities`);
  await assert.rejects(publish(),/ambiguous/);
  await db.exec(`delete from person_source_identities where person_id='${person}'`);
  await assert.rejects(publish(),/identity conflict/);
  await db.exec(`update person_source_identities set person_id='${person}'`);
  const journeyView = "select id from tracekit_explorer_published_journeys";
  const eventView = "select id from tracekit_explorer_published_journey_events";
  const expectJourneyVisibility = async (journeyVisible:boolean,eventVisible:boolean) => {
    assert.deepEqual(await rows(journeyView),journeyVisible?[{id:journey}]:[]);
    assert.deepEqual(await rows(eventView),eventVisible?[{id:event}]:[]);
  };
  await db.exec(`
    alter table journey_events add column source_connector text not null default 'approved-synthetic-source';
    insert into tracekit_published_journey_records
      (organization_id,business_context_id,account_id,connection_id,provider_account_id,
        journey_id,event_id,preimage_sha256,authority_sha256)
      select '${org}','workspace','${account}','${conn}','${store}',id,null,
        encode(sha256(convert_to(to_jsonb(j)::text,'UTF8')),'hex'),'${digest}' from journeys j;
    insert into tracekit_published_journey_records
      (organization_id,business_context_id,account_id,connection_id,provider_account_id,
        journey_id,event_id,preimage_sha256,authority_sha256)
      select '${org}','workspace','${account}','${conn}','${store}',journey_id,id,
        encode(sha256(convert_to(to_jsonb(e)::text,'UTF8')),'hex'),'${digest}'
      from journey_events e where id='${event}';
  `);
  await expectJourneyVisibility(true,true);
  await db.exec(`update tracekit_context_publication_routes set authority_sha256='${changed}',forward_from='2020-01-01'`);
  assert.deepEqual(await rows("select id from tracekit_explorer_published_orders"),[]);
  assert.deepEqual(await publish(),[{ok:false}]);
  await approve(changed);
  await db.exec("update tracekit_historical_publication_approvals set order_preimage_sha256=repeat('c',64)");
  assert.deepEqual(await publish(),[{ok:false}]);
  await approve(changed);
  assert.deepEqual(await publish(),[{ok:true}]);
  assert.deepEqual(await publish(),[{ok:true}]);
  assert.deepEqual(await rows("select workspace_id,platform_order_id,resolved_person_id from tracekit_explorer_published_orders"),
    [{workspace_id:"workspace",platform_order_id:"native-order-1",resolved_person_id:person}]);
  assert.deepEqual(await rows("select id from tracekit_explorer_published_people where workspace_id='workspace'"),[{id:person}]);
  assert.deepEqual(await rows("select id from tracekit_explorer_published_people where workspace_id='other'"),[]);
  await expectJourneyVisibility(false,false);
  await db.exec("update tracekit_context_publication_routes set forward_from='2021-01-01'");
  assert.deepEqual(await publish(),[{ok:true}]);
  await expectJourneyVisibility(false,false);
  const approveJourney = (predicate:string) =>
    db.exec(`update tracekit_published_journey_records set authority_sha256='${changed}' where ${predicate}`);
  // Explicit B approval in an aborted transaction cannot become durable.
  await assert.rejects(db.transaction(async tx=>{
    await tx.exec(`update tracekit_published_journey_records set authority_sha256='${changed}'`);
    assert.deepEqual((await tx.query(eventView)).rows,[{id:event}]);
    throw new Error("force receipt rollback");
  }),/force receipt rollback/);
  await expectJourneyVisibility(false,false);
  await approveJourney("event_id is not null");
  await expectJourneyVisibility(false,false);
  await db.exec(`update tracekit_published_journey_records set authority_sha256='${digest}' where event_id is not null`);
  await approveJourney("event_id is null");
  await expectJourneyVisibility(true,false);
  await approveJourney("event_id is not null");
  await expectJourneyVisibility(true,true);

  await db.exec(`
    begin;
    insert into tracekit_business_contexts values ('foreign','${foreignOrg}','${account}','active');
    insert into commerce_provider_accounts values ('${foreignOrg}','${org}','${conn}','active');
    insert into tracekit_context_publication_routes ${routeColumns}
      values ('${org}','${account}','workspace','${conn}','${foreignOrg}','sales',true,'2100-01-01','${changed}');
  `);
  for (const [invalid,restored] of [
    [`organization_id='${foreignOrg}',business_context_id='foreign'`,`organization_id='${org}',business_context_id='workspace'`],
    ["business_context_id='other'","business_context_id='workspace'"],
    [`account_id='${foreignOrg}'`,`account_id='${account}'`],
    [`connection_id='${foreignOrg}'`,`connection_id='${conn}'`],
    [`provider_account_id='${foreignOrg}'`,`provider_account_id='${store}'`],
  ]) {
    await db.exec(`update tracekit_published_journey_records set ${invalid} where event_id is not null`);
    await expectJourneyVisibility(true,false);
    await db.exec(`update tracekit_published_journey_records set ${invalid} where event_id is null`);
    await expectJourneyVisibility(false,false);
    await db.exec(`update tracekit_published_journey_records set ${restored}`);
    await expectJourneyVisibility(true,true);
  }
  await db.exec("rollback");
  await db.exec("update journey_events set source_connector='unapproved-source'");
  await expectJourneyVisibility(true,false);
  await db.exec("update journey_events set source_connector='approved-synthetic-source'");
  await expectJourneyVisibility(true,true);
  await db.exec(`update platform_orders set evidence_id='${nextProof}' where id=1`);
  assert.deepEqual(await rows("select id from tracekit_explorer_published_orders"),[]);
  assert.deepEqual(await rows("select id from tracekit_explorer_published_journeys"),[]);
  await assert.rejects(publish(nextProof));
  await db.exec(`update commerce_source_mappings set payload_hash='${changed}' where id='${map}'`);
  assert.deepEqual(await publish(nextProof),[{ok:true}]);
  await db.exec(`update platform_orders set raw_json=raw_json||'{"test":"true"}' where id=1`);
  assert.deepEqual(await publish(nextProof),[{ok:false}]);
  assert.deepEqual(await rows("select id from tracekit_explorer_published_orders"),[]);
  await db.exec(`
    update tracekit_context_publication_routes set forward_from='2026-01-01';
    insert into commerce_source_mappings values ('${foreignOrg}','${org}','${conn}','${store}','order','${secondOrder}','next29_order','order-2','active','${digest}');
    insert into commerce_evidence_records values ('${account}','${org}','${conn}','${store}','next29_order','order-2','${digest}',null);
    insert into platform_orders values (2,'${org}','${account}','${org}',null,'${conn}','${store}','${secondOrder}',
      '${foreignOrg}','${account}','next29','order-2','native-order-2',null,'{"user":{"id":"customer-1"}}','2026-12-11','2026-12-11');
  `);
  assert.deepEqual(await rows("select id from tracekit_financial_publication_gaps"),[{id:2}]);
  assert.deepEqual(await rows(`select tracekit_publish_commerce_order('${org}','${conn}','${store}','${secondOrder}','${account}') as ok`),[{ok:true}]);
  assert.deepEqual(await rows("select platform_order_id from tracekit_financial_published_orders"),[{platform_order_id:"native-order-2"}]);
  assert.deepEqual(await rows("select id from tracekit_explorer_published_people"),[{id:person}]);
  assert.deepEqual(await rows("select id from tracekit_financial_publication_gaps"),[]);
  await db.exec("grant select on tracekit_business_contexts,commerce_provider_connections,commerce_provider_accounts,platform_orders,commerce_source_mappings,commerce_evidence_records,people,person_source_identities,journeys,journey_events to service_role; grant update on platform_orders,commerce_source_mappings,commerce_evidence_records,people,person_source_identities to service_role; set role service_role;");
  assert.deepEqual(await rows(`select tracekit_publish_commerce_order('${org}','${conn}','${store}','${secondOrder}','${account}') as ok`),[{ok:true}]);
  await assert.rejects(db.exec("update tracekit_context_publication_routes set enabled=false"),/permission denied/);
  await db.exec("reset role");
  await db.exec("update tracekit_context_publication_routes set enabled=false,activated_at=null");
  await expectJourneyVisibility(false,false);
  assert.deepEqual(await marker(),[{business_context_id:"workspace"}]);
  assert.deepEqual(await rows("select id from tracekit_financial_published_orders"),[]);
  assert.deepEqual(await publish(nextProof),[{ok:false}]);
  // The predecessor finance path reads the native context column. It must not
  // be restored while this publication's context writes still exist.
  assert.deepEqual(await rows("select id from platform_orders where business_context_id='workspace' order by id"),[{id:1},{id:2}]);
  await assert.rejects(db.exec("delete from tracekit_context_publication_routes"),/must be retained/);
  await db.exec("begin; update tracekit_context_publication_routes set enabled=true; rollback;");
  assert.deepEqual(await rows("select id from tracekit_financial_published_orders"),[]);
  await db.transaction(async tx => {
    for (const [id, evidence] of [[1,nextProof],[2,account]] as const) {
      const dropped = await tx.query("delete from tracekit_published_orders where order_id=$1 and evidence_id=$2 and business_context_id='workspace' returning order_id",[id,evidence]);
      assert.deepEqual(dropped.rows,[{order_id:id}]);
      const restored = await tx.query("update platform_orders set business_context_id=null where id=$1 and evidence_id=$2 and business_context_id='workspace' returning id",[id,evidence]);
      assert.deepEqual(restored.rows,[{id}]);
    }
  });
  assert.deepEqual(await rows("select business_context_id from platform_orders order by id"),[{business_context_id:null},{business_context_id:null}]);
  assert.deepEqual(await rows("select id from tracekit_explorer_published_orders"),[]);
  assert.deepEqual(await marker(),[{business_context_id:"workspace"}]);

  const rpc = "tracekit_publish_commerce_order(uuid,uuid,uuid,uuid,uuid)";
  assert.deepEqual(await rows(`select prosecdef from pg_proc where oid='${rpc}'::regprocedure`),[{prosecdef:false}]);
  for (const role of ["anon","authenticated"]) {
    await db.exec(`set role ${role}`);
    await assert.rejects(rows("select * from tracekit_explorer_published_people"),/permission denied/);
    await assert.rejects(publish(nextProof),/permission denied/);
    await assert.rejects(rows(journeyView),/permission denied/);
    await assert.rejects(rows(eventView),/permission denied/);
    await db.exec("reset role");
  }
  await db.exec("grant select on tracekit_published_orders,tracekit_published_journey_records to authenticated; set role authenticated;");
  assert.deepEqual(await rows("select * from tracekit_published_orders"),[]);
  assert.deepEqual(await rows("select * from tracekit_published_journey_records"),[]);
  await assert.rejects(db.exec("insert into tracekit_published_orders(order_id) values (1)"),/permission denied/);
  await db.exec("reset role; revoke select on tracekit_published_orders,tracekit_published_journey_records from authenticated;");
  await db.exec("set role service_role");
  assert.deepEqual(await publish(nextProof),[{ok:false}]);

});

test("Core selects published relations after scope resolution and fails closed on registry errors", async () => {
  const scope={organization_id:"org",business_context_id:"ctx",workspace_id:"ctx"};
  let data:unknown = [{}];
  const queries:string[]=[];
  const db={from(table:string){
    queries.push(table);
    return { select(){return this},eq(){return this},not(field:string,op:string,value:null){assert.deepEqual([field,op,value],["activated_at","is",null]);return this},limit(){return {data,error:null}} };
  }};
  const scoped=await publishedExplorerRepository(db,scope);
  scoped.from("people");
  scoped.from("journey_events");
  assert.deepEqual(queries,["tracekit_context_publication_routes","tracekit_explorer_published_people","tracekit_explorer_published_journey_events"]);
  data=null;
  await assert.rejects(publishedExplorerRepository(db,scope),/routing unavailable/);
  data=[];
  assert.equal(await publishedExplorerRepository(db,scope),db);
  const financial = (routes:Array<Record<string,unknown>>) => financialContextOrderRelation({
    request:async path=>{assert.match(path,/activated_at=not.is.null/);return routes;},
  },"org","ctx");
  assert.equal(await financial([]),"platform_orders");
  assert.equal(await financial([{business_context_id:"ctx"}]),"tracekit_financial_published_orders");
});

test("29Next publishes only after all persistence stages complete", async () => {
  const calls:string[] = [];
  let fail = true;
  const persistence = createNext29HistoricalPersistence({
    createHistoricalRun:async()=>({id:"run"}),
    appendHistoricalCheckpoint:async()=>{},
    finishHistoricalRun:async()=>{},
    failHistoricalRun:async()=>{},
    ensureOrderEvidence:async()=>{calls.push("evidence");return {evidenceId:"evidence"};},
    ensureOrderSourceMapping:async()=>{calls.push("mapping");return {id:"mapping",canonicalObjectId:"canonical"};},
    upsertPlatformOrder:async()=>{calls.push("order");},
    upsertOrderLines:async()=>{calls.push("lines");},
    upsertCustomerIdentity:async()=>{calls.push("person");},
    upsertTransactions:async()=>{calls.push("payment");},
    upsertTransactionRelationships:async()=>{calls.push("relationships");},
    upsertRefunds:async()=>{calls.push("refunds");if(fail)throw new Error("failed stage");},
    publishOrder:async input=>{assert.equal(input.evidenceId,"evidence");calls.push("publish");},
  });
  const input = {
    organizationId:"org",connectionId:"connection",providerAccountId:"store",syncRunId:"run",
    normalized:{sourceObjectId:"order",providerUpdatedAt:"2026-12-11T00:00:00Z",transactionRelationships:[]},
    evidence:{storageReference:"synthetic",payloadHash:"digest",byteSize:1},rawOrder:{number:"order"},
  } as Parameters<typeof persistence.persistOrder>[0];
  await assert.rejects(persistence.persistOrder(input),/failed stage/);
  const completed = ["evidence","mapping","order","lines","person","payment","relationships","refunds"];
  assert.deepEqual(calls,completed);
  calls.length=0;
  fail=false;
  await persistence.persistOrder(input);
  assert.deepEqual(calls,[...completed,"publish"]);
});
