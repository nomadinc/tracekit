import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { createNext29HistoricalPersistence } from "../../../api/src/connectors/next29/repository.ts";
import { publishCompletedNext29Order } from "../../lib/commerce/next29-order-publication";
import { persistNext29CustomerIdentity } from "../../lib/commerce/next29-customer-identity";

// Synthetic test fixture only: never imports environment files or contacts providers.
export async function createStemBetaFixture(options: {seedPublicationRoute?: boolean; providerDefaults?: boolean} = {}) {
  const db = new PGlite();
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
      person_id uuid,raw_json jsonb,created_at timestamptz default now(),order_ts timestamptz default now(),order_id text,status text,status_norm text,gross_amount numeric,currency text);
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
  await db.exec(`    alter table people add column display_name text, add column primary_email text, add column primary_phone text,
      add column first_seen_at timestamptz, add column last_seen_at timestamptz, add column updated_at timestamptz, add column metadata jsonb;
`);
  if (options.providerDefaults) await db.exec(`alter default privileges in schema public grant all on tables to service_role; alter default privileges in schema public grant all on functions to service_role;`);
  await db.exec(await readFile(new URL("../../../supabase/migrations/20261211200000_business_context_publication.sql",import.meta.url),"utf8"));

  await db.exec(`
    alter table person_source_identities add column confidence numeric, add column first_seen_at timestamptz,
      add column last_seen_at timestamptz, add column metadata jsonb;
  `);
  if (options.seedPublicationRoute !== false) await db.exec(`insert into tracekit_context_publication_routes
      (organization_id,account_id,business_context_id,connection_id,provider_account_id,purpose,enabled,forward_from,authority_sha256)
      values ('${org}','${account}','workspace','${conn}','${store}','sales',true,'2026-12-01T00:00:00Z','${digest}');
  `);
  const count = async (relation:string) => Number((await db.query<{n:number}>(`select count(*)::int as n from ${relation}`)).rows[0].n);
  const request = async (path:string, init?:RequestInit):Promise<Record<string,unknown>[]> => {
    const [table,query] = path.split("?");
    assert.ok(["people","person_source_identities"].includes(table));
    const params = new URLSearchParams(query);
    const filters = [...params].filter(([key])=>!["select","limit"].includes(key));
    const args:any[]=[];
    const argument=(value:any)=>{args.push(value);return `$${args.length}`;};
    const where = filters.map(([key,value])=>{
      if(key==='or')return '('+value.slice(1,-1).split(',').map(part=>{
        const nullable=/^([a-z_]+)\.is\.null$/.exec(part);
        if(nullable)return `${nullable[1]} is null`;
        const match=/^([a-z_]+)\.neq\.(.+)$/.exec(part);assert.ok(match);
        return `${match[1]}<>${argument(match[2])}`;
      }).join(' or ')+')';
      assert.match(key,/^[a-z_]+$/);
      if(value.startsWith('in.('))return `${key} in (${value.slice(4,-1).split(',').map(argument).join(',')})`;
      assert.ok(value.startsWith('eq.'));return `${key}=${argument(value.slice(3))}`;
    }).join(' and ');
    if (!init?.method) return (await db.query(`select * from ${table} where ${where} limit 2`,args)).rows;
    const body = JSON.parse(String(init.body)); const keys = Object.keys(body);
    if(init.method === "POST") return (await db.query(`insert into ${table} (${keys.join(",")}) values (${keys.map((_,i)=>`$${i+1}`).join(",")}) returning *`,Object.values(body))).rows;
    return (await db.query(`update ${table} set ${keys.map((k,i)=>`${k}=$${args.length+i+1}`).join(",")} where ${where} returning *`,[...args,...Object.values(body)])).rows;
  };
  let sequence=20, fail=false;
  const uuid=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,"0")}`;
  const records = new Map<string,{id:number,canonical:string,mapping:string,evidence:string}>();
  const calls:string[]=[];
  const writer=createNext29HistoricalPersistence({
    createHistoricalRun:async()=>({id:"synthetic-run"}),appendHistoricalCheckpoint:async()=>{},finishHistoricalRun:async()=>{},failHistoricalRun:async()=>{},
    ensureOrderEvidence:async input=>{
      let record=records.get(input.sourceObjectId);
      if(!record){const id=sequence++;record={id,canonical:uuid(id),mapping:uuid(id+100),evidence:uuid(id+200)};records.set(input.sourceObjectId,record);}
      await db.query(`insert into commerce_evidence_records values ($1,$2,$3,$4,'next29_order',$5,$6,null) on conflict(id) do nothing`,[record.evidence,org,conn,store,input.sourceObjectId,digest]);
      return {evidenceId:record.evidence};
    },
    ensureOrderSourceMapping:async input=>{
      const r=records.get(input.sourceObjectId)!;
      await db.query(`insert into commerce_source_mappings values ($1,$2,$3,$4,'order',$5,'next29_order',$6,'active',$7) on conflict(id) do nothing`,[r.mapping,org,conn,store,r.canonical,input.sourceObjectId,digest]);
      return {id:r.mapping,canonicalObjectId:r.canonical};
    },
    upsertPlatformOrder:async input=>{
      const r=records.get(input.normalized.sourceObjectId)!;
      await db.query(`insert into platform_orders values ($1,$2::uuid,$3,$2::text,null,$4,$5,$6,$7,$8,'next29',$9,$10,null,$11,now(),$12) on conflict(id) do update set evidence_id=excluded.evidence_id`,[r.id,org,account,conn,store,r.canonical,r.mapping,r.evidence,input.normalized.sourceObjectId,`next29:${input.normalized.sourceObjectId}`,input.rawOrder,input.normalized.orderTs]);
    },
    upsertOrderLines:async input=>{
      await db.query(`update platform_orders set order_id=provider_order_id,status='completed',status_norm='completed',gross_amount=25,currency='USD' where canonical_order_id=$1`,[input.canonicalOrderId]);
    },
    upsertCustomerIdentity:async input=>persistNext29CustomerIdentity(request,{organizationId:org,connectionId:conn,providerAccountId:store},input.evidenceId,input.expansion),
    upsertTransactions:async()=>{},upsertTransactionRelationships:async()=>{},
    upsertRefunds:async()=>{if(fail)throw new Error("synthetic failed stage");},
    publishOrder:async input=>{
      calls.push(input.canonicalOrderId);
      await publishCompletedNext29Order(async (_path,init)=>{
        const body=JSON.parse(String(init?.body));
        await db.query(`select tracekit_publish_commerce_order($1,$2,$3,$4,$5)`,[body.p_organization,body.p_connection,body.p_provider_account,body.p_canonical_order,body.p_evidence]);
      },input);
    },
  });
  const ingest=(id:string,customer:string,extra={})=>writer.persistOrder({organizationId:org,connectionId:conn,providerAccountId:store,syncRunId:"synthetic-run",normalized:{statusNorm:(extra as any).synthetic_status_norm??"completed",isTest:(extra as any).is_test===true,sourceObjectId:id,providerUpdatedAt:"2026-12-13T00:00:00Z",orderTs:"2026-12-13T00:00:00Z",transactionRelationships:[]},evidence:{storageReference:"synthetic",payloadHash:digest,byteSize:1},rawOrder:{user:{id:customer,first_name:customer,email:customer.replace(/[^a-z]/gi,"").toLowerCase()+"@synthetic.invalid"},...extra}} as any);
  return {db,org,account,conn,store,ingest,records,count,calls,setFailure:(value:boolean)=>{fail=value;}};
}
