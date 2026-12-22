"""Offline review candidate. Fixed root-owned bootstrap; no credentials are provisioned."""
import configparser,json,os,socket,stat,subprocess,time,sys
from pathlib import Path
from authorization import Denied,PROJECT,HOST,SCOPE,COHORT,KERNEL,sha,canonical,utc
from operation import CONTRACT,plan_digest
from execution_artifact import cutoff,verify as verify_execution
BOOTSTRAP=Path('/private/etc/tracekit-owner-release/issue585-admin.json' if sys.platform=='darwin' else '/etc/tracekit-owner-release/issue585-admin.json')

def root_file(path):
 p=Path(path)
 if not p.is_absolute() or p.is_symlink():raise Denied('ROOT_CUSTODY')
 s=p.stat()
 if s.st_uid!=0 or s.st_mode&0o022 or not stat.S_ISREG(s.st_mode):raise Denied('ROOT_CUSTODY')
 for parent in p.parents:
  if parent.is_symlink() or parent.stat().st_mode&0o022:raise Denied('ROOT_PARENT_CUSTODY')
 return p.read_bytes()

def owner_file(path,binding):
 root=Path(binding['private_root']);p=Path(path)
 if root.is_symlink() or root.stat().st_uid!=binding['execution_uid'] or stat.S_IMODE(root.stat().st_mode)!=0o700:raise Denied('OWNER_ROOT')
 if not p.is_absolute() or p.is_symlink() or root not in p.parents:raise Denied('OWNER_FILE_SCOPE')
 s=p.stat()
 if s.st_uid!=binding['execution_uid'] or not stat.S_ISREG(s.st_mode) or stat.S_IMODE(s.st_mode) not in (0o400,0o600):raise Denied('OWNER_FILE_CUSTODY')
 for parent in p.parents:
  if parent==root:break
  if parent.is_symlink() or parent.stat().st_uid!=binding['execution_uid'] or stat.S_IMODE(parent.stat().st_mode)!=0o700:raise Denied('OWNER_PARENT')
 return p.read_bytes()

def validate(g,b,m,now):
 if g.get('enabled') is not True or b.get('enabled') is not True:raise Denied('DISABLED')
 if g.get('contract')!=CONTRACT or g.get('administrator_commit_authorized') is not True or g.get('postdecision_risk_accepted') is not True:raise Denied('ADMIN_TRUST_CONTRACT')
 if g.get('action') not in ('publish','rollback','reconcile'):raise Denied('FIXED_ACTION')
 if g.get('binding_sha256')!=sha(canonical(b)) or g.get('manifest_sha256')!=sha(m):raise Denied('SOURCE_BINDING')
 a=g['authority']
 if g.get('authority_sha256')!=sha(canonical(a)) or a.get('project')!=PROJECT or a.get('scope')!=SCOPE or a.get('cohort_sha256')!=COHORT or a.get('accepted_head')!='6bfa1e3cc6fe8e530817d5ad3ff2090bfeabc62c':raise Denied('EXACT_AUTHORITY')
 cutoff(a.get('forward_from'))
 if a.get('lock_mode')!='candidate-row':raise Denied('NO_LOCK_FALLBACK')
 if g['action']=='publish' and not 0<=utc(a['window_start'])-utc(a['forward_from'])<=300:raise Denied('STALE_OR_FUTURE_PUBLICATION_CUTOFF')
 if not utc(a['window_start'])<=now<utc(a['window_end']) or not 0<utc(a['window_end'])-utc(a['window_start'])<=3600:raise Denied('WINDOW')
 if type(a.get('deadline_seconds')) is not int or not 5<=a['deadline_seconds']<=90 or now+a['deadline_seconds']>utc(a['window_end']):raise Denied('DEADLINE')
 if b.get('project')!=PROJECT or b.get('host')!=HOST or b.get('port')!=5432 or b.get('database')!='postgres' or b.get('database_role')!='postgres' or b.get('transport')!='direct-libpq-tls-verify-full' or b.get('operator_oid')!=16384:raise Denied('EXACT_ADMIN_TRANSPORT')
 if b.get('execution_hostname')!=socket.gethostname() or b.get('stop_authority_host')!=b['execution_hostname']:raise Denied('AUTHORITATIVE_STOP_HOST')
 if a.get('stop_custodian_decision')!='EXACT_MANUAL_OPERATION_AUTHORIZED_NO_STOP_BYPASS' or a.get('host_first_empty_state_accepted') is not True:raise Denied('STOP_OR_HOST_FIRST')
 if set(a.get('operators',{}))!={'database','cloudflare','vercel','stop_custodian'} or any(not isinstance(v,str) or not v.strip() or v=='UNBOUND' for v in a['operators'].values()):raise Denied('NAMED_OPERATORS')
 d=a.get('deployments',{})
 if d.get('hostname')!='app.trace-kit.io' or any(not isinstance(d.get(k),str) or d[k] in ('','UNBOUND') for k in ('core_version','vercel_deployment','core_rollback','vercel_rollback','mitch_user_id')):raise Denied('IMMUTABLE_TARGETS')
 for obj,keys in [(b,('review_acceptance_sha256','stop_authority_contract_sha256','catalog_fingerprint','allowed_signers_sha256','ca_sha256','psql_sha256','python_sha256')),(g,('nonce','plan_sha256','stage_evidence_sha256'))]:
  for k in keys:
   if not isinstance(obj.get(k),str) or len(obj[k])!=64 or any(c not in '0123456789abcdef' for c in obj[k]):raise Denied('UNBOUND_'+k)
 if g['action']!='publish':
  for k in ('prior_nonce','receipt_sha256'):
   if len(g.get(k,''))!=64 or any(c not in '0123456789abcdef' for c in g[k]):raise Denied('PRIOR_RECEIPT')
 return a

