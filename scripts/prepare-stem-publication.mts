import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {sha,metadataExclusion} from './lib/stem-historical-batch.mts';
import {stemLabsSalesPolicy as s} from '../ui/lib/commerce/stem-labs-sales-policy.ts';
const [cohortPath,output]=process.argv.slice(2);
if(!output)throw Error('Usage: CURRENT_COHORT NEW_OUTPUT_DIRECTORY');
const bytes=await readFile(cohortPath),c=JSON.parse(bytes.toString());
if(c.current_metadata_rechecked!==true||c.verified_orders!==158||c.verified_people!==155||c.guards.length!==158||c.approved_rows!==0||c.publication_authorized!==false||c.owner_receipt_sha256!=='03875711a8194372f858ec3e1750069e055c5e0f66915a129558244543455c86')throw Error('Unexpected verified cohort');
const guards=[...c.guards].sort((a,b)=>a.id-b.id);
if(new Set(guards.map(x=>x.id)).size!==158)throw Error('Duplicate rows');
if(c.verified.length!==158||guards.some(g=>metadataExclusion(g)||!c.verified.some(v=>v.order_id===g.id&&v.metadata_guard_sha256===sha(JSON.stringify(g))&&v.order_preimage_sha256===g.full_order_preimage_sha256&&v.person_id===g.customer_associations[0].person_id)))throw Error('Unbound cohort guards');
const plan={schema_version:1,owner_authorized:false,source_commit:'bde346478a1cfd5233e3f54973273b15698752ca',migration_sha256:'7349a4aa5d46f4f96ca38fe1af3e349b2797d26fac968ab11d6516da743ae1fd',cohort_sha256:sha(bytes),scope:s,forward_from_proposed:'2026-12-18T09:00:00Z',authority_sha256:null,route_inserts:1,route_activation_updates:1,approval_inserts:158,platform_order_context_updates:158,publication_inserts:158,distinct_people_projected:155,people_writes:0,mapping_evidence_run_writes:0,journey_event_finance_writes:0,maximum_statement_seconds:60,locking_impact:'Short global writer-blocking locks on the seven source tables and three publication tables; explicit owner approval required. No execution performed.',rows:guards.map(g=>({order_id:g.id,canonical_order_id:g.canonical_order_id,evidence_id:g.evidence_id,person_id:g.customer_associations[0].person_id,approval_preimage_sha256:g.full_order_preimage_sha256,publish_rpc:{p_organization:s.organizationId,p_connection:s.connectionId,p_provider_account:s.providerAccountId,p_canonical_order:g.canonical_order_id,p_evidence:g.evidence_id}}))};
const j=JSON.stringify(guards);if(j.includes('$cohort$'))throw Error('Invalid delimiter');
const sql=`-- REVIEW ARTIFACT ONLY. No owner authority is present. Default invocation aborts.
-- Exact cohort SHA256 ${plan.cohort_sha256}; 158 orders / 155 people.
-- Copy output only to an operator-controlled private 0600 rollback receipt; never public logs.
BEGIN ISOLATION LEVEL SERIALIZABLE;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
DO $gate$ BEGIN
  IF current_setting('tracekit.issue585.owner_authorized',true) IS DISTINCT FROM 'true'
     OR coalesce(current_setting('tracekit.issue585.authority_sha256',true),'') !~ '^[a-f0-9]{64}$'
     OR current_setting('tracekit.issue585.external_holds_verified',true) IS DISTINCT FROM 'true'
     OR current_setting('tracekit.issue585.native_acceptance_verified',true) IS DISTINCT FROM 'true'
     OR current_setting('tracekit.issue585.compatible_host_first_verified',true) IS DISTINCT FROM 'true'
     OR current_setting('tracekit.issue585.stop_custodian_grant_verified',true) IS DISTINCT FROM 'true'
     OR now() NOT BETWEEN '2026-12-18T09:00:00Z'::timestamptz AND '2026-12-18T10:00:00Z'::timestamptz
  THEN RAISE EXCEPTION 'Issue585 release lacks exact owner authority/holds/native acceptance/host-first/STOP/window'; END IF;
END $gate$;
SELECT pg_advisory_xact_lock(hashtextextended('context-publication:${s.organizationId}:${s.connectionId}:${s.providerAccountId}',0));
-- Short global locks prevent membership/source phantom writes, including other tenants.
-- This operational impact MUST be included in the final grant, or use a separately reviewed narrower procedure.
LOCK TABLE public.platform_orders,public.people,public.person_source_identities,
 public.commerce_source_mappings,public.commerce_evidence_records,public.commerce_sync_runs,
 public.commerce_sync_schedules,public.tracekit_context_publication_routes,
 public.tracekit_historical_publication_approvals,public.tracekit_published_orders
 IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE issue585_guard ON COMMIT DROP AS
 SELECT value AS g FROM jsonb_array_elements($cohort$${j}$cohort$::jsonb);
CREATE TEMP TABLE issue585_rollback ON COMMIT DROP AS
 SELECT o.id,to_jsonb(o) AS order_before,NULL::jsonb AS order_after
 FROM public.platform_orders o JOIN issue585_guard c ON o.id=(c.g->>'id')::bigint;
DO $guard$
DECLARE c jsonb; p jsonb; ie jsonb; actual text; n integer; authority text:=current_setting('tracekit.issue585.authority_sha256');
BEGIN
 IF (SELECT count(*) FROM issue585_guard)<>158 OR (SELECT count(*) FROM issue585_rollback)<>158 THEN RAISE EXCEPTION 'Cohort count changed'; END IF;
 IF EXISTS(SELECT 1 FROM public.tracekit_context_publication_routes WHERE organization_id='${s.organizationId}' AND connection_id='${s.connectionId}' AND provider_account_id='${s.providerAccountId}') THEN RAISE EXCEPTION 'Route already exists; no adoption or overwrite'; END IF;
 IF EXISTS(SELECT 1 FROM public.tracekit_published_orders WHERE order_id IN(SELECT (g->>'id')::bigint FROM issue585_guard)) OR EXISTS(SELECT 1 FROM public.tracekit_historical_publication_approvals WHERE order_id IN(SELECT (g->>'id')::bigint FROM issue585_guard)) THEN RAISE EXCEPTION 'Publication/approval preimage not empty'; END IF;
 IF (SELECT count(*) FROM public.commerce_sync_schedules WHERE connection_id='${s.connectionId}')<>3 OR (SELECT count(*) FROM public.commerce_sync_schedules WHERE connection_id='${s.connectionId}' AND id IN('25690c9f-e251-4716-b75f-3b8f789a7a48','5cd312a5-8905-4fbc-a748-b79030a21e58','e03a8074-049b-4cda-9388-c8b670d47bff'))<>3 OR EXISTS(SELECT 1 FROM public.commerce_sync_schedules WHERE connection_id='${s.connectionId}' AND (enabled OR lease_owner IS NOT NULL OR lease_expires_at IS NOT NULL)) OR EXISTS(SELECT 1 FROM public.commerce_sync_runs WHERE connection_id='${s.connectionId}' AND status IN('queued','running')) THEN RAISE EXCEPTION 'Writer hold/drain absent'; END IF;
 FOR c IN SELECT g FROM issue585_guard LOOP
   p:=c->'customer_associations'->0; ie:=p->'identity_evidence';
   SELECT encode(sha256(convert_to(to_jsonb(o)::text,'UTF8')),'hex') INTO actual FROM public.platform_orders o WHERE o.id=(c->>'id')::bigint;
   IF actual IS DISTINCT FROM c->>'full_order_preimage_sha256' THEN RAISE EXCEPTION 'Order guard changed: %',c->>'id'; END IF;
   SELECT count(*) INTO n FROM public.platform_orders o WHERE o.organization_id='${s.organizationId}' AND o.account_id='${s.accountId}' AND o.connection_id='${s.connectionId}' AND o.provider_account_id='${s.providerAccountId}' AND (o.canonical_order_id=(c->>'canonical_order_id')::uuid OR (o.platform='next29' AND o.provider_order_id=c->>'provider_order_id'));
   IF n<>1 THEN RAISE EXCEPTION 'Duplicate canonical/provider key'; END IF;
   SELECT encode(sha256(convert_to(to_jsonb(m)::text,'UTF8')),'hex') INTO actual FROM public.commerce_source_mappings m WHERE m.id=(c->>'source_mapping_id')::uuid;
   IF actual IS DISTINCT FROM c->>'mapping_preimage_sha256' THEN RAISE EXCEPTION 'Mapping changed'; END IF;
   SELECT encode(sha256(convert_to(to_jsonb(e)::text,'UTF8')),'hex') INTO actual FROM public.commerce_evidence_records e WHERE e.id=(c->>'evidence_id')::uuid;
   IF actual IS DISTINCT FROM c->>'evidence_preimage_sha256' THEN RAISE EXCEPTION 'Order evidence changed'; END IF;
   SELECT encode(sha256(convert_to(to_jsonb(r)::text,'UTF8')),'hex') INTO actual FROM public.commerce_sync_runs r WHERE r.id=(c->>'sync_run_id')::uuid;
   IF actual IS DISTINCT FROM c->>'run_preimage_sha256' THEN RAISE EXCEPTION 'Order source run changed'; END IF;
   SELECT encode(sha256(convert_to(to_jsonb(person)::text,'UTF8')),'hex') INTO actual FROM public.people person WHERE person.id=(p->>'person_id')::uuid;
   IF actual IS DISTINCT FROM p->>'person_preimage_sha256' THEN RAISE EXCEPTION 'Person changed'; END IF;
   SELECT encode(sha256(convert_to(to_jsonb(e)::text,'UTF8')),'hex') INTO actual FROM public.commerce_evidence_records e WHERE e.id=(ie->>'id')::uuid;
   IF actual IS DISTINCT FROM ie->>'evidence_preimage_sha256' THEN RAISE EXCEPTION 'Identity evidence changed'; END IF;
   SELECT encode(sha256(convert_to(to_jsonb(r)::text,'UTF8')),'hex') INTO actual FROM public.commerce_sync_runs r JOIN public.commerce_evidence_records e ON e.sync_run_id=r.id WHERE e.id=(ie->>'id')::uuid;
   IF actual IS DISTINCT FROM ie->>'run_preimage_sha256' THEN RAISE EXCEPTION 'Identity source run changed'; END IF;
   SELECT encode(sha256(convert_to(coalesce(string_agg(to_jsonb(i)::text,E'\\n' ORDER BY i.id),''),'UTF8')),'hex') INTO actual FROM public.person_source_identities i WHERE i.person_id=(p->>'person_id')::uuid;
   IF actual IS DISTINCT FROM p->>'membership_preimage_sha256' THEN RAISE EXCEPTION 'Identity membership changed'; END IF;
   SELECT count(*) INTO n FROM public.person_source_identities i WHERE i.organization_id='${s.organizationId}' AND i.connection_id='${s.connectionId}' AND i.provider_account_id='${s.providerAccountId}' AND i.source_type='provider_customer_id' AND encode(sha256(convert_to(i.source_id,'UTF8')),'hex')=c->>'provider_customer_id_sha256' AND encode(sha256(convert_to(to_jsonb(i)::text,'UTF8')),'hex')=p->>'identity_preimage_sha256';
   IF n<>1 THEN RAISE EXCEPTION 'Exact identity changed'; END IF;
 END LOOP;
 INSERT INTO public.tracekit_context_publication_routes(organization_id,account_id,business_context_id,connection_id,provider_account_id,purpose,enabled,forward_from,authority_sha256)
 VALUES('${s.organizationId}','${s.accountId}','${s.businessContextId}','${s.connectionId}','${s.providerAccountId}','sales',false,'2026-12-18T09:00:00Z',authority);
 UPDATE public.tracekit_context_publication_routes SET enabled=true WHERE organization_id='${s.organizationId}' AND connection_id='${s.connectionId}' AND provider_account_id='${s.providerAccountId}';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Activation count mismatch'; END IF;
 INSERT INTO public.tracekit_historical_publication_approvals(order_id,organization_id,business_context_id,evidence_id,order_preimage_sha256,authority_sha256)
 SELECT (g->>'id')::bigint,'${s.organizationId}','${s.businessContextId}',(g->>'evidence_id')::uuid,g->>'full_order_preimage_sha256',authority FROM issue585_guard;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>158 THEN RAISE EXCEPTION 'Approval count mismatch'; END IF;
 FOR c IN SELECT g FROM issue585_guard LOOP
  IF public.tracekit_publish_commerce_order('${s.organizationId}','${s.connectionId}','${s.providerAccountId}',(c->>'canonical_order_id')::uuid,(c->>'evidence_id')::uuid) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Publication refused: %',c->>'id'; END IF;
 END LOOP;
 IF (SELECT count(*) FROM public.tracekit_published_orders WHERE order_id IN(SELECT (g->>'id')::bigint FROM issue585_guard))<>158 OR (SELECT count(DISTINCT person_id) FROM public.tracekit_published_orders WHERE order_id IN(SELECT (g->>'id')::bigint FROM issue585_guard))<>155 THEN RAISE EXCEPTION 'Publication final counts mismatch'; END IF;
 IF (SELECT count(*) FROM public.tracekit_current_published_orders WHERE order_id IN(SELECT (g->>'id')::bigint FROM issue585_guard))<>158 THEN RAISE EXCEPTION 'Current publication projection count mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM public.platform_orders o JOIN issue585_rollback r USING(id) WHERE to_jsonb(o) IS DISTINCT FROM jsonb_set(r.order_before,'{business_context_id}',to_jsonb('${s.businessContextId}'::text))) THEN RAISE EXCEPTION 'Unexpected order trigger side effect; transaction aborted'; END IF;
 UPDATE issue585_rollback r SET order_after=to_jsonb(o) FROM public.platform_orders o WHERE o.id=r.id;
END $guard$;
-- PRIVATELY capture issue585_rollback plus exact route/approval/publication postimages here.
-- COMMIT is deliberately absent: this reviewed artifact always rolls back until a separately
-- approved, checksum-bound execution artifact with private receipt capture is issued.
ROLLBACK;
`;
await mkdir(output,{mode:0o700});
for(const [name,text] of [['operations.json',JSON.stringify(plan,null,2)+'\n'],['publication-review.sql',sql]])await writeFile(resolve(output,name),text,{flag:'wx',mode:0o600});
console.log(JSON.stringify({orders:158,people:155,publication_review_sql_sha256:sha(sql),owner_authorized:false,commit_present:false}));
