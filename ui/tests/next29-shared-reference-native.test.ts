import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,mkdir,readFile,rm} from 'node:fs/promises';
import {randomUUID,createHash} from 'node:crypto';
import {persistNext29Payments,type FinancialRequest,type Next29FinancialInput} from '../lib/commerce/next29-financial-persistence.ts';
import {expandNext29Order} from '../../api/src/connectors/next29/expansion.ts';
const run=promisify(execFile),pg='/opt/homebrew/opt/postgresql@17/bin/';
const literal=(v:unknown)=>v===null?'NULL':"'"+String(typeof v==='object'?JSON.stringify(v):v).replaceAll("'","''")+"'";
const ident=(s:string)=>{assert.match(s,/^[a-z_]+$/);return '"'+s+'"';};

test('native PostgreSQL17: original-reference ownership and atomic shared pair under concurrent sessions',async t=>{
 const base=await mkdtemp('/private/tmp/tk585-pair-'),socket=base+'/s',data=base+'/d';await mkdir(socket,{mode:0o700});
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('PG')));env.PATH='/usr/bin:/bin';
 const args=['-XqAt','--no-password','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-h',socket,'-p','55893','-d','postgres'];
 let started=false;
 async function sql(q:string,actor=false){try{return (await run(pg+'psql',[...args,...(actor?['-U','pair_writer']:[]),'-c',q],{env,timeout:15000,maxBuffer:2_000_000})).stdout.trim();}catch(e:any){throw Object.assign(new Error('Native synthetic statement rejected'),{databaseCode:/ERROR:\s+([0-9A-Z]{5}):/.exec(e.stderr||'')?.[1],cause:e});}}
 const blobs=new Map<string,Uint8Array>();
 const request:FinancialRequest=async(path,init)=>{
  const u=new URL(path,'https://synthetic.invalid'),table=u.pathname.slice(1);ident(table);
  const projection=u.searchParams.get('select')||'*';assert.match(projection,/^[a-z_,:*]+$/);
  let q:string;
  if(init?.method==='POST'){
   const parsed=JSON.parse(String(init.body)),rows=Array.isArray(parsed)?parsed:[parsed];const keys=Object.keys(rows[0]);assert.ok(rows.every((r:any)=>JSON.stringify(Object.keys(r))===JSON.stringify(keys)));
   q=`insert into ${ident(table)} (${keys.map(ident)}) values ${rows.map((r:any)=>'('+keys.map(k=>literal(r[k])).join(',')+')').join(',')} returning *`;
   q=`with inserted as (${q}) select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select ${projection} from inserted)x`;
  }else{
   assert.ok(!init?.method||init.method==='GET');const where:string[]=[];
   for(const [k,v] of u.searchParams){if(['select','limit'].includes(k))continue;const parts=k.split('->>');const col=ident(parts[0])+(parts.length===2?'->>'+literal(parts[1]):'');if(v==='is.null')where.push(col+' is null');else{assert.ok(v.startsWith('eq.'));where.push(col+'='+literal(v.slice(3)));}}
   q=`select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select ${projection} from ${ident(table)}${where.length?' where '+where.join(' and '):''} limit ${Number(u.searchParams.get('limit')||10)})x`;
  }
  return JSON.parse(await sql(q,true));
 };
 request.readEvidence=async i=>i.storageReference.startsWith(`commerce-evidence/${i.organizationId}/`)?blobs.get(i.storageReference)||null:null;
 async function pair(accountId:string,label:string,eventPrefix=label){
  const input:Next29FinancialInput={organizationId:randomUUID(),connectionId:randomUUID(),providerAccountId:randomUUID(),canonicalOrderId:randomUUID(),sourceMappingId:randomUUID(),evidenceId:randomUUID(),expansion:null as any};
  const payload={number:label,transactions:[{id:eventPrefix+'-debit',parent_id:null,type:'debit',status:'succeeded',amount:'10.25',currency:'USD',external_id:'shared-reference',date_created:'2026-12-22T10:00:00Z'},{id:label+'-refund',parent_id:eventPrefix+'-debit',type:'refund',status:'succeeded',amount:'1.25',currency:'USD',external_id:'shared-reference',date_created:'2026-12-22T10:01:00Z'}]};
  input.expansion=expandNext29Order(payload);const bytes=new TextEncoder().encode(JSON.stringify({provider:'next29',resource:'order',sourceObjectId:label,payload}));const hash=createHash('sha256').update(bytes).digest('hex'),ref=`commerce-evidence/${input.organizationId}/${input.connectionId}/${input.providerAccountId}/next29_order/${hash}`;blobs.set(ref,bytes);
  const scope={organization_id:input.organizationId,connection_id:input.connectionId,provider_account_id:input.providerAccountId};
  for(const [table,row] of Object.entries({platform_orders:{...scope,platform:'next29',platform_order_id:label,provider_order_id:label,order_id:label,account_id:accountId,workspace_id:input.organizationId,canonical_order_id:input.canonicalOrderId,source_mapping_id:input.sourceMappingId,evidence_id:input.evidenceId},commerce_source_mappings:{...scope,id:input.sourceMappingId,canonical_object_id:input.canonicalOrderId,canonical_object_type:'order',source_object_type:'next29_order',source_object_id:label,payload_hash:hash},commerce_evidence_records:{...scope,id:input.evidenceId,source_object_type:'next29_order',source_object_id:label,payload_hash:hash,storage_reference:ref,deleted_at:null}})){
   const keys=Object.keys(row);await sql(`insert into ${ident(table)} (${keys.map(ident)}) values (${keys.map(k=>literal((row as any)[k]))})`);
  }
  return {accountId,input};
 }
 async function concurrent(a:Awaited<ReturnType<typeof pair>>,b:Awaited<ReturnType<typeof pair>>){
  let arrivals=0;let release!:()=>void;const barrier=new Promise<void>(r=>release=r);
  const wrapped:FinancialRequest=async(p,i)=>{if(i?.method==='POST'){if(++arrivals===2)release();await barrier;}return request(p,i);};wrapped.readEvidence=request.readEvidence;
  return Promise.allSettled([persistNext29Payments(wrapped,a.accountId,a.input),persistNext29Payments(wrapped,b.accountId,b.input)]);
 }
 try{
  await run(pg+'initdb',['-D',data,'-A','trust','--no-locale'],{env,timeout:30000});
  await run(pg+'pg_ctl',['-D',data,'-l',base+'/server.log','-o',`-c listen_addresses='' -c unix_socket_directories='${socket}' -p 55893`,'-w','start'],{env,timeout:30000});started=true;
  assert.equal(await sql("select current_setting('server_version_num')::int/10000"),'17');
  await sql(`create role pair_writer login nosuperuser nocreatedb nocreaterole noinherit nobypassrls;
   create table platform_orders(id bigint generated always as identity primary key,platform text,platform_order_id text unique,provider_order_id text,order_id text,account_id uuid,organization_id uuid,workspace_id text,connection_id uuid,provider_account_id uuid,canonical_order_id uuid,source_mapping_id uuid,evidence_id uuid);
   create table commerce_source_mappings(id uuid primary key,organization_id uuid,connection_id uuid,provider_account_id uuid,canonical_object_id uuid,canonical_object_type text,source_object_type text,source_object_id text,payload_hash text);
   create table commerce_evidence_records(id uuid primary key,organization_id uuid,connection_id uuid,provider_account_id uuid,source_object_type text,source_object_id text,payload_hash text,storage_reference text,deleted_at timestamptz);
   create table payment_transactions(id uuid primary key default gen_random_uuid(),platform text,transaction_id text,event_type text,account_id text,workspace_id text,parent_transaction_id text,order_id text,status text,amount numeric,currency text,payment_method text,processor text,transaction_ts timestamptz,external_record_id text,transaction_event_code text,transaction_updated_at timestamptz,matched_platform_order_id text,fee_amount numeric,net_amount numeric,raw_json jsonb,unique(platform,account_id,external_record_id));
   create unique index payment_transactions_platform_account_transaction_event_uidx on payment_transactions(platform,account_id,transaction_id,event_type);
   grant select on all tables in schema public to pair_writer;grant insert on payment_transactions to pair_writer;`);
  assert.equal(await sql("select has_table_privilege('pair_writer','payment_transactions','UPDATE')"),'f');
  assert.equal(await sql("select current_setting('listen_addresses')"),'');
  await t.test('different orders/connections same account: exactly one whole pair wins, loser leaves zero rows',async()=>{
   const account=randomUUID(),a=await pair(account,'a'),b=await pair(account,'b');const results=await concurrent(a,b);
   const rows=JSON.parse(await sql("select jsonb_agg(jsonb_build_object('order',order_id,'kind',event_type)) from payment_transactions"));console.log('CONCURRENT_POSTSTATE',JSON.stringify({fulfilled:results.filter(r=>r.status==='fulfilled').length,rejected:results.filter(r=>r.status==='rejected').length,rows}));assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.filter(r=>r.status==='rejected').length,1);assert.equal(rows.length,2);assert.equal(new Set(rows.map((r:any)=>r.order)).size,1);assert.deepEqual(rows.map((r:any)=>r.kind).sort(),['debit','refund']);
  });
  await t.test('same pair concurrent replay is successful and idempotent',async()=>{await sql('truncate payment_transactions');const a=await pair(randomUUID(),'same');const r=await concurrent(a,a);assert.ok(r.every(x=>x.status==='fulfilled'));assert.equal(await sql('select count(*) from payment_transactions'),'2');});
  await t.test('independent accounts sharing provider reference both succeed',async()=>{await sql('truncate payment_transactions');const a=await pair(randomUUID(),'tenant-a','same-provider'),b=await pair(randomUUID(),'tenant-b','same-provider');assert.ok((await concurrent(a,b)).every(x=>x.status==='fulfilled'));assert.equal(await sql('select count(*) from payment_transactions'),'4');});
  await t.test('later refund constraint violation leaves zero partial debit rows',async()=>{await sql("truncate payment_transactions;alter table payment_transactions add constraint deny_refund check(event_type<>'refund')");const a=await pair(randomUUID(),'denied');await assert.rejects(()=>persistNext29Payments(request,a.accountId,a.input));assert.equal(await sql('select count(*) from payment_transactions'),'0');await sql('alter table payment_transactions drop constraint deny_refund');});
  await t.test('legacy refund anchor/enrichments survive adding parent and replay',async()=>{
   await sql('truncate payment_transactions');const a=await pair(randomUUID(),'legacy');const tx=a.input.expansion.transactions[1];
   await sql(`insert into payment_transactions(platform,account_id,workspace_id,transaction_id,event_type,parent_transaction_id,order_id,status,amount,currency,transaction_ts,external_record_id,matched_platform_order_id,fee_amount,net_amount,raw_json) values ('next29',${literal(a.accountId)},${literal(a.input.organizationId)},${literal(tx.providerTransactionId)},'refund',${literal(tx.parentTransactionId)},'legacy','succeeded',1.25,'USD','2026-12-22T10:01:00Z','shared-reference','legacy',0.125,1.125,${literal({provider:'next29',organization_id:a.input.organizationId,connection_id:a.input.connectionId,provider_account_id:a.input.providerAccountId,canonical_order_id:a.input.canonicalOrderId,source_mapping_id:a.input.sourceMappingId,evidence_id:a.input.evidenceId,enrichment:'preserve'})})`);
   const before=await sql("select to_jsonb(p) from payment_transactions p where event_type='refund'");await persistNext29Payments(request,a.accountId,a.input);await persistNext29Payments(request,a.accountId,a.input);assert.equal(await sql("select to_jsonb(p) from payment_transactions p where event_type='refund'"),before);assert.equal(await sql('select count(*) from payment_transactions'),'2');
  });
  await t.test('lost COMMIT acknowledgment is propagated once with complete database poststate',async()=>{await sql('truncate payment_transactions');const a=await pair(randomUUID(),'unknown');let writes=0;const lost:FinancialRequest=async(p,i)=>{if(i?.method==='POST'){writes++;await request(p,i);throw new Error('UNKNOWN synthetic lost acknowledgment');}return request(p,i);};lost.readEvidence=request.readEvidence;await assert.rejects(()=>persistNext29Payments(lost,a.accountId,a.input),/UNKNOWN/);assert.equal(writes,1);assert.equal(await sql('select count(*) from payment_transactions'),'2');});
  console.log('NATIVE_PG17 synthetic Unix-only sessions; production mutations=0; source/schema/role changes=isolated only; same original-reference and event-key uniqueness preserved');
 }finally{if(started)await run(pg+'pg_ctl',['-D',data,'stop','-m','fast'],{env,timeout:10000});}
});
