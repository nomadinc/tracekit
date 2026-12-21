"""Ephemeral same-administrator decision custody, NOT an independent issuer."""
import json
from pathlib import Path
from authorization import Denied,canonical,sha,utc
from ledger import Ledger
from protocol import call
from operation import CONTRACT,check_deadline
from backend_identity import application_name

class RemoteLedger:
 def __init__(self,socket,custody,context,uid):
  self.socket=socket;self.custody=custody;self.c=context;self.uid=uid
 def invoke(self,method,body):return call(self.socket,method,body,self.uid)
 def register(self,binding):
  digest=self.custody.write('decision-request.json',canonical(binding))
  return self.invoke('prepare',{'authorization_sha256':self.c['authorization_sha256'],'request_sha256':digest})
 def decide(self,nonce,receipt,check):
  # The worker also revalidates its transaction-visible exact capture.
  binding=self.status(nonce)['binding'];check(binding,receipt)
  return self.invoke('decide',{'nonce':nonce,'receipt_sha256':receipt})
 def dispatch(self,nonce,digest):return self.invoke('dispatch',{'nonce':nonce,'decision_sha256':digest})
 def status(self,nonce):return self.invoke('status',{'nonce':nonce})
 def outcome(self,nonce,state,evidence):return self.invoke('outcome',{'nonce':nonce,'state':state,'evidence_sha256':sha(canonical(evidence))})

class AdministratorDecision:
 def __init__(self,ledger,context,custody,control_db,kernel,preflight,deadline,private_reader):
  self.ledger=ledger;self.c=context;self.custody=custody;self.db=control_db
  self.k=kernel;self.preflight=preflight;self.deadline=deadline;self.reader=private_reader
 def observe(self,b):
  if b['current_user']!='postgres' or b['session_user']!='postgres' or b['contract']!=CONTRACT or b['nonce']!=self.c['grant']['nonce'] or b['authorization_sha256']!=self.c['authorization_sha256'] or b['plan_sha256']!=self.c['grant']['plan_sha256']:raise Denied('BACKEND_BINDING')
  if b['authority_sha256']!=self.c['grant']['authority_sha256'] or b['cohort_sha256']!=self.c['authority']['cohort_sha256'] or b['action']!=self.c['grant']['action'] or b['expires_at']!=utc(self.c['authority']['window_end']) or b['application_name']!=application_name(b['nonce'],b['authorization_sha256']):raise Denied('AUTHORITY_BINDING')
  if b['forward_from']!=self.c['authority']['forward_from'] or b['execution_sql_sha256']!=self.c['authority']['execution_sql_sha256']:raise Denied('EXECUTION_CUTOFF_BINDING')
  k=self.k
  predicate='pid='+str(int(b['backend_pid']))+' AND backend_start='+k.literal(b['backend_start'])+'::timestamptz AND usename=\'postgres\' AND application_name='+k.literal(b['application_name'])+" AND backend_type='client backend' AND (backend_xid::text)::numeric=("+k.literal(b['transaction_id'])+'::numeric % 4294967296)'
  if self.db.value('SELECT to_jsonb(count(*)=1) FROM pg_stat_activity WHERE '+predicate) is not True:raise Denied('BACKEND_NOT_CURRENT')
 def handle(self,method,r):
  nonce=self.c['grant']['nonce']
  if 'nonce' in r and r['nonce']!=nonce:raise Denied('FOREIGN_NONCE')
  if method=='stop':return self.ledger.stop()
  if method=='revoke':return self.ledger.revoke(nonce)
  if method=='status':return self.ledger.status(nonce)
  if method=='prepare':
   if r['authorization_sha256']!=self.c['authorization_sha256']:raise Denied('GRANT_BINDING')
   raw=self.reader(self.custody/'decision-request.json')
   if sha(raw)!=r['request_sha256']:raise Denied('REQUEST_BINDING')
   b=json.loads(raw);self.observe(b)
   return self.ledger.register(b)
  if method=='decide':
   def facts(b,receipt):
    check_deadline(self.c,self.deadline);self.preflight(self.db);self.observe(b)
    name='private-records.json' if b['action']=='publish' else 'rollback-records.json'
    raw=self.reader(self.custody/name)
    if sha(raw)!=receipt:raise Denied('PRIVATE_CAPTURE_CHECKSUM')
    if b['action']=='publish':self.k.read_records(self.custody,receipt)
    elif len(json.loads(raw))!=475:raise Denied('ROLLBACK_CAPTURE_COUNT')
    return {'valid':True,'stop_clear':True,'records':475,'backend':b,'receipt_sha256':receipt}
   return self.ledger.decide(nonce,r['receipt_sha256'],facts)
  if method=='dispatch':return self.ledger.dispatch(nonce,r['decision_sha256'])
  if method=='outcome':return self.ledger.outcome(nonce,r['state'],{'evidence_sha256':r['evidence_sha256']})
  raise Denied('FIXED_METHODS_ONLY')
