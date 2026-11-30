const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..'),React=require(root+'/node_modules/react'),Renderer=require(root+'/node_modules/react-test-renderer'),ts=require(root+'/node_modules/typescript');
function setup({portfolio=false}={}){let session={authenticated:true,identity:{id:'actor',membership:{id:'member',accountId:'account',role:'organization-owner',grants:[],denials:[]}},activeOrganizationId:'stem',activeBusinessContextId:'context'},seq=0,renderer;const requests=[];
 const timers=[];function load(file,mocks={}){const m={exports:{}},js=ts.transpileModule(fs.readFileSync(root+'/'+file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2020}}).outputText;vm.runInNewContext('(function(require,module,exports){'+js+'\n})',{console,AbortController,URLSearchParams,Date,setTimeout:fn=>{timers.push(fn);return timers.length;},clearTimeout:()=>{},crypto:{randomUUID:()=>`00000000-0000-4000-8000-${String(++seq).padStart(12,'0')}`},fetch:(url,init)=>new Promise((resolve,reject)=>{init.signal.addEventListener('abort',()=>reject(Object.assign(Error('aborted'),{name:'AbortError'})));requests.push({url,resolve,reject,ownerKey:owner.profitabilityOwnerKey(session),session});})})(id=>{if(id==='react')return React;if(id==='react/jsx-runtime')return require(root+'/node_modules/react/jsx-runtime');if(id in mocks)return mocks[id];throw Error(id)},m,m.exports);return m.exports;}
 const owner=load('lib/product-costs/profitability-owner.ts'),chart={};for(const n of ['Area','ComposedChart','CartesianGrid','Line','LineChart','ResponsiveContainer','Tooltip','XAxis','YAxis'])chart[n]=({children})=>React.createElement('div',null,children);
 const Component=load('components/mission-control/financial-period-dashboard.tsx',{'recharts':chart,'lucide-react':require(root+'/node_modules/lucide-react'),'./display-format':load('components/mission-control/display-format.ts'),'@/components/identity/identity-provider':{useIdentity:()=>({session})},'@/lib/product-costs/profitability-owner':owner,'@/lib/mission-control/aggregate-window':load('lib/mission-control/aggregate-window.ts')}).FinancialPeriodDashboard;
 const approvedOwnerKey=portfolio?owner.profitabilityOwnerKey(session):null;const tree=()=>React.createElement('div',null,React.createElement('p',null,'Operational metrics independent'),React.createElement(Component,{portfolioOwnerKey:approvedOwnerKey,operations:React.createElement('p',null,'Operational sample'),activity:React.createElement('p',null,'Recent activity table')}));
 async function flush(fn=()=>{}){await Renderer.act(async()=>{fn();await Promise.resolve();await Promise.resolve();});}
 const body=(r,value='987.654321')=>({ok:true,ownerKey:r.ownerKey,requestId:new URL(r.url,'https://example.invalid').searchParams.get('request_id'),result:{sourcePlatform:new URL(r.url,'https://example.invalid').searchParams.get('platform'),scope:{from:new URL(r.url,'https://example.invalid').searchParams.get('from'),to:new URL(r.url,'https://example.invalid').searchParams.get('to'),organizationId:r.session.activeOrganizationId,businessContextId:r.session.activeBusinessContextId,mode:new URL(r.url,'https://example.invalid').searchParams.get('mode')},sourceCoverage:[{canonicalOrders:1,unqualifiedOrders:0}],totals:{USD:{observed_order_value:{value,state:'partial'}}},points:[],previous:{totals:{USD:{}}},comparison:{reason:'Coverage unavailable'}}});
 return {requests,body,timeout:()=>flush(()=>timers[timers.length-1]()),get session(){return session},get text(){return JSON.stringify(renderer.toJSON())},selectPlatform:value=>flush(()=>renderer.root.findAllByType('select').find(select=>select.props['aria-label']==='Commerce source').props.onChange({target:{value}})),toggle:label=>flush(()=>renderer.root.findAllByType('button').find(button=>button.children.includes(label)).props.onClick()),mount:()=>flush(()=>{renderer=Renderer.create(tree())}),change:next=>flush(()=>{session=next;renderer.update(tree())}),immediate:next=>{session=next;renderer.update(tree());return JSON.stringify(renderer.toJSON());},settle:(r,b=body(r),ok=true)=>flush(()=>r.resolve({ok,json:async()=>b})),dispose:()=>flush(()=>renderer.unmount()),flush};
}
test('approved portfolio defaults to Entire Business and stale approval cannot follow an organization switch',async()=>{const h=setup({portfolio:true});await h.mount();assert.match(h.requests[0].url,/mode=authorized_organization_portfolio/);await h.change({...h.session,activeOrganizationId:'nh'});assert.match(h.requests.at(-1).url,/mode=business_context/);assert.doesNotMatch(h.text,/>Entire Business</);await h.dispose();});
test('no approved portfolio retains restricted workspace default and hides portfolio option',async()=>{const h=setup();await h.mount();assert.match(h.requests[0].url,/mode=business_context/);assert.doesNotMatch(h.text,/"value":"authorized_organization_portfolio"/);await h.dispose();});
test('successful empty workspace has guidance, never loading or invented zero money',async()=>{const h=setup();await h.mount();const r=h.requests[0],b=h.body(r);b.result.sourceCoverage=[{canonicalOrders:0,unqualifiedOrders:0}];b.result.totals={};await h.settle(r,b);assert.match(h.text,/No canonical orders are assigned/);assert.doesNotMatch(h.text,/Loading financial evidence|\$0\.00/);await h.dispose();});
test('failed request presents retry and a fresh request can recover',async()=>{const h=setup();await h.mount();await h.settle(h.requests[0],{},false);assert.match(h.text,/financial request failed/);assert.doesNotMatch(h.text,/Loading financial evidence/);await h.toggle('Retry financial report');assert.equal(h.requests.length,2);assert.match(h.text,/Loading financial evidence/);await h.settle(h.requests[1]);assert.match(h.text,/987\.65/);await h.dispose();});
test('timeout is a canceled state with manual retry, not indefinite loading',async()=>{const h=setup();await h.mount();await h.timeout();assert.match(h.text,/timed out or was canceled/);assert.match(h.text,/Retry financial report/);assert.doesNotMatch(h.text,/Loading financial evidence/);assert.equal(h.requests.length,1);await h.dispose();});
for(const field of ['organization','context','session','logout'])test('period financial ownership '+field+' hides old amounts immediately',async()=>{const h=setup();await h.mount();await h.settle(h.requests[0]);assert.match(h.text,/987\.65/);const s={...h.session};if(field==='organization')s.activeOrganizationId='nh';if(field==='context')s.activeBusinessContextId='other';if(field==='logout')s.authenticated=false;assert.doesNotMatch(h.immediate(s),/987\.65/);await h.flush();assert.match(h.text,/Operational metrics independent/);await h.dispose();});
test('A -> B -> A rejects late results then automatically recovers with fresh authorized response',async()=>{const h=setup();await h.mount();const a=h.session,r1=h.requests[0];await h.change({...a,activeBusinessContextId:'other'});const r2=h.requests[1];await h.change(a);await h.settle(r1);await h.settle(r2);assert.doesNotMatch(h.text,/987\.65/);await h.settle(h.requests[2],h.body(h.requests[2],'123.456'));assert.match(h.text,/123\.46/);await h.dispose();});
test('denied replacement never restores previous A amounts',async()=>{const h=setup();await h.mount();await h.settle(h.requests[0]);const a=h.session;await h.change({...a,activeBusinessContextId:'other'});await h.change(a);await h.settle(h.requests[2],{},false);assert.doesNotMatch(h.text,/987\.65/);await h.dispose();});
for(const field of ['ownerKey','requestId','scope'])test('reject reused '+field+' envelope',async()=>{const h=setup();await h.mount();const r=h.requests[0],b=h.body(r);if(field==='scope')b.result.scope.organizationId='nh';else b[field]='foreign';await h.settle(r,b);assert.doesNotMatch(h.text,/987\.65/);await h.dispose();});

