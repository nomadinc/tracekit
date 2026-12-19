"""Independent issuer. Fixed SQL only; owns permit identity and durable ledger.
No publication role/password or publication DML/RPC capability.
"""
import json,time,re
from pathlib import Path
from ledger import Denied,canonical,sha
from authority import CONTRACT
from authorization import SCOPE,COHORT,utc
from plan import compile_sql
def pg_epoch(v):
 if re.search(r'[+-][0-9]{2}$',v):v+=':00'
 v=re.sub(r'\.([0-9]{1,6})(?=[+-]|Z|$)',lambda m:'.'+m.group(1).ljust(6,'0'),v)
 return utc(v)
class Issuer:
 def __init__(self,ledger,registry,db,receipts,reader,stage_check,stop_requested):
  self.ledger=ledger;self.registry=registry;self.db=db;self.receipts=Path(receipts);self.read=reader;self.stage_check=stage_check;self.stop_requested=stop_requested
 def context(self,nonce):return self.registry.load(self.ledger.status(nonce)['binding']['authorization_sha256'])
 def request(self,c):
  raw=self.read(self.receipts/c['grant']['nonce']/'receipt/lock-request.json');r=json.loads(raw)
  expected={'caller':'tracekit_issue585_release','nonce':c['grant']['nonce'],'authorization_sha256':c['authorization_sha256'],'authority_sha256':c['grant']['authority_sha256'],'manifest_sha256':c['manifest_sha256'],'cohort_sha256':COHORT,'scope':SCOPE,'action':c['grant']['action']}
  if any(r.get(k)!=v for k,v in expected.items()):raise Denied('request_owner_binding')
  return raw,r
 def observe(self,r):
  from private_operation import literal
  o=self.db.value('SELECT tracekit_issue585_lock.observe_release('+str(int(r['backend_pid']))+','+literal(r['nonce'])+','+literal(r['authorization_sha256'])+','+literal(r['transaction_id'])+'::xid8)')
  if not o or pg_epoch(o['backend_start'])!=pg_epoch(r['backend_start']):raise Denied('independent_backend_identity')
  return o
 def prepare(self,digest,request_sha):
  from private_operation import literal
  c=self.registry.load(digest);raw,r=self.request(c)
  if sha(raw)!=request_sha:raise Denied('request_checksum')
  self.stage_check(c)
  if self.stop_requested():raise Denied('STOP')
  observation=self.observe(r)
  if observation['schedule_count']!=3 or observation['enabled_schedules'] or observation['leased_schedules'] or observation['active_runs']:raise Denied('writers_not_held')
  if c['grant']['action']=='publish' and any(observation[k] for k in ('route_count','publication_count','approval_count')):raise Denied('not_unseeded')
  records=json.loads(self.read(c['directory']/'planned-records.json'))
  compiled=compile_sql(records,r,c['grant']['action'],c['grant'].get('receipt_sha256'))
  prefix=compiled.split(' INSERT INTO tracekit_issue585_lock.mutation_plans',1)[0]
  digest_plan=self.db.value(prefix+" SELECT to_jsonb(encode(sha256(convert_to(rows::text,'UTF8')),'hex')) FROM plan")
  if digest_plan!=c['grant']['controller']['plan_sha256']:raise Denied('signed_plan_digest')
  expires=min(utc(c['authority']['window_end']),pg_epoch(observation['transaction_start'])+c['authority']['deadline_seconds'],time.time()+80)
  binding={**r,'plan_sha256':digest_plan,'expires_at':expires,'contract':CONTRACT}
  # Persist nonce fence BEFORE PG INSERT. Crash after either side is UNKNOWN,
  # never reissue/adopt a partial prepare on restart.
  self.ledger.register(binding)
  fields=['backend_pid','backend_start','transaction_id','caller','nonce','authorization_sha256','authority_sha256','manifest_sha256','cohort_sha256','scope','action','relation_oids']
  values=[]
  for key in fields:
   v=r[key]
   if key=='scope':values.append(literal(json.dumps(v))+'::jsonb')
   elif key=='relation_oids':values.append('ARRAY['+','.join(str(int(x)) for x in v)+']::oid[]')
   else:values.append(literal(v))
  try:
   self.db.sql('BEGIN; SET LOCAL ROLE tracekit_issue585_permit_writer; INSERT INTO tracekit_issue585_lock.permits('+','.join(fields)+",valid_from,valid_until,attested_at,stop_clear,writers_held,host_first,active) VALUES("+','.join(values)+",transaction_timestamp()-interval '10seconds',to_timestamp("+str(expires)+"),clock_timestamp(),true,true,true,true); "+compiled+' COMMIT')
  except Exception:
   self.ledger.outcome(r['nonce'],'UNKNOWN',{'reason':'permit_prepare_outcome_unknown'});raise
  return {'lock_request_sha256':request_sha,'plan_sha256':digest_plan}
 def facts(self,b,receipt):
  c=self.registry.load(b['authorization_sha256']);self.stage_check(c);_,r=self.request(c)
  if any(b.get(k)!=r.get(k) for k in r):raise Denied('request_changed')
  o=self.observe(r)
  self.db.sql('SET ROLE tracekit_issue585_permit_writer')
  from private_operation import literal
  try:p=self.db.value("SELECT jsonb_build_object('active',p.active,'expires_at',extract(epoch FROM p.valid_until),'plan_sha256',m.plan_sha256) FROM tracekit_issue585_lock.permits p JOIN tracekit_issue585_lock.mutation_plans m USING(backend_pid,backend_start,transaction_id) WHERE p.backend_pid="+str(int(r['backend_pid']))+' AND p.transaction_id='+literal(r['transaction_id'])+'::xid8')
  finally:self.db.sql('RESET ROLE')
  name='private-records.json' if b['action']=='publish' else 'rollback-records.json'
  capture=self.read(self.receipts/b['nonce']/'receipt'/name)
  if sha(capture)!=receipt:raise Denied('capture_checksum')
  if b['action']=='publish':
   from private_operation import validate_records
   body=json.loads(capture);validate_records(body['records'],body['guards'])
   approved=json.loads((Path(c['package'])/'cohort/current-cohort.json').read_bytes())
   if canonical(body['guards'])!=canonical(approved['guards']):raise Denied('capture_guard_binding')
   if len(body['records'])!=475:raise Denied('capture_count')
   # Recompute exact normalized transitions from actual transaction-returned
   # capture. Full source changes/plan forgery cannot be hidden behind475 count.
   compiled=compile_sql(body['records'],r,'publish');prefix=compiled.split(' INSERT INTO tracekit_issue585_lock.mutation_plans',1)[0]
   actual=self.db.value(prefix+" SELECT to_jsonb(encode(sha256(convert_to(rows::text,'UTF8')),'hex')) FROM plan")
   if actual!=b['plan_sha256']:raise Denied('actual_capture_plan_mismatch')
  elif len(json.loads(capture))!=475:raise Denied('rollback_capture_count')
  return {'valid':bool(p['active'] and float(p['expires_at'])>time.time() and p['plan_sha256']==b['plan_sha256'] and o['schedule_count']==3 and not(o['enabled_schedules'] or o['leased_schedules'] or o['active_runs'])),'stop_clear':not self.stop_requested(),'backend':o,'capture_sha256':receipt}
 def handle(self,method,body):
  if method=='prepare':return self.prepare(body['authorization_sha256'],body['request_sha256'])
  if method=='decide':return self.ledger.decide(body['nonce'],body['receipt_sha256'],self.facts)
  if method=='dispatch':return self.ledger.dispatch(body['nonce'],body['decision_sha256'])
  if method=='status':return self.ledger.status(body['nonce'])
  if method=='outcome':return self.ledger.outcome(body['nonce'],body['state'],{'evidence_sha256':body['evidence_sha256']})
  raise Denied('controller_endpoint_only')
 def control(self,method,body):
  # Separate operator socket/peer, never publisher/controller ingress.
  if method=='stop':
   result=self.ledger.stop()
   self.db.sql('SET ROLE tracekit_issue585_permit_writer; UPDATE tracekit_issue585_lock.permits SET active=false; RESET ROLE')
   return result
  if method=='revoke':
   result=self.ledger.revoke(body['nonce'])
   if result['disposition']=='EFFECTIVE_BEFORE_DECISION':
    b=self.ledger.status(body['nonce'])['binding']
    self.db.sql('SET ROLE tracekit_issue585_permit_writer; UPDATE tracekit_issue585_lock.permits SET active=false WHERE backend_pid='+str(int(b['backend_pid']))+' AND transaction_id='+"'"+str(int(b['transaction_id']))+"'::xid8; RESET ROLE")
   return result
  raise Denied('operator_endpoint_only')
