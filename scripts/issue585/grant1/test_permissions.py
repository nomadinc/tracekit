"""Grant1/2 proposal tests on explicit local PostgreSQL only. No production transport."""
import datetime as dt,json,os,subprocess,sys,tempfile,threading,time,unittest,uuid
from pathlib import Path
from unittest.mock import patch
HERE=Path(__file__).resolve().parent;ROOT=HERE.parents[2]
sys.path[:0]=[str(HERE),str(HERE.parent),str(HERE.parent/'production')]
import private_operation as k
import test_private_operation as fixture
from render_permissions import render,ROLE,ORG,CONN,STORE
from backend_identity import application_name
from engine import publish,restore_or_reconcile
from authorization import sha
BASE=fixture.BASE;SOCKET=fixture.SOCKET;ROLES=[ROLE,'tracekit_issue585_lock_owner','tracekit_issue585_permit_writer','tracekit_issue585_permit_operator']
class GrantTests(unittest.TestCase):
 @classmethod
 def setUpClass(cls):
  fixture.NativeOperationTests.setUpClass();cls.root_session=k.LocalSession(SOCKET,'issue585_ops',fixture.NativeOperationTests.work/(uuid.uuid4().hex+'.stderr'))
  cls.root_session.sql('CREATE ROLE postgres LOGIN NOSUPERUSER BYPASSRLS CREATEROLE CREATEDB REPLICATION; GRANT pg_monitor TO postgres; ALTER DATABASE postgres OWNER TO postgres')
 @classmethod
 def tearDownClass(cls):
  cls.root_session.sql('ALTER DATABASE postgres OWNER TO '+cls.root_session.value('SELECT to_jsonb(session_user)'));cls.root_session.close()
  # postgres owns the disposable postgres DB fixture schema; leave role inert
  # until owned fixture objects are removed, then remove it as local cluster owner.
  s=cls.local();s.sql('DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP OWNED BY postgres; DROP ROLE postgres');s.close()
 @classmethod
 def local(cls,role=None,log=None):
  original=subprocess.Popen
  def redirect(argv,**kwargs):
   args=list(argv);args[args.index('-d')+1]='postgres'
   if role:args+=['-U',role]
   return original(args,**kwargs)
  with patch.object(k.subprocess,'Popen',side_effect=redirect):return k.LocalSession(SOCKET,'issue585_ops',log or fixture.NativeOperationTests.work/(uuid.uuid4().hex+'.stderr'))
 def setUp(self):
  self.f=fixture.NativeOperationTests();self.f.sessions=[]
  original=subprocess.Popen
  def redirect(argv,**kwargs):
   args=list(argv);args[args.index('-d')+1]='postgres';return original(args,**kwargs)
  with patch.object(k.subprocess,'Popen',side_effect=redirect):self.f.setUp()
  self.db=self.f.db;self.sessions=[];self.work=Path(tempfile.mkdtemp(prefix='grant1-',dir=BASE));self.work.chmod(0o700)
  self.db.sql("ALTER TABLE people ADD COLUMN last_seen_at timestamptz; ALTER TABLE person_source_identities ADD COLUMN last_seen_at timestamptz; ALTER TABLE commerce_source_mappings ADD COLUMN last_seen_at timestamptz; ALTER TABLE commerce_evidence_records ADD COLUMN observed_at timestamptz; ALTER TABLE commerce_sync_runs ADD COLUMN completed_at timestamptz")
  self.f.guards=self.db.value((ROOT/'docs/operations/issue-585/historical-batch-metadata.sql').read_text().rstrip(';'))['rows']
  self.db.sql("DO $$ DECLARE x record; BEGIN FOR x IN SELECT relname,relkind FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND relkind IN('r','v') LOOP EXECUTE 'ALTER '||CASE WHEN x.relkind='v' THEN 'VIEW ' ELSE 'TABLE ' END||'public.'||quote_ident(x.relname)||' OWNER TO postgres'; END LOOP; FOR x IN SELECT p.oid::regprocedure::text AS name FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' LOOP EXECUTE 'ALTER FUNCTION '||x.name||' OWNER TO postgres'; END LOOP; END $$; ALTER SCHEMA public OWNER TO postgres")
  for table in k.TABLES[:7]+['tracekit_business_contexts','commerce_provider_connections','commerce_provider_accounts']:self.db.sql('ALTER TABLE '+table+' ENABLE ROW LEVEL SECURITY')
  self.expiry=(dt.datetime.now(dt.timezone.utc)+dt.timedelta(hours=1)).isoformat()
  self.psql_file(ROOT/'docs/operations/issue-585/grant1/grant1-identities.sql',variables={'expires_at':self.expiry,'owner_grant_sha256':'a'*64})
 def tearDown(self):
  for s in self.sessions:s.close()
  self.f.tearDown();s=self.local()
  s.sql('DROP SCHEMA IF EXISTS tracekit_issue585_lock CASCADE; DROP OWNED BY '+','.join(ROLES)+'; DROP ROLE '+','.join(ROLES));s.close()
 def psql_file(self,path,variables=None,expect=0,user='postgres'):
  cmd=['psql','-Xq','--no-password','-v','ON_ERROR_STOP=1','-h',str(SOCKET),'-p','55885','-d','postgres','-U',user]
  for key,val in (variables or {}).items():cmd+=['-v',key+'='+val]
  p=subprocess.run(cmd+['-f',str(path)],stdout=subprocess.PIPE,stderr=subprocess.PIPE,env={a:b for a,b in os.environ.items() if not a.startswith('PG')})
  (self.work/(uuid.uuid4().hex+'.private.log')).write_bytes(p.stdout+p.stderr)
  self.assertEqual(p.returncode,expect,p.stderr.decode());return p
 def stage2(self):
  a,b=render(self.f.guards)
  for name,body in [('source.sql',a),('publication.sql',b)]:
   path=self.work/name;path.write_text(body);self.psql_file(path)
  self.psql_file(ROOT/'docs/operations/issue-585/grant1/grant2-broker-install.sql',user=self.db.value('SELECT to_jsonb(session_user)'))
 def login(self,role=ROLE):
  self.db.sql('ALTER ROLE '+role+' LOGIN');s=self.local(role);self.sessions.append(s);return s
 def test_inactive_identities_and_missing_approval_parameter(self):
  roles=self.db.value("SELECT jsonb_agg(jsonb_build_object('name',rolname,'login',rolcanlogin,'super',rolsuper,'bypass',rolbypassrls,'password_null',rolpassword IS NULL)) FROM pg_authid WHERE rolname IN("+','.join(k.literal(x) for x in ROLES)+')')
  self.assertEqual(len(roles),4);self.assertTrue(all(not r['login'] and not r['super'] and not r['bypass'] and r['password_null'] for r in roles))
  self.psql_file(ROOT/'docs/operations/issue-585/grant1/grant1-identities.sql',expect=3)
  self.psql_file(ROOT/'docs/operations/issue-585/grant1/grant1-activate-after-acceptance.sql',expect=3)
  self.psql_file(ROOT/'docs/operations/issue-585/grant1/grant1-owner-isolation.sql',expect=3)
 def test_no_blanket_source_or_permit_authority(self):
  self.stage2();s=self.login()
  self.assertEqual(s.value("SELECT to_jsonb(count(*)) FROM pg_auth_members WHERE roleid=(SELECT oid FROM pg_roles WHERE rolname='tracekit_issue585_lock_owner')"),0)
  for table in k.TABLES[:7]:self.assertFalse(s.value("SELECT to_jsonb(has_table_privilege(current_user,'public."+table+"','MAINTAIN,UPDATE,DELETE,TRUNCATE'))"))
  self.assertFalse(s.value("SELECT to_jsonb(pg_has_role(current_user,'tracekit_issue585_permit_writer','MEMBER'))"))
  self.assertTrue(s.value((HERE.parent/'production/lock-broker-catalog.sql').read_text())['valid'])
 def test_rowlock_privilege_does_not_allow_source_metadata_mutation(self):
  self.stage2();s=self.login();person=self.f.guards[0]['customer_associations'][0]['person_id']
  with self.assertRaises(k.OperationError):s.sql("UPDATE people SET last_seen_at=clock_timestamp() WHERE id='"+person+"'")
  self.assertIn('42501',s.error_path.read_text())
 def test_rls_complete_memberships_foreign_tenant_and_full_drain_visibility(self):
  self.stage2();s=self.login();person=self.f.guards[0]['customer_associations'][0]['person_id']
  self.db.sql("INSERT INTO people(id,organization_id,workspace_id,status) VALUES('"+fixture.uid(999999)+"','"+fixture.uid(999998)+"','foreign','active'); INSERT INTO person_source_identities(person_id,organization_id,connection_id,provider_account_id,status,source_type,source_id) VALUES('"+person+"','"+ORG+"','"+fixture.uid(888888)+"','"+STORE+"','observed','provider_customer_id','foreign-connection')")
  self.assertEqual(s.value("SELECT to_jsonb(count(*)) FROM people WHERE id='"+fixture.uid(999999)+"'"),0)
  self.assertEqual(s.value("SELECT to_jsonb(count(*)) FROM person_source_identities WHERE person_id='"+person+"'"),2)
  self.db.sql("INSERT INTO commerce_sync_schedules(id,connection_id,enabled) VALUES('"+fixture.uid(888887)+"','"+CONN+"',true); INSERT INTO commerce_sync_runs(id,organization_id,connection_id,provider_account_id,status) VALUES('"+fixture.uid(888886)+"','"+ORG+"','"+CONN+"','"+STORE+"','running')")
  self.assertEqual(s.value("SELECT to_jsonb(count(*)) FROM commerce_sync_schedules WHERE connection_id='"+CONN+"'"),4)
  self.assertEqual(s.value("SELECT to_jsonb(count(*)) FROM commerce_sync_runs WHERE connection_id='"+CONN+"' AND status='running'"),1)
 def test_scoped_permit_observer_redacts_and_rejects_other_sessions(self):
  self.stage2();self.psql_file(ROOT/'docs/operations/issue-585/grant1/grant2-permit-observer-proposal.sql',user=self.db.value('SELECT to_jsonb(session_user)'))
  publisher=self.login();publisher.sql('SET application_name='+k.literal(application_name('c'*64,'d'*64))+'; BEGIN')
  identity=publisher.value("SELECT jsonb_build_object('pid',pg_backend_pid(),'xid',pg_current_xact_id()::text)")
  issuer=self.login('tracekit_issue585_permit_operator')
  call='SELECT tracekit_issue585_lock.observe_release('+str(identity['pid'])+','+k.literal('c'*64)+','+k.literal('d'*64)+','+k.literal(identity['xid'])+'::xid8)'
  observed=issuer.value(call);self.assertEqual(observed['pid'],identity['pid']);self.assertTrue(observed['backend_start']);self.assertEqual(observed['active_runs'],0);self.assertNotIn('query',observed)
  self.assertEqual(issuer.sql(call.replace(k.literal('c'*64),k.literal('0'*64))),[])
  with self.assertRaises(k.OperationError):publisher.sql(call)
 def test_full_nonprivileged_publication_475_capture_and_rollback(self):
  self.stage2();s=self.login();nonce='c'*64;auth='d'*64;s.sql('SET application_name='+k.literal(application_name(nonce,auth)))
  from build_package import build
  package=self.work/'package';build(package);body=k.encoded({'guards':self.f.guards,'verified_orders':158,'verified_people':155,'excluded_count':87});(package/'cohort/current-cohort.json').write_bytes(body)
  report=s.value((HERE.parent/'production/lock-broker-catalog.sql').read_text())
  context={'binding':{'stop_path':str(self.work/'STOP'),'lock_helper_installer':'fixture postgres','lock_permit_custodian':'fixture independent operator','lock_broker_fingerprint':report['fingerprint']},'authority':{'cohort_sha256':sha(body),'window_end':(dt.datetime.now(dt.timezone.utc)+dt.timedelta(minutes=5)).isoformat()},'grant':{'nonce':nonce,'authority_sha256':'a'*64,'action':'publish'},'authorization_sha256':auth,'manifest_sha256':'b'*64,'package':str(package)}
  self.db.sql('ALTER ROLE tracekit_issue585_permit_operator LOGIN')
  def operate(custody,action):
   def custodian():
    until=time.monotonic()+3
    while not (custody.path/'lock-request.json').exists():
     if time.monotonic()>until:raise RuntimeError('request timeout')
     time.sleep(.01)
    raw=(custody.path/'lock-request.json').read_bytes();r=json.loads(raw);observer=self.local('tracekit_issue585_permit_operator');self.sessions.append(observer)
    fields=['backend_pid','backend_start','transaction_id','caller','nonce','authorization_sha256','authority_sha256','manifest_sha256','cohort_sha256','scope','action','relation_oids']
    vals=[]
    for key in fields:
     v=r[key]
     if key=='scope':vals.append(k.literal(json.dumps(v))+'::jsonb')
     elif key=='relation_oids':vals.append('ARRAY['+','.join(str(x) for x in v)+']::oid[]')
     else:vals.append(k.literal(v))
    observer.sql('SET ROLE tracekit_issue585_permit_writer; INSERT INTO tracekit_issue585_lock.permits('+','.join(fields)+",valid_from,valid_until,attested_at,stop_clear,writers_held,host_first,active) VALUES("+','.join(vals)+",clock_timestamp()-interval '10seconds',clock_timestamp()+interval '60seconds',clock_timestamp(),true,true,true,true); RESET ROLE")
    custody.write('lock-permit.json',k.encoded({'lock_request_sha256':sha(raw)}))
   thread=threading.Thread(target=custodian);thread.start()
   import lock_broker
   with patch.object(lock_broker,'private_file',side_effect=lambda p:Path(p).read_bytes()):result=action()
   thread.join(timeout=3);self.assertFalse(thread.is_alive());return result
  custody=k.PrivateCustody(self.work/'publish-receipt');deadline=time.monotonic()+60
  result=operate(custody,lambda:publish(s,context,k,custody,body,deadline,lambda db:None));self.assertEqual(result['records'],475);self.assertEqual(result['status'],'COMMITTED')
  context['grant'].update(action='rollback',receipt_sha256=result['receipt_sha256'],prior_authority_sha256='a'*64)
  rollback=k.PrivateCustody(self.work/'rollback-receipt');result=operate(rollback,lambda:restore_or_reconcile(s,context,k,rollback,custody.path,time.monotonic()+60,lambda db:None));self.assertEqual(result['status'],'ROLLBACK_COMMITTED');self.assertEqual(result['records'],475)
if __name__=='__main__':unittest.main(verbosity=2)
