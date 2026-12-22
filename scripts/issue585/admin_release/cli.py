"""Disabled, fixed-operation administrator supervisor/worker. Never a SQL API."""
import argparse,json,os,subprocess,sys,time
from pathlib import Path
HERE=Path(__file__).resolve().parent
sys.path[:0]=[str(HERE),str(HERE.parent/'production'),str(HERE.parent/'kernel'),str(HERE.parent/'controller'),str(HERE.parent)]
from authorization import Denied,sha,canonical
from admin_authority import authorize,owner_file,root_file,BOOTSTRAP
from operation import execute,CONTRACT
from ledger import Ledger
from protocol import serve_many,call
import private_operation as kernel
from transport import ProductionSession
from engine import stage_evidence
from supervisor import supervise
from decision import RemoteLedger,AdministratorDecision

class AdministratorSession(kernel.LocalSession):
 def __init__(self,context,log):
  ProductionSession.__init__(self,context,kernel,log,private_reader=lambda p:owner_file(p,context['binding']))

def preflight(context):
 def check(db):
  r=db.value((Path(context['package'])/'admin_release/catalog.sql').read_text())
  if r['database']!='postgres' or r['current_user']!='postgres' or r['session_user']!='postgres' or int(r['operator_oid'])!=context['binding']['operator_oid'] or not 170000<=r['version']<180000:raise Denied('ADMIN_CATALOG_IDENTITY')
  for key in ('ordinary_trusted_admin','origin','row_security','ssl','private_guard_absent','inactive_roles','obsolete_cli_absent','publication_rls','publisher_body','owner_relations','service_acl_normalized','role_boundary','writer_hold'):
   if r[key] is not True:raise Denied('ADMIN_CATALOG_'+key)
  if r['fingerprint']!=context['binding']['catalog_fingerprint']:raise Denied('CATALOG_FINGERPRINT')
  stage_evidence(context,context['binding']['stage_evidence'],lambda p:owner_file(p,context['binding']),time.time())
  return r
 return check

def cleanup_observation(c,run):
 path=run/'receipt/backend-identity.json'
 if not path.exists():return {'status':'NO_BACKEND_IDENTITY_RECONCILE_REQUIRED'}
 b=json.loads(owner_file(path,c['binding']));db=None
 try:
  db=AdministratorSession(c,run/'cleanup.private-stderr')
  # Observe only. Never terminate postgres or any protected/unrelated session.
  predicate='pid='+str(int(b['backend_pid']))+' AND backend_start='+kernel.literal(b['backend_start'])+'::timestamptz AND usename=\'postgres\' AND application_name='+kernel.literal(b['application_name'])
  present=db.value('SELECT to_jsonb(count(*)>0) FROM pg_stat_activity WHERE '+predicate)
  return {'status':'EXACT_BACKEND_STILL_PRESENT' if present else 'EXACT_BACKEND_ENDED_RECONCILE_REQUIRED','termination_attempted':False}
 finally:
  if db:db.close()

