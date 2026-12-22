const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..'),modules=process.env.TRACEKIT_TEST_NODE_MODULES||root+'/node_modules',React=require(modules+'/react'),Renderer=require(modules+'/react-test-renderer'),ts=require(modules+'/typescript');
function setup({portfolio=false,organizationId='stem',businessContextId='context'}={}){let session={authenticated:true,identity:{id:'actor',membership:{id:'member',accountId:'account',role:'organization-owner',grants:[],denials:[]}},activeOrganizationId:organizationId,activeBusinessContextId:businessContextId,accessibleBusinessContexts:[{id:businessContextId,organizationId},{id:'nonselected',organizationId}]},seq=0,renderer;const requests=[];
 const timers=[];function load(file,mocks={}){const m={exports:{}},js=ts.transpileModule(fs.readFileSync(root+'/'+file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2020}}).outputText;vm.runInNewContext('(function(require,module,exports){'+js+'\n})',{console,AbortController,URLSearchParams,Date,setTimeout:fn=>{timers.push(fn);return timers.length;},clearTimeout:()=>{},crypto:{randomUUID:()=>`00000000-0000-4000-8000-${String(++seq).padStart(12,'0')}`},fetch:(url,init)=>new Promise((resolve,reject)=>{init.signal.addEventListener('abort',()=>reject(Object.assign(Error('aborted'),{name:'AbortError'})));requests.push({url,resolve,reject,ownerKey:owner.profitabilityOwnerKey(session),session});})})(id=>{if(id==='react')return React;if(id==='react/jsx-runtime')return require(modules+'/react/jsx-runtime');if(id in mocks)return mocks[id];throw Error(id)},m,m.exports);return m.exports;}
 const owner=load('lib/product-costs/profitability-owner.ts'),chart={};for(const n of ['Area','ComposedChart','CartesianGrid','Line','LineChart','ResponsiveContainer','Tooltip','XAxis','YAxis'])chart[n]=({children})=>React.createElement('div',null,children);
 const Component=load('components/mission-control/financial-period-dashboard.tsx',{'recharts':chart,'lucide-react':require(modules+'/lucide-react'),'./display-format':load('components/mission-control/display-format.ts'),'@/components/identity/identity-provider':{useIdentity:()=>({session})},'@/lib/product-costs/profitability-owner':owner,'@/lib/mission-control/reporting-window':load('lib/mission-control/reporting-window.ts',{'./aggregate-window':load('lib/mission-control/aggregate-window.ts')})}).FinancialPeriodDashboard;
 const approvedOwnerKey=portfolio?owner.profitabilityOwnerKey(session):null;const tree=()=>React.createElement('div',null,React.createElement('p',null,'Operational metrics independent'),React.createElement(Component,{portfolioOwnerKey:approvedOwnerKey,operations:React.createElement('p',null,'Operational sample'),activity:React.createElement('p',null,'Recent activity table')}));
 async function flush(fn=()=>{}){await Renderer.act(async()=>{fn();await Promise.resolve();await Promise.resolve();});}
 const body=(r,value='987.654321')=>({ok:true,ownerKey:r.ownerKey,requestId:new URL(r.url,'https://example.invalid').searchParams.get('request_id'),result:{sourcePlatform:new URL(r.url,'https://example.invalid').searchParams.get('platform'),scope:{from:new URL(r.url,'https://example.invalid').searchParams.get('from'),to:new URL(r.url,'https://example.invalid').searchParams.get('to'),organizationId:r.session.activeOrganizationId,businessContextId:r.session.activeBusinessContextId,mode:new URL(r.url,'https://example.invalid').searchParams.get('mode')},sourceCoverage:[{canonicalOrders:1,unqualifiedOrders:0}],totals:{USD:{observed_order_value:{value,state:'partial'}}},points:[],previous:{totals:{USD:{}}},comparison:{reason:'Coverage unavailable'}}});
 return {requests,body,timeout:()=>flush(()=>timers[timers.length-1]()),get session(){return session},get text(){return JSON.stringify(renderer.toJSON())},selectEnd:value=>flush(()=>renderer.root.findByProps({'aria-label':'Financial period end UTC'}).props.onChange({target:{value}})),selectCurrency:value=>flush(()=>renderer.root.findAllByType('select').find(select=>select.props['aria-label']==='Financial currency').props.onChange({target:{value}})),selectPlatform:value=>flush(()=>renderer.root.findAllByType('select').find(select=>select.props['aria-label']==='Commerce source').props.onChange({target:{value}})),toggle:label=>flush(()=>renderer.root.findAllByType('button').find(button=>button.children.includes(label)).props.onClick()),mount:()=>flush(()=>{renderer=Renderer.create(tree())}),change:next=>flush(()=>{session=next;renderer.update(tree())}),immediate:next=>{session=next;renderer.update(tree());return JSON.stringify(renderer.toJSON());},headers:(r,promise)=>flush(()=>r.resolve({ok:true,status:200,json:()=>promise})),settle:(r,b=body(r),ok=true,status=ok?200:503)=>flush(()=>r.resolve({ok,status,json:async()=>b})),dispose:()=>flush(()=>renderer.unmount()),flush};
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

