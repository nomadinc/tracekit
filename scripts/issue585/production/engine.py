"""Candidate-row only lifecycle; accepted kernel remains byte-identical."""
import json
import time
from decimal import Decimal
from pathlib import Path
from authorization import COHORT,Denied,sha,utc
from lock_broker import lock_sources

def deadline(context,monotonic_deadline,clock=time.monotonic):
    if Path(context['binding']['stop_path']).exists():raise Denied('STOP_present')
    if clock()+2>=monotonic_deadline or time.time()+2>=utc(context['authority']['window_end']):raise Denied('deadline_or_window_near_expiry')

def stage_evidence(context,path,private_reader,now):
    raw=private_reader(path)
    if sha(raw)!=context['grant'].get('stage_evidence_sha256'):raise Denied('stage_evidence_checksum_mismatch')
    e=json.loads(raw);a=context['authority'];d=a['deployments']
    if not 0<=now-e['observed_at_epoch']<=120:raise Denied('stale_stage_evidence')
    required={'project':a['project'],'scope':a['scope'],'serving_vercel_deployment':d['vercel_deployment'],'serving_core_version':d['core_version'],'hostname':'app.trace-kit.io','host_first':True,'empty_state_risk_accepted':True,'webhook_runtime':'disabled','production_webhook_status':404,'core_manual_write_gate':True,'live_validation_production_denied':True,'manual_ingestion_held':True,'writers_drained':True,'two_zero_inflight_observations':True,'stop_grant_applies':True,'mitch_user_id':d['mitch_user_id']}
    if any(e.get(k)!=v for k,v in required.items()):raise Denied('host_first_writer_or_stop_evidence_failed')
    return e

def publish(db,context,kernel,custody,cohort_bytes,monotonic_deadline,preflight):
    # Production authorize() fixes this to COHORT; native harness uses synthetic bytes.
    if sha(cohort_bytes)!=context['authority']['cohort_sha256']:raise Denied('cohort_checksum_mismatch')
    cohort=json.loads(cohort_bytes);guards=cohort['guards']
    if len(guards)!=158 or cohort['verified_orders']!=158 or cohort['verified_people']!=155 or cohort['excluded_count']!=87:raise Denied('cohort_contract_mismatch')
    db.sql("BEGIN ISOLATION LEVEL READ COMMITTED; SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='10s'; SET LOCAL idle_in_transaction_session_timeout='15s'")
    requested=False
    try:
        deadline(context,monotonic_deadline)
        db.sql('SET LOCAL tracekit.issue585.authority_sha256='+kernel.literal(context['grant']['authority_sha256']))
        lock_sources(db,guards,context,kernel,custody,lambda:deadline(context,monotonic_deadline))
        preflight(db)  # catalog/role fingerprint under schema and row locks
        deadline(context,monotonic_deadline)
        db.sql('CREATE TEMP TABLE issue585_guard ON COMMIT DROP AS SELECT value g FROM jsonb_array_elements('+kernel.literal(kernel.encoded(guards).decode())+'::jsonb)')
        db.sql('CREATE TEMP TABLE issue585_rollback ON COMMIT DROP AS SELECT o.id,to_jsonb(o) order_before,NULL::jsonb order_after FROM public.platform_orders o JOIN issue585_guard c ON o.id=(c.g->>\'id\')::bigint')
        # All158 full source/identity/run/membership guards are revalidated BEFORE DML.
        db.sql((Path(context['package'])/'kernel/guarded-apply.sql').read_text())
        records=kernel.capture(db);kernel.validate_records(records,guards)
        receipt_sha=custody.seal(records,guards,'candidate-row')
        if kernel.encoded(kernel.capture(db))!=kernel.encoded(records):raise Denied('postimage_changed_after_capture')
        custody.write('decision.json',kernel.encoded({'decision':'COMMIT_REQUESTED','authorization_sha256':context['authorization_sha256'],'receipt_sha256':receipt_sha}))
        kernel.read_records(custody.path,receipt_sha);deadline(context,monotonic_deadline)
        requested=True;db.sql('COMMIT')
        custody.write('outcome.json',kernel.encoded({'status':'COMMITTED','receipt_sha256':receipt_sha}))
        return {'records':475,'receipt_sha256':receipt_sha,'status':'COMMITTED'}
    except Exception:
        try:db.sql('ROLLBACK')
        except Exception:pass
        if requested:raise Denied('COMMIT_UNKNOWN_NO_RETRY') from None
        raise

