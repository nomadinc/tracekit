"""C01 native sessions only; no migration/customer evidence replay."""
import json,os,subprocess,sys,tempfile,unittest,uuid
from pathlib import Path
from unittest.mock import patch
HERE=Path(__file__).resolve().parent
sys.path[:0]=[str(HERE),str(HERE.parent)]
import private_operation as kernel
from backend_identity import application_name,capture,terminate
from authorization import Denied
from supervisor import supervise
from cli import seal_supervisor_outcome
from transport import ProductionSession
BASE=Path('/private/tmp/tracekit-585/op01-native');SOCKET=BASE/'socket'

CLI_NATIVE=r"""
import json,os,socket,sys
from pathlib import Path
from unittest.mock import patch
sys.path[:0]=[sys.argv[1],str(Path(sys.argv[1]).parent)]
import cli,engine,private_operation as kernel,transport
from backend_identity import application_name
from supervisor import supervise as real_supervise
root=Path(sys.argv[2]);identity=json.loads(Path(sys.argv[3]).read_bytes());role=identity['role']
context={'binding':{'database_role':role,'execution_hostname':socket.gethostname().split('.')[0],'stop_path':str(root/'STOP'),'python':sys.executable,'python_sha256':'fixture','psql':'fixture','psql_sha256':'fixture'},'package':str(cli.HERE.parent),'grant':{'nonce':identity['release_nonce']},'authority':{'deadline_seconds':.2},'authorization_sha256':identity['authorization_sha256']}
def control(context,k,log):
    original=kernel.subprocess.Popen
    def spawn(argv,**kwargs):return original(argv+['-U',role],**kwargs)
    with patch.object(kernel.subprocess,'Popen',side_effect=spawn):db=k.LocalSession('/private/tmp/tracekit-585/op01-native/socket','issue585_ops',log)
    db.sql('SET application_name='+k.literal(application_name(context['grant']['nonce'],context['authorization_sha256'])))
    return db
def supervised(command,seconds,out,err,**kwargs):
    run=root/context['grant']['nonce'];kernel.PrivateCustody.existing(run).write('backend-identity.json',kernel.encoded(identity))
    return real_supervise([sys.executable,'-c','import time;time.sleep(10)'],seconds,out,err,**kwargs)
sys.argv=['cli.py','execute','--authorization','offline','--authorization-sha256','offline','--signature','offline','--manifest','offline','--stage-evidence','offline']
with patch.object(cli.os,'geteuid',return_value=0),patch.object(cli,'freeze_check'),patch.object(cli,'authorize',return_value=context),patch.object(cli,'executable',return_value=str(Path(sys.executable).resolve())),patch.object(engine,'stage_evidence'),patch.object(cli,'load_kernel',return_value=kernel),patch.object(cli,'private_custody_root',return_value=root),patch.object(cli,'private_file',side_effect=lambda p:Path(p).read_bytes()),patch.object(cli,'supervise',side_effect=supervised),patch.object(transport,'ProductionSession',side_effect=control):
    cli.entrypoint()
"""

