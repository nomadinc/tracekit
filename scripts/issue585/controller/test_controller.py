import copy,datetime as dt,json,multiprocessing,os,signal,socket,subprocess,sys,tempfile,time,unittest,uuid
from pathlib import Path
from unittest.mock import patch
HERE=Path(__file__).resolve().parent;ROOT=HERE.parents[2]
sys.path[:0]=[str(HERE),str(HERE.parent/'grant1'),str(HERE.parent/'production'),str(HERE.parent)]
from ledger import Ledger,Denied,canonical,sha
from protocol import envelope,validate,call,serve_many
def crash_ledger(path,phase):
 l=Ledger(path);b={'nonce':'c'*64,'authorization_sha256':'a'*64,'expires_at':time.time()+30};l.register(b)
 def facts(b,r):
  if phase=='in_transaction':l._audit(b['nonce'],'UNCOMMITTED_TEST',{});os._exit(73)
  return {'valid':True,'stop_clear':True}
 d=l.decide(b['nonce'],'b'*64,facts)
 if phase=='dispatched':l.dispatch(b['nonce'],d['decision_sha256'])
 os._exit(73)
class LedgerTests(unittest.TestCase):
 def setUp(self):self.tmp=tempfile.TemporaryDirectory(dir='/private/tmp');self.root=Path(self.tmp.name);self.root.chmod(0o700);self.l=Ledger(self.root/'ledger')
 def tearDown(self):self.l.close();self.tmp.cleanup()
 def binding(self):return {'nonce':'c'*64,'authorization_sha256':'a'*64,'expires_at':time.time()+30}
 def facts(self,b,r):return {'valid':True,'stop_clear':True}
 def test_success_and_late_revocation(self):
  b=self.binding();self.l.register(b);d=self.l.decide(b['nonce'],'b'*64,self.facts);r=self.l.revoke(b['nonce']);self.assertEqual(r['disposition'],'TOO_LATE_OR_UNKNOWN');self.l.dispatch(b['nonce'],d['decision_sha256']);self.l.outcome(b['nonce'],'COMMITTED',{});self.l.verify()
 def test_predecision_revoke_stop_expiry(self):
  for gate in ['revoke','expiry','facts','stop']:
   with self.subTest(gate=gate):
    b=self.binding();b['nonce']=sha(gate.encode());self.l.register(b)
    if gate=='revoke':self.assertEqual(self.l.revoke(b['nonce'])['disposition'],'EFFECTIVE_BEFORE_DECISION')
    if gate=='stop':self.l.stop()
    if gate=='expiry':self.l.clock=lambda:time.time()+60
    with self.assertRaises(Denied):self.l.decide(b['nonce'],'b'*64,self.facts if gate!='facts' else lambda b,r:{'valid':False,'stop_clear':True})
    self.l.clock=time.time
    if gate=='stop':break # STOP is sticky; no reset API.
 def test_duplicate_restart_and_fence(self):
  b=self.binding();self.l.register(b)
  with self.assertRaises(Denied):self.l.register(b)
  with self.assertRaises(Denied):Ledger(self.root/'ledger')
  d=self.l.decide(b['nonce'],'b'*64,self.facts);self.l.close();self.l=Ledger(self.root/'ledger')
  self.assertEqual(self.l.status(b['nonce'])['state'],'UNKNOWN')
  with self.assertRaises(Denied):self.l.dispatch(b['nonce'],d['decision_sha256'])
  with self.assertRaises(Denied):self.l.register(b)
 def test_forged_decision_duplicate_dispatch_and_audit(self):
  b=self.binding();self.l.register(b);d=self.l.decide(b['nonce'],'b'*64,self.facts)
  with self.assertRaises(Denied):self.l.dispatch(b['nonce'],'0'*64)
  self.l.dispatch(b['nonce'],d['decision_sha256'])
  with self.assertRaises(Denied):self.l.dispatch(b['nonce'],d['decision_sha256'])
  self.l.db.execute("UPDATE events SET digest=? WHERE seq=1",('f'*64,))
  with self.assertRaises(Denied):self.l.verify()
 def test_crash_atomicity_and_restart_never_reissues_decision(self):
  for phase in ['in_transaction','decided','dispatched']:
   folder=self.root/phase;folder.mkdir(mode=0o700);path=folder/'ledger';child=multiprocessing.get_context('spawn').Process(target=crash_ledger,args=(str(path),phase));child.start();child.join(5);self.assertEqual(child.exitcode,73)
   recovered=Ledger(path)
   try:
    self.assertEqual(recovered.status('c'*64)['state'],'UNKNOWN');recovered.verify()
    self.assertEqual(recovered.db.execute("SELECT count(*) FROM events WHERE event='UNCOMMITTED_TEST'").fetchone()[0],0)
    with self.assertRaises(Denied):recovered.register({'nonce':'c'*64,'authorization_sha256':'a'*64,'expires_at':time.time()+30})
   finally:recovered.close()
 def test_expiry_during_decision_and_reentrant_authority_fail_closed(self):
  b=self.binding();self.l.register(b)
  def elapsed(b,r):self.l.clock=lambda:b['expires_at']+1;return self.facts(b,r)
  with self.assertRaises(Denied):self.l.decide(b['nonce'],'b'*64,elapsed)
  self.assertEqual(self.l.status(b['nonce'])['state'],'ABORTED')
  self.l.clock=time.time;b={**b,'nonce':'d'*64};self.l.register(b)
  def reentrant(b,r):self.l.revoke(b['nonce']);return self.facts(b,r)
  with self.assertRaises(Exception):self.l.decide(b['nonce'],'b'*64,reentrant)
  self.assertEqual(self.l.status(b['nonce'])['state'],'AUTHORIZED')
 def test_fixed_api_rejects_sql_paths_transactions_and_forgery(self):
  for message in [envelope('COMMIT',{}),envelope('submit',{'action':'SET CONSTRAINTS ALL IMMEDIATE','authorization_sha256':'a'*64}),envelope('submit',{'action':'publish','authorization_sha256':'a'*64,'sql':'SELECT 1'}),envelope('submit',{'action':'publish','authorization_sha256':'../../secret'}),{**envelope('submit',{'action':'publish','authorization_sha256':'a'*64}),'checksum':'0'*64}]:
   with self.assertRaises(Denied):validate(message,{'submit'})
 def test_default_bootstrap_disabled(self):
  p=subprocess.run([sys.executable,str(HERE/'service.py'),'inspect'],capture_output=True);self.assertEqual(p.returncode,0);self.assertFalse(json.loads(p.stdout)['enabled'])
  p=subprocess.run([sys.executable,str(HERE/'service.py'),'controller'],capture_output=True);self.assertNotEqual(p.returncode,0)

