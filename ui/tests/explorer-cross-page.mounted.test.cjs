const test = require('node:test');
const assert = require('node:assert/strict');
const { build } = require('esbuild');
const React = require('react');
const { act, create } = require('react-test-renderer');
const { mkdtempSync, rmSync } = require('node:fs');
const { join, resolve } = require('node:path');

test('explorer navigation shares the authorized dashboard scope', async t => {
  const ui = resolve(__dirname, '..');
  const dir = mkdtempSync(join(ui, '.explorer-test-'));
  t.after(() => rmSync(dir, { recursive:true, force:true }));
  const outfile = join(dir, 'fixture.cjs');
  const stubs = {
    'next/link':'export default "a"',
    'next/navigation':'export const useRouter=()=>globalThis.explorerFixture.router; export const useSearchParams=()=>globalThis.explorerFixture.params;',
    '@/components/identity/identity-provider':'export const useIdentity=()=>globalThis.explorerFixture.identity;',
    '@/components/identity/access-control':'export const AccessBoundary=({children})=>children;',
    '@/components/layout/shell-drawer':'export const useShellDrawer=()=>globalThis.explorerFixture.drawer;',
    './financial-period-dashboard':'export const FinancialPeriodDashboard=({activity})=>activity;',
  };
  await build({
    stdin:{ resolveDir:ui, contents:`
      export { MissionControlData } from './components/mission-control/mission-control-data';
      export { CustomerWorkspace } from './components/customers/customer-workspace';
      export { OrderWorkspace } from './components/orders/order-workspace';
      export { createScopedCoreProxy } from './lib/identity/scoped-core-runtime';
      export { projectCoreCustomerRead } from './lib/identity/core-read-projection';
    ` },
    outfile, bundle:true, platform:'node', format:'cjs', jsx:'automatic',
    external:['react','react/jsx-runtime'], tsconfig:join(ui,'tsconfig.json'),
    plugins:[{ name:'synthetic-ui-boundary', setup(b) {
      b.onResolve({filter:/.*/}, args => Object.hasOwn(stubs,args.path) ? {path:args.path,namespace:'stub'} : undefined);
      b.onLoad({filter:/.*/,namespace:'stub'}, args=>({contents:stubs[args.path]}));
    }}],
  });
  const { MissionControlData, CustomerWorkspace, OrderWorkspace, createScopedCoreProxy, projectCoreCustomerRead } = require(outfile);
  const oldFetch = globalThis.fetch;
  globalThis.window = {};
  t.after(() => { globalThis.fetch=oldFetch; delete globalThis.window; delete globalThis.explorerFixture; });
  const org = {id:'stem',accountId:'client',name:'Stem'};
  const context = {id:'ctx',organizationId:'stem'};
  const permissions = ['admin.impersonate','orders.view','customers.view'];
  const customer = {organization_id:'stem',workspace_id:'ctx',id:'person-1',display_name:'Synthetic customer'};
  const order = {organization_id:'stem',workspace_id:'ctx',business_context_id:'ctx',platform:'next29',platform_order_id:'next29:scoped:order-1',order_id:'12345',status:'completed'};
  const scoped = {ok:true,organization_id:'stem',workspace_id:'ctx',business_context_id:'ctx',scope_mode:'business_context'};
  for (const support of [false,true]) await t.test(support?'administrator View as Client':'ordinary client', async () => {
    const session = {
      user:{id:'actor',status:'active'},externalWorkosUserId:'subject',
      membership:{id:'membership',status:'active',role:support?'platform-owner':'client-read-only',accountId:support?'platform':'client',organizationId:support?null:'stem'},
      activeAccount:{id:'client'},activeOrganization:org,availableOrganizations:[org],activeBusinessContextId:'ctx',
      accessibleBusinessContexts:[context],effectivePermissions:support?permissions:permissions.slice(1),permissionOverrides:[],
      assurance:support?{impersonated:true,verifiedAdminViewOrganizationId:'stem'}:{impersonated:false},
    };
    globalThis.explorerFixture = {
      identity:{session:{authenticated:true,identity:{id:'actor'},activeOrganizationId:'stem',activeBusinessContextId:'ctx'},
        organizations:[org],setActiveOrganization:()=>assert.fail('navigation cannot change authority'),setActiveBusinessContext:()=>assert.fail('navigation cannot change authority')},
      params:new URLSearchParams(),router:{replace(){},push(){}},drawer:{closeDrawer(){}},
    };
    let mode='records';
    const calls=[];
    const proxy=createScopedCoreProxy({resolveSession:async()=>({kind:'authenticated',session}),apiBaseUrl:()=> 'https://core.test',adminSecret:()=> 'fixture',fetch:async input=>{
      const url=new URL(input);
      calls.push(url.pathname);
      assert.equal(url.searchParams.get('workspace_id'),'ctx');
      assert.equal(url.searchParams.get('organization_id'),'stem');
      assert.equal(url.searchParams.get('business_context_id'),'ctx');
      if(mode==='failed')return new Response('unavailable',{status:503});
      if(url.pathname==='/v1/customers')return Response.json({...scoped,customers:mode==='empty'||mode==='filtered'?[]:[{customer}],has_more:false});
      if(url.pathname==='/v1/customer-orders'){
        const id=url.searchParams.get('order_id');
        if(id)assert.equal(id,order.platform_order_id);
        return Response.json({...scoped,orders:mode==='empty'||(mode==='filtered'&&!id)?[]:[{order,customer}],next_offset:null});
      }
      if(url.pathname==='/v1/customers/person-1')return Response.json({...scoped,customer,orders:[order],journeys:[{id:'journey-1'}],summary:{}});
      assert.equal(url.pathname,'/v1/customers/person-1/journeys/journey-1');
      return Response.json({...scoped,customer,journey:{id:'journey-1'},events:[{id:'journey-event',event_type:'purchase'}],page:{has_more:false}});
    }});
    globalThis.fetch=async input=>{
      const url=new URL(input,'https://app.test');
      if(url.pathname==='/api/offers')return Response.json({offers:[]});
      const orders=url.pathname==='/api/customer-orders';
      const upstream=orders?'/v1/customer-orders':url.pathname.replace('/api/customers','/v1/customers');
      const result=await proxy.scopedCoreGet(upstream,url.href,orders?'orders.view':'customers.view',projectCoreCustomerRead);
      return Response.json(result.body,{status:result.status});
    };
    async function render(Component, query='') {
      globalThis.explorerFixture.params=new URLSearchParams(query);
      let view;
      await act(async()=>{view=create(React.createElement(Component,{organizationId:'stem',businessContextId:'ctx'}));});
      const output=JSON.stringify(view.toJSON());
      await act(async()=>view.unmount());
      return output;
    }
    const dashboard=await render(MissionControlData);
    assert.match(dashboard,/Synthetic customer/);
    assert.match(dashboard,/12345/);
    assert.match(dashboard,/customer_id=person-1/);
    assert.match(dashboard,/order_id=next29%3Ascoped%3Aorder-1/);
    assert.match(await render(CustomerWorkspace),/Synthetic customer/);
    assert.match(await render(CustomerWorkspace,'v=1&customer_id=person-1'),/Synthetic customer/);
    assert.match(await render(OrderWorkspace),/12345/);
    assert.match(await render(OrderWorkspace,'v=1&order_id=next29%3Ascoped%3Aorder-1'),/12345/);
    assert.ok(calls.includes('/v1/customers/person-1/journeys/journey-1'));
    mode='empty';
    assert.match(await render(CustomerWorkspace),/No customers available/);
    assert.match(await render(OrderWorkspace),/No accessible Orders/);
    mode='filtered';
    assert.match(await render(CustomerWorkspace,'customer_id=person-1'),/Synthetic customer/);
    assert.match(await render(OrderWorkspace,'order_id=next29%3Ascoped%3Aorder-1'),/12345/);
    mode='failed';
    assert.match(await render(CustomerWorkspace),/Customer Workspace unavailable/);
    assert.match(await render(OrderWorkspace),/Orders are unavailable/);
    assert.match(await render(CustomerWorkspace,'customer_id=person-1'),/Customer Workspace unavailable/);
    assert.match(await render(OrderWorkspace,'order_id=next29%3Ascoped%3Aorder-1'),/Orders are unavailable/);
  });
});
