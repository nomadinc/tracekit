"""Owner-supervised fixed-operation transaction adapter; NOT an independent issuer.
Accepted kernel, production controller and issuer are never modified or bypassed.
Only the disabled CLI can construct a production connection after signed review gates.
"""
import json,time
from decimal import Decimal
from pathlib import Path
from authorization import Denied,COHORT,SCOPE,canonical,sha,utc
from backend_identity import application_name
from ledger import Ledger
from execution_artifact import verify as verify_execution
CONTRACT='issue585-administrator-supervised-v1'

def plan_digest(context,cohort_bytes):
 return sha(canonical({'contract':CONTRACT,'scope':SCOPE,'cohort_sha256':sha(cohort_bytes),
  'authority_sha256':context['grant']['authority_sha256'],'forward_from':context['authority']['forward_from'],
  'execution_sql_sha256':context['authority']['execution_sql_sha256'],
  'publication_transitions':476,'capture_records':475,'lock_mode':'candidate-row',
  'transaction_plan_cache_mode':'force_generic_plan'}))

def check_deadline(context,deadline):
 if Path(context['binding']['stop_path']).exists():raise Denied('STOP_PRESENT')
 if time.monotonic()+2>=deadline or time.time()+2>=utc(context['authority']['window_end']):raise Denied('DEADLINE_OR_EXPIRY')

def identity(db,context):
 row=db.value("SELECT jsonb_build_object('current_user',current_user,'session_user',session_user,'backend_pid',pg_backend_pid(),'backend_start',(SELECT backend_start::text FROM pg_stat_activity WHERE pid=pg_backend_pid()),'transaction_id',pg_current_xact_id()::text,'application_name',current_setting('application_name'))")
 expected=application_name(context['grant']['nonce'],context['authorization_sha256'])
 if row['current_user']!='postgres' or row['session_user']!='postgres' or row['application_name']!=expected:raise Denied('EXACT_ADMIN_BACKEND_REQUIRED')
 return row

class CommitGate:
 def __init__(self,db,context,kernel,custody,ledger,deadline,preflight):
  self.db=db;self.c=context;self.k=kernel;self.custody=custody;self.ledger=ledger;self.deadline=deadline;self.preflight=preflight;self.registered=False;self.sent=False
 def start(self):
  self.backend=identity(self.db,self.c)
  binding={'nonce':self.c['grant']['nonce'],'authorization_sha256':self.c['authorization_sha256'],
   'authority_sha256':self.c['grant']['authority_sha256'],'plan_sha256':self.c['grant']['plan_sha256'],
   'cohort_sha256':self.c['authority']['cohort_sha256'],'action':self.c['grant']['action'],
   'forward_from':self.c['authority']['forward_from'],'execution_sql_sha256':self.c['authority']['execution_sql_sha256'],
   'expires_at':utc(self.c['authority']['window_end']),'contract':CONTRACT,**self.backend}
  self.binding=binding
  self.ledger.register(binding);self.registered=True
  self.custody.write('backend-identity.json',self.k.encoded(binding))
 def commit(self):
  k=self.k;action=self.c['grant']['action'];name='private-records.json' if action=='publish' else 'rollback-records.json'
  raw=(self.custody.path/name).read_bytes();receipt=sha(raw)
  if (self.custody.path/'SHA256SUMS').read_text()!=receipt+'  '+name+'\n':raise Denied('CAPTURE_MANIFEST')
  if action=='publish':k.read_records(self.custody.path,receipt)
  def facts(binding,digest):
   check_deadline(self.c,self.deadline);self.preflight(self.db)
   if identity(self.db,self.c)!=self.backend:raise Denied('BACKEND_IDENTITY_CHANGED')
   actual=k.capture(self.db) if action=='publish' else k.observed_restore_rows(self.db)
   expected=json.loads(raw)['records'] if action=='publish' else json.loads(raw)
   if k.encoded(actual)!=k.encoded(expected) or digest!=receipt:raise Denied('POSTIMAGE_CHANGED')
   return {'valid':True,'stop_clear':True,'capture_sha256':receipt,'records':475,'backend':self.backend}
  result=self.ledger.decide(self.c['grant']['nonce'],receipt,facts)
  decision=result['decision']
  if result.get('decision_sha256')!=sha(canonical(decision)) or any(decision.get(k)!=v for k,v in self.binding.items()) or decision.get('receipt_sha256')!=receipt:raise Denied('FORGED_DECISION')
  self.custody.write('administrator-decision.json',k.encoded(result))
  dispatched=self.ledger.dispatch(self.c['grant']['nonce'],result['decision_sha256'])
  if dispatched!={'state':'COMMIT_DISPATCHED','epoch':decision['epoch'],'decision_sha256':result['decision_sha256']}:raise Denied('FORGED_DISPATCH')
  self.custody.write('commit-dispatch.json',k.encoded(dispatched))
  self.sent=True
  # The durable decision above is the authorization linearization point.
  # No reauthorization, SQL or other DML is allowed between dispatch and COMMIT.
  self.db.sql('COMMIT')
  return receipt

