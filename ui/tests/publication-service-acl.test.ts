import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createStemBetaFixture} from "./helpers/stem-beta-native";
const correction=()=>readFile(new URL("../../supabase/migrations/20261221170900_publication_service_acl_boundary.sql",import.meta.url),"utf8");
async function privilege(db:any,table:string,priv:string) {return (await db.query("select has_table_privilege('service_role',$1,$2) value",[`public.${table}`,priv])).rows[0].value;}

test("actual provider default ALL grants reproduce the production defect; narrow postlude closes it without changing bodies or defaults",async t=>{
 const f=await createStemBetaFixture({seedPublicationRoute:false,providerDefaults:true});t.after(()=>f.db.close());
 assert.equal(await privilege(f.db,'tracekit_context_publication_routes','INSERT,UPDATE'),true);
 const defaults=JSON.stringify((await f.db.query('select * from pg_default_acl order by oid')).rows);
 const bodies=JSON.stringify((await f.db.query("select proname,prosrc from pg_proc where proname in('tracekit_publish_commerce_order','tracekit_latch_publication_route') order by proname")).rows);
 await f.db.exec(await correction());
 assert.equal(await privilege(f.db,'tracekit_context_publication_routes','SELECT'),true);
 for(const table of ['tracekit_context_publication_routes','tracekit_historical_publication_approvals','tracekit_published_journey_records'])assert.equal(await privilege(f.db,table,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN'),false);
 assert.equal(await privilege(f.db,'tracekit_published_orders','SELECT,INSERT,UPDATE'),true);
 assert.equal(await privilege(f.db,'tracekit_published_orders','DELETE,TRUNCATE,MAINTAIN'),false);
 assert.equal(JSON.stringify((await f.db.query('select * from pg_default_acl order by oid')).rows),defaults);
 assert.equal(JSON.stringify((await f.db.query("select proname,prosrc from pg_proc where proname in('tracekit_publish_commerce_order','tracekit_latch_publication_route') order by proname")).rows),bodies);
 await f.db.exec('set role service_role');
 await assert.rejects(f.db.exec('delete from tracekit_context_publication_routes'),/permission denied/);
 await assert.rejects(f.db.exec('insert into tracekit_historical_publication_approvals(order_id) values(1)'),/permission denied/);
 await f.db.exec('reset role');
 assert.equal(await f.count('tracekit_context_publication_routes'),0);
 assert.equal(await f.count('tracekit_published_orders'),0);
});

test("runtime caller and inherited broad service privileges fail closed; failed correction leaves original ACL poststate",async t=>{
 const f=await createStemBetaFixture({seedPublicationRoute:false,providerDefaults:true});t.after(()=>f.db.close());
 await f.db.exec('set role service_role');
 await assert.rejects(f.db.exec(await correction()),/Exact trusted postgres/);
 await f.db.exec('rollback;reset role');
 assert.equal(await privilege(f.db,'tracekit_context_publication_routes','INSERT'),true);
 await f.db.exec('grant pg_write_all_data to service_role');
 await assert.rejects(f.db.exec(await correction()),/Inherited service authority/);
 await f.db.exec('rollback');
 assert.equal(await privilege(f.db,'tracekit_context_publication_routes','INSERT'),true);
 assert.equal(await f.count('tracekit_context_publication_routes'),0);
});
