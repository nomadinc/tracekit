"""Offline authorization gate. No database, network, key creation or secret lookup."""
import datetime as dt
import hashlib
import json
import os
import socket
import stat
import subprocess
from pathlib import Path

PROJECT='uoeosoiegatlqtzemsfv'
HOST='db.'+PROJECT+'.supabase.co'
ACCEPTED='4c281321da95d0509266a67b1c8926db498c3614'
COHORT='a49d9818220321278da5533b50a8b6d35a193e9746aeb6a300019074136487dc'
KERNEL='20de3480099d8cf1d70e3e8ad9484d511659e839c8650cb0670ef83fd3864b88'
SCOPE={'organization_id':'8f6bb14b-2126-49b8-bfdb-c60edbc3549b','account_id':'4dcad1a0-48af-4c5c-8b32-15c1c89ccd1d','connection_id':'4e644c93-7839-4a82-8470-1c6f25825f26','provider_account_id':'e7c2b1e5-8465-4341-8f8c-89bc05cca367','business_context_id':'stem-labs-8f6bb14b','provider':'next29','purpose':'sales'}
CORE_ROLLBACK='9d782887-c00a-4799-a772-b5f3ead0518f'
UI_ROLLBACK='dpl_FWCkRWM6LihXNjEK2zzU1hQ8uYbE'

class Denied(Exception):pass
def sha(b):return hashlib.sha256(b).hexdigest()
def canonical(v):return json.dumps(v,sort_keys=True,separators=(',',':'),ensure_ascii=False).encode()
def utc(v):
    parsed=dt.datetime.fromisoformat(v.replace('Z','+00:00'))
    if parsed.tzinfo is None:raise Denied('timezone_required')
    return parsed.timestamp()
def private_file(path,uid=0):
    p=Path(path)
    if not p.is_absolute() or p.is_symlink():raise Denied('unsafe_private_path')
    s=p.stat()
    if s.st_uid!=uid or not stat.S_ISREG(s.st_mode) or stat.S_IMODE(s.st_mode) not in (0o400,0o600):raise Denied('private_file_custody_required')
    for parent in p.parents:
        s=parent.stat()
        if parent.is_symlink() or s.st_uid!=uid or stat.S_IMODE(s.st_mode)&0o022:raise Denied('unsafe_private_parent')
    return p.read_bytes()
def validate_payload(g,b,manifest_bytes,now):
    if g.get('schema_version')!=1 or g.get('enabled') is not True or b.get('enabled') is not True:raise Denied('disabled_by_default')
    if g.get('action') not in ('publish','rollback','reconcile'):raise Denied('unapproved_action')
    if g.get('binding_sha256')!=sha(canonical(b)) or g.get('manifest_sha256')!=sha(manifest_bytes):raise Denied('artifact_binding_mismatch')
    a=g.get('authority',{})
    if g.get('authority_sha256')!=sha(canonical(a)):raise Denied('authority_digest_mismatch')
    if a.get('project')!=PROJECT or a.get('scope')!=SCOPE or a.get('accepted_head')!=ACCEPTED or a.get('cohort_sha256')!=COHORT:raise Denied('source_or_scope_mismatch')
    if a.get('lock_mode')!='candidate-row' or a.get('maintenance_impact_accepted') is not True:raise Denied('no_global_fallback')
    if a.get('forward_from')!='2026-12-18T09:00:00Z':raise Denied('cutoff_requires_new_reviewed_sql')
    if not utc(a['window_start'])<=now<utc(a['window_end']) or utc(a['window_end'])-utc(a['window_start'])>3600:raise Denied('outside_exact_window')
    if not isinstance(a.get('deadline_seconds'),int) or not 5<=a['deadline_seconds']<=90 or now+a['deadline_seconds']>utc(a['window_end']):raise Denied('deadline_invalid')
    if a.get('deadline_backend_termination_accepted') is not True or a.get('cleanup_grace_seconds')!=10:raise Denied('deadline_cleanup_grant_required')
    if not g.get('nonce') or len(g['nonce'])!=64 or any(c not in '0123456789abcdef' for c in g['nonce']):raise Denied('nonce_invalid')
    if b.get('project')!=PROJECT or b.get('host')!=HOST or b.get('port')!=5432 or b.get('database')!='postgres' or b.get('transport')!='direct-libpq-tls-verify-full':raise Denied('unapproved_transport')
    for field in ('catalog_fingerprint','ca_sha256','psql_sha256','python_sha256','allowed_signers_sha256'):
        if not isinstance(b.get(field),str) or len(b[field])!=64 or any(c not in '0123456789abcdef' for c in b[field]):raise Denied('binding_fingerprint_unbound')
    if not isinstance(b.get('server_version_num'),int) or not 170000<=b['server_version_num']<180000:raise Denied('reviewed_server_version_required')
    if not b.get('database_role') or b['database_role'] in ('UNBOUND','postgres','service_role','authenticator','supabase_admin','cli_login_postgres','tracekit_migration_auditor'):raise Denied('execution_identity_unbound_or_forbidden')
    if not b.get('execution_hostname') or b.get('stop_authority_host')!=b['execution_hostname'] or b.get('stop_path')!='/etc/nomad-control/STOP':raise Denied('authoritative_stop_host_unbound')
    if a.get('database_role')!=b['database_role']:raise Denied('execution_identity_mismatch')
    if set(a.get('operators',{}))!={'database','cloudflare','vercel','stop_custodian'} or any(not isinstance(v,str) or not v.strip() or v=='UNBOUND' for v in a['operators'].values()):raise Denied('named_operators_required')
    target=a.get('deployments',{})
    for key in ('core_version','vercel_deployment','mitch_user_id'):
        if not isinstance(target.get(key),str) or target[key] in ('','UNBOUND'):raise Denied('immutable_targets_and_client_identity_required')
    if target.get('core_rollback')!=CORE_ROLLBACK or target.get('vercel_rollback')!=UI_ROLLBACK or target.get('hostname')!='app.trace-kit.io':raise Denied('rollback_or_hostname_mismatch')
    if a.get('host_first_empty_state_accepted') is not True or a.get('stop_custodian_decision')!='EXACT_OPERATION_AUTHORIZED_NO_STOP_BYPASS':raise Denied('host_first_or_stop_grant_missing')
    if g['action']!='publish' and any(not isinstance(g.get(k),str) or len(g[k])!=64 for k in ('receipt_sha256','prior_authority_sha256')):raise Denied('external_rollback_receipt_sha_required')
    return a