# Spawned issuer uses its own ordinary permit-role connection. No publication
# session FDs/credentials are inherited via fork; fixture-only signer below.
class FixtureRegistry:
 def __init__(self,store,signers):self.store=Path(store);self.signers=Path(signers)
 def load(self,digest):
  path=self.store/digest/'context.json';raw=path.read_bytes()
  if sha(raw)!=digest:raise Denied('fixture_grant_hash')
  p=subprocess.run(['/usr/bin/ssh-keygen','-Y','verify','-f',str(self.signers),'-I','test-owner','-n','tracekit-issue585-release','-s',str(path)+'.sig'],input=raw,capture_output=True)
  if p.returncode:raise Denied('fixture_owner_signature')
  c=json.loads(raw);c['authorization_sha256']=digest;c['directory']=path.parent
  c['grant']['controller']['planned_records_sha256'] # Same fields signed as real registry.
  if sha((path.parent/'planned-records.json').read_bytes())!=c['grant']['controller']['planned_records_sha256']:raise Denied('plan_file')
  return c

def native_session(role,log):
 import private_operation as k
 from test_permissions import SOCKET
 old=subprocess.Popen
 def redirect(argv,**kwargs):
  args=list(argv);args[args.index('-d')+1]='postgres';args+=['-U',role];return old(args,**kwargs)
 with patch.object(k.subprocess,'Popen',side_effect=redirect):return k.LocalSession(SOCKET,'issue585_ops',log)
