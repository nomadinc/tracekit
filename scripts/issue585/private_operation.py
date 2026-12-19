"""OP01 nonproduction execution/custody kernel. No deployment or remote CLI.

Caller owns authorization/holds. This module never treats a session flag as a
release grant. A future production adapter requires independent review.
"""
from decimal import Decimal
import hashlib
import json
import os
import queue
import stat
import subprocess
import threading
import uuid
from pathlib import Path

HERE = Path(__file__).resolve().parent
TABLES = ['platform_orders','people','person_source_identities','commerce_source_mappings',
          'commerce_evidence_records','commerce_sync_runs','commerce_sync_schedules',
          'tracekit_context_publication_routes','tracekit_historical_publication_approvals','tracekit_published_orders']
ORG='8f6bb14b-2126-49b8-bfdb-c60edbc3549b'
CONN='4e644c93-7839-4a82-8470-1c6f25825f26'
STORE='e7c2b1e5-8465-4341-8f8c-89bc05cca367'

def digest(b): return hashlib.sha256(b).hexdigest()
def encoded(v): return json.dumps(v,sort_keys=True,separators=(',',':'),ensure_ascii=False).encode()
def literal(v): return "'"+str(v).replace("'","''")+"'"

class OperationError(Exception): pass

class LocalSession:
    """Explicit private Unix-socket test cluster only; no inherited DB endpoints."""
    def __init__(self,socket,database,private_log):
        socket=Path(socket).resolve()
        if database!='issue585_ops' or socket!=Path('/private/tmp/tracekit-585/op01-native/socket').resolve() or not (socket.parent/'data/PG_VERSION').is_file() or stat.S_IMODE(socket.stat().st_mode)!=0o700:
            raise OperationError('private_local_cluster_required')
        fd=os.open(private_log,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
        self.error_path=Path(private_log); self.err=os.fdopen(fd,'wb'); self.lines=queue.Queue()
        env={k:v for k,v in os.environ.items() if not k.startswith('PG')}
        self.p=subprocess.Popen(['psql','-XqAt','--no-password','-v','ON_ERROR_STOP=1','-v','VERBOSITY=sqlstate','-h',str(socket),'-p','55885','-d',database],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=self.err,text=True,bufsize=1,env=env)
        def read():
            for line in self.p.stdout:self.lines.put(line.rstrip('\n'))
            self.lines.put(None)
        threading.Thread(target=read,daemon=True).start()
    def sql(self,sql):
        marker='END_'+uuid.uuid4().hex
        try:
            self.p.stdin.write(sql+';\n\\echo '+marker+'\n');self.p.stdin.flush()
            result=[]
            while True:
                line=self.lines.get(timeout=70)
                if line is None:raise OperationError('database_statement_failed_private_log_only')
                if line==marker:return result
                if line:result.append(line)
        except (BrokenPipeError,queue.Empty):raise OperationError('database_channel_failed') from None
    def value(self,sql):
        rows=self.sql(sql)
        if len(rows)!=1:raise OperationError('unexpected_result_count')
        return json.loads(rows[0])
    def close(self):
        if self.p.poll() is None:
            try:self.p.stdin.write('ROLLBACK;\n\\q\n');self.p.stdin.flush();self.p.wait(timeout=5)
            except Exception:self.p.kill();self.p.wait()
        self.err.close()
        for pipe in [self.p.stdin,self.p.stdout]:
            try:pipe.close()
            except (OSError,BrokenPipeError):pass

def validate_records(records,guards):
    expected={('orders',str(g['id'])) for g in guards}|{('approvals',str(g['id'])) for g in guards}|{('publications',str(g['id'])) for g in guards}|{('route',CONN)}
    if len(records)!=475 or {(r['kind'],r['key']) for r in records}!=expected:raise OperationError('capture_count_or_identity_mismatch')
    by_id={str(g['id']):g for g in guards}
    route=next(r for r in records if r['kind']=='route')
    route_post=json.loads(route['post_text'],parse_float=Decimal)
    if route_post.get('enabled') is not True or route_post.get('purpose')!='sales' or route_post.get('business_context_id')!='stem-labs-8f6bb14b':raise OperationError('invalid_route_postimage')
    for r in records:
        if not isinstance(r.get('post_text'),str):raise OperationError('missing_postimage')
        after=json.loads(r['post_text'],parse_float=Decimal)
        if r['kind']=='orders':
            if not isinstance(r.get('pre_text'),str):raise OperationError('missing_preimage')
            before=json.loads(r['pre_text'],parse_float=Decimal)
            if digest(r['pre_text'].encode())!=by_id[r['key']]['full_order_preimage_sha256'] or before.get('business_context_id') is not None or after!={**before,'business_context_id':'stem-labs-8f6bb14b'}:raise OperationError('order_preimage_or_trigger_mismatch')
        elif r.get('pre_text') is not None:raise OperationError('unexpected_existing_publication_preimage')
        if after.get('organization_id')!=ORG or after.get('connection_id',CONN)!=CONN or after.get('provider_account_id',STORE)!=STORE:raise OperationError('postimage_scope_mismatch')
        if r['kind']!='route' and after.get('id' if r['kind']=='orders' else 'order_id')!=int(r['key']):raise OperationError('postimage_identity_mismatch')
        if r['kind'] in ('approvals','publications'):
            g=by_id[r['key']]
            if after.get('evidence_id')!=g['evidence_id'] or after.get('authority_sha256')!=route_post['authority_sha256']:raise OperationError('publication_lineage_mismatch')
            if r['kind']=='approvals' and after.get('order_preimage_sha256')!=g['full_order_preimage_sha256']:raise OperationError('approval_preimage_mismatch')
            if r['kind']=='publications' and (after.get('canonical_order_id')!=g['canonical_order_id'] or after.get('person_id')!=g['customer_associations'][0]['person_id'] or after.get('payload_hash')!=g['payload_hash']):raise OperationError('publication_lineage_mismatch')
    return records

class PrivateCustody:
    """Durable pre-COMMIT journal. Raw records never leave this private directory."""
    def __init__(self,path):
        self.path=Path(path);self.path.mkdir(mode=0o700)
        if self.path.is_symlink() or stat.S_IMODE(self.path.stat().st_mode)!=0o700 or self.path.stat().st_uid!=os.getuid():raise OperationError('invalid_private_custody')
    @classmethod
    def existing(cls,path):
        path=Path(path)
        if path.is_symlink() or stat.S_IMODE(path.stat().st_mode)!=0o700 or path.stat().st_uid!=os.getuid():raise OperationError('invalid_private_custody')
        result=cls.__new__(cls);result.path=path;return result
    def write(self,name,data):
        fd=os.open(self.path/name,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
        with os.fdopen(fd,'wb') as f:f.write(data);f.flush();os.fsync(f.fileno())
        fd=os.open(self.path,os.O_RDONLY);os.fsync(fd);os.close(fd)
        if (self.path/name).read_bytes()!=data:raise OperationError('custody_readback_mismatch')
        return digest(data)
    def seal(self,records,guards,mode):
        validate_records(records,guards)
        body=encoded({'version':1,'state':'PREPARED_NOT_PROOF_OF_COMMIT','mode':mode,'guards':guards,'records':records})
        receipt_sha=self.write('private-records.json',body)
        self.write('SHA256SUMS',(receipt_sha+'  private-records.json\n').encode())
        # A second independent parse/count check is required after durable readback.
        decoded=json.loads((self.path/'private-records.json').read_bytes())
        validate_records(decoded['records'],decoded['guards'])
        if digest((self.path/'private-records.json').read_bytes())!=receipt_sha:raise OperationError('custody_hash_mismatch')
        return receipt_sha

def lock_sources(db,guards,mode):
    if db.value("SELECT to_jsonb(current_setting('session_replication_role')='origin')") is not True:raise OperationError('replication_bypass_forbidden')
    db.sql("SELECT pg_advisory_xact_lock(hashtextextended('context-publication:"+ORG+':'+CONN+':'+STORE+"',0))")
    if mode=='global':
        db.sql('LOCK TABLE '+','.join('public.'+t for t in TABLES)+' IN SHARE ROW EXCLUSIVE MODE')
    elif mode=='candidate-row':
        # SUE protects constraints/indexes from concurrent DDL, NOT ordinary DML.
        db.sql('LOCK TABLE '+','.join('public.'+t for t in TABLES)+' IN SHARE UPDATE EXCLUSIVE MODE')
        catalog=db.value("""SELECT jsonb_build_object(
          'canonical',EXISTS(SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('public.platform_orders_canonical_order_id_key') AND indisvalid AND indisready AND indisunique AND indimmediate AND pg_get_indexdef(indexrelid)='CREATE UNIQUE INDEX platform_orders_canonical_order_id_key ON public.platform_orders USING btree (canonical_order_id)'),
          'provider',EXISTS(SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('public.platform_orders_provider_source_conflict_uidx') AND indisvalid AND indisready AND indisunique AND indimmediate AND pg_get_indexdef(indexrelid)='CREATE UNIQUE INDEX platform_orders_provider_source_conflict_uidx ON public.platform_orders USING btree (connection_id, provider_account_id, provider_order_id)'),
          'customer',EXISTS(SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('public.person_source_identities_provider_customer_uidx') AND indisvalid AND indisready AND indisunique AND indimmediate AND pg_get_indexdef(indexrelid)=$idx$CREATE UNIQUE INDEX person_source_identities_provider_customer_uidx ON public.person_source_identities USING btree (connection_id, provider_account_id, source_type, source_id) WHERE (source_type = 'provider_customer_id'::text)$idx$),
          'person_fk',EXISTS(SELECT 1 FROM pg_constraint c WHERE conrelid='public.person_source_identities'::regclass AND conname='person_source_identities_person_fk' AND contype='f' AND convalidated AND NOT condeferrable AND confrelid='public.people'::regclass AND pg_get_constraintdef(c.oid)='FOREIGN KEY (organization_id, person_id) REFERENCES people(organization_id, id)' AND (SELECT count(*)=4 AND bool_and(t.tgenabled IN('O','A')) FROM pg_trigger t WHERE t.tgconstraint=c.oid AND t.tgisinternal)))""")
        if not all(catalog.values()):raise OperationError('narrow_catalog_precondition_failed')
        ids=','.join(str(g['id']) for g in guards)
        people=','.join(literal(g['customer_associations'][0]['person_id'])+'::uuid' for g in guards)
        # READ COMMITTED: the guard/capture snapshot is AFTER these locks.
        db.sql('SELECT id FROM public.platform_orders WHERE id IN('+ids+') ORDER BY id FOR UPDATE')
        db.sql('SELECT id FROM public.people WHERE id IN('+people+') ORDER BY id FOR UPDATE')
        db.sql('SELECT id FROM public.person_source_identities WHERE person_id IN('+people+') ORDER BY id FOR UPDATE')
        for table,column,values in [('commerce_source_mappings','id',[g['source_mapping_id'] for g in guards]),('commerce_evidence_records','id',[v for g in guards for v in [g['evidence_id'],g['customer_associations'][0]['identity_evidence_id']]]),('commerce_sync_runs','id',[g['sync_run_id'] for g in guards])]:
            db.sql('SELECT '+column+' FROM public.'+table+' WHERE '+column+' IN('+','.join(literal(v)+'::uuid' for v in values)+') ORDER BY '+column+' FOR SHARE')
        db.sql('SELECT r.id FROM public.commerce_sync_runs r JOIN public.commerce_evidence_records e ON e.sync_run_id=r.id WHERE e.id IN('+','.join(literal(g['customer_associations'][0]['identity_evidence_id'])+'::uuid' for g in guards)+') ORDER BY r.id FOR SHARE OF r')
        db.sql('SELECT id FROM public.commerce_sync_schedules WHERE connection_id='+literal(CONN)+' ORDER BY id FOR UPDATE')
    else:raise OperationError('unreviewed_lock_mode')
    db.sql("SELECT id FROM public.tracekit_business_contexts WHERE organization_id="+literal(ORG)+" AND id='stem-labs-8f6bb14b' FOR SHARE")
    db.sql('SELECT id FROM public.commerce_provider_connections WHERE id='+literal(CONN)+' FOR SHARE')
    db.sql('SELECT id FROM public.commerce_provider_accounts WHERE id='+literal(STORE)+' FOR SHARE')

def capture(db):
    return db.value("""SELECT jsonb_agg(x ORDER BY x->>'kind',x->>'key') FROM (
       SELECT jsonb_build_object('kind','orders','key',r.id::text,'pre_text',r.order_before::text,'post_text',to_jsonb(o)::text) x FROM issue585_rollback r JOIN platform_orders o USING(id)
       UNION ALL SELECT jsonb_build_object('kind','approvals','key',a.order_id::text,'pre_text',NULL,'post_text',to_jsonb(a)::text) FROM tracekit_historical_publication_approvals a JOIN issue585_guard g ON a.order_id=(g.g->>'id')::bigint
       UNION ALL SELECT jsonb_build_object('kind','publications','key',p.order_id::text,'pre_text',NULL,'post_text',to_jsonb(p)::text) FROM tracekit_published_orders p JOIN issue585_guard g ON p.order_id=(g.g->>'id')::bigint
       UNION ALL SELECT jsonb_build_object('kind','route','key',r.connection_id::text,'pre_text',NULL,'post_text',to_jsonb(r)::text) FROM tracekit_context_publication_routes r WHERE r.organization_id='"""+ORG+"' AND r.connection_id='"+CONN+"' AND r.provider_account_id='"+STORE+"') q")

def publish(db,guards,custody,mode='global',commit=False,after_lock=None,after_apply=None):
    """Only local test adapter can invoke this kernel; no production CLI supplied."""
    if not isinstance(db,LocalSession):raise OperationError('nonproduction_adapter_required')
    if len(guards)!=158 or len({g['id'] for g in guards})!=158:raise OperationError('cohort_count_invalid')
    db.sql("BEGIN ISOLATION LEVEL READ COMMITTED; SET LOCAL lock_timeout='750ms'; SET LOCAL statement_timeout='15s'; SET LOCAL idle_in_transaction_session_timeout='30s'; SET LOCAL tracekit.issue585.authority_sha256='"+'a'*64+"'")
    commit_requested=False
    try:
        lock_sources(db,guards,mode)
        if after_lock:after_lock()
        db.sql('CREATE TEMP TABLE issue585_guard ON COMMIT DROP AS SELECT value g FROM jsonb_array_elements('+literal(encoded(guards).decode())+'::jsonb)')
        db.sql('CREATE TEMP TABLE issue585_rollback ON COMMIT DROP AS SELECT o.id,to_jsonb(o) order_before,NULL::jsonb order_after FROM public.platform_orders o JOIN issue585_guard c ON o.id=(c.g->>\'id\')::bigint')
        db.sql((HERE/'guarded-apply.sql').read_text())
        if after_apply:after_apply()
        records=capture(db);validate_records(records,guards)
        receipt_sha=custody.seal(records,guards,mode)
        # Verify exact transaction-visible records still match the durably sealed receipt.
        if encoded(capture(db))!=encoded(records):raise OperationError('transaction_changed_after_capture')
        custody.write('decision.json',encoded({'decision':'COMMIT_REQUESTED' if commit else 'ROLLBACK_DRY_RUN','receipt_sha256':receipt_sha}))
        read_records(custody.path,receipt_sha)
        commit_requested=commit
        db.sql('COMMIT' if commit else 'ROLLBACK')
        # If this fails after COMMIT, caller must reconcile; never automatically retry.
        custody.write('outcome.json',encoded({'status':'COMMITTED' if commit else 'ROLLED_BACK','receipt_sha256':receipt_sha}))
        return {'records':475,'receipt_sha256':receipt_sha,'committed':commit}
    except Exception:
        try:db.sql('ROLLBACK')
        except Exception:pass
        if commit_requested:raise OperationError('commit_outcome_unknown_reconcile_no_retry') from None
        raise

def read_records(path,expected_sha):
    path=Path(path)
    for p in [path,path/'private-records.json',path/'SHA256SUMS']:
        if p.is_symlink() or p.stat().st_uid!=os.getuid() or stat.S_IMODE(p.stat().st_mode)!=(0o700 if p==path else 0o600):raise OperationError('unsafe_receipt_permissions')
    body=(path/'private-records.json').read_bytes();expected=(path/'SHA256SUMS').read_text()
    if digest(body)!=expected_sha or expected!=digest(body)+'  private-records.json\n':raise OperationError('receipt_checksum_mismatch')
    data=json.loads(body);validate_records(data['records'],data['guards'])
    return data

def load_custody(path,expected_sha):
    path=Path(path);data=read_records(path,expected_sha)
    p=path/'outcome.json'
    if p.is_symlink() or stat.S_IMODE(p.stat().st_mode)!=0o600 or p.stat().st_uid!=os.getuid():raise OperationError('unsafe_outcome_permissions')
    outcome=json.loads(p.read_bytes())
    if outcome!={'status':'COMMITTED','receipt_sha256':expected_sha}:raise OperationError('commit_outcome_not_reconciled')
    return data

def observed_restore_rows(db):
    return db.value("""SELECT jsonb_agg(jsonb_build_object('kind',r->>'kind','key',r->>'key','after_text',CASE r->>'kind'
      WHEN 'orders' THEN (SELECT to_jsonb(o)::text FROM platform_orders o WHERE o.id=(r->>'key')::bigint)
      WHEN 'route' THEN (SELECT to_jsonb(route_row)::text FROM tracekit_context_publication_routes route_row WHERE route_row.organization_id='"""+ORG+"' AND route_row.connection_id=(r->>'key')::uuid AND route_row.provider_account_id='"+STORE+"')"+"""
      WHEN 'approvals' THEN (SELECT to_jsonb(a)::text FROM tracekit_historical_publication_approvals a WHERE a.order_id=(r->>'key')::bigint)
      WHEN 'publications' THEN (SELECT to_jsonb(p)::text FROM tracekit_published_orders p WHERE p.order_id=(r->>'key')::bigint) END) ORDER BY r->>'kind',r->>'key') FROM issue585_restore""")

def reconcile_commit(db,path,expected_sha,mode='global'):
    """Explicit reconciliation of UNKNOWN, never a retry of the publication."""
    if not isinstance(db,LocalSession):raise OperationError('nonproduction_adapter_required')
    data=read_records(path,expected_sha)
    db.sql("BEGIN ISOLATION LEVEL READ COMMITTED; SET LOCAL lock_timeout='750ms'; SET LOCAL statement_timeout='15s'")
    try:
        lock_sources(db,data['guards'],mode)
        db.sql('CREATE TEMP TABLE issue585_restore ON COMMIT DROP AS SELECT value r FROM jsonb_array_elements('+literal(encoded(data['records']).decode())+'::jsonb)')
        expected={(r['kind'],r['key']):json.loads(r['post_text'],parse_float=Decimal) for r in data['records']}
        actual=observed_restore_rows(db)
        if len(actual)!=475 or any(row['after_text'] is None or json.loads(row['after_text'],parse_float=Decimal)!=expected[(row['kind'],row['key'])] for row in actual):raise OperationError('commit_reconciliation_diverged_stop')
        PrivateCustody.existing(path).write('outcome.json',encoded({'status':'COMMITTED','receipt_sha256':expected_sha}))
    finally:db.sql('ROLLBACK')
    return {'reconciled':'COMMITTED','records':475,'database_writes':0}

def rollback(db,path,custody,expected_sha,mode='global',commit=False):
    if not isinstance(db,LocalSession):raise OperationError('nonproduction_adapter_required')
    data=load_custody(path,expected_sha);records=data['records'];guards=data['guards']
    db.sql("BEGIN ISOLATION LEVEL READ COMMITTED; SET LOCAL lock_timeout='750ms'; SET LOCAL statement_timeout='15s'; SET LOCAL idle_in_transaction_session_timeout='30s'")
    commit_requested=False
    try:
        lock_sources(db,guards,mode)
        db.sql('CREATE TEMP TABLE issue585_restore ON COMMIT DROP AS SELECT value r FROM jsonb_array_elements('+literal(encoded(records).decode())+'::jsonb)')
        db.sql((HERE/'rollback.sql').read_text())
        # Rollback itself also has private, read-back, checksum-bound evidence before commit.
        post=observed_restore_rows(db)
        if len(post)!=475:raise OperationError('rollback_capture_incomplete')
        expected={(r['kind'],r['key']):r for r in records}
        for row in post:
            old=expected[(row['kind'],row['key'])]
            actual=json.loads(row['after_text'],parse_float=Decimal) if row['after_text'] is not None else None
            desired=json.loads(old['pre_text'],parse_float=Decimal) if row['kind']=='orders' else ({**json.loads(old['post_text'],parse_float=Decimal),'enabled':False} if row['kind']=='route' else None)
            if actual!=desired:raise OperationError('rollback_capture_inconsistent')
        body=encoded(post);checksum=custody.write('rollback-records.json',body)
        custody.write('SHA256SUMS',(checksum+'  rollback-records.json\n').encode())
        if (custody.path/'rollback-records.json').read_bytes()!=body:raise OperationError('rollback_readback_failed')
        commit_requested=commit
        db.sql('COMMIT' if commit else 'ROLLBACK')
        custody.write('outcome.json',encoded({'status':'COMMITTED' if commit else 'ROLLED_BACK','orders':158}))
        return {'restored_orders':158,'committed':commit}
    except Exception:
        try:db.sql('ROLLBACK')
        except Exception:pass
        if commit_requested:raise OperationError('commit_outcome_unknown_reconcile_no_retry') from None
        raise
