"""Offline deterministic Grant 2 ACL/RLS artifacts from accepted cohort metadata.
No network, credential reads or SQL execution. Accepted implementation unchanged.
"""
import hashlib,json,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[3]
ORG='8f6bb14b-2126-49b8-bfdb-c60edbc3549b';ACCOUNT='4dcad1a0-48af-4c5c-8b32-15c1c89ccd1d';CONN='4e644c93-7839-4a82-8470-1c6f25825f26';STORE='e7c2b1e5-8465-4341-8f8c-89bc05cca367';BC='stem-labs-8f6bb14b';ROLE='tracekit_issue585_release'
def literal(x):return "'"+str(x).replace("'","''")+"'"
def inside(column,values,kind='uuid'):
 return column+' IN('+','.join(literal(x)+'::'+kind for x in sorted(set(values)))+')'
MUTATION_GATE="DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='tracekit_issue585_lock' AND p.proname='guard_mutation' AND p.pronargs=0 AND p.prorettype='trigger'::regtype) OR (SELECT count(*) FROM pg_trigger WHERE tgname='issue585_mutation_guard' AND tgenabled='O' AND tgrelid=ANY(ARRAY['public.platform_orders'::regclass,'public.tracekit_context_publication_routes'::regclass,'public.tracekit_historical_publication_approvals'::regclass,'public.tracekit_published_orders'::regclass]))<>4 THEN RAISE EXCEPTION 'G2-P01 exact mutation guards required before release privileges'; END IF; END $$;"
def render(guards):
 if len(guards)!=158:raise ValueError('158 guards required')
 orders=[g['id'] for g in guards];people=[a['person_id'] for g in guards for a in g['customer_associations']];evidence=[g['evidence_id'] for g in guards]+[a['identity_evidence_id'] for g in guards for a in g['customer_associations']];mappings=[g['source_mapping_id'] for g in guards]
 if len(set(people))!=155:raise ValueError('155 people required')
 scope="organization_id='"+ORG+"' AND account_id='"+ACCOUNT+"' AND connection_id='"+CONN+"' AND provider_account_id='"+STORE+"'"
 connection="connection_id='"+CONN+"'"
 predicates={
 'platform_orders':scope,
 'people':"organization_id='"+ORG+"' AND "+inside('id',people),
 # Deliberately NO organization/connection/provider filter: complete membership
 # visibility for the exact155 owned people; validated composite FK is required.
 'person_source_identities':inside('person_id',people)+" AND EXISTS(SELECT 1 FROM public.people own_person WHERE own_person.id=person_source_identities.person_id AND own_person.organization_id='"+ORG+"')",
 'commerce_source_mappings':"organization_id='"+ORG+"' AND "+connection+" AND provider_account_id='"+STORE+"' AND "+inside('id',mappings),
 'commerce_evidence_records':"organization_id='"+ORG+"' AND "+inside('id',evidence),
 # Full connection visibility prevents hidden queued/running runs or extra schedules.
 'commerce_sync_runs':connection+" AND EXISTS(SELECT 1 FROM public.commerce_provider_connections own_connection WHERE own_connection.id=commerce_sync_runs.connection_id AND own_connection.organization_id='"+ORG+"' AND own_connection.account_id='"+ACCOUNT+"')",
 'commerce_sync_schedules':connection+" AND EXISTS(SELECT 1 FROM public.commerce_provider_connections own_connection WHERE own_connection.id=commerce_sync_schedules.connection_id AND own_connection.organization_id='"+ORG+"' AND own_connection.account_id='"+ACCOUNT+"')",
 'tracekit_business_contexts':"organization_id='"+ORG+"' AND account_id='"+ACCOUNT+"' AND id='"+BC+"'",
 'commerce_provider_connections':"organization_id='"+ORG+"' AND account_id='"+ACCOUNT+"' AND id='"+CONN+"'",
 'commerce_provider_accounts':"organization_id='"+ORG+"' AND "+connection+" AND id='"+STORE+"'"}
 columns=['business_context_id','last_seen_at','last_seen_at','last_seen_at','observed_at','completed_at','enabled','status','status','status']
 source=['-- GRANT 2 ONLY, after exact migration; no customer publication.','BEGIN;','SET LOCAL lock_timeout=\'2s\';',"DO $$ BEGIN IF to_regclass('public.tracekit_context_publication_routes') IS NULL THEN RAISE EXCEPTION 'Grant2 migration required'; END IF; IF EXISTS(SELECT 1 FROM public.tracekit_context_publication_routes) OR EXISTS(SELECT 1 FROM public.tracekit_published_orders) OR EXISTS(SELECT 1 FROM public.tracekit_historical_publication_approvals) THEN RAISE EXCEPTION 'Initial release requires globally unseeded publication state'; END IF; END $$;","DO $$ BEGIN IF EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN('platform_orders','people','person_source_identities','commerce_source_mappings','commerce_evidence_records','commerce_sync_runs','commerce_sync_schedules','tracekit_business_contexts','commerce_provider_connections','commerce_provider_accounts') AND NOT c.relrowsecurity) THEN RAISE EXCEPTION 'Source RLS baseline differs'; END IF; END $$;",MUTATION_GATE,'GRANT USAGE ON SCHEMA public TO '+ROLE+';']
 for (table,predicate),column in zip(predicates.items(),columns):
  source+=['GRANT SELECT,UPDATE('+column+') ON public.'+table+' TO '+ROLE+';', 'CREATE POLICY issue585_release_read ON public.'+table+' FOR SELECT TO '+ROLE+' USING('+predicate+');']
  update=predicate+(' AND '+inside('id',orders,'bigint') if table=='platform_orders' else '')
  source+=['CREATE POLICY issue585_release_rowlock ON public.'+table+' FOR UPDATE TO '+ROLE+' USING('+update+') WITH CHECK('+(update+" AND (business_context_id IS NULL OR business_context_id='"+BC+"')" if table=='platform_orders' else 'false')+');']
 source+=['COMMIT;']
 route=scope+" AND business_context_id='"+BC+"' AND purpose='sales'"
 publications=scope+" AND business_context_id='"+BC+"'"
 cohort=inside('order_id',orders,'bigint')
 approvals="organization_id='"+ORG+"' AND business_context_id='"+BC+"' AND "+cohort
 pub=['-- GRANT 2 ONLY. Do not execute before unseeded additive migration.','BEGIN;',"SET LOCAL lock_timeout='2s';",MUTATION_GATE,'GRANT SELECT,INSERT,UPDATE ON public.tracekit_context_publication_routes TO '+ROLE+';','GRANT SELECT,INSERT,DELETE ON public.tracekit_historical_publication_approvals,public.tracekit_published_orders TO '+ROLE+';', '-- RPC SELECT ... FOR UPDATE needs one column UPDATE even for an empty publication.', 'GRANT UPDATE(authority_sha256) ON public.tracekit_published_orders TO '+ROLE+';','GRANT SELECT ON public.tracekit_active_publication_routes,public.tracekit_current_published_orders TO '+ROLE+';','GRANT EXECUTE ON FUNCTION public.tracekit_publish_commerce_order(uuid,uuid,uuid,uuid,uuid) TO '+ROLE+';']
 for table,predicate,commands in [('tracekit_context_publication_routes',route,['SELECT','INSERT','UPDATE']),('tracekit_historical_publication_approvals',approvals,['SELECT','INSERT','DELETE']),('tracekit_published_orders',publications,['SELECT','INSERT','DELETE','UPDATE'])]:
  for command in commands:
   p=predicate
   if table=='tracekit_published_orders' and command!='SELECT':p+=' AND '+cohort+' AND '+inside('person_id',people)
   clause=(' WITH CHECK('+p+')' if command=='INSERT' else ' USING('+p+')'+(' WITH CHECK('+p+')' if command=='UPDATE' else ''))
   pub+=['CREATE POLICY issue585_release_'+command.lower()+' ON public.'+table+' FOR '+command+' TO '+ROLE+clause+';']
 pub+=['COMMIT;']
 return '\n'.join(source)+'\n','\n'.join(pub)+'\n'
if __name__=='__main__':
 cohort=ROOT/'docs/operations/issue-585/evidence/historical-current/current-cohort.json';assert hashlib.sha256(cohort.read_bytes()).hexdigest()=='a49d9818220321278da5533b50a8b6d35a193e9746aeb6a300019074136487dc'
 a,b=render(json.loads(cohort.read_bytes())['guards']);out=ROOT/'docs/operations/issue-585/grant1';(out/'grant2-source-acl-rls.sql').write_text(a);(out/'grant2-publication-acl-rls.sql').write_text(b)
