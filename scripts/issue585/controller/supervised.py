"""Fixed parent launcher; reuses accepted A02 supervisor and C01 cleanup.
No arbitrary command argument. Disabled unless reviewed immutable owner binding.
"""
import json,os,sys,time
from pathlib import Path
HERE=Path(__file__).resolve().parent
sys.path[:0]=[str(HERE),str(HERE.parent/'production')]
def main():
 from authorization import private_file,sha
 from authority import Registry
 from supervisor import supervise
 from ledger import Denied,canonical
 if not sys.flags.isolated or os.geteuid()!=0 or os.environ.get('TRACEKIT_ISSUE585_CONTROLLER_ENABLE')!='EXACT_REVIEWED_OWNER_GRANT':raise Denied('disabled')
 conf=json.loads(private_file('/etc/tracekit-controller/issue585/controller.json'))
 if not conf['enabled'] or len(conf.get('independent_profile_acceptance_sha256',''))!=64:raise Denied('unaccepted_profile')
 c=Registry(conf['authority_store']).load(conf['authorization_sha256'])
 from cli import freeze_check,load_kernel
 freeze_check(Path(c['package']));k=load_kernel(Path(c['package']))
 root=Path(conf['private_root']);supervisor_dir=root/('supervisor-'+c['grant']['nonce']);supervisor_dir.mkdir(mode=0o700)
 owner=k.PrivateCustody.existing(supervisor_dir);owner.write('parent.json',canonical({'pid':os.getpid(),'authorization_sha256':c['authorization_sha256']}))
 envvar='TRACEKIT_ISSUE585_CONTROLLER_PARENT';os.environ[envvar]=str(os.getpid())
 out=open(supervisor_dir/'stdout','xb');err=open(supervisor_dir/'stderr','xb');os.chmod(out.name,0o600);os.chmod(err.name,0o600)
 def cleanup():
  from transport import ProductionSession
  from backend_identity import terminate
  path=root/c['grant']['nonce']/'receipt/backend-identity.json'
  if not path.exists():return {'status':'NO_BACKEND_IDENTITY_UNKNOWN'}
  control=ProductionSession(c,k,supervisor_dir/'cleanup.stderr')
  try:return {'status':'EXACT_BACKEND_CLEANUP','result':terminate(control,json.loads(private_file(path)),c,k)}
  finally:control.close()
 try:r=supervise([sys.executable,'-I','-B',str(HERE/'service.py'),'controller'],c['authority']['deadline_seconds'],out,err,on_timeout=cleanup,stop_requested=lambda:Path('/etc/nomad-control/STOP').exists())
 finally:out.close();err.close()
 owner.write('supervisor-outcome.json',canonical(r));print(json.dumps(r));return 0 if r['status']=='WORKER_EXITED' and r['exit_code']==0 else 1
if __name__=='__main__':
 try:raise SystemExit(main())
 except Exception:print('{"status":"BLOCKED_OR_UNKNOWN","retry":false}');raise SystemExit(1)