def issuer_process(store,signers,receipts,root,ready):
 from issuer import Issuer
 from authorization import private_file
 l=Ledger(Path(root)/'ledger.sqlite');db=native_session('tracekit_issue585_permit_operator',Path(root)/('db-'+uuid.uuid4().hex+'.stderr'))
 obj=Issuer(l,FixtureRegistry(store,signers),db,receipts,lambda p:Path(p).read_bytes(),lambda c:None,lambda:(Path(root)/'STOP').exists())
 def diagnose(method,body):
  try:return obj.handle(method,body)
  except Exception as e:
   with (Path(root)/'fixture-error.txt').open('a') as log:log.write(method+': '+type(e).__name__+': '+str(e)+'\n')
   raise
 serve_many([(Path(root)/'controller.sock',os.getuid(),{'prepare','decide','dispatch','outcome','status'},diagnose),(Path(root)/'control.sock',os.getuid(),{'revoke','stop'},obj.control)],ready)

def crash_controller_process(store,signers,receipts,issuerroot,digest,phase):
 from controller import Controller
 from backend_identity import application_name
 import private_operation as kernel,lock_broker
 def issue(m,b):
  if (phase=='after_capture' and m=='decide') or (phase=='after_decision' and m=='dispatch') or (phase=='after_commit' and m=='outcome'):os._exit(73)
  return call(Path(issuerroot)/'controller.sock',m,b)
 def factory(c,run):
  if phase=='before_capture':os._exit(73)
  s=native_session('tracekit_issue585_release',run/'db.stderr');s.sql('SET application_name='+kernel.literal(application_name(c['grant']['nonce'],c['authorization_sha256'])))
  class Connection:
   def sql(self,sql):
    if phase=='after_dispatch' and sql=='COMMIT':os._exit(73)
    return s.sql(sql)
   def value(self,sql):return s.value(sql)
   def close(self):s.close()
  return Connection()
 def prepare(c,custody):
  raw=(custody.path/'lock-request.json').read_bytes();ack=issue('prepare',{'authorization_sha256':c['authorization_sha256'],'request_sha256':sha(raw)});custody.write('lock-permit.json',canonical({'lock_request_sha256':ack['lock_request_sha256']}))
 ctl=Controller(FixtureRegistry(store,signers),issue,factory,kernel,receipts,lambda db:None,prepare)
 with patch.object(lock_broker,'private_file',side_effect=lambda p:Path(p).read_bytes()):ctl.submit(envelope('submit',{'action':'publish','authorization_sha256':digest}))