def proxy_session(gate,kernel):
 # The accepted rollback helper requires its explicit session type. This proxy
 # adds only the reviewed commit gate; no SQL/connection is exported to a caller.
 class GateSession(kernel.LocalSession):
  def sql(self,statement):
   if statement.strip().upper()=='COMMIT':gate.commit();return []
   return gate.db.sql(statement)
  def value(self,statement):return gate.db.value(statement)
 return GateSession.__new__(GateSession)

def execute(db,context,kernel,custody,ledger,cohort_bytes,deadline,preflight,prior=None):
 """Internal trusted entrypoint. Public CLI supplies no SQL/callback/connection input."""
 g=context['grant'];action=g['action']
 cohort=json.loads(cohort_bytes);guards=cohort['guards']
 if sha(cohort_bytes)!=context['authority']['cohort_sha256'] or len(guards)!=158 or cohort['verified_orders']!=158 or cohort['verified_people']!=155 or cohort['excluded_count']!=87:raise Denied('EXACT_COHORT_REQUIRED')
 if g['plan_sha256']!=plan_digest(context,cohort_bytes):raise Denied('PLAN_MISMATCH')
 execution_sql=verify_execution(context,time.time())
 if action!='publish':
  if prior is None:raise Denied('PRIOR_CUSTODY_REQUIRED')
  original=kernel.read_records(prior,g['receipt_sha256'])
  route=next(r for r in original['records'] if r['kind']=='route')
  if utc(json.loads(route['post_text'])['forward_from'])!=utc(context['authority']['forward_from']):raise Denied('PRIOR_CUTOFF_MISMATCH')
 gate=CommitGate(db,context,kernel,custody,ledger,deadline,preflight)
 result=None
 try:
  check_deadline(context,deadline);preflight(db)
  if action=='rollback':
   # Initialize identity before the immutable rollback helper's own BEGIN.
   # pg_current_xact_id must refer to the mutation transaction, so defer start
   # until the proxy observes its BEGIN.
   session=proxy_session(gate,kernel);original=session.sql
   def sql(statement):
    value=original(statement)
    if statement.strip().upper().startswith('BEGIN'):gate.start()
    return value
   session.sql=sql
   if prior is None:raise Denied('PRIOR_CUSTODY_REQUIRED')
   result=kernel.rollback(session,prior,custody,g['receipt_sha256'],mode='candidate-row',commit=True)
  elif action=='publish':
   db.sql("BEGIN ISOLATION LEVEL READ COMMITTED; SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='10s'; SET LOCAL idle_in_transaction_session_timeout='15s'; SET LOCAL plan_cache_mode='force_generic_plan'")
   gate.start();kernel.lock_sources(db,guards,'candidate-row');preflight(db);check_deadline(context,deadline)
   db.sql('SET LOCAL tracekit.issue585.authority_sha256='+kernel.literal(g['authority_sha256']))
   db.sql('CREATE TEMP TABLE issue585_guard ON COMMIT DROP AS SELECT value g FROM jsonb_array_elements('+kernel.literal(kernel.encoded(guards).decode())+'::jsonb)')
   db.sql('CREATE TEMP TABLE issue585_rollback ON COMMIT DROP AS SELECT o.id,to_jsonb(o) order_before,NULL::jsonb order_after FROM public.platform_orders o JOIN issue585_guard c ON o.id=(c.g->>\'id\')::bigint')
   db.sql(execution_sql.decode())
   records=kernel.capture(db);kernel.validate_records(records,guards)
   receipt=custody.seal(records,guards,'candidate-row')
   if kernel.encoded(kernel.capture(db))!=kernel.encoded(records):raise Denied('POSTIMAGE_CHANGED')
   gate.commit()
   custody.write('outcome.json',kernel.encoded({'status':'COMMITTED','receipt_sha256':receipt}))
   result={'status':'COMMITTED','records':475,'receipt_sha256':receipt}
  elif action=='reconcile':
   if prior is None:raise Denied('PRIOR_CUSTODY_REQUIRED')
   source=kernel.read_records(prior,g['receipt_sha256'])
   if kernel.encoded(source['guards'])!=kernel.encoded(guards):raise Denied('PRIOR_GUARDS_MISMATCH')
   db.sql("BEGIN ISOLATION LEVEL READ COMMITTED; SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='10s'")
   gate.start();kernel.lock_sources(db,guards,'candidate-row');preflight(db);check_deadline(context,deadline)
   db.sql('CREATE TEMP TABLE issue585_restore ON COMMIT DROP AS SELECT value r FROM jsonb_array_elements('+kernel.literal(kernel.encoded(source['records']).decode())+'::jsonb)')
   actual=kernel.observed_restore_rows(db)
   expected={(r['kind'],r['key']):r for r in source['records']}
   def matches(state):
    for row in actual:
     old=expected[(row['kind'],row['key'])]
     if state=='publish':value=json.loads(old['post_text'],parse_float=Decimal)
     elif state=='rollback':value=json.loads(old['pre_text'],parse_float=Decimal) if row['kind']=='orders' else ({**json.loads(old['post_text'],parse_float=Decimal),'enabled':False} if row['kind']=='route' else None)
     else:value=json.loads(old['pre_text'],parse_float=Decimal) if old['pre_text'] is not None else None
     observed=json.loads(row['after_text'],parse_float=Decimal) if row['after_text'] is not None else None
     if observed!=value:return False
    return len(actual)==475
   target=g.get('target_action','publish')
   if target not in ('publish','rollback'):raise Denied('RECONCILIATION_TARGET')
   if matches(target):state='COMMITTED'
   elif matches('before' if target=='publish' else 'publish'):state='NOT_COMMITTED'
   else:raise Denied('RECONCILIATION_DIVERGED_STOP')
   db.sql('ROLLBACK')
   if state=='COMMITTED' and target=='publish' and not (Path(prior)/'outcome.json').exists():
    kernel.PrivateCustody.existing(prior).write('outcome.json',kernel.encoded({'status':'COMMITTED','receipt_sha256':g['receipt_sha256']}))
   result={'status':'RECONCILED_'+state,'records':475,'database_writes':0}
   custody.write('reconciliation.json',kernel.encoded(result))
   ledger.outcome(g['nonce'],'RECONCILED',{'receipt_sha256':g['receipt_sha256'],'status':state})
   return result
  else:raise Denied('FIXED_ACTION_REQUIRED')
  state='ROLLED_BACK' if action=='rollback' else 'COMMITTED'
  ledger.outcome(g['nonce'],state,{'result_sha256':sha(canonical(result))})
  return result
 except Exception:
  try:db.sql('ROLLBACK')
  except Exception:pass
  state=ledger.status(g['nonce'])['state'] if gate.registered else None
  uncertain=gate.sent or state in ('COMMIT_DECISION_DURABLE','COMMIT_DISPATCHED','UNKNOWN')
  if gate.registered and state not in ('REVOKED','COMMITTED','ROLLED_BACK','RECONCILED'):
   ledger.outcome(g['nonce'],'UNKNOWN' if uncertain else 'ABORTED',{'retry':False})
  custody.write('administrator-outcome.json',kernel.encoded({'status':'UNKNOWN' if uncertain else 'ABORTED','retry':False}))
  if uncertain:raise Denied('COMMIT_UNKNOWN_NO_RETRY') from None
  raise
