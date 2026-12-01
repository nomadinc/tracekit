import test from 'node:test';
import assert from 'node:assert/strict';
import { runShopifyReadSync } from '../lib/commerce/shopify-core/sync';
import { createShopifyPersistenceRepository } from '../lib/commerce/shopify-core/repository';
import { createShopifyCommerceRepositoryClient } from '../lib/commerce/shopify-core/supabase-repository';

for (const terminal of [true,false]) test(`persisted Shopify completion retains terminalPaging=${terminal} without inventing financial coverage`, async () => {
  const writes: any[] = [];
  const client = createShopifyCommerceRepositoryClient({url:'http://local.invalid',serviceRoleKey:'isolated-test-double',
    fetchImpl:async (_url,init) => {
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      if (body) writes.push(body);
      return new Response(JSON.stringify(init?.method === 'POST' && body?.status === 'running' ? [{id:'run'}] : []),
        {status:200,headers:{'Content-Type':'application/json'}});
    }});
  const persistence = createShopifyPersistenceRepository({client,writeRecords:async () => {}});
  await runShopifyReadSync({organizationId:'org',connectionId:'connection',providerAccountId:'account',resource:'orders',
    persistence,maxPages:1,allowPartialCompletion:true,
    readPage:async ({resource,checkpoint}) => ({resource,checkpoint,nodes:[],hasNextPage:!terminal,
      nextCheckpoint:{...checkpoint,page:checkpoint.page+1,cursor:terminal?null:'next'}})});
  const completion = writes.find(body => body.status === 'completed');
  assert.ok(completion);
  assert.deepEqual(completion.metadata.source_paging,{terminal,persistence_complete:true,
    unresolved_work:terminal?0:null,coverage_basis:'updated_at_cursor_not_recognition'});
  assert.equal(completion.metadata.financial_source_window_v1,undefined);
});

test('persistence failure never writes a successful terminal receipt', async () => {
  let completed = false;
  await assert.rejects(runShopifyReadSync({organizationId:'org',connectionId:'connection',providerAccountId:'account',resource:'orders',
    persistence:{loadState:async()=>null,begin:async()=>{},persistPage:async()=>{throw Error('persistence failed');},
      complete:async()=>{completed=true;},fail:async()=>{}},
    readPage:async ({resource,checkpoint})=>({resource,checkpoint,nodes:[],hasNextPage:false,nextCheckpoint:checkpoint})}));
  assert.equal(completed,false);
});
