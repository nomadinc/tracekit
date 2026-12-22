import test from 'node:test';
import assert from 'node:assert/strict';
import {claimNext29WebhookOrderLease} from '../lib/commerce/next29-webhook-schedule-lease.ts';
const scope={organizationId:'00000000-0000-0000-0000-000000000001',connectionId:'00000000-0000-0000-0000-000000000002',providerAccountId:'00000000-0000-0000-0000-000000000003'};
function fixture(){
 const row:any={id:'00000000-0000-0000-0000-000000000004',organization_id:scope.organizationId,connection_id:scope.connectionId,provider_account_id:scope.providerAccountId,resource:'next29_orders',enabled:true,activation_state:'enabled',sync_frequency:'5_minutes',lease_owner:null,lease_expires_at:null,lease_heartbeat_at:null,successful_through_at:'2026-12-01',resume_cursor:'original',active_window_start_at:'2026-12-01',active_window_end_at:'2026-12-02',schedule_version:4};
 const traces:any[]=[];let due=true;const request=async(path:string,init:RequestInit={})=>{
  traces.push({path,method:init.method||'GET',body:init.body?JSON.parse(String(init.body)):null});
  if(path==='rpc/claim_next29_webhook_order_schedule'){
   const body=JSON.parse(String(init.body));assert.equal(body.p_schedule_id,row.id);assert.equal(body.p_organization_id,scope.organizationId);assert.equal(body.p_connection_id,scope.connectionId);assert.equal(body.p_provider_account_id,scope.providerAccountId);assert.equal(body.p_now,undefined);assert.equal(body.p_lease_seconds,undefined);
   if(row.lease_owner||!due)return [];row.lease_owner=body.p_lease_owner;row.lease_expires_at='2026-12-21T23:00:00Z';return [structuredClone(row)];
  }
  const p=new URL(path,'https://local.invalid').searchParams;assert.equal(p.get('organization_id'),'eq.'+scope.organizationId);assert.equal(p.get('connection_id'),'eq.'+scope.connectionId);assert.equal(p.get('provider_account_id'),'eq.'+scope.providerAccountId);
  if(init.method==='PATCH'){
   assert.equal(p.get('id'),'eq.'+row.id);if(p.get('lease_owner')!=='eq.'+row.lease_owner)return [];
   const body=JSON.parse(String(init.body));assert.deepEqual(body,{lease_owner:null,lease_expires_at:null,lease_heartbeat_at:null});Object.assign(row,body);return [structuredClone(row)];
  }
  assert.equal(p.get('resource'),'eq.next29_orders');return [structuredClone(row)];
 };return {row,traces,request,setDue:(v:boolean)=>{due=v;}};
}
test('production webhook shares Orders lease and leaves cursor, watermarks, activation and version intact',async()=>{
 const f=fixture(),before=structuredClone(f.row);const release=await claimNext29WebhookOrderLease(f.request,scope);assert.ok(f.row.lease_owner.startsWith('next29-webhook:'));await release();assert.deepEqual(f.row,before);
});
test('two competing writers receive exactly one claim; loser performs no ingestion',async()=>{
 const f=fixture();const claims=await Promise.allSettled([claimNext29WebhookOrderLease(f.request,scope),claimNext29WebhookOrderLease(f.request,scope)]);assert.equal(claims.filter(x=>x.status==='fulfilled').length,1);assert.equal(claims.filter(x=>x.status==='rejected').length,1);await (claims.find(x=>x.status==='fulfilled') as PromiseFulfilledResult<()=>Promise<void>>).value();
});
for(const field of ['enabled','activation_state','sync_frequency'])test(`webhook honors disabled/manual control ${field}`,async()=>{
 const f=fixture();f.row[field]=field==='enabled'?false:field==='activation_state'?'paused':'manual';await assert.rejects(()=>claimNext29WebhookOrderLease(f.request,scope));assert.equal(f.traces.length,1);
});
test('claim denial returns backpressure rather than moving its cursor',async()=>{
 const f=fixture();f.setDue(false);await assert.rejects(()=>claimNext29WebhookOrderLease(f.request,scope),/busy or unavailable/);assert.equal(f.row.resume_cursor,'original');assert.equal(f.row.lease_owner,null);
});
test('expired/replaced lease cannot clear another writer',async()=>{
 const f=fixture();const release=await claimNext29WebhookOrderLease(f.request,scope);f.row.lease_owner='scheduler:new-owner';await assert.rejects(release,/not confirmed/);assert.equal(f.row.lease_owner,'scheduler:new-owner');
});
test('foreign claim response fails closed',async()=>{
 const f=fixture();const request=async(path:string,init?:RequestInit)=>{const rows=await f.request(path,init);return path.startsWith('rpc/')?rows.map(r=>({...r,organization_id:'foreign'})):rows;};await assert.rejects(()=>claimNext29WebhookOrderLease(request,scope),/identity mismatch/);assert.ok(!f.traces.some(t=>t.method==='PATCH'));
});
test('missing or ambiguous schedule is not provisioned or enabled by webhook',async()=>{
 for(const rows of [[],[fixture().row,fixture().row]]){let calls=0;await assert.rejects(()=>claimNext29WebhookOrderLease(async()=>{calls++;return rows;},scope));assert.equal(calls,1);}
});
