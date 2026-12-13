import assert from 'node:assert/strict';
import test from 'node:test';
import { mcpJourneyRepository } from '../lib/mcp/journey-repository';
import { resolveExplorerCoreScope } from '../../api/src/customer-explorer-scope';
import type { ProductionCustomerScope } from '../lib/customers/types';

test('MCP journey uses the authorized Core workspace on both hops and rejects foreign responses', async t => {
  const originalFetch=globalThis.fetch, originalSecret=process.env.TK_SECRET_KEY;
  process.env.TK_SECRET_KEY='offline-fixture';
  t.after(()=>{globalThis.fetch=originalFetch;if(originalSecret===undefined)delete process.env.TK_SECRET_KEY;else process.env.TK_SECRET_KEY=originalSecret;});
  const scope={authenticated:true,organizationId:'fixture-org',businessContextId:'fixture-context',workspaceId:'fixture-org'} as ProductionCustomerScope;
  const calls:string[]=[];
  let foreign=false;
  globalThis.fetch=async input=>{
    const url=new URL(String(input));
    calls.push(url.pathname);
    const filters:Record<string,string>={};
    const db={from(table:string){
      assert.equal(table,'tracekit_business_contexts');
      return {select(){return this;},eq(key:string,value:string){filters[key]=value;return this;},limit(){
        return {data:filters.id==='fixture-context'&&filters.organization_id==='fixture-org'&&filters.status==='active'
          ? [{id:'fixture-context',organization_id:'fixture-org',status:'active'}] : []};
      }};
    }};
    const core=await resolveExplorerCoreScope(db,url.searchParams);
    return Response.json({...core,organization_id:foreign?'foreign':core.organization_id,
      journeys:[{id:'journey'}],orders:[],events:[],attribution:[]});
  };
  const result=await mcpJourneyRepository.explain(scope,'customer','journey');
  assert.equal(result?.journeyId,'journey');
  assert.deepEqual(calls,['/v1/customers/customer','/v1/customers/customer/journeys/journey']);
  foreign=true;
  await assert.rejects(mcpJourneyRepository.explain(scope,'customer','journey'),/Explorer response scope unavailable/);
  assert.equal(calls.length,3);
  await assert.rejects(mcpJourneyRepository.explain({...scope,businessContextId:null},'customer','journey'),/mcp_journey_scope_unavailable/);
  assert.equal(calls.length,3);
});
