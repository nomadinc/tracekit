"""Real CLI entrypoint/main, real child supervisor and durable private evidence.
Only trust/install gates are replaced in the offline subprocess fixture. There
is no test flag or authorization bypass in the production command.
"""
import hashlib, json, subprocess, sys, tempfile, unittest
from pathlib import Path
HERE=Path(__file__).resolve().parent
HARNESS=r'''
import json,os,socket,sys
from pathlib import Path
from unittest.mock import patch
sys.path[:0]=[sys.argv[1],str(Path(sys.argv[1]).parent)]
import cli,engine,private_operation as kernel
from supervisor import supervise as real_supervise
root=Path(sys.argv[2]);case=sys.argv[3]
context={'binding':{'execution_hostname':socket.gethostname().split('.')[0],'stop_path':str(root/'STOP'),'python':sys.executable,'python_sha256':'fixture','psql':'fixture','psql_sha256':'fixture'},'package':str(cli.HERE.parent),'grant':{'nonce':'offline-nonce'},'authority':{'deadline_seconds':.2},'authorization_sha256':'a'*64}
def supervised(command,seconds,out,err,**kwargs):
    code={'success':'pass','failure':'raise SystemExit(7)','unknown':"print('COMMIT_UNKNOWN_NO_RETRY'); raise SystemExit(1)",'deadline':'import time; time.sleep(10)','stop':'import time; time.sleep(10)'}[case]
    return real_supervise([sys.executable,'-c',code],seconds,out,err,on_timeout=kwargs['on_timeout'],stop_requested=lambda:case=='stop')
sys.argv=['cli.py','execute','--authorization','offline','--authorization-sha256','offline','--signature','offline','--manifest','offline','--stage-evidence','offline']
with patch.object(cli.os,'geteuid',return_value=0),patch.object(cli,'freeze_check'),patch.object(cli,'authorize',return_value=context),patch.object(cli,'executable',return_value=str(Path(sys.executable).resolve())),patch.object(engine,'stage_evidence'),patch.object(cli,'load_kernel',return_value=kernel),patch.object(cli,'private_custody_root',return_value=root),patch.object(cli,'supervise',side_effect=supervised):
    cli.entrypoint()
'''
class CLITests(unittest.TestCase):
    def test_shell_status_and_sealed_disposition(self):
        for case in ['success','failure','deadline','stop','unknown']:
            with self.subTest(case=case),tempfile.TemporaryDirectory(prefix='issue585-cli-') as tmp:
                p=subprocess.run([sys.executable,'-I','-B','-c',HARNESS,str(HERE),tmp,case],capture_output=True,text=True)
                result=json.loads(p.stdout);saved=json.loads((Path(tmp)/'offline-nonce/supervisor-outcome.json').read_bytes())
                self.assertEqual(result,saved);self.assertEqual(p.returncode,0 if case=='success' else 1)
                print(json.dumps({'case':case,'shell_exit':p.returncode,'disposition':saved,'sealed_outcome_sha256':hashlib.sha256((Path(tmp)/'offline-nonce/supervisor-outcome.json').read_bytes()).hexdigest()},sort_keys=True))
                if case in ['deadline','stop']:self.assertEqual(result['status'],'DEADLINE_EXCEEDED_COMMIT_UNKNOWN_NO_RETRY')
                else:self.assertEqual(result,dict(result,status='WORKER_EXITED' if case=='success' else 'WORKER_FAILED_COMMIT_UNKNOWN_NO_RETRY',exit_code={'success':0,'failure':7,'unknown':1}[case]))
                if case=='unknown':self.assertIn('COMMIT_UNKNOWN_NO_RETRY',(Path(tmp)/'offline-nonce/worker.stdout').read_text())
                self.assertEqual((Path(tmp)/'offline-nonce/supervisor-outcome.json').stat().st_mode&0o777,0o600)
if __name__=='__main__':unittest.main(verbosity=2)
