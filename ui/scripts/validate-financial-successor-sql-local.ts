/** Isolated PostgreSQL/WASM contract test. Never connects to a server. */
import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { reconciliationInventory, syntheticConfigurationInventory } from '../lib/mission-control/retained-financial-reconciliation';
import { successorSQL, successorDigest } from './prepare-financial-successor';
const root='/private/tmp/commerce-profit-lifecycle/validation';
const receipt=JSON.parse(readFileSync(join(root,'SNAPSHOT-READER-REGRESSION.json'),'utf8'));
const manifest=JSON.parse(readFileSync(join(receipt.candidateDirectory,'successor-manifest.json'),'utf8'));
const snapshot=JSON.parse(readFileSync(join(root,'local-snapshot.json'),'utf8'));
const db=new PGlite({database:'postgres'});
const projections={...reconciliationInventory,...syntheticConfigurationInventory};
const numeric=new Set(['gross_amount','amount','payout','byte_size','quantity','package_quantity','package_cost','shipping_cost']);
for(const [table,projection] of Object.entries(projections)) {
  const rows=snapshot[table]??[],fields=new Set(projection.split(',').map(column=>column.split('::')[0]));
  if(table==='commerce_evidence_records')for(const field of Object.keys(rows[0]))fields.add(field);
  const columns=[...fields].map(field=>{
    const sample=rows.map((row:any)=>row[field]).find((item:any)=>item!=null);
    const type=field.endsWith('_at')||field==='order_ts'?'timestamptz':numeric.has(field)?'numeric':typeof sample==='boolean'?'boolean':typeof sample==='number'?'bigint':sample && typeof sample==='object'?'jsonb':'text';
    return `"${field}" ${type}${field==='id'?' PRIMARY KEY':''}${['created_at','ingestion_at'].includes(field)?' DEFAULT clock_timestamp()':''}`;
  });
  await db.exec(`CREATE TABLE public."${table}" (${columns.join(',')});`);
  if(rows.length) {
    const names=[...fields].map(field=>'"'+field+'"').join(',');
    await db.query(`INSERT INTO public."${table}" (${names}) SELECT ${names} FROM jsonb_populate_recordset(NULL::public."${table}",$1::jsonb)`,[JSON.stringify(rows)]);
  }
}
await db.exec(`CREATE SCHEMA storage;CREATE TABLE storage.buckets(id text PRIMARY KEY,public boolean);CREATE TABLE storage.objects(bucket_id text,name text,metadata jsonb,PRIMARY KEY(bucket_id,name));INSERT INTO storage.buckets VALUES('commerce-evidence',false);`);
for(const record of manifest.records)await db.query('INSERT INTO storage.objects VALUES($1,$2,$3::jsonb)',['commerce-evidence',record.path,JSON.stringify({size:record.byteCount})]);
// Exact immutable trigger contract from migration 039, including the one-way
// retirement marker. No object deletion or evidence-store erasure is invoked.
const migration=readFileSync(join(process.cwd(),'../supabase/migrations/039_commerce_persistence_v1.sql'),'utf8');
const start=migration.indexOf('create or replace function public.commerce_evidence_immutable_guard()'),end=migration.indexOf('create table public.commerce_source_mappings',start);
assert.ok(start>=0&&end>start);await db.exec(migration.slice(start,end));
const evidence=async()=>(await db.query('SELECT to_jsonb(t) row FROM public.commerce_evidence_records t ORDER BY id')).rows;
const baseline=JSON.stringify(await evidence());
const cases:string[]=[];
async function rejects(sql:string,name:string) {
  await assert.rejects(()=>db.exec(sql));await db.exec('ROLLBACK');assert.equal(JSON.stringify(await evidence()),baseline);cases.push(name);
}
const productionSQL=successorSQL(manifest);
await rejects(productionSQL,'production database identity guard rejects isolated template1 database');
const localSQL=(text:string)=>text.replace("current_database()<>'postgres'","current_database()<>'template1'");
const sql=localSQL(productionSQL);
await rejects(sql.replace('INSERT INTO public.commerce_evidence_records','RAISE EXCEPTION \'injected after retirement\'; INSERT INTO public.commerce_evidence_records'),'failure after retirement rolls back all markers and inserts');
await db.query('UPDATE public.tracekit_product_cost_rules SET package_cost=package_cost+1 WHERE id=$1',[snapshot.tracekit_product_cost_rules[0].id]);
await rejects(sql,'configuration drift rejects before retirement');
await db.query('UPDATE public.tracekit_product_cost_rules SET package_cost=package_cost-1 WHERE id=$1',[snapshot.tracekit_product_cost_rules[0].id]);
await db.query('UPDATE public.platform_orders SET gross_amount=gross_amount+1 WHERE id=$1',[snapshot.platform_orders[0].id]);
await rejects(sql,'source drift rejects before retirement');
await db.query('UPDATE public.platform_orders SET gross_amount=gross_amount-1 WHERE id=$1',[snapshot.platform_orders[0].id]);
const stale={...manifest,authoredAt:new Date(Date.now()-16*60000).toISOString()};
await rejects(localSQL(successorSQL(stale)),'expired 15-minute preparation rejects');
await db.exec('UPDATE storage.buckets SET public=true');await rejects(sql,'public bucket rejects');await db.exec('UPDATE storage.buckets SET public=false');
await db.exec('BEGIN');
await db.query('INSERT INTO public.commerce_evidence_records SELECT * FROM jsonb_populate_record(NULL::public.commerce_evidence_records,$1::jsonb)',[JSON.stringify({...manifest.predecessors[0],id:manifest.records[0].row.id,deleted_at:new Date().toISOString()})]);
await rejects(sql,'existing retired metadata identity collision rejects');
await assert.rejects(()=>db.query('UPDATE public.commerce_evidence_records SET payload_hash=$1 WHERE id=$2',['0'.repeat(64),manifest.predecessors[0].id]));
await assert.rejects(()=>db.query('DELETE FROM public.commerce_evidence_records WHERE id=$1',[manifest.predecessors[0].id]));cases.push('historical mutation and deletion remain rejected by original trigger');
await db.exec(sql);
const after:any[]=(await evidence()).map((item:any)=>item.row);
assert.equal(after.length,114);assert.equal(after.filter(row=>row.source_object_type==='financial_reconciliation_v1' && row.deleted_at===null).length,3);
for(const old of manifest.predecessors) {
  const prior:any=JSON.parse(baseline).find((item:any)=>item.row.id===old.id).row,current=after.find(row=>row.id===old.id);
  assert.ok(current.deleted_at);assert.deepEqual({...current,deleted_at:null},prior);
}
const original=JSON.parse(baseline).map((item:any)=>item.row).filter((row:any)=>row.source_object_type!=='financial_reconciliation_v1');
assert.deepEqual(after.filter(row=>row.source_object_type!=='financial_reconciliation_v1'),original);cases.push('atomic three-row supersession preserves original 108 metadata and all predecessor fields except actual retirement time');
await assert.rejects(()=>db.exec(sql));await db.exec('ROLLBACK');cases.push('repeat execution rejected');
writeFileSync(join(root,'ATOMIC-SUPERSESSION-VALIDATION.json'),JSON.stringify({status:'PASS',engine:'PGlite PostgreSQL/WASM from existing local dependency',schema:'Isolated contract schema; exact migration 039 immutable trigger; no production or original local tables',cases,databaseIdentityTest:'Unmodified SQL rejects template1. Remaining tests substitute only the expected database name with template1.',concurrentSessionsTested:false,requiresWS022Review:true,requiresWS024ProductionExecution:true,sqlSha256:successorDigest(productionSQL),verifiedAt:new Date().toISOString()},null,2)+'\n');
await db.close();console.log(JSON.stringify({status:'PASS',cases:cases.length}));
