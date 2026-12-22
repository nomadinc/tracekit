"""Focused native PG17 Supabase default-ACL compatibility tests; synthetic socket only."""
import json,sys,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
sys.path[:0]=[str(ROOT/'scripts/issue585/grant1'),str(ROOT/'scripts/issue585'),str(ROOT/'scripts/issue585/production')]
from test_permissions import GrantTests
PATCH=ROOT/'supabase/migrations/20261221170900_publication_service_acl_boundary.sql'
NAMES=['tracekit_context_publication_routes','tracekit_historical_publication_approvals','tracekit_published_orders','tracekit_published_journey_records','tracekit_active_publication_routes','tracekit_current_published_orders','tracekit_publication_people','tracekit_explorer_published_people','tracekit_explorer_published_orders','tracekit_explorer_published_journeys','tracekit_explorer_published_journey_events','tracekit_financial_published_orders','tracekit_financial_publication_gaps']
class ACLTests(GrantTests):
 def setUp(self):
  super().setUp()
  self.db.sql('ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO service_role; ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO service_role')
  self.db.sql('GRANT ALL ON '+','.join('public.'+n for n in NAMES)+' TO service_role; GRANT EXECUTE ON FUNCTION public.tracekit_latch_publication_route() TO service_role')
 def allowed(self,table,permissions):
  return self.db.value("SELECT to_jsonb(has_table_privilege('service_role','public."+table+"','"+permissions+"'))")
 def test_native_default_overlay_normalized_without_source_or_default_change(self):
  self.assertTrue(self.allowed(NAMES[0],'INSERT'))
  defaults=self.db.value('SELECT jsonb_agg(to_jsonb(d) ORDER BY oid) FROM pg_default_acl d')
  source=self.db.value("SELECT coalesce(to_jsonb(relacl),'null'::jsonb) FROM pg_class WHERE oid='public.platform_orders'::regclass")
  self.psql_file(PATCH)
  for name in NAMES:
   self.assertTrue(self.allowed(name,'SELECT'))
   prohibited='DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN'+('' if name=='tracekit_published_orders' else ',INSERT,UPDATE')
   self.assertFalse(self.allowed(name,prohibited))
  self.assertTrue(self.allowed('tracekit_published_orders','INSERT,UPDATE'))
  self.assertEqual(defaults,self.db.value('SELECT jsonb_agg(to_jsonb(d) ORDER BY oid) FROM pg_default_acl d'))
  self.assertEqual(source,self.db.value("SELECT coalesce(to_jsonb(relacl),'null'::jsonb) FROM pg_class WHERE oid='public.platform_orders'::regclass"))
  self.assertFalse(self.db.value("SELECT to_jsonb(has_function_privilege('service_role','public.tracekit_latch_publication_route()','EXECUTE'))"))
  self.assertEqual(self.db.value('SELECT to_jsonb(count(*)) FROM tracekit_context_publication_routes'),0)
 def test_native_runtime_caller_denied_without_acl_mutation(self):
  self.db.sql('ALTER ROLE tracekit_issue585_release LOGIN')
  self.psql_file(PATCH,expect=3,user='tracekit_issue585_release')
  self.assertTrue(self.allowed(NAMES[0],'INSERT'))
 def test_native_inherited_broad_authority_rolls_back_correction(self):
  self.db.sql('GRANT pg_write_all_data TO service_role')
  try:
   self.psql_file(PATCH,expect=3)
   self.assertTrue(self.allowed('tracekit_published_orders','DELETE'))
  finally:self.db.sql('REVOKE pg_write_all_data FROM service_role')
 def test_native_changed_function_identity_rejected_before_acl_change(self):
  self.db.sql("CREATE OR REPLACE FUNCTION public.tracekit_latch_publication_route() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$")
  self.psql_file(PATCH,expect=3)
  self.assertTrue(self.allowed(NAMES[0],'INSERT'))
if __name__=='__main__':
 suite=unittest.TestSuite(ACLTests(n) for n in unittest.defaultTestLoader.getTestCaseNames(ACLTests) if n.startswith('test_native_'))
 r=unittest.TextTestRunner(verbosity=2).run(suite);raise SystemExit(0 if r.wasSuccessful() else 1)

