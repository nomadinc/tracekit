"""No general SQL delegation: replace only the accepted ten-table SUE statement.
The independent grant custodian must authorize this exact live transaction in
protected DB custody. A local acknowledgement alone grants no database power.
"""
import json
import time
from pathlib import Path
from authorization import COHORT,SCOPE,Denied,private_file,sha

HERE=Path(__file__).resolve().parent
TABLES=('platform_orders','people','person_source_identities','commerce_source_mappings','commerce_evidence_records','commerce_sync_runs','commerce_sync_schedules','tracekit_context_publication_routes','tracekit_historical_publication_approvals','tracekit_published_orders')
LOCK='LOCK TABLE '+','.join('public.'+t for t in TABLES)+' IN SHARE UPDATE EXCLUSIVE MODE'

def validate_observation(report,context):
    for field in ('lock_helper_installer','lock_permit_custodian'):
        name=context['binding'].get(field)
        if not isinstance(name,str) or not name.strip() or name=='UNBOUND':raise Denied('lock_authority_custodian_unbound')
    expected=context['binding'].get('lock_broker_fingerprint')
    if not isinstance(expected,str) or len(expected)!=64 or any(c not in '0123456789abcdef' for c in expected) or report.get('valid') is not True or report.get('fingerprint')!=expected:
        raise Denied('lock_broker_catalog_or_authority_unbound')

def inspect(db,context):
    validate_observation(db.value((HERE/'lock-broker-catalog.sql').read_text()),context)

def lock_sources(db,guards,context,kernel,custody,check_deadline):
    if tuple(kernel.TABLES)!=TABLES:raise Denied('accepted_lock_identity_changed')
    inspect(db,context)
    for key,value in {'authority_sha256':context['grant']['authority_sha256'],'authorization_sha256':context['authorization_sha256'],'manifest_sha256':context['manifest_sha256'],'action':context['grant']['action'],'nonce':context['grant']['nonce']}.items():
        db.sql('SET LOCAL tracekit.issue585.'+key+'='+kernel.literal(value))
    request=db.value("SELECT jsonb_build_object('backend_pid',pg_backend_pid(),'backend_start',(SELECT backend_start::text FROM pg_stat_activity WHERE pid=pg_backend_pid()),'transaction_id',pg_current_xact_id()::text,'caller',session_user,'transaction_start',transaction_timestamp()::text,'relation_oids',ARRAY["+','.join(kernel.literal('public.'+t)+'::regclass::oid' for t in TABLES)+'])')
    request.update(authorization_sha256=context['authorization_sha256'],authority_sha256=context['grant']['authority_sha256'],manifest_sha256=context['manifest_sha256'],nonce=context['grant']['nonce'],action=context['grant']['action'],scope=SCOPE,cohort_sha256=COHORT)
    request_sha=custody.write('lock-request.json',kernel.encoded(request))
    # Root custodian verifies signed grant, STOP, host/holds, exact live backend,
    # txid, reviewed catalog and deadline before inserting a <=90s permit. Then
    # publishes this checksum acknowledgement. No permit writer exists in CLI.
    ack=custody.path/'lock-permit.json'
    while not ack.exists():
        check_deadline();time.sleep(.05)
    if json.loads(private_file(ack))!={'lock_request_sha256':request_sha}:raise Denied('lock_permit_ack_mismatch')
    check_deadline()
    class CandidateSession:
        acquired=False
        def value(self,sql):return db.value(sql)
        def sql(self,sql):
            if sql==LOCK:
                inspect(db,context);db.sql('SELECT tracekit_issue585_lock.acquire()');self.acquired=True
            elif sql.startswith('LOCK '):raise Denied('unapproved_lock_statement')
            else:return db.sql(sql)
    session=CandidateSession()
    kernel.lock_sources(session,guards,'candidate-row')
    if not session.acquired:raise Denied('complete_candidate_lock_required')
    inspect(db,context);check_deadline()
