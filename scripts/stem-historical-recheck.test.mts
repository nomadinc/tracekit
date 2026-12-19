import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {recheckHistoricalReceipt} from './lib/stem-historical-recheck.mts';
import {PGlite} from '../ui/node_modules/@electric-sql/pglite/dist/index.js';
const root=new URL('../docs/operations/issue-585/',import.meta.url);
const load=async(p:string)=>JSON.parse(await readFile(new URL(p,root),'utf8'));
const receipt=await load('evidence/historical-current/owner-byte-receipt.json'),original=await load('historical-batch-current.json'),fresh=await load('historical-batch-rechecked.json'),multi=await load('historical-multiplicity-rechecked.json');
test('sealed 159 byte proofs yield current 158 orders/155 people; changed person and pilot excluded',()=>{
 const r=recheckHistoricalReceipt(receipt,original,fresh,multi);
 assert.equal(r.verified_orders,158);assert.equal(r.verified_people,155);assert.equal(r.excluded_count,87);assert.equal(r.storage_gets_during_recheck,0);
 const e=r.excluded.find(x=>x.order_id===1425529);assert.equal(e.reason,'current_metadata_changed');assert.deepEqual(e.changed_fields,['customer_associations']);assert.ok(r.excluded.some(x=>x.reason==='prior_pilot_closed_do_not_retrieve'));assert.ok(!r.verified.some(x=>x.provider_order_id==='100861'));assert.equal(r.publication_authorized,false);
});
for(const kind of ['proof-hash','person-proof','counts','excluded-id','missing-current','missing-multiplicity'])test(`rejects contradictory ${kind}`,()=>{
 const r=structuredClone(receipt),o=structuredClone(original),f=structuredClone(fresh),m=structuredClone(multi);
 if(kind==='proof-hash')r.verified[0].metadata_guard_sha256='0'.repeat(64);
 if(kind==='person-proof')r.verified[0].person_id='foreign';
 if(kind==='counts')r.verified_orders++;
 if(kind==='excluded-id')r.excluded[0].order_id=-1;
 if(kind==='missing-current')f.rows.pop();
 if(kind==='missing-multiplicity')m.pop();
 assert.throws(()=>recheckHistoricalReceipt(r,o,f,m),/binding invalid/);
});
test('fresh failed-run and duplicate source are excluded without Storage retrieval',()=>{
 const f=structuredClone(fresh),m=structuredClone(multi),id=receipt.verified[0].order_id;
 f.rows.find(x=>x.id===id).source_run_status='failed';m.find(x=>x.id===receipt.verified[1].order_id).canonical_matches=2;
 const r=recheckHistoricalReceipt(receipt,original,f,m);assert.equal(r.verified_orders,156);assert.equal(r.newly_excluded_count,3);assert.equal(r.storage_gets_during_recheck,0);
});
test('prepared SQL fails at its authority gate before touching source tables',async()=>{
 const db=new PGlite();try{await assert.rejects(db.exec(await readFile(new URL('publication-preparation/publication-review.sql',root),'utf8')),/release lacks exact owner authority/);await db.exec('rollback');assert.equal((await db.query("select to_regclass('public.platform_orders') as r")).rows[0].r,null);}finally{await db.close();}
});