def authorize(grant_path,expected,signature_path):
 if os.environ.get('TRACEKIT_ISSUE585_ADMIN_RELEASE_ENABLE')!='EXACT_REVIEWED_SIGNED_OWNER_GRANT':raise Denied('DISABLED_BY_DEFAULT')
 if not __import__('sys').flags.isolated:raise Denied('ISOLATED_INTERPRETER_REQUIRED')
 b=json.loads(root_file(BOOTSTRAP))
 if os.geteuid()!=b.get('execution_uid'):raise Denied('EXACT_OPERATOR_UID')
 raw=owner_file(grant_path,b)
 if sha(raw)!=expected:raise Denied('GRANT_HASH')
 g=json.loads(raw);package=Path(b['package']);m=root_file(package/'manifest.json')
 a=validate(g,b,m,time.time())
 if sha(root_file(b['review_acceptance']))!=b['review_acceptance_sha256'] or sha(root_file(b['stop_authority_contract']))!=b['stop_authority_contract_sha256']:raise Denied('REVIEW_AND_STOP_HANDOFF_REQUIRED')
 anchor=root_file(b['allowed_signers'])
 if sha(anchor)!=b['allowed_signers_sha256']:raise Denied('TRUST_ANCHOR')
 owner_file(signature_path,b)
 verify=subprocess.run(['/usr/bin/ssh-keygen','-Y','verify','-f',b['allowed_signers'],'-I',b['owner_principal'],'-n','tracekit-issue585-admin-release','-s',str(signature_path)],input=raw,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=5,env={'PATH':'/usr/bin:/bin','LANG':'C.UTF-8'})
 if verify.returncode:raise Denied('OWNER_SIGNATURE')
 manifest=json.loads(m)
 if manifest.get('accepted_kernel_sha256')!=KERNEL or manifest.get('files',{}).get('kernel/private_operation.py')!=KERNEL or manifest['files'].get('cohort/current-cohort.json')!=COHORT:raise Denied('ACCEPTED_KERNEL_COHORT')
 required={'production/'+n for n in ('authorization.py','transport.py','supervisor.py','engine.py','cli.py','catalog.sql','lock_broker.py','lock-broker.sql','lock-broker-catalog.sql','backend_identity.py')}
 required|={'kernel/'+n for n in ('private_operation.py','guarded-apply.sql','rollback.sql')}
 required|={'admin_release/'+n for n in ('operation.py','admin_authority.py','cli.py','builder.py','decision.py','execution_artifact.py','guarded-apply.sql','catalog.sql','ledger.py','protocol.py')}
 required.add('cohort/current-cohort.json')
 if set(manifest['files'])!=required:raise Denied('COMPLETE_SOURCE_MANIFEST_REQUIRED')
 if manifest.get('forward_from')!=a['forward_from'] or manifest['files']['admin_release/guarded-apply.sql']!=a.get('execution_sql_sha256'):raise Denied('IMMUTABLE_CUTOFF_BINDING')
 if manifest['files']['kernel/guarded-apply.sql']!='d343ddda95c18acf3f80a125fe5c738da252cd040b3f3421033ab29cf7d008c0' or manifest['files']['kernel/rollback.sql']!='6db4efae61257e4b87d2dc31cad5b8e6820d06c70ddc5abf8caad4f1b8d46e1b':raise Denied('ACCEPTED_FIXED_SQL')
 if manifest['files']['admin_release/ledger.py']!='1d00553ba3089a15e568d0926c518953b5f9adb5976a1c2b4c7391910e50ad8a':raise Denied('ACCEPTED_DECISION_LEDGER')
 for name,digest in manifest['files'].items():
  if '..' in Path(name).parts or Path(name).is_absolute() or sha(root_file(package/name))!=digest:raise Denied('IMMUTABLE_SOURCE')
 if Path(__file__).resolve()!=package/'admin_release/admin_authority.py':raise Denied('EXECUTING_SOURCE_BINDING')
 for path,key in [(b['python'],'python_sha256'),(b['psql'],'psql_sha256')]:
  if sha(root_file(path))!=b[key]:raise Denied('EXECUTABLE_PIN')
 c={'grant':g,'binding':b,'authority':a,'authorization_sha256':expected,'package':str(package)}
 verify_execution(c,time.time())
 if plan_digest(c,root_file(package/'cohort/current-cohort.json'))!=g['plan_sha256']:raise Denied('MUTATION_PLAN')
 return c
