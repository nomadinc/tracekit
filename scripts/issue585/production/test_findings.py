"""Bounded A01/A03 native permission tests; synthetic private cluster only."""
import json, os, queue, subprocess, sys, threading, unittest, uuid
from pathlib import Path
from unittest.mock import patch
HERE=Path(__file__).resolve().parent
sys.path[:0]=[str(HERE),str(HERE.parent)]
import private_operation as kernel
import test_private_operation as fixture
from transport import validate_preflight
from authorization import Denied

class Findings(unittest.TestCase):
    @classmethod
    def setUpClass(cls):fixture.NativeOperationTests.setUpClass()
    def setUp(self):
        self.f=fixture.NativeOperationTests();self.f.setUp();self.db=self.f.db
        self.role='issue585_login_'+uuid.uuid4().hex[:12];self.group=self.role+'_group'
        self.db.sql('CREATE ROLE '+self.role+' LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB NOREPLICATION; CREATE ROLE '+self.group+' NOLOGIN')
        self.db.sql('GRANT CONNECT,TEMP ON DATABASE issue585_ops TO '+self.role+'; GRANT USAGE ON SCHEMA public TO '+self.role)
        self.sources=kernel.TABLES[:7]+['tracekit_business_contexts','commerce_provider_connections','commerce_provider_accounts']
        columns=['business_context_id','last_seen_at','last_seen_at','last_seen_at','observed_at','completed_at','enabled','status','status','status']
        for t,c in zip(self.sources,columns):
            self.db.sql('ALTER TABLE public.'+t+' ADD COLUMN IF NOT EXISTS '+c+' text')
            self.db.sql('GRANT SELECT,UPDATE('+c+') ON public.'+t+' TO '+self.role)
        self.db.sql('GRANT SELECT,INSERT,UPDATE ON tracekit_context_publication_routes TO '+self.role+'; GRANT SELECT,INSERT,DELETE ON tracekit_historical_publication_approvals,tracekit_published_orders TO '+self.role)
        self.db.sql('GRANT EXECUTE ON FUNCTION public.tracekit_publish_commerce_order(uuid,uuid,uuid,uuid,uuid) TO '+self.role)
        self.maintain()
    def maintain(self):self.db.sql('GRANT MAINTAIN ON '+','.join(kernel.TABLES[:7])+' TO '+self.role)
    def login(self):
        # The accepted private-cluster constructor supplies all endpoint controls.
        # Only its psql argv is extended with this disposable LOGIN identity.
        original=subprocess.Popen
        def spawn(argv,**kwargs):return original(argv+['-U',self.role],**kwargs)
        with patch.object(kernel.subprocess,'Popen',side_effect=spawn):s=self.f.session()
        self.assertEqual(s.value('SELECT to_jsonb(session_user)'),self.role)
        return s
    def tearDown(self):
        self.f.tearDown()
        s=kernel.LocalSession(fixture.SOCKET,'issue585_ops',self.f.work/(uuid.uuid4().hex+'.stderr'))
        try:s.sql('DROP OWNED BY '+self.role+','+self.group+'; DROP ROLE '+self.role+','+self.group)
        finally:s.close()
    def test_complete_candidate_lock_with_column_updates_and_table_maintain(self):
        s=self.login();s.sql('BEGIN');kernel.lock_sources(s,self.f.guards,'candidate-row')
        for table in kernel.TABLES[:7]:
            self.assertFalse(s.value("SELECT to_jsonb(has_table_privilege(current_user,'"+table+"','UPDATE'))"))
        observation=s.value((HERE/'catalog.sql').read_text())
        self.assertTrue(observation['table_lock_permissions']);self.assertTrue(observation['lock_permissions']);self.assertTrue(observation['publication_permissions']);self.assertEqual(observation['privileged_roles'],[]);s.sql('ROLLBACK')
    def test_missing_table_lock_permission_rejected(self):
        self.db.sql('REVOKE MAINTAIN ON people FROM '+self.role)
        s=self.login();self.assertFalse(s.value((HERE/'catalog.sql').read_text())['table_lock_permissions']);s.sql('BEGIN')
        with self.assertRaises(kernel.OperationError):kernel.lock_sources(s,self.f.guards,'candidate-row')
        self.assertIn('42501',s.error_path.read_text())
    def test_missing_row_column_permission_rejected(self):
        self.db.sql('REVOKE UPDATE(last_seen_at) ON people FROM '+self.role)
        s=self.login();self.assertFalse(s.value((HERE/'catalog.sql').read_text())['lock_permissions']);s.sql('BEGIN')
        with self.assertRaises(kernel.OperationError):kernel.lock_sources(s,self.f.guards,'candidate-row')
        self.assertIn('42501',s.error_path.read_text())
    def test_inherited_predefined_roles_rejected(self):
        for role in ['pg_read_all_data','pg_write_all_data','pg_maintain']:
            with self.subTest(role=role):
                self.db.sql('GRANT '+role+' TO '+self.group+'; GRANT '+self.group+' TO '+self.role)
                s=self.login();o=s.value((HERE/'catalog.sql').read_text());self.assertIn(role,o['privileged_roles'])
                # Isolate the role gate from fixture-only plaintext/RLS mismatches.
                o.update(database='postgres',session_user=self.role,current_user=self.role,origin=True,row_security=True,tls=True,scope_matches=True,table_lock_permissions=True,lock_permissions=True,publication_permissions=True)
                with self.assertRaisesRegex(Denied,'privileged_or_rls'):validate_preflight(o,{'binding':{'database_role':self.role},'grant':{'nonce':'a'*64}})
                s.close();self.db.sql('REVOKE '+role+' FROM '+self.group)

if __name__=='__main__':unittest.main(verbosity=2)
