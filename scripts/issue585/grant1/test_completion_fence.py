"""R01 reproduction ONLY: asserts observed defect, not security acceptance.
Explicit disposable PostgreSQL17 socket fixture, no production transport.
"""
import datetime as dt,hashlib,json,re,unittest
from pathlib import Path
from test_permissions import GrantTests,HERE,ROOT,ROLE,k

EVIDENCE=ROOT/'docs/operations/issue-585/grant1/evidence'
class CompletionTests(GrantTests):
 reports=[]
 @classmethod
 def tearDownClass(cls):
  super().tearDownClass()
  report={'purpose':'G2-P01-R01 defect reproduction; NOT a fixed guard','replacement_guard_implemented':False,'production_operations':0,'cases':cls.reports}
  (EVIDENCE/'r01-results.json').write_text(json.dumps(report,indent=2,sort_keys=True)+'\n')
 def poststate(self):
  return self.db.value("SELECT jsonb_build_object('orders_in_context',(SELECT count(*) FROM platform_orders WHERE business_context_id='stem-labs-8f6bb14b'),'approvals',(SELECT count(*) FROM tracekit_historical_publication_approvals),'publications',(SELECT count(*) FROM tracekit_published_orders),'people',(SELECT count(DISTINCT person_id) FROM tracekit_published_orders),'routes',(SELECT count(*) FROM tracekit_context_publication_routes),'enabled_routes',(SELECT count(*) FROM tracekit_context_publication_routes WHERE enabled),'consumed_transitions',(SELECT count(*) FROM tracekit_issue585_lock.mutation_uses))")
 def full_plan(self,expire=False):
  self.stage2();records=self.preview_records();s,r=self.direct_permit(records)
  if expire:
   # Finalize the protected fixture permit deadline BEFORE the first mutation.
   # No changes to the permit deadline follow full execution/early validation.
   self.db.sql("UPDATE tracekit_issue585_lock.permits SET valid_until=clock_timestamp()+interval '6seconds' WHERE backend_pid="+str(r['backend_pid']))
  s.sql('CREATE TEMP TABLE issue585_guard ON COMMIT DROP AS SELECT value g FROM jsonb_array_elements('+k.literal(k.encoded(self.f.guards).decode())+'::jsonb); CREATE TEMP TABLE issue585_rollback ON COMMIT DROP AS SELECT o.id,to_jsonb(o) order_before,NULL::jsonb order_after FROM public.platform_orders o')
  s.sql((HERE.parent/'guarded-apply.sql').read_text())
  captured=k.capture(s);k.validate_records(captured,self.f.guards)
  self.assertEqual(len(captured),475)
  consumed=s.value('SELECT to_jsonb(count(*)) FROM platform_orders WHERE business_context_id IS NOT NULL');self.assertEqual(consumed,158)
  counts=self.db.value('SELECT jsonb_build_object(\'planned\',jsonb_array_length(transitions)) FROM tracekit_issue585_lock.mutation_plans WHERE backend_pid='+str(r['backend_pid']))
  self.assertEqual(counts['planned'],476)
  # Count-only test instrumentation observes private uncommitted consumption;
  # no authority writes, no modification to the candidate guard or production DDL.
  self.db.sql("CREATE FUNCTION public.r01_fixture_consumed() RETURNS bigint LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$ SELECT count(*) FROM tracekit_issue585_lock.mutation_uses WHERE backend_pid=pg_backend_pid() AND transaction_id=pg_current_xact_id() $$; REVOKE ALL ON FUNCTION public.r01_fixture_consumed() FROM PUBLIC; GRANT EXECUTE ON FUNCTION public.r01_fixture_consumed() TO "+ROLE)
  self.assertEqual(s.value('SELECT to_jsonb(public.r01_fixture_consumed())'),476)
  custody=k.PrivateCustody(self.work/'r01-private-capture');receipt=custody.seal(captured,self.f.guards,'candidate-row')
  return s,r,receipt,custody
 def run_case(self,name,early,change,expect_committed):
  s,r,receipt,custody=self.full_plan(expire=change=='expire')
  before=self.poststate();self.assertEqual(before['publications'],0)
  control='not_requested'
  if early:
   reply=s.sql('SET CONSTRAINTS ALL IMMEDIATE;\n\\echo EARLY_SQLSTATE :SQLSTATE\n')
   self.assertIn('EARLY_SQLSTATE 00000',reply);control='00000'
  issuer=self.login('tracekit_issue585_permit_operator');issuer.sql('SET ROLE tracekit_issue585_permit_writer')
  where=' WHERE backend_pid='+str(r['backend_pid'])+' AND transaction_id='+k.literal(r['transaction_id'])+'::xid8'
  if change=='revoke':issuer.sql('UPDATE tracekit_issue585_lock.permits SET active=false'+where)
  if change=='expire':
   # Let the already-issued protected deadline expire naturally. No caller GUC,
   # issuer rewrite or admin deadline change after mutation/early validation.
   self.db.sql("SELECT pg_sleep(greatest(0,extract(epoch FROM valid_until-clock_timestamp()))+0.02) FROM tracekit_issue585_lock.permits"+where)
  permit=self.db.value("SELECT jsonb_build_object('active',active,'expired',clock_timestamp()>=valid_until,'action',action,'backend_pid',backend_pid,'backend_start',backend_start,'transaction_id',transaction_id::text,'plan_entries',(SELECT jsonb_array_length(transitions) FROM tracekit_issue585_lock.mutation_plans m WHERE m.backend_pid=p.backend_pid AND m.transaction_id=p.transaction_id)) FROM tracekit_issue585_lock.permits p"+where)
  if change=='revoke':self.assertFalse(permit['active'])
  if change=='expire':self.assertTrue(permit['expired'])
  try:
   reply=s.sql('COMMIT;\n\\echo COMMIT_SQLSTATE :SQLSTATE\n');self.assertIn('COMMIT_SQLSTATE 00000',reply)
   state='00000';committed=True
  except k.OperationError:
   states=re.findall(r'ERROR:\s+([0-9A-Z]{5})',s.error_path.read_text());self.assertTrue(states);state=states[-1];committed=False
  self.assertEqual(committed,expect_committed)
  after=self.poststate()
  if committed:
   self.assertEqual(after,{'orders_in_context':158,'approvals':158,'publications':158,'people':155,'routes':1,'enabled_routes':1,'consumed_transitions':476})
  else:
   self.assertEqual(state,'42501');self.assertEqual(after,{'orders_in_context':0,'approvals':0,'publications':0,'people':0,'routes':0,'enabled_routes':0,'consumed_transitions':0})
  result={'case':name,'session_user':ROLE,'server_version_num':self.db.value("SELECT to_jsonb(current_setting('server_version_num'))"),'early_constraint_sqlstate':control,'permit_before_commit':permit,'commit_sqlstate':state,'commit_succeeded':committed,'expected_security_property_satisfied':not committed if change else True,'precommit_external_poststate':before,'database_poststate':after,'consumed_before_commit':476,'private_capture_records':475,'private_receipt_sha256':receipt,'receipt_file_sha256':hashlib.sha256((custody.path/'private-records.json').read_bytes()).hexdigest()}
  custody.write('r01-observed-outcome.json',k.encoded(result));self.reports.append(result)
 def test_r01_full_plan_successful_commit(self):self.run_case('full_plan_success',False,None,True)
 def test_r01_early_validation_then_revocation_commits_defect(self):self.run_case('early_validation_then_revocation',True,'revoke',True)
 def test_r01_early_validation_then_expiry_commits_defect(self):self.run_case('early_validation_then_expiry',True,'expire',True)
 def test_r01_full_plan_normal_revocation_rejected(self):self.run_case('normal_full_plan_revocation',False,'revoke',False)
 def test_r01_full_plan_normal_expiry_rejected(self):self.run_case('normal_full_plan_expiry',False,'expire',False)
 def test_r01_unauthorized_trigger_disable_and_replication_bypass(self):
  self.stage2();s=self.login();self.rejected(s,'ALTER TABLE public.platform_orders DISABLE TRIGGER issue585_mutation_guard')
  s=self.login();self.rejected(s,"SET session_replication_role='replica'")
  after=self.poststate();self.assertEqual(after['publications'],0);self.assertEqual(after['orders_in_context'],0)
  self.reports.append({'case':'unauthorized_trigger_disable_and_replication_bypass','sqlstates':['42501','42501'],'database_poststate':after,'replacement_guard_tested':False})
 def test_r01_publication_rollback_replay_reconcile_preserved(self):
  self.test_full_nonprivileged_publication_475_capture_and_rollback()
  after=self.poststate();self.assertEqual(after['orders_in_context'],0);self.assertEqual(after['approvals'],0);self.assertEqual(after['publications'],0);self.assertEqual(after['routes'],1);self.assertEqual(after['enabled_routes'],0)
  self.reports.append({'case':'unchanged_publication_rollback_replay_reconcile','orders':158,'people':155,'captures':475,'rollback_records':475,'idempotent_replays':158,'reconciliation_writes':0,'database_poststate':after})
if __name__=='__main__':
 names=[n for n in unittest.defaultTestLoader.getTestCaseNames(CompletionTests) if n.startswith('test_r01_')]
 suite=unittest.TestSuite(CompletionTests(n) for n in names)
 result=unittest.TextTestRunner(verbosity=2).run(suite)
 raise SystemExit(0 if result.wasSuccessful() else 1)
