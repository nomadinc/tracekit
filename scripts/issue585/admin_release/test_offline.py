"""Synthetic PostgreSQL 17 only; never reads production credentials/configuration."""
import datetime,json,os,subprocess,sys,time,unittest,uuid
from pathlib import Path
from unittest.mock import patch
HERE=Path(__file__).resolve().parent
sys.path[:0]=[str(HERE),str(HERE.parent/'production'),str(HERE.parent/'controller'),str(HERE.parent/'grant1'),str(HERE.parent)]
import private_operation as k
from test_permissions import GrantTests
from builder import build
from operation import execute,plan_digest,CONTRACT
from decision import AdministratorDecision,RemoteLedger
from ledger import Ledger
from authorization import canonical,sha
from backend_identity import application_name
from execution_artifact import verify as verify_execution

class OfflineTests(unittest.TestCase):
 @classmethod
 def setUpClass(cls):GrantTests.setUpClass()
 @classmethod
 def tearDownClass(cls):GrantTests.tearDownClass()
 def setUp(self):
  self.f=GrantTests();self.f.setUp();self.root=self.f.work
  self.forward=datetime.datetime.now(datetime.timezone.utc).isoformat().replace('+00:00','Z')
  self.package=self.root/'candidate';build(self.package,self.forward)
  self.db=self.f.local('postgres');self.control=self.f.local('postgres');self.f.sessions.extend([self.db,self.control])
  self.raw=canonical({'guards':self.f.f.guards,'verified_orders':158,'verified_people':155,'excluded_count':87})
  self.context={'package':str(self.package),'authorization_sha256':'b'*64,'binding':{'stop_path':str(self.root/'STOP')},'authority':{'window_start':self.forward,'window_end':(datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(minutes=5)).isoformat(),'forward_from':self.forward,'execution_sql_sha256':sha((self.package/'admin_release/guarded-apply.sql').read_bytes()),'cohort_sha256':sha(self.raw)},'grant':{'nonce':uuid.uuid4().hex*2,'authority_sha256':'a'*64,'action':'publish'}}
  self.context['grant']['plan_sha256']=plan_digest(self.context,self.raw)
  self.db.sql('SET application_name='+k.literal(application_name(self.context['grant']['nonce'],self.context['authorization_sha256'])))
  self.ledger=Ledger(self.root/'decision.sqlite')
 def tearDown(self):self.ledger.close();self.f.tearDown()
 def run_operation(self,action='publish',prior=None,receipt=None,target=None,hook=None,db=None):
  g=self.context['grant'];g.update(action=action,nonce=uuid.uuid4().hex*2)
  if receipt:g['receipt_sha256']=receipt
  if target:g['target_action']=target
  session=db or self.db
  session.sql('SET application_name='+k.literal(application_name(g['nonce'],self.context['authorization_sha256'])))
  custody=k.PrivateCustody(self.root/uuid.uuid4().hex);deadline=time.monotonic()+60
  service=AdministratorDecision(self.ledger,self.context,custody.path,self.control,k,lambda d:None,deadline,lambda p:Path(p).read_bytes())
  remote=RemoteLedger(None,custody,self.context,os.getuid())
  def invoke(method,body):
   if hook:hook(method,body)
   return service.handle(method,body)
  remote.invoke=invoke
  return execute(session,self.context,k,custody,remote,self.raw,deadline,lambda d:None,prior),custody
 def test_publication_replay_reconcile_exact_rollback(self):
  result,c=self.run_operation();self.assertEqual(result['records'],475);self.assertEqual(self.f.f.state()['publications'],158)
  self.assertEqual(self.db.value("SELECT to_jsonb(forward_from::text) FROM tracekit_context_publication_routes"),self.db.value('SELECT to_jsonb('+k.literal(self.forward)+'::timestamptz::text)'))
  receipt=result['receipt_sha256']
  # A completed nonce is never dispatched again. Explicit signed reconciliation
  # is the idempotent response, rather than replaying historical mutation SQL.
  binding=self.ledger.status(self.context['grant']['nonce'])['binding']
  with self.assertRaisesRegex(Exception,'duplicate_no_retry'):self.ledger.register(binding)
  r,_=self.run_operation('reconcile',c.path,receipt);self.assertEqual(r['database_writes'],0);self.assertEqual(r['status'],'RECONCILED_COMMITTED')
  rb,rc=self.run_operation('rollback',c.path,receipt);self.assertEqual(rb['restored_orders'],158);self.assertEqual(len(json.loads((rc.path/'rollback-records.json').read_bytes())),475);self.assertEqual(self.f.f.state(),{'routes':1,'approvals':0,'publications':0,'contexts':0})
 def test_revocation_before_decision_aborts_complete_plan(self):
  def hook(method,body):
   if method=='decide':
    self.assertEqual(self.db.value('SELECT to_jsonb(count(*)) FROM tracekit_published_orders'),158)
    self.ledger.revoke(self.context['grant']['nonce'])
  with self.assertRaises(Exception):self.run_operation(hook=hook)
  self.f.f.empty()
 def test_stop_before_decision_aborts(self):
  def hook(method,body):
   if method=='decide':self.ledger.stop()
  with self.assertRaises(Exception):self.run_operation(hook=hook)
  self.f.f.empty()
 def test_expiry_before_decision_aborts(self):
  def hook(method,body):
   if method=='decide':self.ledger.clock=lambda:time.time()+1000
  with self.assertRaises(Exception):self.run_operation(hook=hook)
  self.f.f.empty()
 def test_late_revocation_is_reported_too_late(self):
  late=[]
  def hook(method,body):
   if method=='dispatch':late.append(self.ledger.revoke(self.context['grant']['nonce']))
  r,_=self.run_operation(hook=hook);self.assertEqual(r['status'],'COMMITTED');self.assertEqual(late[0]['disposition'],'TOO_LATE_OR_UNKNOWN')
 def test_lost_commit_ack_is_unknown_and_not_retried(self):
  original=self.db.sql;commits=[]
  def sql(statement):
   result=original(statement)
   if statement.strip().upper()=='COMMIT':commits.append(1);raise OSError('synthetic_lost_ack')
   return result
  with patch.object(self.db,'sql',side_effect=sql):
   with self.assertRaisesRegex(Exception,'COMMIT_UNKNOWN_NO_RETRY'):self.run_operation()
  self.assertEqual(len(commits),1);self.assertEqual(self.f.f.state()['publications'],158)
  self.assertEqual(self.ledger.status(self.context['grant']['nonce'])['state'],'UNKNOWN')
 def test_forged_dispatch_never_sends_commit(self):
  def hook(method,body):
   if method=='dispatch':body['decision_sha256']='f'*64
  with self.assertRaisesRegex(Exception,'COMMIT_UNKNOWN_NO_RETRY'):self.run_operation(hook=hook)
  self.f.f.empty()
 def test_fixed_request_methods_and_default_cli(self):
  service=AdministratorDecision(self.ledger,self.context,self.root,self.control,k,lambda d:None,time.monotonic()+20,lambda p:Path(p).read_bytes())
  for command in ('sql','COMMIT','connection','credentials','arbitrary'):
   with self.assertRaisesRegex(Exception,'FIXED_METHODS_ONLY'):service.handle(command,{})
  p=subprocess.run([sys.executable,'-I',str(HERE/'cli.py'),'inspect'],capture_output=True,text=True)
  self.assertEqual(p.returncode,0);self.assertFalse(json.loads(p.stdout)['enabled'])
  p=subprocess.run([sys.executable,'-I',str(HERE/'cli.py'),'supervise'],capture_output=True,text=True)
  self.assertNotEqual(p.returncode,0);self.assertEqual(json.loads(p.stdout)['status'],'BLOCKED_OR_UNKNOWN')
 def test_catalog_executes_as_ordinary_admin_and_denies_local_transport(self):
  r=self.db.value((HERE/'catalog.sql').read_text())
  self.assertTrue(r['ordinary_trusted_admin']);self.assertTrue(r['publisher_body']);self.assertTrue(r['inactive_roles'])
  self.assertTrue(r['publication_rls']);self.assertTrue(r['obsolete_cli_absent'])
  self.assertFalse(r['ssl']) # Unix socket evidence is never production TLS proof.
 def test_stale_future_unauthorized_or_artifact_mismatched_cutoffs_rejected(self):
  original=self.context['authority'].copy()
  for bad in ('2026-12-18T09:00:00Z',(datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(hours=1)).isoformat().replace('+00:00','Z')):
   self.context['authority']['forward_from']=bad
   with self.assertRaisesRegex(Exception,'STALE_OR_FUTURE_PUBLICATION_CUTOFF'):verify_execution(self.context,time.time())
  self.context['authority']=original.copy();self.context['authority']['execution_sql_sha256']='f'*64
  with self.assertRaisesRegex(Exception,'EXECUTION_CUTOFF_OR_SQL_MISMATCH'):verify_execution(self.context,time.time())
  self.context['authority']=original.copy()
  self.context['authority']['forward_from']=(datetime.datetime.fromisoformat(self.forward.replace('Z','+00:00'))-datetime.timedelta(seconds=1)).isoformat().replace('+00:00','Z')
  with self.assertRaisesRegex(Exception,'EXECUTION_CUTOFF_OR_SQL_MISMATCH'):verify_execution(self.context,time.time())
  self.context['authority']=original
  self.context['grant']['plan_sha256']='e'*64
  with self.assertRaisesRegex(Exception,'PLAN_MISMATCH'):self.run_operation()
  self.f.f.empty()

if __name__=='__main__':unittest.main(defaultTest='OfflineTests',verbosity=2)
