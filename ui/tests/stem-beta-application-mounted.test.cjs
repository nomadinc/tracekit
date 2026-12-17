const test=require('node:test');const assert=require('node:assert/strict');
const React=require('react');const {create,act}=require('react-test-renderer');
const {build}=require('esbuild');const {mkdtempSync,rmSync}=require('node:fs');const {resolve,join}=require('node:path');

test('populated customer/order application renders native published records and exact details',async t=>{
 const {createStemBetaCoreFixture}=await import('./helpers/stem-beta-core.ts');
 const native=await createStemBetaCoreFixture();t.after(()=>native.db.close());
 const ui=process.cwd(),dir=mkdtempSync(join(ui,'.beta-mounted-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const stubs={
  'next/link':'export default "a"',
  'next/navigation':'export const useRouter=()=>globalThis.betaView.router;export const useSearchParams=()=>globalThis.betaView.params;',
  '@/components/identity/identity-provider':'export const useIdentity=()=>globalThis.betaView.identity;',
  '@/components/identity/access-control':'export const AccessBoundary=({children})=>children;',
  '@/components/layout/shell-drawer':'export const useShellDrawer=()=>({closeDrawer(){}});',
  './financial-period-dashboard':'export const FinancialPeriodDashboard=({activity})=>activity;',
 };
 const outfile=join(dir,'fixture.cjs');
 await build({stdin:{resolveDir:ui,contents:`export {MissionControlData} from './components/mission-control/mission-control-data';export {CustomerWorkspace} from './components/customers/customer-workspace';export {OrderWorkspace} from './components/orders/order-workspace';`},outfile,bundle:true,platform:'node',format:'cjs',jsx:'automatic',external:['react','react/jsx-runtime'],tsconfig:join(ui,'tsconfig.json'),plugins:[{name:'fixture-bindings',setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(stubs,a.path)?{path:a.path,namespace:'stub'}:undefined);b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:stubs[a.path]}));}}]});
 const {MissionControlData,CustomerWorkspace,OrderWorkspace}=require(outfile);
 const previousFetch=globalThis.fetch,previousWindow=globalThis.window;
 globalThis.fetch=async input=>native.api(String(input));globalThis.window={};
 globalThis.betaView={params:new URLSearchParams(),router:{replace(){},push(){}},identity:{session:{authenticated:true,identity:{id:'actor'},activeOrganizationId:native.org,activeBusinessContextId:'workspace'},organizations:[{id:native.org,name:'Synthetic Stem Labs',accountId:native.account}],setActiveOrganization:()=>assert.fail('read must not change authority'),setActiveBusinessContext:()=>assert.fail('read must not change authority')}};
 t.after(()=>{globalThis.fetch=previousFetch;if(previousWindow===undefined)delete globalThis.window;else globalThis.window=previousWindow;delete globalThis.betaView;});
 async function render(Component,query,expected){
  globalThis.betaView.params=new URLSearchParams(query);let view;
  await act(async()=>{view=create(React.createElement(Component,{organizationId:native.org,businessContextId:'workspace'}));});
  const deadline=Date.now()+25000;let output;
  while(Date.now()<deadline){output=JSON.stringify(view.toJSON());if(expected.test(output))break;await act(async()=>{await new Promise(r=>setTimeout(r,25));});}
  assert.match(output,expected);assert.doesNotMatch(output,/@synthetic.invalid/);
  await act(async()=>view.unmount());return output;
 }
 const dashboard=await render(MissionControlData,'',/Synthetic Alice/);assert.match(dashboard,/beta-101/);assert.match(dashboard,/Synthetic Bob/);
 await render(CustomerWorkspace,'',/Synthetic Alice/);
 const alice=(await native.db.query("select id from tracekit_explorer_published_people where display_name='Synthetic Alice'")).rows[0].id;
 await render(CustomerWorkspace,`customer_id=${alice}`,/Synthetic Alice/);
 await render(OrderWorkspace,'',/beta-101/);
 await render(OrderWorkspace,'order_id=next29%3Abeta-101',/beta-101/);
 await native.ingest('beta-104','Synthetic Carol');
 await render(MissionControlData,'',/Synthetic Carol/);

 // Hold real A responses across A->B->A; a newly ingested person distinguishes
 // the current A result from the older, otherwise-valid A response.
 const ordinaryFetch=globalThis.fetch,pending=[];let hold=true;
 globalThis.fetch=async input=>{
  const response=await ordinaryFetch(input);
  if(hold&&/^\/api\/(customers|customer-orders)\?/.test(String(input)))return new Promise(resolve=>pending.push(()=>resolve(response)));
  return response;
 };
 let view;await act(async()=>{view=create(React.createElement(MissionControlData,{organizationId:native.org,businessContextId:'workspace'}));});
 async function waitFor(check){const until=Date.now()+25000;while(!check()&&Date.now()<until)await act(async()=>{await new Promise(r=>setTimeout(r,25));});assert.ok(check());}
 await waitFor(()=>pending.length===2);hold=false;
 native.session.accessibleBusinessContexts.push({id:'other',organizationId:native.org});
 native.session.activeBusinessContextId='other';
 globalThis.betaView.identity.session={...globalThis.betaView.identity.session,activeBusinessContextId:'other'};
 await act(async()=>view.update(React.createElement(MissionControlData,{organizationId:native.org,businessContextId:'other'})));
 assert.doesNotMatch(JSON.stringify(view.toJSON()),/Synthetic Alice|Synthetic Bob|Synthetic Carol/);
 await native.ingest('beta-105','Synthetic Dave');native.session.activeBusinessContextId='workspace';
 globalThis.betaView.identity.session={...globalThis.betaView.identity.session,activeBusinessContextId:'workspace'};
 await act(async()=>view.update(React.createElement(MissionControlData,{organizationId:native.org,businessContextId:'workspace'})));
 await waitFor(()=>/Synthetic Dave/.test(JSON.stringify(view.toJSON())));
 await act(async()=>{for(const release of pending)release();await new Promise(r=>setTimeout(r,25));});
 assert.match(JSON.stringify(view.toJSON()),/Synthetic Dave/);
 await act(async()=>view.unmount());globalThis.fetch=ordinaryFetch;
});