test('qualified trends and previous-period values use the authorized currency', async () => {
  const harness = setup();
  await harness.mount();
  const request = harness.requests[0];
  const response = harness.body(request);
  const id = 'observed_order_value';
  response.result.points = [
    { currency: 'USD', date: '2026-11-01', metrics: { [id]: { value: '10' } } },
    { currency: 'USD', date: '2026-11-02', metrics: { [id]: { value: '12' } } },
    { currency: 'GBP', date: '2026-11-01', metrics: { [id]: { value: '99999' } } },
  ];
  response.result.previous.totals = {
    USD: { [id]: { value: '18.25' } },
    GBP: { [id]: { value: '99999' } },
  };
  await harness.settle(request, response);
  assert.match(harness.text, /Sales trend for selected period/);
  assert.match(harness.text, /\$18\.25/);
  assert.doesNotMatch(harness.text, /99999/);
  await harness.dispose();
});

test('premium layout uses a single period response in visual order and offers combined reporting',async()=>{
  const h=setup(); await h.mount();
  const request=h.requests[0], response=h.body(request);
  response.result.totals.USD.product_cogs={value:'456',state:'partial'};
  await h.settle(request,response);
  const sections=['Date range','Sales','Financial Performance','Operational sample','Financial breakdown','Recent activity table','Financial coverage and methodology'];
  let index=-1;
  for(const section of sections){const next=h.text.indexOf(section,index+1);assert.ok(next>index,section);index=next;}
  assert.match(h.text,/\$456\.00/);
  assert.match(h.text,/"value":"all"/);
  assert.equal(h.requests.length,1);
  await h.dispose();
});

test('qualified default series are selected and can be toggled without refetching',async()=>{
  const h=setup(); await h.mount();
  const request=h.requests[0], response=h.body(request);
  response.result.points=[{date:'2026-11-01',currency:'USD',metrics:{
    observed_order_value:{value:'100.50'}, refund_amount:{value:'-10'},
  }}];
  await h.settle(request,response);
  assert.equal((h.text.match(/"aria-pressed":true/g)||[]).length,2);
  assert.match(h.text,/Observed sales · partial coverage/);
  assert.match(h.text,/Accrued commissions/);
  assert.match(h.text,/Net Profit unavailable/);
  await h.toggle('Refunds');
  assert.equal((h.text.match(/"aria-pressed":true/g)||[]).length,1);
  assert.equal(h.requests.length,1);
  await h.dispose();
});

test('All Platforms replaces source-specific values and displays accepted reporting fields',async()=>{
  const h=setup(); await h.mount();
  const original=h.requests[0];
  await h.settle(original);
  assert.match(h.text,/987\.65/);
  await h.selectPlatform('all');
  const request=h.requests[1];
  assert.match(request.url,/platform=all/);
  assert.doesNotMatch(h.text,/987\.65/);
  const response=h.body(request,'200');
  Object.assign(response.result.totals.USD,{
    affiliate_commission_obligations:{value:'-9'}, affiliate_cash_paid:{value:null},
    contribution_margin:{value:'85.000000'}, product_cogs:{value:'30'},
  });
  await h.settle(request,response);
  assert.match(h.text,/\$200\.00/);
  assert.match(h.text,/−\$9\.00/);
  assert.match(h.text,/85\.00%/);
  assert.match(h.text,/Affiliate Cash Paid unavailable/);
  await h.dispose();
});
