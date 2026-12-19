"""New adapter-only PostgreSQL tests, not a rerun of accepted kernel suite."""
import copy
import datetime as dt
import json
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE));sys.path.insert(0,str(HERE.parent))
import private_operation as kernel
import test_private_operation as fixture_module
BASE=fixture_module.BASE
from build_package import build
from engine import publish,restore_or_reconcile
from authorization import Denied,sha
from supervisor import supervise

class AdapterNativeTests(unittest.TestCase):
    measurements={}
    @classmethod
    def setUpClass(cls):fixture_module.NativeOperationTests.setUpClass()
    def setUp(self):
        self.fixture=fixture_module.NativeOperationTests(methodName='test_01_dry_run_captures_475_without_committing');self.fixture.setUp();self.db=self.fixture.db
        self.work=Path(tempfile.mkdtemp(prefix='production-adapter-',dir=BASE));os.chmod(self.work,0o700)
        self.package=self.work/'package';build(self.package)
        self.body=kernel.encoded({'guards':self.fixture.guards,'verified_orders':158,'verified_people':155,'excluded_count':87})
        (self.package/'cohort/current-cohort.json').write_bytes(self.body) # explicit synthetic harness; real authorize() rejects this checksum
        self.context={'binding':{'stop_path':str(self.work/'STOP')},'authority':{'cohort_sha256':sha(self.body),'window_end':(dt.datetime.now(dt.timezone.utc)+dt.timedelta(minutes=5)).isoformat()},'grant':{'action':'publish','authority_sha256':'a'*64},'authorization_sha256':'d'*64,'package':str(self.package)}
        self.deadline=time.monotonic()+60
        # This existing owner-session fixture isolates capture/CAS from the new
        # A01 privilege boundary. Real LOGIN/broker/permit/RLS coverage lives in
        # test_lock_broker.py; no production bypass is introduced.
        boundary=patch('engine.lock_sources',side_effect=lambda db,guards,context,k,c,check:k.lock_sources(db,guards,'candidate-row'))
        boundary.start();self.addCleanup(boundary.stop)
    def tearDown(self):self.fixture.tearDown()
    def custody(self):return self.fixture.custody()
    def check(self,db):
        # Compile/execute actual production catalog SELECT on fixture. It must reject
        # this superuser/plaintext local session in the real preflight validator.
        observation=db.value((HERE/'catalog.sql').read_text());self.assertTrue(observation['privileged_roles']);return observation
    def test_capture_commit_then_adapter_rollback(self):
        c=self.custody();result=publish(self.db,self.context,kernel,c,self.body,self.deadline,self.check)
        self.assertEqual(result['records'],475);self.assertEqual(self.fixture.state()['publications'],158)
        self.context['grant'].update(action='rollback',receipt_sha256=result['receipt_sha256'],prior_authority_sha256='a'*64)
        result=restore_or_reconcile(self.db,self.context,kernel,self.custody(),c.path,self.deadline,self.check)
        self.assertEqual(result['status'],'ROLLBACK_COMMITTED');self.assertEqual(self.fixture.state()['contexts'],0)
    def test_deadline_rejects_before_mutation(self):
        with self.assertRaisesRegex(Denied,'deadline'):publish(self.db,self.context,kernel,self.custody(),self.body,time.monotonic()-1,self.check)
        self.fixture.empty()
    def test_stop_rejects_without_mutation(self):
        (self.work/'STOP').write_text('stop')
        with self.assertRaisesRegex(Denied,'STOP'):publish(self.db,self.context,kernel,self.custody(),self.body,self.deadline,self.check)
        self.fixture.empty()
    def test_actual_role_preflight_rejects_fixture_owner(self):
        from transport import validate_preflight
        observation=self.check(self.db)
        with self.assertRaises(Denied):validate_preflight(observation,{'binding':{'database_role':'synthetic_role'},'grant':{'nonce':'a'*64}})
        self.fixture.empty()
    def test_stale_order_guard_fails_atomically(self):
        self.db.sql('UPDATE platform_orders SET status=\'changed\' WHERE id='+str(self.fixture.ids[0]))
        with self.assertRaises(kernel.OperationError):publish(self.db,self.context,kernel,self.custody(),self.body,self.deadline,self.check)
        self.db.close();self.fixture.db=self.fixture.session();self.fixture.empty()
    def test_private_capture_fault_prevents_commit(self):
        c=self.custody()
        with patch.object(c,'write',side_effect=OSError('synthetic_fault')):
            with self.assertRaises(OSError):publish(self.db,self.context,kernel,c,self.body,self.deadline,self.check)
        self.fixture.empty()
    def test_unknown_commit_ack_requires_explicit_reconciliation(self):
        c=self.custody();write=c.write
        def fail(name,data):
            if name=='outcome.json':raise OSError('synthetic_ack_fault')
            return write(name,data)
        with patch.object(c,'write',side_effect=fail):
            with self.assertRaisesRegex(Denied,'UNKNOWN_NO_RETRY'):publish(self.db,self.context,kernel,c,self.body,self.deadline,self.check)
        checksum=sha((c.path/'private-records.json').read_bytes());self.context['grant'].update(action='reconcile',receipt_sha256=checksum,prior_authority_sha256='a'*64)
        result=restore_or_reconcile(self.db,self.context,kernel,self.custody(),c.path,self.deadline,self.check)
        self.assertEqual(result['status'],'RECONCILED_COMMITTED')
    def test_supervisor_kills_real_worker_and_database_lock_releases(self):
        with open(self.work/'worker.stdout','xb') as out,open(self.work/'worker.stderr','xb') as err:
            result=supervise([sys.executable,'-B',str(HERE/'native_deadline_worker.py'),str(self.work)],1,out,err)
        self.assertTrue((self.work/'held.json').exists());self.assertEqual(result['status'],'DEADLINE_EXCEEDED_COMMIT_UNKNOWN_NO_RETRY')
        start=time.monotonic();released=False
        while time.monotonic()-start<4:
            if self.db.value('SELECT to_jsonb(pg_try_advisory_lock(582585))'):
                self.db.sql('SELECT pg_advisory_unlock(582585)');released=True;break
            time.sleep(.05)
        self.assertTrue(released);self.measurements['backend_lock_release_after_kill_ms']=round((time.monotonic()-start)*1000,3)
        self.measurements['supervised_worker_elapsed_seconds']=result['elapsed_seconds']

if __name__=='__main__':
    result=unittest.main(verbosity=2,exit=False).result
    (BASE/'adapter-summary.json').write_text(json.dumps({'tests':result.testsRun,'errors':len(result.errors),'failures':len(result.failures),'measurements':AdapterNativeTests.measurements,'production_connections':0,'fixture_only':True},indent=2)+'\n')
    raise SystemExit(0 if result.wasSuccessful() else 1)