class BackendCleanupTests(unittest.TestCase):
    def setUp(self):
        self.work=Path(tempfile.mkdtemp(prefix='c01-private-',dir=BASE));self.work.chmod(0o700);self.sessions=[]
        self.owner=self.session();self.role='c01_login_'+uuid.uuid4().hex[:12];self.other='c01_other_'+uuid.uuid4().hex[:12]
        self.owner.sql('CREATE ROLE '+self.role+' LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB NOREPLICATION; CREATE ROLE '+self.other+' LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB NOREPLICATION')
        self.context={'binding':{'database_role':self.role},'grant':{'nonce':'c'*64},'authorization_sha256':'d'*64}
    def tearDown(self):
        for s in self.sessions:s.close()
        s=kernel.LocalSession(SOCKET,'issue585_ops',self.work/'cleanup.stderr')
        try:s.sql('DROP OWNED BY '+self.role+','+self.other+'; DROP ROLE '+self.role+','+self.other)
        finally:s.close()
    def session(self,role=None):
        original=subprocess.Popen
        def spawn(argv,**kwargs):return original(argv+(['-U',role] if role else []),**kwargs)
        with patch.object(kernel.subprocess,'Popen',side_effect=spawn):s=kernel.LocalSession(SOCKET,'issue585_ops',self.work/(uuid.uuid4().hex+'.stderr'))
        self.sessions.append(s);return s
    def named(self,role=None,context=None):
        c=context or self.context;s=self.session(role or self.role)
        s.sql('SET application_name='+kernel.literal(application_name(c['grant']['nonce'],c['authorization_sha256'])))
        return s
    def observe(self,s):return s.value("SELECT jsonb_build_object('backend_pid',pg_backend_pid(),'backend_start',(SELECT backend_start::text FROM pg_stat_activity WHERE pid=pg_backend_pid()),'session_user',session_user,'current_user',current_user,'application_name',current_setting('application_name'))")
    def identity(self,s,context=None):return capture(self.observe(s),context or self.context)
    def alive(self,s):self.assertTrue(s.value('SELECT to_jsonb(true)'))
    def test_canonical_name_and_real_transport_storage(self):
        name=application_name('c'*64,'d'*64)
        self.assertEqual(len(name.encode('ascii')),61);self.assertEqual(name,application_name('c'*64,'d'*64))
        self.assertNotEqual(name,application_name('c'*63+'b','d'*64));self.assertNotEqual(name,application_name('c'*64,'d'*63+'b'))
        for nonce,authority in [('bad','d'*64),('c'*64,None),('C'*64,'d'*64)]:
            with self.assertRaises(Denied):application_name(nonce,authority)
        # Exercise actual ProductionSession initialization/SET path; test-only
        # Popen redirects its approved service argv to the private native socket.
        from authorization import HOST,sha
        b={**self.context['binding'],'service_name':'c01','service_file':'/fixture/service','ca_file':'/fixture/ca','passfile':'/fixture/pass','ca_sha256':sha(b'fixture-ca'),'psql':'psql'}
        service='[c01]\nhost='+HOST+'\nport=5432\ndbname=postgres\nuser='+self.role+'\nsslmode=verify-full\nsslrootcert=/fixture/ca\npassfile=/fixture/pass\nconnect_timeout=5\n'
        reader=lambda path:{'/fixture/service':service.encode(),'/fixture/ca':b'fixture-ca','/fixture/pass':b'fixture-pass'}[path]
        original=subprocess.Popen
        def spawn(argv,**kwargs):return original(['/opt/homebrew/bin/psql','-XqAt','--no-password','-v','ON_ERROR_STOP=1','-v','VERBOSITY=sqlstate','-h',str(SOCKET),'-p','55885','-d','issue585_ops','-U',self.role],**kwargs)
        with patch('transport.subprocess.Popen',side_effect=spawn):s=ProductionSession({**self.context,'binding':b},kernel,self.work/'transport.stderr',private_reader=reader)
        self.sessions.append(s);observed=self.observe(s);self.assertEqual(observed['application_name'],name)
        identity=capture(observed,self.context);self.assertEqual(identity['release_nonce'],'c'*64);self.assertEqual(identity['authorization_sha256'],'d'*64)
        with self.assertRaises(Denied):capture(dict(observed,application_name='incorrect'),self.context)
    def test_exact_target_termination_by_nonprivileged_same_role(self):
        target=self.named();control=self.named();unrelated=self.named(context={**self.context,'grant':{'nonce':'e'*64}})
        identity=self.identity(target);result=terminate(control,identity,self.context,kernel);self.assertEqual(result,[True])
        with self.assertRaises(kernel.OperationError):target.sql('SELECT 1')
        self.alive(control);self.alive(unrelated)
    def test_mismatched_identity_never_terminates_target(self):
        target=self.named();control=self.named();unrelated=self.named();identity=self.identity(target);other=self.identity(unrelated)
        self.assertNotEqual(identity['backend_start'],other['backend_start'])
        for field,value in [('pid',other['pid']),('backend_start','2000-01-01T00:00:00Z'),('role',self.other),('application_name','i585-'+'0'*56),('release_nonce','0'*64),('authorization_sha256','0'*64)]:
            with self.subTest(field=field):
                try:result=terminate(control,dict(identity,**{field:value}),self.context,kernel);self.assertEqual(result,[])
                except Denied:self.assertIn(field,['role','application_name','release_nonce','authorization_sha256'])
                self.alive(target);self.alive(unrelated)
        target.sql("SET application_name='not-the-canonical-name'")
        self.assertEqual(terminate(control,identity,self.context,kernel),[]);self.alive(target)
    def test_no_termination_of_unrelated_self_or_protected_sessions(self):
        control=self.named();unrelated=self.named(self.other);self.assertEqual(terminate(control,self.identity(control),self.context,kernel),[])
        foreign_context={**self.context,'binding':{'database_role':self.other}}
        # Another valid-looking grant/name does not permit role-wide termination.
        identity=self.identity(unrelated,foreign_context)
        with self.assertRaises(Denied):terminate(control,identity,self.context,kernel)
        self.alive(unrelated)
        forged=dict(identity,role=self.role)
        self.assertEqual(terminate(self.owner,forged,self.context,kernel),[]);self.alive(unrelated)
        # Even a privileged fixture controller must not terminate a backend
        # whose role has protected flags. Production controller is nonprivileged.
        protected=self.session();role=protected.value('SELECT to_jsonb(session_user)');c={**self.context,'binding':{'database_role':role}}
        protected.sql('SET application_name='+kernel.literal(application_name('c'*64,'d'*64)))
        self.assertEqual(terminate(self.owner,self.identity(protected,c),c,kernel),[]);self.alive(protected);self.alive(control)
    def test_deadline_and_stop_invoke_exact_cleanup_and_preserve_unknown(self):
        for stop in [False,True]:
            with self.subTest(stop=stop):
                target=self.named();unrelated=self.named();identity=self.identity(target)
                def cleanup():
                    control=self.session(self.role)
                    try:return {'status':'MATCHED_BACKEND_TERMINATION_REQUESTED','results':terminate(control,identity,self.context,kernel)}
                    finally:control.close()
                with open(self.work/('worker-'+str(stop)+'.out'),'xb') as out,open(self.work/('worker-'+str(stop)+'.err'),'xb') as err:
                    result=supervise([sys.executable,'-c','import time;time.sleep(10)'],.2,out,err,on_timeout=cleanup,stop_requested=lambda:stop)
                self.assertEqual(result['status'],'DEADLINE_EXCEEDED_COMMIT_UNKNOWN_NO_RETRY');self.assertEqual(result['cleanup']['results'],[True])
                c=kernel.PrivateCustody(self.work/('receipt-'+str(stop)));self.assertEqual(seal_supervisor_outcome(c,kernel,result),1)
                self.assertEqual(json.loads((c.path/'supervisor-outcome.json').read_bytes()),result)
                with self.assertRaises(FileExistsError):c.write('supervisor-outcome.json',kernel.encoded(result))
                with self.assertRaises(kernel.OperationError):target.sql('SELECT 1')
                self.alive(unrelated)
    def test_cli_nonce_fence_rejects_replay_after_unknown_outcome(self):
        from test_cli_subprocess import HARNESS
        root=self.work/'cli';root.mkdir(mode=0o700)
        command=[sys.executable,'-I','-B','-c',HARNESS,str(HERE),str(root),'unknown']
        first=subprocess.run(command,capture_output=True,text=True);self.assertEqual(first.returncode,1)
        outcome=root/'offline-nonce/supervisor-outcome.json';before=outcome.read_bytes()
        self.assertEqual(json.loads(first.stdout)['status'],'WORKER_FAILED_COMMIT_UNKNOWN_NO_RETRY')
        second=subprocess.run(command,capture_output=True,text=True);self.assertEqual(second.returncode,1)
        self.assertEqual(json.loads(second.stdout),{'status':'BLOCKED_OR_UNKNOWN','retry':False});self.assertEqual(outcome.read_bytes(),before)
    def test_actual_cli_cleanup_reads_private_identity_and_terminates_only_target(self):
        target=self.named();unrelated=self.named();identity=self.identity(target)
        path=self.work/'identity.json';path.write_bytes(kernel.encoded(identity));path.chmod(0o600)
        root=self.work/'cli-native';root.mkdir(mode=0o700)
        p=subprocess.run([sys.executable,'-I','-B','-c',CLI_NATIVE,str(HERE),str(root),str(path)],capture_output=True,text=True)
        self.assertEqual(p.returncode,1,p.stderr);result=json.loads(p.stdout)
        self.assertEqual(result['status'],'DEADLINE_EXCEEDED_COMMIT_UNKNOWN_NO_RETRY');self.assertEqual(result['cleanup']['results'],[True])
        saved=json.loads((root/identity['release_nonce']/'supervisor-outcome.json').read_bytes());self.assertEqual(result,saved)
        with self.assertRaises(kernel.OperationError):target.sql('SELECT 1')
        self.alive(unrelated)
    def test_worker_failure_and_unknown_commit_do_not_become_success_or_retry(self):
        # Actual local COMMIT; its acknowledgement is treated as unknown by a
        # synthetic failing worker. Temp state is kept only in this native session.
        target=self.named();target.sql('CREATE TEMP TABLE c01_marker(value int); BEGIN; INSERT INTO c01_marker VALUES(1); COMMIT')
        c=kernel.PrivateCustody(self.work/'unknown-receipt');c.write('commit-intent.json',kernel.encoded({'status':'COMMIT_REQUESTED','authorization_sha256':'d'*64,'release_nonce':'c'*64}))
        for case,script in [('failure','raise SystemExit(7)'),('unknown',"print('COMMIT_UNKNOWN_NO_RETRY');raise SystemExit(1)")]:
            with open(self.work/(case+'.out'),'xb') as out,open(self.work/(case+'.err'),'xb') as err:
                result=supervise([sys.executable,'-c',script],1,out,err)
            self.assertEqual(result['status'],'WORKER_FAILED_COMMIT_UNKNOWN_NO_RETRY');self.assertNotEqual(result['exit_code'],0)
            self.assertEqual(target.value('SELECT to_jsonb(count(*)) FROM c01_marker'),1)
        self.assertEqual(seal_supervisor_outcome(c,kernel,result),1)
        self.assertEqual(json.loads((c.path/'supervisor-outcome.json').read_bytes()),result)
        self.assertIn('COMMIT_UNKNOWN_NO_RETRY',(self.work/'unknown.out').read_text())

if __name__=='__main__':unittest.main(verbosity=2)
