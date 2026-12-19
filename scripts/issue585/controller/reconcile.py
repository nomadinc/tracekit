"""Fixed zero-DML poststate reconciliation, including exact all-preimage result.
Accepted candidate-row locker, OP01 custody parser and restore observer reused.
"""
import json,time
from decimal import Decimal
from pathlib import Path
from ledger import Denied,canonical,sha

def reconcile(db,c,k,custody,prior,deadline,preflight):
 from lock_broker import lock_sources
 from engine import deadline as check
 prior=Path(prior);expected=c['grant']['receipt_sha256']
 if (prior/'private-records.json').exists():
  data=k.read_records(prior,expected);records=data['records']
  before={(r['kind'],r['key']):json.loads(r['pre_text'],parse_float=Decimal) if r['pre_text'] else None for r in records}
  after={(r['kind'],r['key']):json.loads(r['post_text'],parse_float=Decimal) for r in records}
 elif (prior/'rollback-records.json').exists():
  raw=(prior/'rollback-records.json').read_bytes()
  if sha(raw)!=expected or (prior/'SHA256SUMS').read_text()!=expected+'  rollback-records.json\n':raise Denied('rollback_receipt_checksum')
  data=json.loads((prior/'rollback-input.json').read_bytes());records=data['records']
  k.validate_records(records,data['guards'])
  before={(r['kind'],r['key']):json.loads(r['post_text'],parse_float=Decimal) for r in records}
  observed=json.loads(raw);after={(r['kind'],r['key']):json.loads(r['after_text'],parse_float=Decimal) if r['after_text'] else None for r in observed}
  if len(after)!=475 or set(after)!=set(before):raise Denied('rollback_receipt_shape')
 else:raise Denied('no_sealed_receipt_no_guessing')
 route=next(r for r in records if r['kind']=='route')
 if json.loads(route['post_text'])['authority_sha256']!=c['grant']['prior_authority_sha256']:raise Denied('prior_authority')
 approved=json.loads((Path(c['package'])/'cohort/current-cohort.json').read_bytes())
 if canonical(data['guards'])!=canonical(approved['guards']):raise Denied('reconciliation_cohort')
 db.sql("BEGIN ISOLATION LEVEL READ COMMITTED; SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='10s'; SET LOCAL idle_in_transaction_session_timeout='15s'")
 try:
  lock_sources(db,data['guards'],c,k,custody,lambda:check(c,deadline));preflight(db);check(c,deadline)
  db.sql('CREATE TEMP TABLE issue585_restore ON COMMIT DROP AS SELECT value r FROM jsonb_array_elements('+k.literal(k.encoded(records).decode())+'::jsonb)')
  rows=k.observed_restore_rows(db)
  actual={(r['kind'],r['key']):json.loads(r['after_text'],parse_float=Decimal) if r['after_text'] else None for r in rows}
  if len(actual)!=475:raise Denied('reconciliation_incomplete')
  if actual==after:status='RECONCILED_COMMITTED'
  elif actual==before:status='RECONCILED_NOT_COMMITTED'
  else:raise Denied('reconciliation_diverged_unknown')
  check(c,deadline);custody.write('reconciliation-observations.json',k.encoded(rows));db.sql('ROLLBACK')
  return {'status':status,'database_writes':0,'records':475,'receipt_sha256':expected}
 except Exception:
  try:db.sql('ROLLBACK')
  except Exception:pass
  raise
