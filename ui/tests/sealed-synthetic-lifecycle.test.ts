import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './ws391-retained-financial-reconciliation.test';
import { maximumSyntheticValidityMs, sealedSyntheticSchema, sealedSyntheticPolicy, syntheticConfigurationInventory, syntheticConfigurationSeal } from '../lib/mission-control/retained-financial-reconciliation';
import { authorizeSyntheticTestBody } from './fixtures/synthetic-financial-authority';

export function sealed() {
  const f=fixture();
  const connection={...f.input.connections[0],organization_id:'org',account_id:'account',status:'disabled'};
  const account={...f.input.accounts[0],organization_id:'org',status:'disabled'};
  Object.assign(f.input.connections[0],connection);Object.assign(f.input.accounts[0],account);
  const configuration:Record<string,any[]>=Object.fromEntries(Object.keys(syntheticConfigurationInventory).map(table=>[table,[]]));
  configuration.tracekit_organizations=[{id:'org',owning_account_id:'account'}];
  configuration.commerce_provider_connections=[connection];configuration.commerce_provider_accounts=[account];
  configuration.tracekit_business_contexts=[{id:'context',organization_id:'org',account_id:'account',status:'active'}];
  f.body.schema=sealedSyntheticSchema;
  f.body.policy={id:sealedSyntheticPolicy,expiresAt:new Date(Date.parse(f.body.authoredAt)+maximumSyntheticValidityMs).toISOString()};
  f.body.windows.forEach((window:any)=>window.freshUntil=f.body.policy.expiresAt);
  f.body.configuration=syntheticConfigurationSeal(configuration);
  Object.assign(f.input,{syntheticAuthority:[authorizeSyntheticTestBody(f.body)],calculationConfiguration:syntheticConfigurationSeal({
    commerce_order_lines:configuration.commerce_order_lines,commerce_provider_products:configuration.commerce_provider_products,tracekit_product_cost_rules:configuration.tracekit_product_cost_rules})});
  const original=f.input.all;
  f.input.all=async path=>{
    const table=path.split('?')[0];
    return Object.hasOwn(configuration,table)?configuration[table]:original(path);
  };
  return {...f,configuration};
}
test('sealed synthetic proof qualifies throughout its finite approved interval and fails at expiry',async()=>{
  const f=sealed();
  for(const elapsed of [0,1,29*86400000,maximumSyntheticValidityMs-1]) {
    f.input.now=Date.parse(f.body.authoredAt)+elapsed;
    const proof=await f.run();assert.equal(proof.windows.length,4);await proof.revalidate();
  }
  f.input.now=Date.parse(f.body.policy.expiresAt);await assert.rejects(f.run);
});
test('30 day ceiling cannot be extended by marker, policy or future authorship',async()=>{
  for(const change of ['policy','marker','future','policyName']) {
    const f=sealed();
    if(change==='policy')f.body.policy.expiresAt=new Date(Date.parse(f.body.authoredAt)+maximumSyntheticValidityMs+1).toISOString();
    if(change==='marker')f.body.windows[0].freshUntil='2027-01-01T00:00:00Z';
    if(change==='future')f.input.now=Date.parse(f.body.authoredAt)-1;
    if(change==='policyName')f.body.policy.id='unbounded';
    await assert.rejects(f.run);
  }
});
for(const table of Object.keys(syntheticConfigurationInventory))test(`${table} drift invalidates between and during reads`,async()=>{
  const f=sealed(),proof=await f.run();
  f.configuration[table].push({id:'changed',organization_id:'org'});
  await assert.rejects(f.run);await assert.rejects(proof.revalidate);
});
test('source drift invalidates sealed evidence without changing its retained bytes',async()=>{
  const f=sealed(),proof=await f.run();f.data.platform_orders[0].gross_amount='101';
  await assert.rejects(f.run);await assert.rejects(proof.revalidate);
});
test('synthetic policy cannot qualify production, active emitters or foreign ownership even with matching seals',async()=>{
  for(const mutation of ['production','connected','activeAccount','foreignTenant','foreignOwner','foreignContext']) {
    const f=sealed();
    if(mutation==='production')f.configuration.commerce_provider_connections[0].environment='production';
    if(mutation==='connected')f.configuration.commerce_provider_connections[0].status='connected';
    if(mutation==='activeAccount')f.configuration.commerce_provider_accounts[0].status='active';
    if(mutation==='foreignTenant')f.configuration.commerce_provider_accounts[0].organization_id='foreign';
    if(mutation==='foreignOwner')f.configuration.tracekit_organizations[0].owning_account_id='foreign';
    if(mutation==='foreignContext')f.configuration.tracekit_business_contexts[0].account_id='foreign';
    f.body.configuration=syntheticConfigurationSeal(f.configuration);await assert.rejects(f.run);
  }
});
test('legacy evidence is not silently migrated or granted longer validity',async()=>{
  const f=fixture(),proof=await f.run();assert.equal(proof.windows[0].freshUntil,'2026-12-02T00:00:00Z');
});
