"""A01-only native PG17 synthetic tests. Never a production installer."""
import concurrent.futures, json, os, subprocess, sys, time, unittest, uuid
from pathlib import Path
from unittest.mock import patch
HERE=Path(__file__).resolve().parent
sys.path[:0]=[str(HERE),str(HERE.parent)]
import private_operation as kernel
import test_private_operation as fixture
import lock_broker as broker
from backend_identity import application_name
from authorization import SCOPE,COHORT,Denied
ROLE='tracekit_issue585_release';OWNER='tracekit_issue585_lock_owner';OTHER='tracekit_issue585_other';WRITER='tracekit_issue585_permit_writer'

class LockBrokerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):fixture.NativeOperationTests.setUpClass()
    def setUp(self):
        self.f=fixture.NativeOperationTests();self.f.setUp();self.db=self.f.db
        self.db.sql('CREATE ROLE '+ROLE+' LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB NOREPLICATION; CREATE ROLE '+OWNER+' NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB NOREPLICATION; CREATE ROLE '+OTHER+' LOGIN NOSUPERUSER NOBYPASSRLS')
        self.db.sql('CREATE ROLE '+WRITER+' NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB NOREPLICATION')
        self.db.sql('GRANT CONNECT,TEMP ON DATABASE issue585_ops TO '+ROLE+'; GRANT USAGE ON SCHEMA public TO '+ROLE)
        sources=kernel.TABLES[:7]+['tracekit_business_contexts','commerce_provider_connections','commerce_provider_accounts']
        for table,column in zip(sources,['business_context_id','last_seen_at','last_seen_at','last_seen_at','observed_at','completed_at','enabled','status','status','status']):
            self.db.sql('ALTER TABLE '+table+' ADD COLUMN IF NOT EXISTS '+column+' text; GRANT SELECT,UPDATE('+column+') ON '+table+' TO '+ROLE)
        self.db.sql('GRANT SELECT,INSERT,UPDATE ON tracekit_context_publication_routes TO '+ROLE+'; GRANT SELECT,INSERT,DELETE ON tracekit_historical_publication_approvals,tracekit_published_orders TO '+ROLE)
        self.db.sql('GRANT EXECUTE ON FUNCTION public.tracekit_publish_commerce_order(uuid,uuid,uuid,uuid,uuid) TO '+ROLE)
        # Synthetic policies: all memberships in this organization remain visible,
        # including other provider connections. This is not future hosted RLS certification.
        for table in sources+kernel.TABLES[7:]:
            scope="connection_id='"+kernel.CONN+"'" if table=='commerce_sync_schedules' else "organization_id='"+kernel.ORG+"'"
            self.db.sql('ALTER TABLE '+table+' ENABLE ROW LEVEL SECURITY; CREATE POLICY fixture_release_scope ON '+table+' TO '+ROLE+' USING('+scope+') WITH CHECK('+scope+')')
        self.db.sql('BEGIN; '+(HERE/'lock-broker.sql').read_text()+'; COMMIT')
        self.context={'binding':{'lock_helper_installer':'synthetic-installer','lock_permit_custodian':'synthetic-custodian'},'grant':{'authority_sha256':'a'*64,'nonce':'c'*64,'action':'publish'},'authorization_sha256':'d'*64,'manifest_sha256':'b'*64}
        self.sessions=[]
    def tearDown(self):
        self.f.tearDown()
        s=kernel.LocalSession(fixture.SOCKET,'issue585_ops',self.f.work/(uuid.uuid4().hex+'.cleanup'))
        try:s.sql('DROP SCHEMA tracekit_issue585_lock CASCADE; DROP OWNED BY '+ROLE+','+OWNER+','+OTHER+','+WRITER+'; DROP ROLE '+ROLE+','+OWNER+','+OTHER+','+WRITER)
        finally:s.close()
    def login(self,role=ROLE):
        original=subprocess.Popen
        def spawn(argv,**kwargs):return original(argv+['-U',role],**kwargs)
        with patch.object(kernel.subprocess,'Popen',side_effect=spawn):s=self.f.session()
        self.assertEqual(s.value('SELECT to_jsonb(session_user)'),role);return s
    def begin(self,s):
        s.sql("BEGIN; SET LOCAL lock_timeout='300ms'; SET LOCAL statement_timeout='3s'; SET LOCAL application_name="+kernel.literal(application_name('c'*64,'d'*64)))
        for key,v in {'authority_sha256':'a'*64,'authorization_sha256':'d'*64,'manifest_sha256':'b'*64,'action':'publish','nonce':'c'*64}.items():s.sql('SET LOCAL tracekit.issue585.'+key+'='+kernel.literal(v))
    def request(self,s):
        r=s.value("SELECT jsonb_build_object('backend_pid',pg_backend_pid(),'backend_start',(SELECT backend_start::text FROM pg_stat_activity WHERE pid=pg_backend_pid()),'transaction_id',pg_current_xact_id()::text,'caller',session_user,'transaction_start',transaction_timestamp()::text,'relation_oids',ARRAY["+','.join(kernel.literal('public.'+t)+'::regclass::oid' for t in kernel.TABLES)+'])')
        return r
    def permit(self,r,changes=None):
        v=dict(r,nonce='c'*64,authorization_sha256='d'*64,authority_sha256='a'*64,manifest_sha256='b'*64,cohort_sha256=COHORT,scope=SCOPE,action='publish',active=True,stop_clear=True,writers_held=True,host_first=True)
        v.update(changes or {})
        cols=['backend_pid','backend_start','transaction_id','caller','nonce','authorization_sha256','authority_sha256','manifest_sha256','cohort_sha256','scope','action','relation_oids','active','stop_clear','writers_held','host_first']
        types={'scope':'jsonb','relation_oids':'oid[]'}
        def val(k):
            x=v[k]
            if k=='scope':return kernel.literal(json.dumps(x))+'::jsonb'
            if k=='relation_oids':return 'ARRAY['+','.join(str(i) for i in x)+']::oid[]'
            if isinstance(x,bool):return str(x).lower()
            return kernel.literal(x)
        timing=[v.get('valid_from',kernel.literal(r['transaction_start'])+'::timestamptz'),v.get('valid_until',kernel.literal(r['transaction_start'])+"::timestamptz+interval '60 seconds'"),v.get('attested_at','clock_timestamp()')]
        self.db.sql('SET ROLE '+WRITER+'; INSERT INTO tracekit_issue585_lock.permits('+','.join(cols)+',valid_from,valid_until,attested_at) VALUES('+','.join(val(k) for k in cols)+','+','.join(timing)+'); RESET ROLE')
    def denied(self,s,sql,state='42501'):
        with self.assertRaises(kernel.OperationError):s.sql(sql)
        self.assertIn(state,s.error_path.read_text())
    def fingerprint(self,s):
        report=s.value((HERE/'lock-broker-catalog.sql').read_text());self.assertTrue(report['valid'],report)
        self.context['binding']['lock_broker_fingerprint']=report['fingerprint'];return report
    def native_locks(self,s):
        class Proxy:
            value=s.value
            def sql(self,sql):return s.sql('SELECT tracekit_issue585_lock.acquire()' if sql==broker.LOCK else sql)
        kernel.lock_sources(Proxy(),self.f.guards,'candidate-row')
    def test_exact_ten_locks_and_full_row_sequence_without_maintenance(self):
        s=self.login();self.fingerprint(s);self.begin(s);request=self.request(s);self.permit(request);self.native_locks(s)
        locks=s.value("SELECT coalesce(jsonb_agg(c.relname ORDER BY c.relname),'[]') FROM pg_locks l JOIN pg_class c ON c.oid=l.relation WHERE pid=pg_backend_pid() AND mode='ShareUpdateExclusiveLock' AND granted")
        self.assertEqual(locks,sorted(kernel.TABLES));self.assertEqual(s.value('SELECT to_jsonb(current_user)'),ROLE)
        for t in kernel.TABLES[:7]:
            self.assertFalse(s.value("SELECT to_jsonb(has_table_privilege(current_user,'"+t+"','MAINTAIN,UPDATE,DELETE,TRUNCATE'))"))
        s.sql('COMMIT');self.assertEqual(self.db.value("SELECT to_jsonb(count(*)) FROM pg_locks WHERE pid="+str(request['backend_pid'])+" AND mode='ShareUpdateExclusiveLock'"),0)
    def test_real_adapter_journals_transaction_request_and_requires_ack(self):
        s=self.login();self.fingerprint(s);self.begin(s);c=self.f.custody()
        def controller():
            until=time.monotonic()+2
            while not (c.path/'lock-request.json').exists():
                if time.monotonic()>until:raise AssertionError('request missing')
                time.sleep(.01)
            raw=(c.path/'lock-request.json').read_bytes();self.permit(json.loads(raw))
            p=c.path/'lock-permit.json';p.write_bytes(kernel.encoded({'lock_request_sha256':kernel.digest(raw)}));p.chmod(0o600)
        with concurrent.futures.ThreadPoolExecutor() as pool:
            future=pool.submit(controller)
            with patch.object(broker,'private_file',side_effect=lambda p:Path(p).read_bytes()):broker.lock_sources(s,self.f.guards,self.context,kernel,c,lambda:None)
            future.result()
        observation=s.value((HERE/'catalog.sql').read_text());self.assertTrue(observation['table_lock_permissions']);self.assertEqual(observation['lock_broker'],s.value((HERE/'lock-broker-catalog.sql').read_text()));s.sql('ROLLBACK')
    def test_missing_or_forged_ack_stops_before_lock_acquisition(self):
        for forged in [False,True]:
            s=self.login();self.fingerprint(s);self.begin(s);c=self.f.custody()
            if forged:c.write('lock-permit.json',kernel.encoded({'lock_request_sha256':'0'*64}))
            def stopped():raise Denied('STOP_present')
            with patch.object(broker,'private_file',side_effect=lambda p:Path(p).read_bytes()),self.assertRaises(Denied):
                broker.lock_sources(s,self.f.guards,self.context,kernel,c,(lambda:None) if forged else stopped)
            self.assertEqual(s.value("SELECT to_jsonb(count(*)) FROM pg_locks WHERE pid=pg_backend_pid() AND mode='ShareUpdateExclusiveLock'"),0);s.sql('ROLLBACK')
    def test_missing_row_privilege_and_catalog_guard_still_reject(self):
        self.db.sql('REVOKE UPDATE(last_seen_at) ON people FROM '+ROLE)
        s=self.login();self.begin(s);self.permit(self.request(s));self.denied(s,broker.LOCK)
        s=self.login();self.begin(s);self.permit(self.request(s))
        with self.assertRaises(kernel.OperationError):self.native_locks(s)
        self.assertIn('42501',s.error_path.read_text())
        self.db.sql('GRANT UPDATE(last_seen_at) ON people TO '+ROLE+'; ALTER TABLE platform_orders DROP CONSTRAINT platform_orders_canonical_order_id_key')
        s=self.login();self.begin(s);self.permit(self.request(s))
        with self.assertRaisesRegex(kernel.OperationError,'narrow_catalog_precondition_failed'):self.native_locks(s)
        s.sql('ROLLBACK')
    def test_unauthorized_caller_and_missing_execute(self):
        self.db.sql('GRANT USAGE ON SCHEMA tracekit_issue585_lock TO '+OTHER+'; GRANT EXECUTE ON FUNCTION tracekit_issue585_lock.acquire() TO '+OTHER)
        self.denied(self.login(OTHER),'SELECT tracekit_issue585_lock.acquire()')
        self.db.sql('REVOKE EXECUTE ON FUNCTION tracekit_issue585_lock.acquire() FROM '+ROLE)
        self.denied(self.login(),'SELECT tracekit_issue585_lock.acquire()')
    def test_wrong_scope_stale_stop_and_authority_rejected(self):
        cases=[{'scope':dict(SCOPE,organization_id=str(uuid.UUID(int=99)))},{'scope':dict(SCOPE,purpose='journey')},{'nonce':'0'*64},{'action':'rollback'},{'authority_sha256':'0'*64},{'manifest_sha256':'0'*64},{'authorization_sha256':'0'*64},{'active':False},{'stop_clear':False},{'writers_held':False},{'host_first':False},{'valid_from':"clock_timestamp()-interval '30 seconds'",'valid_until':"clock_timestamp()-interval '1 second'"},{'attested_at':"clock_timestamp()-interval '6 seconds'"},{'relation_oids':[1]*10}]
        for changes in cases:
            with self.subTest(changes=changes):
                s=self.login();self.begin(s);self.permit(self.request(s),changes);self.denied(s,'SELECT tracekit_issue585_lock.acquire()')
    def test_wrong_transaction_isolation_rejected(self):
        for isolation in ['REPEATABLE READ','SERIALIZABLE']:
            with self.subTest(isolation=isolation):
                s=self.login();s.sql('BEGIN ISOLATION LEVEL '+isolation)
                self.denied(s,'SELECT tracekit_issue585_lock.acquire()')
    def test_permit_revocation_while_waiting_for_lock_is_rechecked(self):
        holder=self.f.session();holder.sql('BEGIN; LOCK TABLE people IN SHARE UPDATE EXCLUSIVE MODE')
        s=self.login();self.begin(s);s.sql("SET LOCAL lock_timeout='2s'");request=self.request(s);self.permit(request)
        with concurrent.futures.ThreadPoolExecutor() as pool:
            future=pool.submit(s.sql,'SELECT tracekit_issue585_lock.acquire()')
            until=time.monotonic()+1
            while not self.db.value("SELECT to_jsonb(EXISTS(SELECT 1 FROM pg_locks WHERE pid="+str(request['backend_pid'])+" AND mode='ShareUpdateExclusiveLock' AND NOT granted))"):
                self.assertLess(time.monotonic(),until);time.sleep(.01)
            self.db.sql('SET ROLE '+WRITER+'; UPDATE tracekit_issue585_lock.permits SET active=false WHERE backend_pid='+str(request['backend_pid'])+'; RESET ROLE')
            holder.sql('ROLLBACK')
            with self.assertRaises(kernel.OperationError):future.result()
        self.assertIn('42501',s.error_path.read_text())
    def test_no_permit_or_replayed_transaction(self):
        s=self.login();self.begin(s);self.denied(s,'SELECT tracekit_issue585_lock.acquire()')
        for end in ['COMMIT','ROLLBACK']:
            s=self.login();self.begin(s);r=self.request(s);self.permit(r);s.sql('SELECT tracekit_issue585_lock.acquire(); '+end)
            self.assertEqual(self.db.value("SELECT to_jsonb(count(*)) FROM pg_locks WHERE pid="+str(r['backend_pid'])+" AND mode='ShareUpdateExclusiveLock'"),0)
            self.begin(s);self.denied(s,'SELECT tracekit_issue585_lock.acquire()')
    def test_no_arbitrary_relation_lock_or_owner_impersonation(self):
        self.denied(self.login(),"SELECT tracekit_issue585_lock.acquire('public.people','ACCESS EXCLUSIVE')",'42883')
        self.db.sql('CREATE TABLE unrelated_secret(id int)')
        s=self.login();self.begin(s);self.denied(s,'LOCK TABLE public.unrelated_secret IN SHARE UPDATE EXCLUSIVE MODE')
        self.denied(self.login(),'SET ROLE '+OWNER)
        self.denied(self.login(),'SET ROLE '+WRITER)
        p=subprocess.run(['psql','-XqAt','--no-password','-h',str(fixture.SOCKET),'-p','55885','-d','issue585_ops','-U',OWNER,'-c','SELECT 1'],capture_output=True,text=True,env={k:v for k,v in os.environ.items() if not k.startswith('PG')})
        self.assertNotEqual(p.returncode,0);self.assertIn('not permitted to log in',p.stderr)
        self.denied(self.login(),'SELECT * FROM tracekit_issue585_lock.permits')
        self.denied(self.login(),"UPDATE tracekit_issue585_lock.permits SET active=true")
    def test_direct_maintenance_and_blanket_mutation_denied(self):
        for sql in ['BEGIN; LOCK TABLE public.people IN SHARE UPDATE EXCLUSIVE MODE','REINDEX TABLE public.platform_orders','CLUSTER public.platform_orders USING platform_orders_canonical_order_id_key',"UPDATE public.people SET display_name='unauthorized'"]:
            with self.subTest(sql=sql):self.denied(self.login(),sql)
        s=self.login();s.sql('VACUUM public.platform_orders');self.assertIn('WARNING',s.error_path.read_text())
        self.assertTrue('42501' in s.error_path.read_text() or '01000' in s.error_path.read_text())
    def test_catalog_tampering_and_broad_privileges_fail_closed(self):
        s=self.login();report=self.fingerprint(s)
        for changed in [dict(report,valid=False),dict(report,fingerprint='0'*64),{}]:
            with self.assertRaises(Denied):broker.validate_observation(changed,self.context)
        self.db.sql('GRANT MAINTAIN ON people TO '+ROLE);self.assertFalse(s.value((HERE/'lock-broker-catalog.sql').read_text())['valid']);self.db.sql('REVOKE MAINTAIN ON people FROM '+ROLE)
        self.db.sql('GRANT EXECUTE ON FUNCTION tracekit_issue585_lock.acquire() TO PUBLIC')
        self.assertFalse(s.value((HERE/'lock-broker-catalog.sql').read_text())['valid'])
        self.db.sql('REVOKE EXECUTE ON FUNCTION tracekit_issue585_lock.acquire() FROM PUBLIC')
        self.db.sql("ALTER FUNCTION tracekit_issue585_lock.acquire() SET search_path=public,pg_catalog")
        self.assertFalse(s.value((HERE/'lock-broker-catalog.sql').read_text())['valid'])
    def test_temporary_shadowing_does_not_redirect_locks(self):
        s=self.login();self.begin(s);self.permit(self.request(s))
        s.sql('CREATE TEMP TABLE people(id int); CREATE TEMP TABLE permits(active boolean); SET LOCAL search_path=pg_temp,public; SELECT tracekit_issue585_lock.acquire()')
        self.assertEqual(s.value("SELECT to_jsonb(count(*)) FROM pg_locks l JOIN pg_class c ON c.oid=l.relation JOIN pg_namespace n ON n.oid=c.relnamespace WHERE pid=pg_backend_pid() AND mode='ShareUpdateExclusiveLock' AND n.nspname='public'"),10)
        s.sql('ROLLBACK')
    def test_inherited_owner_and_inheritance_catalog_rejected(self):
        s=self.login();self.fingerprint(s)
        self.db.sql('GRANT '+OWNER+' TO '+OTHER)
        self.assertFalse(s.value((HERE/'lock-broker-catalog.sql').read_text())['valid'])
        self.db.sql('REVOKE '+OWNER+' FROM '+OTHER+'; GRANT '+WRITER+' TO '+ROLE)
        self.assertFalse(s.value((HERE/'lock-broker-catalog.sql').read_text())['valid'])
        self.denied(self.login(),'SELECT tracekit_issue585_lock.acquire()')
        self.db.sql('REVOKE '+WRITER+' FROM '+ROLE+'; CREATE TABLE inherited_people() INHERITS(people)')
        self.assertFalse(s.value((HERE/'lock-broker-catalog.sql').read_text())['valid'])
        self.begin(s);self.permit(self.request(s));self.denied(s,'SELECT tracekit_issue585_lock.acquire()')
    def test_canonical_application_name_is_stored_exactly_and_nonce_bound(self):
        s=self.login();self.begin(s)
        self.assertEqual(s.value("SELECT to_jsonb(current_setting('application_name'))"),application_name('c'*64,'d'*64))
        self.assertEqual(s.value("SELECT to_jsonb(octet_length(current_setting('application_name')))"),61)
        self.permit(self.request(s));s.sql('SELECT tracekit_issue585_lock.acquire(); ROLLBACK')
    def test_rls_and_concurrent_candidate_source_identity_ddl_protections(self):
        # Foreign tenant remains invisible and cannot be changed by direct SQL.
        self.db.sql("INSERT INTO people(id,organization_id,workspace_id,status,display_name) VALUES('"+fixture.uid(999999)+"','"+fixture.uid(999998)+"','foreign','active','SYNTHETIC_FOREIGN')")
        s=self.login();self.assertEqual(s.value("SELECT to_jsonb(count(*)) FROM people WHERE id='"+fixture.uid(999999)+"'"),0)
        self.assertEqual(s.value("WITH changed AS(UPDATE people SET last_seen_at='blocked' WHERE id='"+fixture.uid(999999)+"' RETURNING id) SELECT to_jsonb(count(*)) FROM changed"),0)
        self.db.sql("INSERT INTO person_source_identities(person_id,organization_id,connection_id,provider_account_id,status,source_type,source_id,evidence_id,id) VALUES('"+fixture.uid(10000)+"','"+kernel.ORG+"','"+fixture.uid(88889)+"','"+kernel.STORE+"','observed','provider_customer_id','existing-other-connection','"+fixture.uid(50000)+"','"+fixture.uid(77777)+"')")
        self.assertEqual(s.value("SELECT to_jsonb(count(*)) FROM person_source_identities WHERE person_id='"+fixture.uid(10000)+"'"),2)
        self.begin(s);self.permit(self.request(s));self.native_locks(s)
        statements=["UPDATE platform_orders SET status='changed' WHERE id="+str(self.f.ids[0]),"UPDATE person_source_identities SET status='changed' WHERE person_id='"+fixture.uid(10000)+"'","UPDATE person_source_identities SET status='changed' WHERE id='"+fixture.uid(77777)+"'",'ALTER TABLE people ADD COLUMN blocked text',"INSERT INTO person_source_identities(person_id,organization_id,connection_id,provider_account_id,status,source_type,source_id,evidence_id) VALUES('"+fixture.uid(10000)+"','"+kernel.ORG+"','"+fixture.uid(88888)+"','"+kernel.STORE+"','observed','provider_customer_id','new-member','"+fixture.uid(50000)+"')"]
        for sql in statements:
            c=self.f.session();c.sql("SET lock_timeout='100ms'");self.denied(c,sql,'55P03')
        # Ordinary DML against unrelated rows is not globally writer-blocked.
        c=self.f.session();c.sql("SET lock_timeout='100ms'; UPDATE people SET display_name='SYNTHETIC_UNRELATED' WHERE id='"+fixture.uid(999999)+"'")
        self.assertEqual(s.value("SELECT to_jsonb(current_setting('row_security'))"),'on');s.sql('ROLLBACK')

if __name__=='__main__':unittest.main(verbosity=2)
