import assert from 'node:assert/strict';
import test from 'node:test';
import {listCustomers,getCustomerDetail,listCustomerOrders,normalizeCustomerListParams} from './customer-explorer.ts';
import {resolveExplorerCoreScope,assertExplorerCoreResult} from './customer-explorer-scope.ts';

const org='org-a',ctx='ctx-a';
function split(value:string){const out:string[]=[];let depth=0,start=0;for(let i=0;i<value.length;i++){if(value[i]==='(')depth++;if(value[i]===')')depth--;if(value[i]===','&&!depth){out.push(value.slice(start,i));start=i+1;}}out.push(value.slice(start));return out;}
function matches(row:any,expr:string):boolean{if(expr.startsWith('and('))return split(expr.slice(4,-1)).every(x=>matches(row,x));const m=expr.match(/^([^.]+)\.(eq|lt|gt|gte|ilike)\.(.*)$/);if(!m)throw Error('Unimplemented filter '+expr);const [,k,op,v]=m;return op==='eq'?String(row[k])===v:op==='lt'?row[k]<v:op==='gt'?row[k]>v:op==='gte'?row[k]>=v:String(row[k]||'').toLowerCase().includes(v.replace(/%/g,'').toLowerCase());}
function fixture(failed:string[]=[]){
 const stamp='2026-11-01T00:00:00.000Z';
 const people=Array.from({length:7},(_,i)=>({id:`p${i}`,workspace_id:ctx,organization_id:org,display_name:`Customer ${i}`,status:'active',created_at:stamp,updated_at:stamp}));
 const orders=Array.from({length:9},(_,i)=>({id:i,workspace_id:ctx,business_context_id:ctx,organization_id:org,person_id:`p${i%7}`,resolved_person_id:`p${i%7}`,platform:'next29',platform_order_id:`order-${i}`,order_ts:stamp,status:'paid',gross_amount:'25.00',currency:'USD',evidence_id:'e'}));
 const tables:any={people:[...people,{...people[0],id:'foreign',organization_id:'other-org'},{...people[0],id:'other-context',workspace_id:'ctx-b'}],tracekit_customer_order_read_model:[...orders,{...orders[0],platform_order_id:'foreign-order',organization_id:'other-org'},{...orders[0],platform_order_id:'other-context-order',workspace_id:'ctx-b',business_context_id:'ctx-b'}],tracekit_business_contexts:[{id:ctx,organization_id:org,status:'active'}]};
 const calls:any[]=[];
 const db={from(table:string){let predicates:((r:any)=>boolean)[]=[],sorts:any[]=[],limit=Infinity,start=0,end=Infinity;const filters:any[]=[];let selection="";const q:any={select(columns:string){selection=columns;return q},is(k:string,v:any){filters.push([k,v]);predicates.push(r=>r[k]===v);return q},eq(k:string,v:any){filters.push([k,v]);predicates.push(r=>r[k]===v);return q},in(k:string,vs:any[]){predicates.push(r=>vs.includes(r[k]));return q},not(k:string,op:string,v:any){predicates.push(r=>op==='is'?r[k]!=v:r[k]!==v);return q},gt(k:string,v:any){predicates.push(r=>Number(r[k])>v);return q},gte(k:string,v:any){predicates.push(r=>r[k]>=v);return q},lt(k:string,v:any){predicates.push(r=>r[k]<v);return q},or(expr:string){predicates.push(r=>split(expr).some(x=>matches(r,x)));return q},order(k:string,o:any){sorts.push([k,o?.ascending!==false]);return q},limit(n:number){limit=n;return q},range(a:number,b:number){start=a;end=b;return q},maybeSingle(){return execute().then(x=>({...x,data:x.data?.[0]||null}))},then(a:any,b:any){return execute().then(a,b)}};
 async function execute(){calls.push({table,filters});if(failed.includes(table))return {data:null,error:{code:'42501',message:'permission denied'}};let data=(tables[table]||[]).filter((r:any)=>predicates.every(f=>f(r)));data.sort((a:any,b:any)=>{for(const [k,asc] of sorts){if(a[k]!==b[k])return (a[k]<b[k]?-1:1)*(asc?1:-1)}return 0});return {data:data.slice(start,Math.min(end+1,start+limit)).map((r:any)=>selection.includes("person_id:resolved_person_id")?{...r,person_id:r.resolved_person_id}:r),error:null};}return q;}};
 return {db,calls,people,orders,tables};
}
const params=(extra:any={})=>normalizeCustomerListParams({organization_id:org,workspace_id:ctx,...extra});
const denied=['journeys','journey_attribution_credits','affiliate_commissions','identity_resolution_events'];
test('native inventory separates organization and context, paginates all representations, rejects returned-row drift',async()=>{
 const f=fixture();let offset:any=0;const ids:string[]=[];do{const page=await listCustomerOrders(f.db,{organization_id:org,workspace_id:ctx,offset,limit:4});assertExplorerCoreResult(page,{organization_id:org,workspace_id:ctx,business_context_id:ctx});ids.push(...page.orders.map((x:any)=>x.order.platform_order_id));offset=page.next_offset;}while(offset!==null);assert.equal(ids.length,9);assert.equal(new Set(ids).size,9);
 const page=await listCustomerOrders(f.db,{organization_id:org,workspace_id:ctx,offset:0,limit:4});page.orders[0].order.organization_id='other-org';assert.throws(()=>assertExplorerCoreResult(page,{organization_id:org,workspace_id:ctx,business_context_id:ctx}),/scope unavailable/);
});
test('customer base pages survive denied optional tables without reporting zero enrichment',async()=>{
 const f=fixture(denied);let cursor:any=null;const ids:string[]=[];do{const page=await listCustomers(f.db,params({limit:3,cursor}));ids.push(...page.customers.map((x:any)=>x.customer.id));for(const c of page.customers){assert.equal(c.journey_count,null);assert.equal(c.has_attribution,null);assert.equal(c.has_commission,null);assert.equal(c.order_count>0,true)}assert.equal(page.enrichment.journeys.state,'unavailable');cursor=page.next_cursor;}while(cursor);assert.equal(ids.length,7);assert.equal(new Set(ids).size,7);
 assert.ok(f.calls.filter(x=>x.table==='people').every(x=>x.filters.some(([k,v]:any)=>k==='organization_id'&&v===org)&&x.filters.some(([k,v]:any)=>k==='workspace_id'&&v===ctx)));
});
test('search and native order filters retain keyset pagination; unavailable enrichment filters fail explicitly',async()=>{
 const f=fixture(denied);let cursor:any=null;const ids:string[]=[];do{const p=await listCustomers(f.db,params({search:'Customer',limit:2,cursor,has_purchase:'true'}));ids.push(...p.customers.map((x:any)=>x.customer.id));cursor=p.next_cursor;}while(cursor);assert.equal(new Set(ids).size,7);assert.equal(ids.length,7);
 await assert.rejects(()=>listCustomers(f.db,params({has_attribution:'true'})),(e:any)=>e.code==='enrichment_filter_unavailable'&&e.status===503);
});
test('customer details preserve required order links and expose unavailable coverage; foreign people are hidden',async()=>{
 const f=fixture(denied);const d=await getCustomerDetail(f.db,{organization_id:org,workspace_id:ctx,person_id:'p0'});assert.equal(d.orders.length,2);assert.equal(d.customer_360,null);assert.equal(d.summary.total_journeys,null);assert.equal(d.summary.commission_count,null);assert.equal(d.enrichment.identity_events.state,'unavailable');assertExplorerCoreResult(d,{organization_id:org,business_context_id:ctx,workspace_id:ctx});
 await assert.rejects(()=>getCustomerDetail(f.db,{organization_id:org,workspace_id:ctx,person_id:'foreign'}),(e:any)=>e.status===404);
 await assert.rejects(()=>getCustomerDetail(f.db,{organization_id:org,workspace_id:ctx,person_id:'other-context'}),(e:any)=>e.status===404);
});
test('available legacy enrichment and required-read errors retain their existing meaning',async()=>{
 const f=fixture();const d=await getCustomerDetail(f.db,{organization_id:org,workspace_id:ctx,person_id:'p0'});assert.equal(d.enrichment.journeys.state,'available');assert.equal(d.summary.total_journeys,0);assert.notEqual(d.customer_360,null);
 await assert.rejects(()=>listCustomers(fixture(['people']).db,params()),/Customer list lookup failed/);
 await assert.rejects(()=>getCustomerDetail(fixture(['tracekit_customer_order_read_model']).db,{organization_id:org,workspace_id:ctx,person_id:'p0'}),/Customer orders lookup failed/);
});
test('core requires a distinct exact active organization/context binding before reading',async()=>{
 const f=fixture();assert.deepEqual(await resolveExplorerCoreScope(f.db,new URLSearchParams({organization_id:org,business_context_id:ctx,workspace_id:ctx})),{organization_id:org,business_context_id:ctx,workspace_id:ctx});
 for(const p of [{organization_id:'other-org',business_context_id:ctx,workspace_id:ctx},{organization_id:org,business_context_id:'ctx-b',workspace_id:'ctx-b'},{workspace_id:ctx}])await assert.rejects(()=>resolveExplorerCoreScope(f.db,new URLSearchParams(p)),/scope unavailable/);
});

