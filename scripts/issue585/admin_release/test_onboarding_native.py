"""Focused U-C01/U-C02 ordinary-postgres installation, local PG17 synthetic only."""
import json,sys,unittest,uuid
from pathlib import Path
HERE=Path(__file__).resolve().parent
sys.path[:0]=[str(HERE.parent/'grant1'),str(HERE.parent),str(HERE.parent/'production')]
from test_permissions import GrantTests
import private_operation as k
from test_private_operation import uid
ROOT=HERE.parents[2]

class OnboardingNativeTests(unittest.TestCase):
 @classmethod
 def setUpClass(cls):GrantTests.setUpClass()
 @classmethod
 def tearDownClass(cls):GrantTests.tearDownClass()
 def setUp(self):
  self.f=GrantTests();self.f.setUp();self.db=self.f.db
  # Supabase's existing public-schema usage, not a proposed production grant.
  self.db.sql('GRANT USAGE ON SCHEMA public TO service_role')
  self.db.sql("""
  ALTER TABLE commerce_provider_accounts ADD COLUMN provider_account_external_id text DEFAULT 'synthetic-verified-store';
  CREATE TABLE tracekit_users(id uuid PRIMARY KEY,workos_user_id text,status text);
  CREATE TABLE tracekit_accounts(id uuid PRIMARY KEY,account_type text,status text);
  CREATE TABLE tracekit_organizations(id uuid PRIMARY KEY,owning_account_id uuid,status text);
  CREATE TABLE tracekit_roles(id uuid PRIMARY KEY,role_key text,permissions text[]);
  CREATE TABLE tracekit_memberships(id uuid PRIMARY KEY,user_id uuid,role_id uuid,account_id uuid,organization_id uuid,status text,effective_from timestamptz,effective_until timestamptz);
  CREATE TABLE tracekit_business_context_access(membership_id uuid,organization_id uuid,business_context_id text,status text);
  CREATE TABLE tracekit_permission_overrides(membership_id uuid,organization_id uuid,capability text,effect text);
  CREATE TABLE tracekit_audit_events(actor_user_id uuid,authenticated_identity_id text,account_id uuid,organization_id uuid,action text,target_type text,target_id text,result text,permission_evaluated text,correlation_id text,metadata jsonb);
  CREATE TABLE tracekit_production_controls(account_id uuid,organization_id uuid,capability text,activation_state text,reason_code text,changed_by_context text,metadata jsonb,UNIQUE(organization_id,capability));
  CREATE FUNCTION commerce_schedule_permitted(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$SELECT true$$;
  ALTER TABLE commerce_sync_schedules ALTER COLUMN id SET DEFAULT gen_random_uuid(), ADD COLUMN account_id uuid,ADD COLUMN organization_id uuid,ADD COLUMN provider_account_id uuid,
    ADD COLUMN resource text,ADD COLUMN activation_state text DEFAULT 'paused',ADD COLUMN next_overlap_at timestamptz,ADD COLUMN sync_frequency text DEFAULT 'hourly',
    ADD COLUMN successful_through_at timestamptz,ADD COLUMN active_window_start_at timestamptz,ADD COLUMN active_window_end_at timestamptz,ADD COLUMN resume_cursor text,
    ADD UNIQUE(connection_id,provider_account_id,resource);
  DO $$DECLARE r record;BEGIN FOR r IN SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' LOOP EXECUTE 'ALTER TABLE '||r.oid::regclass||' OWNER TO postgres';END LOOP;END$$;
  """)
  self.account='4dcad1a0-48af-4c5c-8b32-15c1c89ccd1d'
  self.db.sql("INSERT INTO tracekit_users VALUES('"+uid(91)+"','synthetic-workos','active'); INSERT INTO tracekit_accounts VALUES('"+self.account+"','client','active'); INSERT INTO tracekit_organizations VALUES('"+k.ORG+"','"+self.account+"','active'); INSERT INTO tracekit_roles VALUES('"+uid(90)+"','organization-owner','{}'); INSERT INTO tracekit_memberships VALUES('"+uid(93)+"','"+uid(91)+"','"+uid(90)+"',NULL,'"+k.ORG+"','active','2020-01-01',NULL); INSERT INTO tracekit_business_context_access VALUES('"+uid(93)+"','"+k.ORG+"','stem-labs-8f6bb14b','active'); UPDATE commerce_sync_schedules SET provider_account_id='"+k.STORE+"',resource=CASE WHEN id='5cd312a5-8905-4fbc-a748-b79030a21e58' THEN 'next29_orders' ELSE id::text END,successful_through_at='2026-12-20'")
  self.f.psql_file(ROOT/'supabase/migrations/20261221171000_commerce_publication_onboarding.sql')
  self.db.sql("INSERT INTO tracekit_publication_onboarding_runtime VALUES(true,'"+'b'*40+"',true,true)")
 def tearDown(self):self.f.tearDown()
 def call(self,purpose=None):
  session=self.f.local();self.f.sessions.append(session);session.sql('SET ROLE service_role')
  self.last_error_path=session.error_path
  args=[uid(91),'synthetic-workos',uid(93),k.ORG,'stem-labs-8f6bb14b',k.CONN,k.STORE,uid(94),'2026-09-01T00:00:00Z','b'*40,'synthetic-native',purpose]
  return session.value('SELECT tracekit_onboard_commerce_publication('+','.join('NULL' if x is None else k.literal(x) for x in args)+')')
 def test_existing_route_missing_binding_preserves_route_and_paused_state(self):
  self.db.sql("INSERT INTO tracekit_context_publication_routes(organization_id,account_id,business_context_id,connection_id,provider_account_id,purpose,enabled,forward_from,authority_sha256) VALUES('"+k.ORG+"','"+self.account+"','stem-labs-8f6bb14b','"+k.CONN+"','"+k.STORE+"','sales',true,'2026-12-01','"+'c'*64+"')")
  before=self.db.value('SELECT to_jsonb(r) FROM tracekit_context_publication_routes r')
  result=self.call();self.assertEqual(result['state'],'scheduler_held');self.assertTrue(result['historical_publication_requires_approval'])
  self.assertEqual(self.db.value('SELECT to_jsonb(r) FROM tracekit_context_publication_routes r'),before)
  self.assertEqual(self.db.value('SELECT to_jsonb(count(*)) FROM tracekit_publication_onboarding_bindings'),1)
  self.assertEqual(self.db.value("SELECT to_jsonb(successful_through_at IS NULL AND NOT enabled AND activation_state='paused') FROM commerce_sync_schedules WHERE resource='next29_orders'"),True)
  self.call();self.assertEqual(self.db.value('SELECT to_jsonb(count(*)) FROM tracekit_audit_events'),1)
 def test_shopify_originating_sales_explicitly_rejected_with_zero_poststate(self):
  self.db.sql("UPDATE commerce_provider_connections SET provider='shopify'")
  with self.assertRaises(k.OperationError):self.call('sales')
  self.assertIn('0A000',self.last_error_path.read_text())
  self.assertEqual(self.db.value('SELECT to_jsonb(count(*)) FROM tracekit_context_publication_routes'),0)
  self.assertEqual(self.db.value('SELECT to_jsonb(count(*)) FROM tracekit_publication_financial_sources'),0)
 def test_missing_classification_rejected_and_raw_service_configuration_write_denied(self):
  with self.assertRaises(k.OperationError):self.call()
  self.assertIn('42501',self.last_error_path.read_text())
  s=self.f.local();self.f.sessions.append(s);s.sql('SET ROLE service_role')
  with self.assertRaises(k.OperationError):s.sql("INSERT INTO tracekit_publication_financial_sources SELECT * FROM tracekit_publication_financial_sources")
  self.assertIn('42501',s.error_path.read_text())
  self.assertEqual(self.db.value('SELECT to_jsonb(count(*)) FROM tracekit_publication_financial_sources'),0)

if __name__=='__main__':unittest.main(defaultTest='OnboardingNativeTests',verbosity=2)
