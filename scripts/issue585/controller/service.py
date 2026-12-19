"""Disabled production bootstrap. No dynamic module/SQL/command request input.
No activation/profile/operator or credentials are provisioned by this module.
"""
import argparse,json,os,sys
from pathlib import Path
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
from ledger import Denied,Ledger,sha,canonical
from protocol import call,envelope,serve_many,serve
from authority import Registry

def main():
 p=argparse.ArgumentParser();p.add_argument('mode',choices=['inspect','controller','issuer']);a=p.parse_args()
 if a.mode=='inspect':print(json.dumps({'enabled':False,'contract':'issue585-trusted-controller-v1','production_activation':'NOT_AUTHORIZED','strict_physical_commit_guarantee':False}));return
 if not sys.flags.isolated or os.geteuid()!=0 or os.environ.get('TRACEKIT_ISSUE585_CONTROLLER_ENABLE')!='EXACT_REVIEWED_OWNER_GRANT':raise Denied('disabled')
 from authorization import private_file
 config=json.loads(private_file('/etc/tracekit-controller/issue585/'+a.mode+'.json'))
 if config.get('enabled') is not True or len(config.get('independent_profile_acceptance_sha256',''))!=64 or any(x not in '0123456789abcdef' for x in config['independent_profile_acceptance_sha256']):raise Denied('profile_acceptance_required')
 from cli import freeze_check
 freeze_check(Path('/opt/tracekit-release/issue585'))
 for f in HERE.glob('*.py'):
  st=f.stat()
  if f.is_symlink() or st.st_uid!=0 or st.st_mode&0o222:raise Denied('immutable_controller_required')
 # Static root-controlled paths, never publisher-supplied. Actual profile and
 # immutable configs must be independently accepted before this entrypoint runs.
 for key in ('private_root','authority_store'):
  path=Path(config[key]);st=path.stat()
  if path.is_symlink() or st.st_uid!=0 or st.st_mode&0o077:raise Denied('private_root_required')
 registry=Registry(config['authority_store'])
 if a.mode=='issuer':
  from issuer import Issuer
  from transport import ProductionSession
  from cli import load_kernel
  from engine import stage_evidence
  bootstrap=registry.load(config['authorization_sha256']);k=load_kernel(Path(bootstrap['package']))
  # Separate permit-only service configuration is private to issuer domain.
  if config['permit_transport'].get('database_role')!='tracekit_issue585_permit_operator':raise Denied('permit_identity_only')
  ctx={**bootstrap,'binding':{**bootstrap['binding'],**config['permit_transport']}}
  db=ProductionSession(ctx,k,Path(config['private_root'])/('issuer-db-'+__import__('uuid').uuid4().hex+'.stderr'))
  ledger=Ledger(Path(config['private_root'])/'decision.sqlite')
  obj=Issuer(ledger,registry,db,config['controller_receipts'],private_file,lambda c:stage_evidence(c,c['directory']/'stage-evidence.json',private_file,__import__('time').time()),lambda:Path('/etc/nomad-control/STOP').exists())
  serve_many([(config['socket'],config['controller_uid'],{'prepare','decide','dispatch','outcome','status'},obj.handle),(config['control_socket'],config['stop_custodian_uid'],{'revoke','stop'},obj.control)])
 else:
  from controller import Controller
  from transport import ProductionSession,validate_preflight
  from cli import load_kernel
  context=registry.load(config['authorization_sha256']);k=load_kernel(Path(context['package']))
  def issuer(method,body):return call(config['issuer_socket'],method,body,expected_uid=config['issuer_uid'])
  def locked(c,custody):
   raw=(custody.path/'lock-request.json').read_bytes();ack=issuer('prepare',{'authorization_sha256':c['authorization_sha256'],'request_sha256':sha(raw)})
   if ack['lock_request_sha256']!=sha(raw):raise Denied('prepare_ack')
   custody.write('lock-permit.json',canonical({'lock_request_sha256':sha(raw)}))
  def preflight(db):return validate_preflight(db.value((HERE.parent/'production/catalog.sql').read_text()),context)
  ctl=Controller(registry,issuer,lambda c,run:ProductionSession(c,k,run/'database.stderr'),k,config['private_root'],preflight,locked)
  # Same accepted supervisor wraps the whole trusted worker process externally;
  # require parent identity/pinned host profile before any serving can occur.
  if str(os.getppid())!=os.environ.get('TRACEKIT_ISSUE585_CONTROLLER_PARENT'):raise Denied('independent_supervisor_required')
  result=serve(config['socket'],lambda m,b:ctl.submit(envelope(m,b)),{'submit'},config['publisher_uid'],once=True)
  if not result['ok']:raise Denied('controller_operation_failed')
if __name__=='__main__':
 try:main()
 except Exception:
  print(json.dumps({'status':'BLOCKED_OR_UNKNOWN','retry':False}));raise SystemExit(1)
