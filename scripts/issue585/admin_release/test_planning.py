"""Focused PG17 planning regression; synthetic fixture, no production credentials.

Run against the existing explicit socket-only fixture. Uses the real trusted
administrator adapter, immutable publisher, durable ledger and private custody.
"""
import json,time,unittest
from test_offline import OfflineTests,k

class PlanningTests(OfflineTests):
 def setUp(self):
  super().setUp()
  self.db.sql('CREATE INDEX person_source_identities_person_id_idx ON person_source_identities(person_id)')
  # Large unrelated membership population; only the fixed 155 selected people
  # belong to the accepted synthetic scope. No production payloads are used.
  self.db.sql("INSERT INTO people(id,organization_id,workspace_id,status) VALUES('00000000-0000-0000-0000-000000099999','00000000-0000-0000-0000-000000099998','foreign','active'); INSERT INTO person_source_identities(id,person_id,organization_id,connection_id,provider_account_id,status,source_type,source_id) SELECT gen_random_uuid(),'00000000-0000-0000-0000-000000099999','00000000-0000-0000-0000-000000099998',gen_random_uuid(),gen_random_uuid(),'observed','provider_customer_id','unrelated-'||i FROM generate_series(1,100000) i")
  self.db.sql('ANALYZE person_source_identities; ANALYZE platform_orders')
  self.original_function=self.db.value("SELECT jsonb_build_object('body',prosrc,'config',proconfig,'owner',proowner,'acl',proacl::text) FROM pg_proc WHERE oid='tracekit_publish_commerce_order(uuid,uuid,uuid,uuid,uuid)'::regprocedure")
  self.assertEqual(self.db.value("SELECT to_jsonb(current_setting('plan_cache_mode'))"),'auto')
 def test_full_publication_capture_reconcile_and_exact_rollback(self):
  original_sql=self.db.sql
  observed=[]
  def assert_transaction_settings(sql):
   if 'DO $guard$' in sql:
    observed.append(self.db.value("SELECT jsonb_build_object('planning',current_setting('plan_cache_mode'),'statement',current_setting('statement_timeout'),'lock',current_setting('lock_timeout'),'superuser',(SELECT rolsuper FROM pg_roles WHERE rolname=current_user))"))
    self.assertEqual(observed[-1],{'planning':'force_generic_plan','statement':'10s','lock':'2s','superuser':False})
   return original_sql(sql)
  self.db.sql=assert_transaction_settings
  start=time.monotonic();r,c=self.run_operation()
  self.assertEqual(len(observed),1)
  self.assertLess(time.monotonic()-start,90)
  self.assertEqual(r['records'],475)
  records=k.read_records(c.path,r['receipt_sha256'])['records'];self.assertEqual(len(records),475)
  self.assertEqual(self.f.f.state(),{'routes':1,'approvals':158,'publications':158,'contexts':158})
  self.assertEqual(self.db.value("SELECT to_jsonb(current_setting('plan_cache_mode'))"),'auto')
  rec,_=self.run_operation('reconcile',c.path,r['receipt_sha256']);self.assertEqual(rec['database_writes'],0)
  # Exercise rollback with the production 10-second statement cap even though
  # the frozen nonproduction kernel sets 15s in its own BEGIN. No kernel edit.
  original=self.db.sql
  def capped(sql):
   result=original(sql)
   if sql.strip().upper().startswith('BEGIN'):original("SET LOCAL statement_timeout='10s'; SET LOCAL lock_timeout='2s'")
   return result
  self.db.sql=capped
  rb,rc=self.run_operation('rollback',c.path,r['receipt_sha256'])
  self.assertEqual(rb['restored_orders'],158)
  self.assertEqual(len(json.loads((rc.path/'rollback-records.json').read_bytes())),475)
  self.assertEqual(self.f.f.state(),{'routes':1,'approvals':0,'publications':0,'contexts':0})
  self.assertFalse(self.db.value('SELECT to_jsonb(enabled) FROM tracekit_context_publication_routes'))
  self.assertEqual(self.db.value("SELECT jsonb_build_object('body',prosrc,'config',proconfig,'owner',proowner,'acl',proacl::text) FROM pg_proc WHERE oid='tracekit_publish_commerce_order(uuid,uuid,uuid,uuid,uuid)'::regprocedure"),self.original_function)
  print('MEASUREMENT full158/capture475/reconcile0DML/rollback475 seconds='+str(round(time.monotonic()-start,3)),flush=True)
 def test_changed_tenant_guard_aborts_without_publication(self):
  self.db.sql("UPDATE platform_orders SET organization_id=gen_random_uuid() WHERE id="+str(self.f.f.ids[0]))
  with self.assertRaises(Exception):self.run_operation()
  self.assertEqual(self.f.f.state(),{'routes':0,'approvals':0,'publications':0,'contexts':0})
  self.assertIsNotNone(self.db.p.poll()) # ON_ERROR_STOP closes the failed connection.
 def test_capture_failure_aborts_without_publication(self):
  from unittest.mock import patch
  with patch.object(k,'capture',return_value=[]):
   with self.assertRaises(Exception):self.run_operation()
  self.assertEqual(self.f.f.state(),{'routes':0,'approvals':0,'publications':0,'contexts':0})
 def test_postimage_change_blocks_exact_rollback(self):
  r,c=self.run_operation()
  self.db.sql("UPDATE platform_orders SET status='intervening' WHERE id="+str(self.f.f.ids[0]))
  with self.assertRaises(Exception):self.run_operation('rollback',c.path,r['receipt_sha256'])
  self.assertEqual(self.f.f.state(),{'routes':1,'approvals':158,'publications':158,'contexts':158})

if __name__=='__main__':
 names=[n for n in PlanningTests.__dict__ if n.startswith('test_')]+['test_stop_before_decision_aborts','test_lost_commit_ack_is_unknown_and_not_retried']
 suite=unittest.TestSuite(PlanningTests(n) for n in names)
 result=unittest.TextTestRunner(verbosity=2).run(suite)
 raise SystemExit(not result.wasSuccessful())
