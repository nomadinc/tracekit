import {createHash} from 'node:crypto';
type Row=Record<string,any>;
export type ReadinessSnapshot={observed_at:string;accounts:Row[];organizations:Row[];contexts:Row[];connections:Row[];provider_accounts:Row[];routes:Row[];bindings:Row[];financial_sources:Row[];schedules:Row[];controls:Row[];visibility:Row[];duplicate_financial_events:Row[];webhook_observations?:Row[];candidates?:Row[]};
export type ReadinessFinding={code:string;state:'error'|'warning'|'held';account:string;connection?:string;count?:number};
const key=(id:unknown)=>createHash('sha256').update(String(id)).digest('hex').slice(0,12);
const hash=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const epoch=(v:unknown)=>typeof v==='string'?Date.parse(v):NaN;
const tuple=(a:Row,b:Row)=>a.organization_id===b.organization_id&&a.connection_id===b.connection_id&&a.provider_account_id===b.provider_account_id;
/** Metadata health only. Never grants authority, certifies private bytes or writes. */
export function auditAccountReadiness(s:ReadinessSnapshot,now=Date.now()){
 for(const name of ['accounts','organizations','contexts','connections','provider_accounts','routes','bindings','financial_sources','schedules','controls','visibility','duplicate_financial_events'] as const)if(!Array.isArray(s[name]))throw Error('Incomplete readiness snapshot');
 if(!Number.isFinite(epoch(s.observed_at))||!Number.isFinite(now)||now-epoch(s.observed_at)>15*60_000||epoch(s.observed_at)>now+60_000)throw Error('Stale readiness snapshot');
 const findings:ReadinessFinding[]=[];
 const add=(code:string,state:ReadinessFinding['state'],account:unknown,connection?:unknown,count?:number)=>findings.push({code,state,account:key(account),...(connection?{connection:key(connection)}:{}),...(count!==undefined?{count}:{})});
 for(const a of s.accounts.filter(a=>a.status==='active'&&a.account_type==='client')){
  const orgs=s.organizations.filter(o=>o.account_id===a.id&&o.status==='active');
  if(!orgs.length)add('client_organization_missing','error',a.id);
  for(const o of orgs)if(!s.contexts.some(c=>c.account_id===a.id&&c.organization_id===o.id&&c.status==='active'))add('business_context_missing','error',a.id);
 }
 const ownedTuple=(r:Row)=>{
  const c=s.connections.find(c=>c.id===r.connection_id);
  return !!c&&r.account_id===c.account_id&&r.organization_id===c.organization_id&&
   s.organizations.some(o=>o.id===r.organization_id&&o.account_id===r.account_id)&&
   s.provider_accounts.some(a=>a.id===r.provider_account_id&&a.connection_id===r.connection_id&&a.organization_id===r.organization_id);
 };
 const ownedContext=(r:Row)=>s.contexts.some(b=>b.id===r.business_context_id&&b.account_id===r.account_id&&b.organization_id===r.organization_id&&b.status==='active');
 for(const b of s.bindings){
  const routes=s.routes.filter(r=>tuple(r,b));
  if(!ownedTuple(b)||!ownedContext(b)||routes.length!==1||routes[0].account_id!==b.account_id||routes[0].business_context_id!==b.business_context_id)add('onboarding_binding_scope_conflict','error',b.account_id,b.connection_id);
 }
 for(const f of s.financial_sources){
  const routes=s.routes.filter(r=>tuple(r,f));
  if(!ownedTuple(f)||!ownedContext(f)||routes.length!==1||routes[0].account_id!==f.account_id||routes[0].business_context_id!==f.business_context_id)add('financial_source_scope_conflict','error',f.account_id,f.connection_id);
 }
 for(const sch of s.schedules)if(!ownedTuple(sch))add('schedule_scope_conflict','error',sch.account_id,sch.connection_id);
 for(const c of s.connections){
  if(!s.accounts.some(a=>a.id===c.account_id)||!s.organizations.some(o=>o.id===c.organization_id&&o.account_id===c.account_id)){add('connection_ownership_mismatch','error',c.account_id,c.id);continue;}
  if(['disabled','revoked'].includes(c.status)){add('connection_deliberately_inactive','held',c.account_id,c.id);continue;}
  if(c.status==='degraded')add('provider_connection_degraded','warning',c.account_id,c.id);
  if(c.status!=='connected'||c.environment!=='production'||!['next29','shopify'].includes(c.provider))continue;
  const accounts=s.provider_accounts.filter(a=>a.connection_id===c.id&&a.organization_id===c.organization_id&&a.status==='active');
  if(!accounts.length)add('active_provider_account_missing','error',c.account_id,c.id);
  for(const a of accounts){
   const scope={organization_id:c.organization_id,connection_id:c.id,provider_account_id:a.id};
   const route=s.routes.find(r=>tuple(r,scope));
   if(!route)add('publication_setup_not_adopted','warning',c.account_id,c.id);
   else if(route.account_id!==c.account_id||!s.contexts.some(b=>b.id===route.business_context_id&&b.organization_id===c.organization_id&&b.account_id===c.account_id&&b.status==='active'))add('route_scope_conflict','error',c.account_id,c.id);
   if(!s.bindings.some(b=>tuple(b,scope)))add('onboarding_binding_missing','warning',c.account_id,c.id);
   const f=s.financial_sources.find(f=>tuple(f,scope));
   if(!f)add('verified_financial_configuration_missing','warning',c.account_id,c.id);
   else{
    if(f.account_id!==c.account_id||!hash(f.verification_sha256)||!['sales','fulfillment'].includes(f.purpose)||f.provider!==c.provider)add('financial_configuration_invalid','error',c.account_id,c.id);
    if(f.purpose==='fulfillment'&&!s.financial_sources.some(o=>o.account_id===f.account_id&&ownedTuple(o)&&ownedContext(o)&&o.organization_id===f.organization_id&&o.business_context_id===f.business_context_id&&o.purpose==='sales'&&o.connection_id===f.origin_connection_id&&o.provider_account_id===f.origin_provider_account_id))add('fulfillment_origin_unverified','error',c.account_id,c.id);
    if(f.purpose==='sales'&&c.provider!=='next29')add('guarded_sales_provider_unsupported','warning',c.account_id,c.id);
   }
  }
  if(c.provider==='next29'){
   const obs=s.webhook_observations?.find(w=>w.connection_id===c.id&&w.organization_id===c.organization_id&&w.account_id===c.account_id);
   if(!obs||obs.kind!=='provider_registration')add('webhook_registration_unverified','warning',c.account_id,c.id);
   else if(obs.target!==`https://app.trace-kit.io/api/next29/webhook/${c.id}`||obs.registration_count!==1||!Array.isArray(obs.events)||obs.events.length!==1||obs.events[0]!=='order.created')add('webhook_destination_conflict','error',c.account_id,c.id);
   else if(obs.active!==true)add('webhook_registration_inactive','warning',c.account_id,c.id);
  }
 }
 for(const sch of s.schedules){
  const c=s.connections.find(c=>c.id===sch.connection_id);if(!c)continue;
  const control=s.controls.find(p=>p.organization_id===sch.organization_id&&p.capability==='commerce_scheduler');
  const controlled=/^(next29_|shopify_)/.test(sch.resource);
  if(sch.schedule_permitted===false||!sch.enabled||sch.activation_state!=='enabled'||['disabled','revoked'].includes(c.status)||(controlled&&control?.activation_state!=='enabled')){add('scheduler_intentionally_held','held',c.account_id,c.id);continue;}
  if(epoch(sch.last_failed_at)>epoch(sch.last_completed_at)||sch.last_error_code&& !Number.isFinite(epoch(sch.last_completed_at)))add('ingestion_failed_since_success','error',c.account_id,c.id);
  if(Number.isFinite(epoch(sch.next_overlap_at))&&epoch(sch.next_overlap_at)+10*60_000<now)add('scheduled_ingestion_overdue','error',c.account_id,c.id);
  if(sch.lease_expires_at&&epoch(sch.lease_expires_at)<now)add('ingestion_lease_expired','warning',c.account_id,c.id);
 }
 for(const v of s.visibility)if(v.enabled&&Number(v.stored_orders)!==Number(v.current_orders))add('published_visibility_gap','error',v.account_id,v.connection_id,Number(v.stored_orders)-Number(v.current_orders));
 for(const d of s.duplicate_financial_events)if(Number(d.duplicate_groups)>0)add('duplicate_financial_event_identity','error',d.account_id,undefined,Number(d.duplicate_groups));
 for(const c of s.candidates||[])if(Number(c.forward_metadata_candidates)>0)add('unpublished_forward_candidate','error',c.account_id,c.connection_id,Number(c.forward_metadata_candidates));
 // Distinct active client organizations sharing an upstream identity need
 // explicit ownership evidence. Never infer an owner or move their records.
 const stores=new Map<string,Row[]>();
 for(const a of s.provider_accounts.filter(a=>a.status==='active'&&a.external_identity_sha256)){
  const c=s.connections.find(c=>c.id===a.connection_id&&c.status==='connected');if(!c)continue;const k=c.provider+':'+a.external_identity_sha256;stores.set(k,[...(stores.get(k)||[]),c]);
 }
 for(const owners of stores.values())if(new Set(owners.map(c=>c.account_id)).size>1)for(const c of owners)add('upstream_identity_shared_across_accounts','warning',c.account_id,c.id);
 return {schema_version:1,observed_at:s.observed_at,generated_at:new Date(now).toISOString(),scope:'all_account_metadata',accounts:s.accounts.length,client_accounts:s.accounts.filter(a=>a.account_type==='client'&&a.status==='active').length,connections:s.connections.length,findings,errors:findings.filter(f=>f.state==='error').length,warnings:findings.filter(f=>f.state==='warning').length,held:findings.filter(f=>f.state==='held').length,private_bytes_verified:false,automatic_actions:0,production_mutations:0};
}
