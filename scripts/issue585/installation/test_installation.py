"""Exact fixture plus ordinary-postgres installation/role negatives; native only."""
import json,os,subprocess,sys,unittest,uuid
from pathlib import Path
ROOT=Path(__file__).resolve().parents[3];HERE=ROOT/'scripts/issue585/controller'
sys.path[:0]=[str(HERE),str(ROOT/'scripts/issue585/grant1'),str(ROOT/'scripts/issue585/production')]
import test_controller as c
from test_permissions import GrantTests,ROLE,k
BASE=ROOT/'docs/operations/issue-585/installation'
def stage(self):
 self.psql_file(BASE/'install-postgres.sql')
 from render_permissions import render
 for n,s in zip(['source.sql','pub.sql'],render(self.f.guards)):
  p=self.work/n;p.write_text(s);self.psql_file(p)
class BoundaryTests(GrantTests):
 def test_ordinary_install_exact_owner_and_no_assumption(self):
  stage(self);s=self.login();self.assertTrue(s.value((ROOT/'scripts/issue585/production/lock-broker-catalog.sql').read_text())['valid'])
  graph=self.db.value("SELECT jsonb_agg(jsonb_build_object('role',pg_get_userbyid(roleid),'member',pg_get_userbyid(member),'grantor',pg_get_userbyid(grantor),'admin',admin_option,'inherit',inherit_option,'set',set_option)) FROM pg_auth_members WHERE roleid='tracekit_issue585_lock_owner'::regrole")
  self.assertEqual(len(graph),1);self.assertEqual(graph[0]['member'],'postgres');self.assertTrue(graph[0]['admin']);self.assertFalse(graph[0]['inherit']);self.assertFalse(graph[0]['set'])
  self.assertFalse(self.db.value("SELECT to_jsonb(pg_has_role('postgres','tracekit_issue585_lock_owner','SET'))"))
  self.assertFalse(self.db.value("SELECT to_jsonb(pg_has_role('postgres','tracekit_issue585_lock_owner','USAGE'))"))
  denied=self.work/'set-denied.sql';denied.write_text('SET ROLE tracekit_issue585_lock_owner;\n');self.psql_file(denied,expect=3)
  for table in k.TABLES:self.assertFalse(self.db.value("SELECT to_jsonb(has_any_column_privilege('tracekit_issue585_lock_owner','public."+table+"','SELECT,INSERT,UPDATE,REFERENCES'))"))
  self.assertEqual(self.db.value("SELECT to_jsonb(pg_get_userbyid(proowner)) FROM pg_proc WHERE oid='tracekit_issue585_lock.acquire()'::regprocedure"),'tracekit_issue585_lock_owner')
  self.assertEqual(self.db.value("SELECT to_jsonb(pg_get_userbyid(proowner)) FROM pg_proc WHERE oid='tracekit_issue585_lock.controller_complete()'::regprocedure"),'postgres')
 def test_unexpected_direct_transitive_and_role_flags_rejected(self):
  from render import BOUNDARY
  stage(self);s=self.login()
  cases=["CREATE ROLE boundary_intruder; GRANT tracekit_issue585_lock_owner TO boundary_intruder", "CREATE ROLE boundary_intruder; GRANT postgres TO boundary_intruder", "GRANT pg_read_all_data TO tracekit_issue585_release", "GRANT tracekit_issue585_release TO tracekit_issue585_permit_operator", "ALTER ROLE tracekit_issue585_lock_owner LOGIN", "REVOKE tracekit_issue585_permit_writer FROM tracekit_issue585_permit_operator GRANTED BY postgres"]
  for sql in cases:
   with self.subTest(case=sql.split(';')[0]):
    self.db.sql('BEGIN; '+sql)
    self.assertFalse(self.db.value('SELECT to_jsonb('+BOUNDARY+')'))
    # Catalog on same uncommitted transaction: session_user differs, inspect the
    # exact boundary predicate directly; commit graph drift then runtime below.
    self.db.sql('ROLLBACK')
  self.db.sql('CREATE ROLE boundary_intruder; GRANT postgres TO boundary_intruder')
  try:self.assertFalse(s.value((ROOT/'scripts/issue585/production/lock-broker-catalog.sql').read_text())['valid'])
  finally:self.db.sql('DROP ROLE boundary_intruder')
 def test_atomic_failure_after_transfer_and_after_guard(self):
  raw=(BASE/'install-postgres.sql').read_text()
  for point in ['ALTER FUNCTION tracekit_issue585_lock.acquire() OWNER TO tracekit_issue585_lock_owner;', 'GRANT EXECUTE ON FUNCTION tracekit_issue585_lock.controller_complete() TO tracekit_issue585_release;']:
   body=raw.replace(point,point+'\nSELECT 1/0;');path=self.work/(uuid.uuid4().hex+'.sql');path.write_text(body);self.psql_file(path,expect=3)
   self.assertEqual(self.db.sql("SELECT nspname FROM pg_namespace WHERE nspname='tracekit_issue585_lock'"),[])
   edges=self.db.value("SELECT jsonb_agg(jsonb_build_object('grantor',grantor,'admin',admin_option,'set',set_option,'inherit',inherit_option)) FROM pg_auth_members WHERE roleid='tracekit_issue585_lock_owner'::regrole AND member='postgres'::regrole")
   self.assertEqual(edges,[{'grantor':'10','admin':True,'set':False,'inherit':False}])
 def test_installer_rejects_runtime_identity_and_bad_initial_membership(self):
  self.db.sql('ALTER ROLE tracekit_issue585_release LOGIN');self.psql_file(BASE/'install-postgres.sql',expect=3,user=ROLE)
  self.db.sql('CREATE ROLE boundary_intruder; GRANT tracekit_issue585_lock_owner TO boundary_intruder')
  try:self.psql_file(BASE/'install-postgres.sql',expect=3)
  finally:self.db.sql('DROP ROLE boundary_intruder')
  self.assertEqual(self.db.sql("SELECT nspname FROM pg_namespace WHERE nspname='tracekit_issue585_lock'"),[])
if __name__=='__main__':
 # Re-execute only affected accepted controller cases against the ordinary
 # installer. Protocol code/tests are reused byte-identically.
 c.NativeControllerTests.stage2=stage
 suite=unittest.TestSuite([unittest.defaultTestLoader.loadTestsFromTestCase(BoundaryTests)])
 # Exclude inherited unrelated Grant1 tests.
 suite=unittest.TestSuite(BoundaryTests(n) for n in ['test_ordinary_install_exact_owner_and_no_assumption','test_unexpected_direct_transitive_and_role_flags_rejected','test_atomic_failure_after_transfer_and_after_guard','test_installer_rejects_runtime_identity_and_bad_initial_membership'])
 names=[n for n in unittest.defaultTestLoader.getTestCaseNames(c.NativeControllerTests) if n.startswith('test_native_')]
 suite.addTests(c.NativeControllerTests(n) for n in names)
 result=unittest.TextTestRunner(verbosity=2).run(suite);raise SystemExit(0 if result.wasSuccessful() else 1)