function scopeDenial(r,workspace=true){return {ok:false,code:'financial_scope_denied',ownerKey:r.ownerKey,requestId:new URL(r.url,'https://example.invalid').searchParams.get('request_id'),authorization:{workspace,portfolio:false}};}
test('nonselected context loss with unchanged owner key revokes portfolio, recovers workspace and rejects late portfolio response',async()=>{
 const h=setup({portfolio:true});await h.mount();await h.settle(h.requests[0],h.body(h.requests[0],'400'));assert.match(h.text,/\$400\.00/);
 assert.match(h.requests[0].url,/mode=authorized_organization_portfolio/);
 await h.selectPlatform('all');const late=h.requests[1];let deliverLate;const delayed=new Promise(resolve=>{deliverLate=resolve;});await h.headers(late,delayed);
 const before=h.session;await h.change({...before,accessibleBusinessContexts:[before.accessibleBusinessContexts[0]]});
 const denied=h.requests[2];assert.equal(denied.ownerKey,h.requests[0].ownerKey);assert.equal(h.session.identity,before.identity);assert.equal(h.session.activeBusinessContextId,before.activeBusinessContextId);
 await h.settle(denied,scopeDenial(denied),false,403);
 assert.doesNotMatch(h.text,/\$400\.00|\"value\":\"authorized_organization_portfolio\"/);
 const recovery=h.requests[3];assert.match(recovery.url,/mode=business_context/);await h.settle(recovery,h.body(recovery,'25'));assert.match(h.text,/\$25\.00/);
 await h.flush(()=>deliverLate(h.body(late,'9999')));assert.doesNotMatch(h.text,/9,999|\"value\":\"authorized_organization_portfolio\"/);assert.match(h.text,/\$25\.00/);
 await h.selectPlatform('shopify');const failed=h.requests[4];await h.settle(failed,{},false,503);await h.toggle('Retry financial report');assert.match(h.requests[5].url,/mode=business_context/);
 await h.change({...h.session});assert.match(h.requests[6].url,/mode=business_context/);
 assert.equal(h.requests.slice(3).filter(r=>r.url.includes('mode=authorized_organization_portfolio')).length,0);await h.dispose();
});
test('explicit denial of portfolio and workspace stops reporting and shows access denied without retry',async()=>{
 const h=setup({portfolio:true});await h.mount();const r=h.requests[0];await h.settle(r,scopeDenial(r,false),false,403);
 assert.match(h.text,/Financial reporting access is no longer available/);assert.doesNotMatch(h.text,/Retry financial report|Loading financial evidence|\"value\":\"authorized_organization_portfolio\"/);assert.equal(h.requests.length,1);
 await h.selectPlatform('all');assert.equal(h.requests.length,1);await h.dispose();
});
for(const status of [503,404])test('transient or unclassified '+status+' preserves portfolio approval and manual retry',async()=>{
 const h=setup({portfolio:true});await h.mount();const r=h.requests[0];await h.settle(r,{},false,status);assert.match(h.text,/Retry financial report/);assert.match(h.text,/\"value\":\"authorized_organization_portfolio\"/);
 await h.toggle('Retry financial report');assert.match(h.requests[1].url,/mode=authorized_organization_portfolio/);await h.settle(h.requests[1]);assert.match(h.text,/987\.65/);await h.dispose();
});
for(const field of ['ownerKey','requestId'])test('uncorrelated scope denial '+field+' cannot revoke current approval',async()=>{
 const h=setup({portfolio:true});await h.mount();const r=h.requests[0],body=scopeDenial(r);body[field]='foreign';await h.settle(r,body,false,403);
 assert.match(h.text,/Retry financial report/);assert.match(h.text,/\"value\":\"authorized_organization_portfolio\"/);await h.toggle('Retry financial report');assert.match(h.requests[1].url,/mode=authorized_organization_portfolio/);await h.dispose();
});

test('Commerce Profit and Profit Margin render qualified and prior values independently of Net Profit',async()=>{
  const h=setup();await h.mount();
  const request=h.requests[0],response=h.body(request);
  response.result.totals.USD.commerce_profit={value:'1486.34',state:'qualified'};
  response.result.totals.USD.commerce_profit_margin={value:'47.5392',state:'qualified'};
  response.result.previous.totals.USD={
    commerce_profit:{value:'-123.455',state:'qualified'},
    commerce_profit_margin:{value:'-3.125',state:'qualified'}
  };
  await h.settle(request,response);
  for(const value of ['$1,486.34','47.54%','−$123.46','−3.13%','Net Profit unavailable','Affiliate Cash Paid unavailable'])assert.ok(h.text.includes(value),value);
  await h.selectPlatform('shopify');
  assert.doesNotMatch(h.text,/1,486\.34|47\.54%/);
  const next=h.requests.at(-1),zero=h.body(next);
  zero.result.totals.USD.commerce_profit={value:'0',state:'qualified'};
  zero.result.totals.USD.commerce_profit_margin={value:'0',state:'qualified'};
  await h.settle(next,zero);
  assert.ok(h.text.includes('$0.00'));
  assert.ok(h.text.includes('0.00%'));
  await h.dispose();
});

test('Commerce Profit and margin preserve response qualifications across currencies',async()=>{
  const h=setup();await h.mount();
  const request=h.requests[0],response=h.body(request);
  response.result.totals.USD.commerce_profit={value:null,state:'restricted',reasons:['aggregate_disclosure_unverified']};
  response.result.totals.USD.commerce_profit_margin={value:null,state:'unavailable',reasons:['zero_or_unavailable_gross_sales']};
  response.result.totals.EUR={
    commerce_profit:{value:'-45.5',state:'qualified'},
    commerce_profit_margin:{value:'-2.5',state:'qualified'}
  };
  await h.settle(request,response);
  assert.match(h.text,/Financial access or disclosure requirements/);
  assert.match(h.text,/Profit Margin requires qualified, nonzero sales/);
  assert.doesNotMatch(h.text,/\$0\.00|0\.00%/);
  await h.selectCurrency('EUR');
  assert.ok(h.text.includes('−€45.50'));
  assert.ok(h.text.includes('−2.50%'));
  assert.equal(h.requests.length,1);
  await h.dispose();
});

test('UTC reporting end replaces the prior selection without reusing stale financial values',async()=>{const h=setup({portfolio:true});await h.mount();await h.settle(h.requests[0]);await h.selectEnd('2026-11-29');assert.doesNotMatch(h.text,/987\.65/);const p=new URL(h.requests.at(-1).url,'https://example.invalid').searchParams;assert.equal(p.get('from'),'2026-10-30T00:00:00.000Z');assert.equal(p.get('to'),'2026-11-29T00:00:00.000Z');await h.dispose();});

// Mandatory release regression: outage recovery is shared across accounts.
for (const organizationId of ['existing-stem', 'existing-other', 'new-organization']) {
 test(`Mission Control recovers after backend 521 for ${organizationId} without false zero totals`, async () => {
  const h=setup({organizationId,businessContextId:organizationId+'-context'});
  await h.mount();
  await h.settle(h.requests[0],{},false,521);
  assert.match(h.text,/financial request failed/);
  assert.match(h.text,/No financial result was loaded/);
  assert.match(h.text,/Operational sample/);
  assert.doesNotMatch(h.text,/\$0\.00|987\.65/);
  await h.toggle('Retry financial report');
  assert.equal(h.requests.length,2);
  const recovery=h.requests[1];
  await h.settle(recovery,h.body(recovery));
  assert.match(h.text,/987\.65/);
  assert.doesNotMatch(h.text,/financial request failed|No financial result was loaded/);
  assert.match(h.text,/Net Profit unavailable/);
  await h.dispose();
 });
}