test('microsecond transaction timestamps remain lossless across customer cursors',async()=>{
 const f=fixture(denied);for(const p of f.tables.people)p.updated_at='2026-11-01T00:00:00.000123Z';
 const first=await listCustomers(f.db,params({limit:3}));assert.ok(decodeURIComponent(first.next_cursor!).includes('.000123Z'));
 const next=await listCustomers(f.db,params({limit:3,cursor:first.next_cursor}));assert.equal(next.customers.length,3);assert.equal(new Set([...first.customers,...next.customers].map((r:any)=>r.customer.id)).size,6);
});

test('missing authoritative organization never aliases a context',async()=>{await assert.rejects(()=>listCustomerOrders(fixture().db,{workspace_id:ctx,offset:0,limit:4} as any),/scope unavailable/);});

// Synthetic reproduction of Stem Labs 103104: legacy organization workspace,
// linked person, and SQL NULL context. No production records are installed.
function legacyFixture() {
 const f=fixture(denied), stamp='2026-11-01T00:00:00.000123Z';
 const person={id:'legacy-person',workspace_id:org,organization_id:org,display_name:'Synthetic legacy customer',created_at:stamp,updated_at:stamp};
 const order={...f.orders[0],platform_order_id:'103104',order_id:'103104',workspace_id:org,business_context_id:null,person_id:null,resolved_person_id:person.id,identity_resolution:'exact_provider_identity'};
 f.tables.people.push(person);f.tables.tracekit_customer_order_read_model.push(order);
 f.tables.tracekit_users=[{id:'legacy-user',status:'active'}];
 f.tables.tracekit_roles=[{id:'legacy-role',role_key:'client-read-only'}];
 f.tables.tracekit_memberships=[{id:'legacy-member',user_id:'legacy-user',organization_id:org,account_id:null,role_id:'legacy-role',status:'active',effective_from:'2020-01-01T00:00:00Z',effective_until:null}];
 f.tables.tracekit_permission_overrides=[];f.tables.tracekit_organizations=[{id:org,status:'active'}];
 return {...f,person,order};
}
const legacyParams=()=>new URLSearchParams({organization_id:org,workspace_id:org,scope_mode:'legacy_organization',scope_membership_id:'legacy-member',scope_user_id:'legacy-user'});
test('legacy 103104 retains its organization workspace and NULL context; Selected Workspace excludes it',async()=>{
 const f=legacyFixture(),scope=await resolveExplorerCoreScope(f.db,legacyParams(),'orders.view');
 assert.equal(scope.business_context_id,null);const page=await listCustomerOrders(f.db,{...scope,offset:0,limit:10});assertExplorerCoreResult(page,scope);
 assert.deepEqual(page.orders.map((r:any)=>r.order.platform_order_id),['103104']);assert.equal(page.orders[0].order.business_context_id,null);
 const selected=await listCustomerOrders(f.db,{organization_id:org,workspace_id:ctx,offset:0,limit:50});assert.equal(selected.orders.length,9);assert.ok(selected.orders.every((r:any)=>r.order.platform_order_id!=='103104'));
 await assert.rejects(()=>getCustomerDetail(f.db,{organization_id:org,workspace_id:ctx,person_id:f.person.id}),(e:any)=>e.status===404);
 const detail=await getCustomerDetail(f.db,{...scope,person_id:f.person.id});assertExplorerCoreResult(detail,scope);assert.equal(detail.orders[0].platform_order_id,'103104');assert.equal(detail.enrichment.attribution.state,'unavailable');assert.equal(detail.customer_360,null);
 const customers=await listCustomers(f.db,normalizeCustomerListParams({...scope,search:'Synthetic legacy',has_purchase:'true'}));assertExplorerCoreResult(customers,scope);assert.equal(customers.customers.length,1);assert.equal(customers.customers[0].order_count,1);
 const next=await listCustomerOrders(f.db,{...scope,offset:1,limit:1});assert.equal(next.orders.length,0);assert.equal(next.next_offset,null);
});
test('legacy Core authorization cannot be derived from context access or caller claims',async()=>{
 for(const mutation of [
  (f:any)=>{f.tables.tracekit_memberships[0].organization_id='other-org'},
  (f:any)=>{f.tables.tracekit_memberships[0].organization_id=null},
  (f:any)=>{f.tables.tracekit_memberships[0].status='removed'},
  (f:any)=>{f.tables.tracekit_users[0].status='disabled'},
  (f:any)=>{f.tables.tracekit_memberships[0].effective_until='2020-01-01T00:00:00Z'},
  (f:any)=>{f.tables.tracekit_permission_overrides.push({membership_id:'legacy-member',organization_id:org,capability:'orders.view',effect:'deny',resource_type:null,resource_id:null})},
  (f:any)=>{f.tables.tracekit_permission_overrides.push({membership_id:'legacy-member',organization_id:org,capability:'orders.view',effect:'allow',resource_type:'business_context',resource_id:ctx})},
 ]){const f=legacyFixture();mutation(f);await assert.rejects(()=>resolveExplorerCoreScope(f.db,legacyParams(),'orders.view'),/scope unavailable/);}
 for(const changes of [{organization_id:'foreign'},{workspace_id:ctx},{business_context_id:ctx},{scope_user_id:'foreign'},{scope_membership_id:'foreign'}]){const p=legacyParams();for(const [k,v] of Object.entries(changes))p.set(k,v);await assert.rejects(()=>resolveExplorerCoreScope(legacyFixture().db,p,'orders.view'),/scope unavailable/);}
 const p=legacyParams();p.append('scope_mode','legacy_organization');await assert.rejects(()=>resolveExplorerCoreScope(legacyFixture().db,p),/scope unavailable/);
});
test('legacy returned rows must preserve exact organization workspace and genuine NULL context',async()=>{
 const f=legacyFixture(),scope=await resolveExplorerCoreScope(f.db,legacyParams(),'orders.view');const result=await listCustomerOrders(f.db,{...scope,offset:0,limit:10});
 for(const changes of [{organization_id:'foreign'},{workspace_id:ctx},{business_context_id:ctx},{business_context_id:undefined}]){
  const bad=structuredClone(result);Object.assign(bad.orders[0].order,changes);assert.throws(()=>assertExplorerCoreResult(bad,scope),/scope unavailable/);
 }
 assert.throws(()=>assertExplorerCoreResult({...result,business_context_id:ctx},scope),/scope unavailable/);
 assert.throws(()=>assertExplorerCoreResult({...result,scope_mode:'business_context'},scope),/scope unavailable/);
});