def restore_or_reconcile(db,context,kernel,custody,prior,monotonic_deadline,preflight):
    expected_sha=context['grant']['receipt_sha256'];action=context['grant']['action']
    data=kernel.read_records(prior,expected_sha) if action=='reconcile' else kernel.load_custody(prior,expected_sha)
    approved_bytes=(Path(context['package'])/'cohort/current-cohort.json').read_bytes()
    if sha(approved_bytes)!=context['authority']['cohort_sha256'] or kernel.encoded(data['guards'])!=kernel.encoded(json.loads(approved_bytes)['guards']):raise Denied('rollback_cohort_binding_mismatch')
    route=next(r for r in data['records'] if r['kind']=='route')
    if json.loads(route['post_text'])['authority_sha256']!=context['grant']['prior_authority_sha256']:raise Denied('rollback_authority_binding_mismatch')
    db.sql("BEGIN ISOLATION LEVEL READ COMMITTED; SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='10s'; SET LOCAL idle_in_transaction_session_timeout='15s'")
    requested=False
    try:
        lock_sources(db,data['guards'],context,kernel,custody,lambda:deadline(context,monotonic_deadline));preflight(db);deadline(context,monotonic_deadline)
        db.sql('CREATE TEMP TABLE issue585_restore ON COMMIT DROP AS SELECT value r FROM jsonb_array_elements('+kernel.literal(kernel.encoded(data['records']).decode())+'::jsonb)')
        if action=='reconcile':
            expected={(r['kind'],r['key']):json.loads(r['post_text'],parse_float=Decimal) for r in data['records']}
            actual=kernel.observed_restore_rows(db)
            if len(actual)!=475 or any(r['after_text'] is None or json.loads(r['after_text'],parse_float=Decimal)!=expected[(r['kind'],r['key'])] for r in actual):raise Denied('reconciliation_diverged_stop')
            deadline(context,monotonic_deadline)
            kernel.PrivateCustody.existing(prior).write('outcome.json',kernel.encoded({'status':'COMMITTED','receipt_sha256':expected_sha}));db.sql('ROLLBACK')
            return {'records':475,'status':'RECONCILED_COMMITTED','database_writes':0}
        db.sql((Path(context['package'])/'kernel/rollback.sql').read_text())
        post=kernel.observed_restore_rows(db)
        if len(post)!=475:raise Denied('rollback_capture_incomplete')
        previous={(r['kind'],r['key']):r for r in data['records']}
        for r in post:
            p=previous[(r['kind'],r['key'])];actual=json.loads(r['after_text'],parse_float=Decimal) if r['after_text'] else None
            wanted=json.loads(p['pre_text'],parse_float=Decimal) if r['kind']=='orders' else ({**json.loads(p['post_text'],parse_float=Decimal),'enabled':False} if r['kind']=='route' else None)
            if actual!=wanted:raise Denied('rollback_postimage_inconsistent')
        body=kernel.encoded(post);checksum=custody.write('rollback-records.json',body);custody.write('SHA256SUMS',(checksum+'  rollback-records.json\n').encode())
        if (custody.path/'rollback-records.json').read_bytes()!=body:raise Denied('rollback_readback_mismatch')
        deadline(context,monotonic_deadline);requested=True;db.sql('COMMIT')
        custody.write('outcome.json',kernel.encoded({'status':'COMMITTED','orders':158,'receipt_sha256':checksum}))
        return {'records':475,'status':'ROLLBACK_COMMITTED','receipt_sha256':checksum}
    except Exception:
        try:db.sql('ROLLBACK')
        except Exception:pass
        if requested:raise Denied('COMMIT_UNKNOWN_NO_RETRY') from None
        raise
