import test from "node:test";
import assert from "node:assert/strict";
import { createStemBetaFixture } from "./helpers/stem-beta-native";
import { persistNext29CustomerIdentity } from "../lib/commerce/next29-customer-identity";
import { publishedExplorerRepository } from "../../api/src/context-publication.ts";

test("new orders flow through canonical writer, customer association and native publisher into the selected client", async t => {
  const {db,org,ingest,count,calls,setFailure}=await createStemBetaFixture();
  t.after(()=>db.close());
  // Before writer completion no order/person is visible. Failure cannot publish.
  assert.equal(await count("tracekit_explorer_published_orders"),0);
  setFailure(true);await assert.rejects(ingest("new-1","new-person-1"),/failed stage/);
  assert.equal(calls.length,0);assert.equal(await count("tracekit_explorer_published_people"),0);
  setFailure(false);
  await ingest("new-1","new-person-1");
  await ingest("new-2","new-person-2");
  await ingest("new-3","new-person-1");
  await ingest("new-3","new-person-1");
  assert.equal(await count("tracekit_explorer_published_orders"),3);
  assert.equal(await count("tracekit_explorer_published_people"),2);
  assert.equal(await count("tracekit_financial_published_orders"),3);
  await ingest("test-order","test-person",{is_test:true});
  assert.equal(await count("tracekit_explorer_published_orders"),3);
  // Native forward cutoff: old provider order time cannot become forward by insertion time.
  await db.exec(`update tracekit_context_publication_routes set forward_from='2100-01-01'`);
  await ingest("old-order","old-person");
  assert.equal(await count("tracekit_explorer_published_orders"),3);
  // The actual Core selector reads projected rows after authorization, with no org fallback.
  const seen:string[]=[];
  const repository=await publishedExplorerRepository({from(table:string){seen.push(table);return {select(){return this;},eq(){return this;},not(){return this;},limit:async()=>({data:[{business_context_id:"workspace"}],error:null})};}}, {scope_mode:"business_context",organization_id:org,business_context_id:"workspace"} as any);
  repository.from("people");repository.from("tracekit_customer_order_read_model");
  assert.deepEqual(seen.slice(-2),["tracekit_explorer_published_people","tracekit_explorer_published_orders"]);
  assert.equal((await db.query(`select count(*)::int n from tracekit_explorer_published_orders where business_context_id='other'`)).rows[0].n,0);
  assert.equal(await count("tracekit_explorer_published_journeys"),0);
  assert.equal(await count("tracekit_explorer_published_journey_events"),0);
});

test("ambiguous, revoked and foreign customer identities stop before customer mutation",async()=>{
  const scope={organizationId:"org",connectionId:"conn",providerAccountId:"store"};
  for(const identities of [[{person_id:"a",status:"observed"},{person_id:"b",status:"observed"}],[{person_id:"a",status:"revoked"}],[{person_id:"foreign",status:"observed"}]]) {
    let writes=0;
    await assert.rejects(persistNext29CustomerIdentity(async(path,init)=>{
      if(init?.method)writes++;
      assert.match(path,/limit=2/);
      return path.startsWith("person_source_identities")?identities:[];
    },scope,"proof",{customer:{providerCustomerId:"customer",email:null,phone:null,displayName:null}} as any),/identity unavailable/);
    assert.equal(writes,0);
  }
});

test('shared foreign-source person is rejected before contact mutation',async()=>{
  let writes=0,rejected=false;
  try{await persistNext29CustomerIdentity(async(path,init)=>{
    if(init?.method){writes++;return [{id:'person'}];}
    if(path.includes('&or=')){assert.match(path,/connection_id\.is\.null/);return [{person_id:'person'}];}
    if(path.startsWith('person_source_identities'))return [{person_id:'person',status:'observed'}];
    return [{id:'person'}];
  },{organizationId:'org',connectionId:'connection',providerAccountId:'store'},'proof',{customer:{providerCustomerId:'provider-person',displayName:'Synthetic shared person',email:null,phone:null}} as any);}catch{rejected=true;}
  assert.equal(writes,0);assert.equal(rejected,true);
});
