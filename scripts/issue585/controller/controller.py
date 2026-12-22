"""Trusted execution domain; public input is ONLY fixed checksum-bound requests.
Accepted engine/transport stay unchanged. SQL capability never crosses the API.
"""
import json,time,os
from pathlib import Path
from ledger import Denied,canonical,sha
from protocol import validate,call
class CommitGate:
 def __init__(self,db,issuer,context,custody,kernel):
  self.db=db;self.issuer=issuer;self.context=context;self.custody=custody;self.kernel=kernel;self.dispatched=False;self.receipt=None
 def sql(self,statement):
  if statement=='COMMIT':
   nonce=self.context['grant']['nonce']
   # The immutable engine has already sealed and read back its475receipt.
   name='private-records.json' if self.context['grant']['action']=='publish' else 'rollback-records.json'
   raw=(self.custody.path/name).read_bytes();self.receipt=sha(raw)
   (self.custody.path/'SHA256SUMS').read_bytes() # Existing engine validates exact contents.
   from pathlib import Path
   catalog=self.db.value((Path(__file__).resolve().parent/'catalog.sql').read_text())
   if not catalog['valid'] or catalog['fingerprint']!=self.context['grant']['controller']['guard_catalog_sha256']:raise Denied('replacement_catalog')
   self.db.sql('SELECT tracekit_issue585_lock.controller_complete()')
   result=self.issuer('decide',{'nonce':nonce,'receipt_sha256':self.receipt});decision=result['decision']
   expected={**json.loads((self.custody.path/'lock-request.json').read_bytes()),'receipt_sha256':self.receipt}
   # Exact DB backend, xid and grant bindings; issuer adds only durable metadata.
   for key in ('nonce','backend_pid','backend_start','transaction_id','authority_sha256','authorization_sha256','manifest_sha256','cohort_sha256','action','caller','receipt_sha256'):
    if decision.get(key)!=expected.get(key):raise Denied('decision_binding')
   if decision.get('plan_sha256')!=self.context['grant']['controller']['plan_sha256'] or decision.get('contract')!='issue585-trusted-controller-v1':raise Denied('decision_plan_contract')
   if result['decision_sha256']!=sha(canonical(decision)):raise Denied('decision_checksum')
   self.custody.write('issuer-decision.json',canonical(result))
   acknowledged=self.issuer('dispatch',{'nonce':nonce,'decision_sha256':result['decision_sha256']})
   if acknowledged!={'state':'COMMIT_DISPATCHED','epoch':decision['epoch'],'decision_sha256':result['decision_sha256']}:raise Denied('dispatch_binding')
   self.custody.write('commit-dispatch.json',canonical(acknowledged));self.dispatched=True
   # No DML or reauthorization after the durable decision. Late cancellation
   # cannot be represented as physical rollback; transport failure is UNKNOWN.
  return self.db.sql(statement)
 def value(self,statement):return self.db.value(statement)
class Controller:
 def __init__(self,registry,issuer,session_factory,kernel,custody_root,preflight,lock_issuer):
  self.registry=registry;self.issuer=issuer;self.factory=session_factory;self.k=kernel;self.root=Path(custody_root);self.preflight=preflight;self.lock_issuer=lock_issuer
 def submit(self,message):
  _,r=validate(message,{'submit'});c=self.registry.load(r['authorization_sha256'])
  if r['action']!=c['grant']['action']:raise Denied('action_binding')
  run=self.root/c['grant']['nonce'];run.mkdir(mode=0o700) # durable duplicate fence, never replay
  custody=self.k.PrivateCustody(run/'receipt')
  for directory in (run,self.root):
   fd=os.open(directory,os.O_RDONLY);os.fsync(fd);os.close(fd)
  db=None;gate=None
  try:
   db=self.factory(c,run)
   from backend_identity import capture
   observation=db.value("SELECT jsonb_build_object('session_user',session_user,'current_user',current_user,'backend_pid',pg_backend_pid(),'backend_start',(SELECT backend_start::text FROM pg_stat_activity WHERE pid=pg_backend_pid()),'application_name',current_setting('application_name'))")
   identity=capture(observation,c);custody.write('backend-identity.json',canonical(identity))
   gate=CommitGate(db,self.issuer,c,custody,self.k)
   # Private issuer observes exact lock request; never exposes a SQL callback.
   import threading
   errors=[]
   def prepare():
    try:
     until=time.monotonic()+5
     while not (custody.path/'lock-request.json').exists():
      if time.monotonic()>until:raise Denied('lock_request_deadline')
      time.sleep(.01)
     self.lock_issuer(c,custody)
    except Exception as e:
     errors.append(type(e).__name__);custody.write('issuer-prepare-denial.json',canonical({'error_type':type(e).__name__}))
     if not (custody.path/'lock-permit.json').exists():custody.write('lock-permit.json',canonical({'denied':True}))
   worker=threading.Thread(target=prepare,daemon=True);worker.start()
   from engine import publish,restore_or_reconcile
   deadline=time.monotonic()+c['authority']['deadline_seconds']
   if r['action']=='publish':result=publish(gate,c,self.k,custody,(Path(c['package'])/'cohort/current-cohort.json').read_bytes(),deadline,self.preflight)
   else:
    # prior receipt location comes from trusted config/owner binding, never request.
    prior_nonce=c['grant']['controller']['prior_nonce']
    if len(prior_nonce)!=64 or any(x not in '0123456789abcdef' for x in prior_nonce):raise Denied('prior_nonce')
    prior=self.root/prior_nonce/'receipt'
    if r['action']=='reconcile':
     from reconcile import reconcile
     result=reconcile(gate,c,self.k,custody,prior,deadline,self.preflight)
    else:
     original=self.k.load_custody(prior,c['grant']['receipt_sha256'])
     custody.write('rollback-input.json',self.k.encoded(original))
     result=restore_or_reconcile(gate,c,self.k,custody,prior,deadline,self.preflight)
   worker.join(1)
   if worker.is_alive() or errors:raise Denied('issuer_prepare_failed')
   state='RECONCILED' if r['action']=='reconcile' else ('ROLLED_BACK' if r['action']=='rollback' else 'COMMITTED')
   self.issuer('outcome',{'nonce':c['grant']['nonce'],'state':state,'evidence_sha256':sha(canonical(result))})
   return result
  except Exception:
   disposition='UNKNOWN' if gate and gate.dispatched else 'ABORTED'
   # Even a decision/dispatch reply lost before our local flag may be UNKNOWN.
   try:
    status=self.issuer('status',{'nonce':c['grant']['nonce']})
    if status['state'] in ('COMMIT_DECISION_DURABLE','COMMIT_DISPATCHED','UNKNOWN'):disposition='UNKNOWN'
    self.issuer('outcome',{'nonce':c['grant']['nonce'],'state':disposition,'evidence_sha256':sha(canonical({'disposition':disposition}))})
   except Exception:disposition='UNKNOWN'
   custody.write('controller-outcome.json',canonical({'status':disposition,'retry':False}))
   raise Denied(disposition+'_NO_RETRY') from None
  finally:
   if db:db.close()
