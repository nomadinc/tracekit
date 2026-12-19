const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const root=path.resolve(__dirname,'..');
function load(file,mocks){const m={exports:{}},js=ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2020}}).outputText;vm.runInNewContext('(function(require,module,exports){'+js+'\n})',{console})(id=>{if(id in mocks)return mocks[id];throw Error(id);},m,m.exports);return m.exports;}
async function hint(change=()=>{},revalidationChange=()=>{}){
 const s={user:{id:'actor'},externalWorkosUserId:'workos',membership:{id:'member',accountId:'account',organizationId:'org'},activeAccount:{id:'account'},activeOrganization:{id:'org',accountId:'account'},availableOrganizations:[],accessibleBusinessContexts:[{id:'context',organizationId:'org'}],activeBusinessContextId:'context',permissionOverrides:[],effectivePermissions:['organizations.view','orders.view','orders.view_financials','financials.view']};
 change(s);let resolutions=0;
 const authorization={requirePermission:(session,permission)=>{if(!session.effectivePermissions.includes(permission))throw Error('Denied');},requireOrganizationAccess:()=>{}};
 const context=load('lib/mission-control/persistent-context.ts',{'../identity/authorization-gateway':authorization});
 const jsx={jsx:(type,props)=>({type,props}),jsxs:(type,props)=>({type,props})};
 const {AuthenticatedMissionControl}=load('components/mission-control/authenticated-mission-control.tsx',{
  'react/jsx-runtime':jsx,'next/link':{},'@/components/layout/app-shell':{},'@/components/identity/first-admin-bootstrap':{},
  '@/lib/mission-control/persistent-context':context,
  '@/lib/commerce/supabase-control-repository':{commercePersistenceCount:async()=>1,commercePersistenceRequest:async()=>[{id:'context',organization_id:'org',status:'active'}]},
  '@/lib/product-costs/profitability-owner':{profitabilityOwnerKey:()=> 'owner'},
  './persistent-mission-control':{PersistentMissionControl:'persistent'},'./mission-control':{},'@/lib/mission-control/mock-repository':{},
  '@/lib/identity/application-session':{resolveApplicationSession:async()=>{if(resolutions++)revalidationChange(s);return{kind:'authenticated',session:s,legacySession:{}};}},
 });
 const page=await AuthenticatedMissionControl();return page.props.children.props.portfolioOwnerKey;
}
test('complete organization access receives a server-approved portfolio default',async()=>assert.equal(await hint(),'owner'));
test('narrower membership receives no portfolio default',async()=>assert.equal(await hint(s=>s.membership.organizationId=null),null));
test('explicit financial denial receives no portfolio default',async()=>assert.equal(await hint(s=>s.permissionOverrides=[{capability:'financials.view',effect:'deny',organizationId:'org'}]),null));
test('same-count stale context IDs receive no portfolio default',async()=>assert.equal(await hint(s=>{s.accessibleBusinessContexts=[{id:'stale',organizationId:'org'}];s.activeBusinessContextId='stale';}),null));
test('authorization drift during default resolution receives no portfolio default',async()=>assert.equal(await hint(()=>{},s=>s.membership.id='replacement'),null));