def executable(path,expected_sha):
    p=Path(path).resolve();s=p.stat()
    if not p.is_absolute() or s.st_uid!=0 or stat.S_IMODE(s.st_mode)&0o022 or not stat.S_ISREG(s.st_mode) or sha(p.read_bytes())!=expected_sha:raise Denied('trusted_executable_required')
    return str(p)
def authorize(grant_path,expected_sha,signature_path,binding_path,manifest_path,now,private_reader=private_file):
    if os.environ.get('TRACEKIT_ISSUE585_PRODUCTION_ENABLE')!='EXACT_SIGNED_OWNER_GRANT':raise Denied('disabled_by_default')
    raw=private_reader(grant_path)
    if sha(raw)!=expected_sha:raise Denied('authorization_checksum_mismatch')
    g=json.loads(raw);b=json.loads(private_reader(binding_path));m=Path(manifest_path).read_bytes()
    a=validate_payload(g,b,m,now)
    signers=private_reader(b['allowed_signers'])
    if sha(signers)!=b.get('allowed_signers_sha256'):raise Denied('trust_anchor_mismatch')
    private_reader(signature_path)
    verified=subprocess.run(['/usr/bin/ssh-keygen','-Y','verify','-f',b['allowed_signers'],'-I',b['owner_principal'],'-n','tracekit-issue585-release','-s',str(signature_path)],input=raw,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=5,env={'PATH':'/usr/bin:/bin','LANG':'C.UTF-8'})
    if verified.returncode:raise Denied('owner_signature_invalid')
    manifest=json.loads(m)
    if manifest.get('accepted_kernel_sha256')!=KERNEL or manifest.get('files',{}).get('kernel/private_operation.py')!=KERNEL or manifest.get('files',{}).get('kernel/guarded-apply.sql')!='d343ddda95c18acf3f80a125fe5c738da252cd040b3f3421033ab29cf7d008c0' or manifest.get('files',{}).get('kernel/rollback.sql')!='6db4efae61257e4b87d2dc31cad5b8e6820d06c70ddc5abf8caad4f1b8d46e1b':raise Denied('accepted_kernel_mismatch')
    package=Path(manifest_path).resolve().parent
    for relative,digest in manifest['files'].items():
        p=package/relative
        if p.is_symlink() or '..' in Path(relative).parts or not p.is_file() or sha(p.read_bytes())!=digest:raise Denied('runtime_source_hash_mismatch')
    return {'grant':g,'binding':b,'authority':a,'manifest_sha256':sha(m),'authorization_sha256':expected_sha,'package':str(package)}
