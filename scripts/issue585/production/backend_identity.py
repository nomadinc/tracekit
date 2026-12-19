"""C01 canonical PostgreSQL identity; no wildcard or role-wide termination."""
import hashlib
from authorization import Denied

DOMAIN='tracekit.issue585.backend.v1:'

def application_name(nonce,authorization_sha256):
    for value in (nonce,authorization_sha256):
        if not isinstance(value,str) or len(value)!=64 or any(c not in '0123456789abcdef' for c in value):
            raise Denied('backend_release_identity_invalid')
    # 5 ASCII prefix bytes + 56 hex chars = 61 bytes; 224-bit digest commitment.
    return 'i585-'+hashlib.sha256((DOMAIN+nonce+':'+authorization_sha256).encode('ascii')).hexdigest()[:56]

def capture(observation,context):
    nonce=context['grant']['nonce'];authority=context['authorization_sha256']
    expected=application_name(nonce,authority)
    role=context['binding']['database_role']
    if observation.get('session_user')!=role or observation.get('current_user')!=role:raise Denied('backend_capture_role_mismatch')
    if observation.get('application_name')!=expected:raise Denied('backend_stored_application_name_mismatch')
    return {'pid':observation['backend_pid'],'backend_start':observation['backend_start'],'role':context['binding']['database_role'],'application_name':expected,'release_nonce':nonce,'authorization_sha256':authority}

def terminate(control,identity,context,kernel):
    nonce=context['grant']['nonce'];authority=context['authorization_sha256']
    expected=application_name(nonce,authority)
    if identity.get('release_nonce')!=nonce or identity.get('authorization_sha256')!=authority or identity.get('application_name')!=expected or identity.get('role')!=context['binding']['database_role']:
        raise Denied('cleanup_release_identity_mismatch')
    pid=identity.get('pid');start=identity.get('backend_start')
    if type(pid) is not int or pid<=0 or not isinstance(start,str) or not start:raise Denied('cleanup_backend_identity_invalid')
    condition='a.pid='+str(pid)+' AND a.usename='+kernel.literal(identity['role'])+' AND a.application_name='+kernel.literal(expected)+' AND a.backend_start='+kernel.literal(start)+'::timestamptz'
    # Additional exclusions narrow the exact predicate. Never target the control
    # connection, internal workers or a role that acquired privileged flags.
    sql="SELECT coalesce(jsonb_agg(pg_terminate_backend(a.pid)),'[]'::jsonb) FROM pg_stat_activity a JOIN pg_roles r ON r.oid=a.usesysid WHERE "+condition+" AND a.pid<>pg_backend_pid() AND a.backend_type='client backend' AND NOT(r.rolsuper OR r.rolbypassrls OR r.rolreplication OR r.rolcreaterole OR r.rolcreatedb)"
    return control.value(sql)