from test_permissions import GrantTests,k,ROLE,ORG,CONN,STORE
class NativeControllerTests(GrantTests):
 reports=[]
 @classmethod
 def tearDownClass(cls):
  super().tearDownClass()
  (ROOT/'docs/operations/issue-585/controller/evidence/native-results.json').write_text(json.dumps({'synthetic_only':True,'production_host_isolation_verified':False,'cases':cls.reports},indent=2,sort_keys=True)+'\n')
 def stage2(self):
  self.psql_file(ROOT/'docs/operations/issue-585/grant1/grant2-broker-install.sql',user=self.db.value('SELECT to_jsonb(session_user)'))
  self.psql_file(ROOT/'docs/operations/issue-585/controller/install.sql',user=self.db.value('SELECT to_jsonb(session_user)'))
  from render_permissions import render
  for n,s in zip(['source.sql','pub.sql'],render(self.f.guards)):
   p=self.work/n;p.write_text(s);self.psql_file(p)
  self.psql_file(ROOT/'docs/operations/issue-585/grant1/grant2-permit-observer-proposal.sql',user=self.db.value('SELECT to_jsonb(session_user)'))
 def start_issuer(self):
  self.stage2();self.db.sql('ALTER ROLE tracekit_issue585_permit_operator LOGIN')
  self.store=self.work/'authority';self.store.mkdir(mode=0o700);self.receipts=self.work/'controller';self.receipts.mkdir(mode=0o700);self.issuerroot=self.work/'issuer';self.issuerroot.mkdir(mode=0o700)
  self.key=self.work/'owner-key';subprocess.run(['/usr/bin/ssh-keygen','-q','-t','ed25519','-N','','-f',str(self.key)],check=True)
  self.signers=self.work/'signers';self.signers.write_text('test-owner '+Path(str(self.key)+'.pub').read_text())
  ctx=multiprocessing.get_context('spawn');ready=ctx.Event();self.child=ctx.Process(target=issuer_process,args=(str(self.store),str(self.signers),str(self.receipts),str(self.issuerroot),ready));self.child.start();self.assertTrue(ready.wait(8))
 def tearDown(self):
  counts=self.db.value("SELECT jsonb_build_object('orders_in_context',(SELECT count(*) FROM platform_orders WHERE business_context_id IS NOT NULL),'approvals',(SELECT count(*) FROM tracekit_historical_publication_approvals),'publications',(SELECT count(*) FROM tracekit_published_orders),'people',(SELECT count(DISTINCT person_id) FROM tracekit_published_orders),'routes',(SELECT count(*) FROM tracekit_context_publication_routes),'enabled_routes',(SELECT count(*) FROM tracekit_context_publication_routes WHERE enabled),'transitions',(SELECT count(*) FROM tracekit_issue585_lock.mutation_uses))")
  receipts=[]
  if hasattr(self,'receipts'):
   for p in self.receipts.rglob('*'):
    if p.name in ('private-records.json','rollback-records.json','reconciliation-observations.json','issuer-decision.json'):receipts.append({'kind':p.name,'sha256':sha(p.read_bytes())})
  self.reports.append({'test':self._testMethodName,'poststate':counts,'private_receipts':receipts})
  if hasattr(self,'child'):
   self.child.terminate();self.child.join(5)
  super().tearDown()
 def issuer(self,m,b):return call(self.issuerroot/'controller.sock',m,b)
 def control(self,m,b):return call(self.issuerroot/'control.sock',m,b)
 def materialize(self,records,action='publish',nonce=None,prior=None,receipt=None):
  from build_package import build
  from mutation_plan import compile_sql
  nonce=nonce or uuid.uuid4().hex*2;package=self.work/(nonce+'-runtime');build(package)
  body=k.encoded({'guards':self.f.guards,'verified_orders':158,'verified_people':155,'excluded_count':87});(package/'cohort/current-cohort.json').write_bytes(body)
  report=self.db.value((HERE.parent/'production/lock-broker-catalog.sql').read_text())
  c={'binding':{'database_role':ROLE,'stop_path':str(self.work/'STOP'),'lock_helper_installer':'fixture managed bootstrap','lock_permit_custodian':'fixture separate issuer','lock_broker_fingerprint':report['fingerprint']},'authority':{'cohort_sha256':sha(body),'window_end':(dt.datetime.now(dt.timezone.utc)+dt.timedelta(minutes=5)).isoformat(),'deadline_seconds':60},'grant':{'nonce':nonce,'authority_sha256':'a'*64,'action':action},'manifest_sha256':'b'*64,'package':str(package)}
  if receipt:c['grant'].update(receipt_sha256=receipt,prior_authority_sha256='a'*64)
  req={'backend_pid':1,'backend_start':'2026-01-01T00:00:00Z','transaction_id':'1','authority_sha256':'a'*64,'authorization_sha256':'d'*64,'action':action}
  sql=compile_sql(records,req,action,receipt);prefix=sql.split(' INSERT INTO tracekit_issue585_lock.mutation_plans',1)[0];plan=self.db.value(prefix+" SELECT to_jsonb(encode(sha256(convert_to(rows::text,'UTF8')),'hex')) FROM plan")
  c['grant']['controller']={'contract':'issue585-trusted-controller-v1','plan_sha256':plan,'planned_records_sha256':sha(canonical(records)),'bundle_sha256':'e'*64,'guard_catalog_sha256':self.db.value((HERE/'catalog.sql').read_text().rstrip(';\n'))['fingerprint'],'postdecision_risk_accepted':True}
  if prior:c['grant']['controller']['prior_nonce']=prior
  raw=canonical(c);digest=sha(raw);folder=self.store/digest;folder.mkdir(mode=0o700);(folder/'context.json').write_bytes(raw);(folder/'planned-records.json').write_bytes(canonical(records))
  subprocess.run(['/usr/bin/ssh-keygen','-Y','sign','-f',str(self.key),'-n','tracekit-issue585-release',str(folder/'context.json')],check=True,capture_output=True)
  return digest,c
 def controller(self,hook=None,dbwrap=None):
  from controller import Controller
  from backend_identity import application_name
  self.db.sql('ALTER ROLE tracekit_issue585_release LOGIN')
  def session(c,run):
   s=native_session(ROLE,run/'db.stderr');self.sessions.append(s);s.sql('SET application_name='+k.literal(application_name(c['grant']['nonce'],c['authorization_sha256'])))
   return dbwrap(s) if dbwrap else s
  def prep(c,custody):
   raw=(custody.path/'lock-request.json').read_bytes();ack=self.issuer('prepare',{'authorization_sha256':c['authorization_sha256'],'request_sha256':sha(raw)})
   self.assertEqual(ack['lock_request_sha256'],sha(raw));custody.write('lock-permit.json',canonical({'lock_request_sha256':sha(raw)}))
  def issue(method,body):
   if hook:hook(method,body)
   return self.issuer(method,body)
  return Controller(FixtureRegistry(self.store,self.signers),issue,session,k,self.receipts,lambda db:None,prep)
 def submit(self,ctl,digest,action='publish'):
  import lock_broker
  with patch.object(lock_broker,'private_file',side_effect=lambda p:Path(p).read_bytes()):return ctl.submit(envelope('submit',{'action':action,'authorization_sha256':digest}))
 def test_native_authorized_publication_and_exact_rollback(self):
  self.start_issuer();records=self.preview_records();digest,c=self.materialize(records);ctl=self.controller();result=self.submit(ctl,digest)
  self.assertEqual(result['records'],475);self.assertEqual(result['status'],'COMMITTED')
  replay=self.login();self.assert_replay(replay,c,[]);replay.close()
  self.assertEqual(self.issuer('status',{'nonce':c['grant']['nonce']})['state'],'COMMITTED')
  prior=self.receipts/c['grant']['nonce']/'receipt';actual=k.read_records(prior,result['receipt_sha256'])['records']
  rb,rc=self.materialize(actual,'rollback',prior=c['grant']['nonce'],receipt=result['receipt_sha256']);rolled=self.submit(ctl,rb,'rollback');self.assertEqual(rolled['records'],475)
  re,rec=self.materialize(actual,'reconcile',prior=rc['grant']['nonce'],receipt=rolled['receipt_sha256']);checked=self.submit(ctl,re,'reconcile');self.assertEqual(checked['status'],'RECONCILED_COMMITTED');self.assertEqual(checked['database_writes'],0)
  self.assertEqual(self.db.value('SELECT to_jsonb(count(*)) FROM tracekit_published_orders'),0)
  self.assertEqual(self.db.value('SELECT to_jsonb(count(*)) FROM platform_orders WHERE business_context_id IS NOT NULL'),0)
 def test_native_predecision_revocation_aborts_actual_rows(self):
  self.start_issuer();digest,c=self.materialize(self.preview_records())
  reached=[]
  def hook(method,body):
   if method=='decide':reached.append(method);self.assertEqual(self.control('revoke',{'nonce':c['grant']['nonce']})['disposition'],'EFFECTIVE_BEFORE_DECISION')
  with self.assertRaises(Denied):self.submit(self.controller(hook),digest)
  self.assertEqual(reached,['decide'])
  self.assertEqual(self.db.value('SELECT to_jsonb(count(*)) FROM tracekit_published_orders'),0)
 def test_native_postdecision_revocation_too_late_and_lost_commit_ack_unknown(self):
  self.start_issuer();digest,c=self.materialize(self.preview_records())
  class LostAck:
   def __init__(self,db):self.db=db
   def sql(self,s):
    result=self.db.sql(s)
    if s=='COMMIT':raise OSError('synthetic lost COMMIT acknowledgement')
    return result
   def value(self,s):return self.db.value(s)
   def close(self):return self.db.close()
  def hook(method,body):
   if method=='dispatch':self.assertEqual(self.control('revoke',{'nonce':c['grant']['nonce']})['disposition'],'TOO_LATE_OR_UNKNOWN')
  with self.assertRaises(Denied):self.submit(self.controller(hook,LostAck),digest)
  self.assertEqual(self.db.value('SELECT to_jsonb(count(*)) FROM tracekit_published_orders'),158)
  self.assertEqual(self.issuer('status',{'nonce':c['grant']['nonce']})['state'],'UNKNOWN')
  with self.assertRaises(FileExistsError):self.submit(self.controller(),digest)
  receipt=k.read_records(self.receipts/c['grant']['nonce']/'receipt',sha((self.receipts/c['grant']['nonce']/'receipt/private-records.json').read_bytes()))
  re,rc=self.materialize(receipt['records'],'reconcile',prior=c['grant']['nonce'],receipt=sha((self.receipts/c['grant']['nonce']/'receipt/private-records.json').read_bytes()))
  result=self.submit(self.controller(),re,'reconcile');self.assertEqual(result['database_writes'],0);self.assertEqual(result['records'],475)

 def test_native_stop_before_and_after_decision(self):
  self.start_issuer();digest,c=self.materialize(self.preview_records());reached=[]
  def hook(method,body):
   if method=='decide':reached.append(method);self.assertEqual(self.control('stop',{})['disposition'],'STOP_DURABLE')
  with self.assertRaises(Denied):self.submit(self.controller(hook),digest)
  self.assertEqual(reached,['decide']);self.assertEqual(self.db.value('SELECT to_jsonb(count(*)) FROM tracekit_published_orders'),0)
 def test_native_stop_after_decision_reports_pending(self):
  self.start_issuer();digest,c=self.materialize(self.preview_records());late=[]
  def hook(method,body):
   if method=='dispatch':late.append(self.control('stop',{}))
  result=self.submit(self.controller(hook),digest);self.assertEqual(result['status'],'COMMITTED');self.assertIn(c['grant']['nonce'],late[0]['late_or_unknown']);self.assertEqual(self.db.value('SELECT to_jsonb(count(*)) FROM tracekit_published_orders'),158)
 def test_native_expiry_before_decision_aborts_all_rows(self):
  self.start_issuer();digest,c=self.materialize(self.preview_records());reached=[]
  def hook(method,body):
   if method=='decide':
    reached.append(method);self.db.sql("UPDATE tracekit_issue585_lock.permits SET valid_until=clock_timestamp()-interval '1second'")
  with self.assertRaises(Denied):self.submit(self.controller(hook),digest)
  self.assertEqual(reached,['decide']);self.assertEqual(self.db.value('SELECT to_jsonb(count(*)) FROM tracekit_published_orders'),0)
 def test_native_expiry_after_decision_does_not_claim_rollback(self):
  self.start_issuer();digest,c=self.materialize(self.preview_records());reached=[]
  def hook(method,body):
   if method=='dispatch':reached.append(method);self.db.sql("UPDATE tracekit_issue585_lock.permits SET valid_until=clock_timestamp()-interval '1second'")
  result=self.submit(self.controller(hook),digest);self.assertEqual(reached,['dispatch']);self.assertEqual(result['status'],'COMMITTED');self.assertEqual(self.db.value('SELECT to_jsonb(count(*)) FROM tracekit_published_orders'),158)
 def test_native_concurrent_authorization_revocation_has_one_winner(self):
  import threading
  self.start_issuer();digest,c=self.materialize(self.preview_records());replies=[];threads=[]
  def hook(method,body):
   if method=='decide':
    t=threading.Thread(target=lambda:replies.append(self.control('revoke',{'nonce':c['grant']['nonce']})));threads.append(t);t.start()
  committed=False
  try:self.submit(self.controller(hook),digest);committed=True
  except Denied:pass
  for t in threads:t.join(5);self.assertFalse(t.is_alive())
  self.assertEqual(len(replies),1)
  won=replies[0]['disposition']=='EFFECTIVE_BEFORE_DECISION';self.assertEqual(committed,not won)
  self.assertEqual(self.db.value('SELECT to_jsonb(count(*)) FROM tracekit_published_orders'),0 if won else 158)
 def test_native_forged_decision_ack_and_issuer_role_separation(self):
  self.start_issuer();digest,c=self.materialize(self.preview_records());ctl=self.controller();old=ctl.issuer
  def forged(m,b):
   r=old(m,b)
   if m=='decide':r['decision']['transaction_id']='1'
   return r
  ctl.issuer=forged
  with self.assertRaises(Denied):self.submit(ctl,digest)
  self.assertEqual(self.db.value('SELECT to_jsonb(count(*)) FROM tracekit_published_orders'),0)
  pub=self.login();self.assertFalse(pub.value("SELECT to_jsonb(has_table_privilege(current_user,'tracekit_issue585_lock.permits','INSERT,UPDATE,DELETE'))"))
  self.assertFalse(self.db.value("SELECT to_jsonb(has_table_privilege('tracekit_issue585_permit_operator','public.tracekit_published_orders','INSERT,UPDATE,DELETE'))"));self.assertFalse(self.db.value("SELECT to_jsonb(pg_has_role('tracekit_issue585_permit_operator','tracekit_issue585_release','MEMBER'))"))
 def test_native_forged_signature_plan_and_sql_requests_denied(self):
  self.start_issuer();digest,c=self.materialize(self.preview_records());ctl=self.controller()
  for request in [envelope('COMMIT',{}),envelope('submit',{'action':'publish','authorization_sha256':digest,'sql':'SET CONSTRAINTS ALL IMMEDIATE'})]:
   with self.assertRaises(Denied):ctl.submit(request)
  signature=self.store/digest/'context.json.sig';signature.write_bytes(b'forged')
  with self.assertRaises(Exception):self.submit(ctl,digest)
  self.assertEqual(self.db.value('SELECT to_jsonb(count(*)) FROM tracekit_published_orders'),0)
  digest,c=self.materialize(self.preview_records());(self.store/digest/'planned-records.json').write_bytes(b'[]')
  with self.assertRaises(Exception):self.submit(ctl,digest)
  self.assertEqual(self.db.value('SELECT to_jsonb(count(*)) FROM tracekit_published_orders'),0)

 def crash_case(self,phase,expect_rows):
  self.start_issuer();digest,c=self.materialize(self.preview_records());self.db.sql('ALTER ROLE tracekit_issue585_release LOGIN')
  ctx=multiprocessing.get_context('spawn');child=ctx.Process(target=crash_controller_process,args=(str(self.store),str(self.signers),str(self.receipts),str(self.issuerroot),digest,phase));child.start();child.join(15)
  if child.is_alive():child.terminate();child.join();self.fail('controller fixture deadline')
  self.assertEqual(child.exitcode,73)
  # The psql child sees EOF and rolls back an undispatched/unfinished transaction.
  until=time.monotonic()+3
  while self.db.value('SELECT to_jsonb(count(*)) FROM tracekit_published_orders')!=expect_rows and time.monotonic()<until:time.sleep(.02)
  self.assertEqual(self.db.value('SELECT to_jsonb(count(*)) FROM tracekit_published_orders'),expect_rows)
  with self.assertRaises(FileExistsError):self.submit(self.controller(),digest)
  if phase!='before_capture':
   self.child.terminate();self.child.join(5)
   for name in ['controller.sock','control.sock']:(self.issuerroot/name).rename(self.issuerroot/(name+'.old'))
   ready=ctx.Event();self.child=ctx.Process(target=issuer_process,args=(str(self.store),str(self.signers),str(self.receipts),str(self.issuerroot),ready));self.child.start();self.assertTrue(ready.wait(8))
   self.assertEqual(self.issuer('status',{'nonce':c['grant']['nonce']})['state'],'UNKNOWN')
   prior=self.receipts/c['grant']['nonce']/'receipt';receipt=sha((prior/'private-records.json').read_bytes());records=k.read_records(prior,receipt)['records']
   re,rec=self.materialize(records,'reconcile',prior=c['grant']['nonce'],receipt=receipt);observed=self.submit(self.controller(),re,'reconcile')
   self.assertEqual(observed['status'],'RECONCILED_COMMITTED' if expect_rows else 'RECONCILED_NOT_COMMITTED');self.assertEqual(observed['database_writes'],0)
 def test_native_controller_crash_before_capture(self):self.crash_case('before_capture',0)
 def test_native_controller_crash_after_capture(self):self.crash_case('after_capture',0)
 def test_native_controller_crash_after_decision(self):self.crash_case('after_decision',0)
 def test_native_controller_crash_after_dispatch(self):self.crash_case('after_dispatch',0)
 def test_native_controller_crash_after_commit_before_outcome(self):self.crash_case('after_commit',158)
 def test_native_issuer_partition_before_decision_has_no_commit(self):
  self.start_issuer();digest,c=self.materialize(self.preview_records());reached=[]
  def hook(m,b):
   if m=='decide':reached.append(m);self.child.terminate();self.child.join(5)
  with self.assertRaises(Denied):self.submit(self.controller(hook),digest)
  self.assertEqual(reached,['decide']);self.assertEqual(self.db.value('SELECT to_jsonb(count(*)) FROM tracekit_published_orders'),0)
 def test_native_complete_cross_connection_memberships_remain_visible(self):
  from test_private_operation import uid
  self.start_issuer();digest,c=self.materialize(self.preview_records());person=self.f.guards[0]['customer_associations'][0]['person_id']
  self.db.sql("INSERT INTO person_source_identities(person_id,organization_id,connection_id,provider_account_id,status,source_type,source_id) VALUES('"+person+"','"+ORG+"','"+uid(888888)+"','"+STORE+"','observed','provider_customer_id','fixture-cross-connection')")
  reader=self.login();self.assertEqual(reader.value("SELECT to_jsonb(count(*)) FROM person_source_identities WHERE person_id='"+person+"'"),2);reader.close()
  with self.assertRaises(Denied):self.submit(self.controller(),digest)
  self.assertEqual(self.db.value('SELECT to_jsonb(count(*)) FROM tracekit_published_orders'),0)
 def test_native_issuer_crash_after_decision_never_dispatches_commit(self):
  self.start_issuer();digest,c=self.materialize(self.preview_records());reached=[]
  def hook(m,b):
   if m=='dispatch':reached.append(m);self.child.terminate();self.child.join(5)
  with self.assertRaises(Denied):self.submit(self.controller(hook),digest)
  self.assertEqual(reached,['dispatch']);self.assertEqual(self.db.value('SELECT to_jsonb(count(*)) FROM tracekit_published_orders'),0)
  self.assertEqual(json.loads((self.receipts/c['grant']['nonce']/'receipt/controller-outcome.json').read_bytes())['status'],'UNKNOWN')
 def test_native_lost_decision_reply_no_blind_dispatch(self):
  self.start_issuer();digest,c=self.materialize(self.preview_records());ctl=self.controller();old=ctl.issuer
  def interrupted(m,b):
   r=old(m,b)
   if m=='decide':raise OSError('synthetic reply lost after durable issuer decision')
   return r
  ctl.issuer=interrupted
  with self.assertRaises(Denied):self.submit(ctl,digest)
  self.assertEqual(self.db.value('SELECT to_jsonb(count(*)) FROM tracekit_published_orders'),0);self.assertEqual(self.issuer('status',{'nonce':c['grant']['nonce']})['state'],'UNKNOWN')
if __name__=='__main__':
 names=[n for n in unittest.defaultTestLoader.getTestCaseNames(NativeControllerTests) if n.startswith('test_native_') and os.environ.get('TEST_CONTROLLER_FILTER','') in n]
 suite=unittest.TestSuite([unittest.defaultTestLoader.loadTestsFromTestCase(LedgerTests),*(NativeControllerTests(n) for n in names)])
 result=unittest.TextTestRunner(verbosity=2).run(suite);raise SystemExit(0 if result.wasSuccessful() else 1)
