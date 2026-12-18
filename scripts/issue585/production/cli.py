"""Disabled production entrypoint; immutable root-owned install required for execute."""
import sys
if any(a in ('execute','_worker') for a in sys.argv) and not sys.flags.isolated:
    raise SystemExit('isolated_python_required')
import argparse
import importlib.util
import json
import os
import stat
import socket
import time
from pathlib import Path

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
from authorization import authorize,private_file,Denied,sha,executable
from supervisor import supervise

def freeze_check(package):
    if package!=Path('/opt/tracekit-release/issue585'):raise Denied('immutable_install_required')
    for p in [package,*package.rglob('*')]:
        s=p.stat()
        if p.is_symlink() or s.st_uid!=0 or stat.S_IMODE(s.st_mode)&0o222:raise Denied('root_readonly_package_required')

def load_kernel(package):
    path=package/'kernel/private_operation.py'
    spec=importlib.util.spec_from_file_location('accepted_issue585_kernel',path);kernel=importlib.util.module_from_spec(spec);spec.loader.exec_module(kernel);return kernel

def private_custody_root():
    custody_root=Path('/var/lib/tracekit-release/issue585')
    s=custody_root.stat()
    if custody_root.is_symlink() or s.st_uid!=0 or stat.S_IMODE(s.st_mode)!=0o700:raise Denied('private_root_custody_required')
    return custody_root

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('command',choices=['inspect','execute','_worker'])
    parser.add_argument('--binding',default='/etc/tracekit-release/issue585/binding.json')
    parser.add_argument('--authorization');parser.add_argument('--authorization-sha256');parser.add_argument('--signature');parser.add_argument('--manifest')
    parser.add_argument('--stage-evidence');parser.add_argument('--run-directory');parser.add_argument('--prior-receipt');parser.add_argument('--deadline',type=float)
    args=parser.parse_args()
    if args.command=='inspect':
        print(json.dumps({'enabled':False,'project':'uoeosoiegatlqtzemsfv','mode':'candidate-row','requires':'signed concrete owner grant, root immutable install, approved identity/transport/targets/holds/STOP'}));return
    package=HERE.parent
    if os.geteuid()!=0:raise Denied('root_controlled_operator_required')
    freeze_check(package)
    if Path(args.binding)!=Path('/etc/tracekit-release/issue585/binding.json'):raise Denied('fixed_trust_binding_required')
    context=authorize(args.authorization,args.authorization_sha256,args.signature,args.binding,args.manifest,time.time())
    b=context['binding']
    if socket.gethostname().split('.')[0]!=b['execution_hostname'] or Path(b['stop_path']).exists():raise Denied('STOP_or_operator_host_gate')
    if str(Path(sys.executable).resolve())!=executable(b['python'],b['python_sha256']):raise Denied('interpreter_pin_mismatch')
    executable(b['psql'],b['psql_sha256'])
    if Path(context['package'])!=package:raise Denied('manifest_install_mismatch')
    from engine import stage_evidence
    stage_evidence(context,args.stage_evidence,private_file,time.time())
    kernel=load_kernel(package)
    custody_root=private_custody_root()
    if args.command=='execute':
        run=custody_root/context['grant']['nonce'];run.mkdir(mode=0o700) # O_EXCL nonce fence: no retries
        deadline=time.monotonic()+context['authority']['deadline_seconds']
        info={'authorization_sha256':context['authorization_sha256'],'deadline':deadline,'created_at':time.time(),'supervisor_pid':os.getpid()}
        owner=kernel.PrivateCustody.existing(run);owner.write('supervisor-context.json',kernel.encoded(info))
        command=[sys.executable,'-I','-B',str(HERE/'cli.py'),'_worker','--binding',args.binding,'--authorization',args.authorization,'--authorization-sha256',args.authorization_sha256,'--signature',args.signature,'--manifest',args.manifest,'--stage-evidence',args.stage_evidence,'--run-directory',str(run),'--deadline',str(deadline)]
        if args.prior_receipt:command+=['--prior-receipt',args.prior_receipt]
        out=open(run/'worker.stdout','xb');err=open(run/'worker.stderr','xb');os.chmod(run/'worker.stdout',0o600);os.chmod(run/'worker.stderr',0o600)
        def cleanup():
            # Never a global cancel. Match PID, backend start, role and grant-specific app name.
            from transport import ProductionSession
            identity_path=run/'backend-identity.json'
            if not identity_path.exists():return {'status':'NO_BACKEND_IDENTITY_UNKNOWN_RECONCILE'}
            identity=json.loads(private_file(identity_path));control=None
            try:
                control=ProductionSession(context,kernel,run/'cleanup.private-stderr')
                condition='pid='+str(int(identity['pid']))+' AND usename='+kernel.literal(identity['role'])+' AND application_name='+kernel.literal(identity['application_name'])+' AND backend_start='+kernel.literal(identity['backend_start'])+'::timestamptz'
                result=control.value('SELECT coalesce(jsonb_agg(pg_terminate_backend(pid)),\'[]\'::jsonb) FROM pg_stat_activity WHERE '+condition)
                return {'status':'MATCHED_BACKEND_TERMINATION_REQUESTED','results':result}
            except Exception:return {'status':'BACKEND_RECONCILIATION_REQUIRED'}
            finally:
                if control:control.close()
        try:result=supervise(command,context['authority']['deadline_seconds'],out,err,on_timeout=cleanup,stop_requested=lambda:Path(b['stop_path']).exists())
        finally:out.close();err.close()
        return seal_supervisor_outcome(owner,kernel,result)
    run=Path(args.run_directory)
    if run!=custody_root/context['grant']['nonce']:raise Denied('run_nonce_mismatch')
    info=json.loads(private_file(run/'supervisor-context.json'))
    if info['supervisor_pid']!=os.getppid() or info['authorization_sha256']!=context['authorization_sha256'] or info['deadline']!=args.deadline:raise Denied('independent_supervisor_required')
    from transport import ProductionSession,validate_preflight
    from engine import publish,restore_or_reconcile
    db=None
    try:
        db=ProductionSession(context,kernel,run/'database.private-stderr')
        def preflight(session):
            observation=session.value((HERE/'catalog.sql').read_text());identity=validate_preflight(observation,context)
            return identity
        identity=preflight(db)
        kernel.PrivateCustody.existing(run).write('backend-identity.json',kernel.encoded(identity))
        custody=kernel.PrivateCustody(run/'receipt')
        if context['grant']['action']=='publish':result=publish(db,context,kernel,custody,(package/'cohort/current-cohort.json').read_bytes(),args.deadline,preflight)
        else:
            prior=Path(args.prior_receipt).resolve()
            if prior.parent.parent!=custody_root or prior.name!='receipt':raise Denied('prior_private_custody_required')
            result=restore_or_reconcile(db,context,kernel,custody,prior,args.deadline,preflight)
        print(json.dumps(result))
    finally:
        if db:db.close()

def seal_supervisor_outcome(owner,kernel,result):
    # Seal before reporting; uncertain outcomes never become shell success.
    owner.write('supervisor-outcome.json',kernel.encoded(result))
    print(json.dumps(result))
    return 0 if result.get('status')=='WORKER_EXITED' and result.get('exit_code')==0 else 1

def entrypoint():
    try:code=main()
    except Exception:
        # No traceback/SQL/paths/payloads in public output. Private child stderr is SQLSTATE-only.
        print(json.dumps({'status':'BLOCKED_OR_UNKNOWN','retry':False}));raise SystemExit(1)
    raise SystemExit(code or 0)

if __name__=='__main__':entrypoint()