def main():
 p=argparse.ArgumentParser()
 p.add_argument('mode',choices=['inspect','supervise','_worker','_decision','stop','revoke'])
 p.add_argument('--grant');p.add_argument('--sha256');p.add_argument('--signature')
 p.add_argument('--run');p.add_argument('--deadline',type=float)
 args=p.parse_args()
 if args.mode=='inspect':
  print(json.dumps({'enabled':False,'contract':CONTRACT,'independent_issuer':False,'production_activation':'NOT_AUTHORIZED'}));return 0
 if args.mode in ('stop','revoke'):
  # Restrictive control only. No SQL/credentials or STOP release endpoint.
  b=json.loads(root_file(BOOTSTRAP))
  if os.getuid()!=b['execution_uid']:raise Denied('CONTROL_UID')
  nonce=args.sha256 or ''
  if len(nonce)!=64 or any(c not in '0123456789abcdef' for c in nonce):raise Denied('NONCE')
  path=Path(b['ipc_root'])/nonce/'control'
  print(json.dumps(call(path,args.mode,{} if args.mode=='stop' else {'nonce':nonce},b['execution_uid'])));return 0
 if not args.grant or not args.sha256 or not args.signature:raise Denied('EXACT_SIGNED_GRANT_REQUIRED')
 c=authorize(args.grant,args.sha256,args.signature);b=c['binding'];g=c['grant']
 root=Path(b['private_root']);run=root/g['nonce'];ipc=Path(b['ipc_root'])/g['nonce']
 if args.mode=='supervise':
  if not Path(b['ipc_root']).is_dir() or Path(b['ipc_root']).is_symlink() or Path(b['ipc_root']).stat().st_uid!=b['execution_uid'] or Path(b['ipc_root']).stat().st_mode&0o077:raise Denied('PRIVATE_IPC_ROOT_REQUIRED')
  owner=kernel.PrivateCustody(run);ipc.mkdir(mode=0o700) # nonce custody is never reused
  deadline=time.monotonic()+c['authority']['deadline_seconds']
  owner.write('supervisor-context.json',kernel.encoded({'supervisor_pid':os.getpid(),'deadline':deadline,'authorization_sha256':args.sha256}))
  command=[b['python'],'-I',str(HERE/'cli.py'),'_worker','--grant',args.grant,'--sha256',args.sha256,'--signature',args.signature,'--run',str(run),'--deadline',str(deadline)]
  out=os.fdopen(os.open(run/'worker.private-stdout',os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),'wb')
  err=os.fdopen(os.open(run/'worker.private-stderr',os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),'wb')
  try:result=supervise(command,c['authority']['deadline_seconds'],out,err,on_timeout=lambda:cleanup_observation(c,run),stop_requested=lambda:Path(b['stop_path']).exists())
  finally:out.close();err.close()
  owner.write('supervisor-outcome.json',kernel.encoded(result));print(json.dumps(result))
  return 0 if result.get('status')=='WORKER_EXITED' and result.get('exit_code')==0 else 1
 if Path(args.run or '')!=run or args.deadline is None:raise Denied('FIXED_RUN_PATH')
 info=json.loads(owner_file(run/'supervisor-context.json',b))
 if info['authorization_sha256']!=args.sha256 or args.deadline!=info['deadline']:raise Denied('SUPERVISOR_BINDING')
 if args.mode=='_decision':
  worker=json.loads(owner_file(run/'worker-context.json',b))
  if worker['pid']!=os.getppid() or worker['supervisor_pid']!=info['supervisor_pid']:raise Denied('EPHEMERAL_DECISION_PARENT')
  db=None;ledger=None
  try:
   db=AdministratorSession(c,run/'decision.private-stderr');ledger=Ledger(root/'decision-ledger.sqlite')
   h=AdministratorDecision(ledger,c,run/'receipt',db,kernel,preflight(c),args.deadline,lambda p:owner_file(p,b))
   serve_many([(ipc/'decision',b['execution_uid'],{'prepare','decide','dispatch','status','outcome'},h.handle),(ipc/'control',b['execution_uid'],{'stop','revoke','status'},h.handle)])
  finally:
   if ledger:ledger.close()
   if db:db.close()
  return 0
 if info['supervisor_pid']!=os.getppid():raise Denied('INDEPENDENT_SUPERVISOR_REQUIRED')
 kernel.PrivateCustody.existing(run).write('worker-context.json',kernel.encoded({'pid':os.getpid(),'supervisor_pid':info['supervisor_pid']}))
 custody=kernel.PrivateCustody(run/'receipt')
 command=[b['python'],'-I',str(HERE/'cli.py'),'_decision','--grant',args.grant,'--sha256',args.sha256,'--signature',args.signature,'--run',str(run),'--deadline',str(args.deadline)]
 decision=subprocess.Popen(command,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,close_fds=True)
 db=None
 try:
  until=time.monotonic()+5
  while not (ipc/'decision').exists():
   if decision.poll() is not None or time.monotonic()>until:raise Denied('DECISION_START_FAILED')
   time.sleep(.01)
  db=AdministratorSession(c,run/'database.private-stderr')
  proxy=RemoteLedger(ipc/'decision',custody,c,b['execution_uid'])
  prior=None
  if g['action']!='publish':
   prior=root/g['prior_nonce']/'receipt'
   owner_file(prior/'private-records.json',b)
  result=execute(db,c,kernel,custody,proxy,root_file(Path(c['package'])/'cohort/current-cohort.json'),args.deadline,preflight(c),prior)
  print(json.dumps(result));return 0
 finally:
  if db:db.close()
  decision.terminate()
  try:decision.wait(timeout=3)
  except subprocess.TimeoutExpired:decision.kill();decision.wait(timeout=2)

def entrypoint():
 try:return_code=main()
 except Exception:
  print(json.dumps({'status':'BLOCKED_OR_UNKNOWN','retry':False}));raise SystemExit(1)
 raise SystemExit(return_code or 0)
if __name__=='__main__':entrypoint()
