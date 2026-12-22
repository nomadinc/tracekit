/** Read-only supplemental acceptance probe. Run only inside an actual authorized
 * client's browser on the exact verified UI origin. Never supply administrator
 * cookies or export browser storage. No mutation, retry or credential access.
 * This does not prove client identity, layout, live Core identity or full release
 * acceptance; those require the private client/operator receipts and gate. */
export async function clientReadCheck(input, runtime = { origin: location.origin, fetch: (...args) => fetch(...args), digest: async value => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value))))).map(b=>b.toString(16).padStart(2,'0')).join(''), uuid: () => crypto.randomUUID() }) {
 const require = (value, reason) => { if (!value) throw Error(reason); };
 require(runtime.origin === input.origin && /^https:\/\/(?:app\.trace-kit\.io|tracekit-[a-z0-9]+-tracekit\.vercel\.app)$/.test(input.origin),'Unverified UI origin');
 require(input.organizationId && input.businessContextId && input.foreignOrganizationId && input.foreignOrganizationId!==input.organizationId,'Exact distinct scopes required');
 const s=input.selection;
 require(s?.mode==='business_context' && Date.parse(s.from)<Date.parse(s.to) && /^[A-Z]{3}$/.test(s.currency) && ['next29','shopify','all'].includes(s.provider),'Exact selection required');
 const scope={organization_id:input.organizationId,business_context_id:input.businessContextId,workspace_id:input.businessContextId};
 const query=x=>new URLSearchParams(x).toString(), receipts=[];
 const read=async path=>{
  const response=await runtime.fetch(input.origin+path,{method:'GET',credentials:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(25000)});
  require(response.ok,'Read unavailable: '+response.status);
  const body=await response.json();receipts.push(await runtime.digest(body));return body;
 };
 const own=body=>require(body.organization_id===scope.organization_id&&body.business_context_id===scope.business_context_id&&body.workspace_id===scope.workspace_id,'Response ownership mismatch');
 const orders=[],people=[];let offset=0,cursor=null;const seenOffsets=new Set(),seenCursors=new Set();
 do{
  require(!seenOffsets.has(offset)&&seenOffsets.size<100,'Order pagination incomplete');seenOffsets.add(offset);
  const b=await read('/api/customer-orders?'+query({...scope,limit:'100',offset:String(offset)}));own(b);require(Array.isArray(b.orders),'Missing orders');
  for(const e of b.orders){own(e.order);require(e.order.platform_order_id,'Missing order identity');orders.push(e);}
  require(b.next_offset===null||(Number.isInteger(b.next_offset)&&b.next_offset>offset),'Invalid order continuation');offset=b.next_offset;
 }while(offset!==null);
 do{
  require(!seenCursors.has(cursor)&&seenCursors.size<100,'Customer pagination incomplete');seenCursors.add(cursor);
  const b=await read('/api/customers?'+query({...scope,limit:'50',...(cursor?{cursor}:{})}));own(b);require(Array.isArray(b.customers),'Missing customers');
  for(const e of b.customers){require(e.customer?.organization_id===scope.organization_id&&e.customer?.workspace_id===scope.workspace_id,'Customer ownership mismatch');people.push(e.customer);}
  require(!b.has_more||typeof b.next_cursor==='string'&&b.next_cursor,'Invalid customer continuation');cursor=b.has_more?b.next_cursor:null;
 }while(cursor!==null);
 require(orders.length>0&&people.length>0,'Positive control inventory missing');
 require(new Set(orders.map(e=>e.order.platform_order_id)).size===orders.length&&new Set(people.map(e=>e.id)).size===people.length,'Duplicate inventory; reconcile natural page drift before claiming completeness');
 for(let i=1;i<orders.length;i++)require(Date.parse(orders[i-1].order.order_ts)>=Date.parse(orders[i].order.order_ts),'Order chronology mismatch');
 const linked=orders.find(e=>e.customer?.id&&people.some(p=>p.id===e.customer.id));require(linked,'No linked customer/order control');
 const customer=await read('/api/customers/'+encodeURIComponent(linked.customer.id)+'?'+query(scope));own(customer);require(customer.customer?.id===linked.customer.id&&Array.isArray(customer.orders),'Linked detail unavailable');
 const detail=await read('/api/customer-orders?'+query({...scope,order_id:linked.order.platform_order_id,limit:'1'}));own(detail);require(detail.orders?.[0]?.order?.platform_order_id===linked.order.platform_order_id,'Direct order unavailable');
 const report=await read('/api/mission-control/financial-series?'+query({from:s.from,to:s.to,mode:s.mode,platform:s.provider,granularity:'day',request_id:runtime.uuid()}));
 const r=report.result;require(report.ok===true&&r?.scope?.organizationId===input.organizationId&&r.scope.businessContextId===input.businessContextId&&r.scope.from===s.from&&r.scope.to===s.to&&r.sourcePlatform===s.provider,'Reporting scope mismatch');
 const metrics=Object.values(r.totals?.[s.currency]||{});const observed=metrics.filter(m=>m&&['qualified','partial'].includes(m.state)&&m.value!==null&&m.value!==undefined);
 require(r.totals?.[s.currency]?.observed_order_value?.value != null && ['qualified','partial'].includes(r.totals[s.currency].observed_order_value.state) && observed.length>0 && ['qualified','partial'].includes(r.totals?.[s.currency]?.order_count?.state) && Number(r.totals[s.currency].order_count.value)>0,'No positive-control qualified reporting inventory');
 const denial=await runtime.fetch(input.origin+'/api/customer-orders?'+query({...scope,organization_id:input.foreignOrganizationId,limit:'1'}),{method:'GET',credentials:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(25000)});
 require([403,404].includes(denial.status),'Foreign tenant hint not denied');
 return {disposition:'SUPPLEMENTAL_READ_CHECKS_PASS',fullReleaseAcceptance:false,sessionIdentityIndependentlyVerified:false,coreIdentityIndependentlyVerified:false,selection:s,organizationId:input.organizationId,businessContextId:input.businessContextId,orders:orders.length,customers:people.length,qualifiedMetricCount:observed.length,pagination:true,chronology:true,linkedDetails:true,foreignHintDenied:true,responseReceiptSha256:await runtime.digest(receipts)};
}
