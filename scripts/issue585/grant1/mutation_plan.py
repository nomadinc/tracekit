"""Offline exact-transition SQL compiler. No connections or authority issuance.
Input475 private receipt rows are independently approved/verified by the issuer.
Publication uses a noncommitting proposed capture; rollback uses sealed OP01 receipt.
Emitted SQL must run only under separately authorized permit-writer custody.
"""
import argparse,hashlib,json,os,re
from pathlib import Path
TABLES={'orders':'platform_orders','route':'tracekit_context_publication_routes','approvals':'tracekit_historical_publication_approvals','publications':'tracekit_published_orders'}
def literal(v):return "'"+str(v).replace("'","''")+"'"
def compile_sql(records,request,action,receipt_sha256=None):
 if action not in ('publish','rollback','reconcile') or request.get('action')!=action:raise ValueError('action')
 for field in ['authority_sha256','authorization_sha256']:
  if not re.fullmatch('[0-9a-f]{64}',request[field]):raise ValueError('digest')
 if int(request['backend_pid'])<=0 or int(request['transaction_id'])<=0:raise ValueError('backend identity')
 if len(records)!=475 or len({(r['kind'],r['key']) for r in records})!=475:raise ValueError('475 distinct records required')
 from collections import Counter
 if Counter(r['kind'] for r in records)!={'orders':158,'approvals':158,'publications':158,'route':1}:raise ValueError('record kinds')
 if action!='publish' and (not receipt_sha256 or not re.fullmatch('[0-9a-f]{64}',receipt_sha256)):raise ValueError('sealed receipt required')
 transitions=[]
 for r in records:
  kind=r['kind'];before=json.loads(r['pre_text']) if r['pre_text'] else None;after=json.loads(r['post_text'])
  if kind=='orders' and (before['business_context_id'] is not None or after['business_context_id']!='stem-labs-8f6bb14b'):raise ValueError('order context')
  if kind!='orders' and before is not None:raise ValueError('initial cohort must be unseeded')
  def entry(op,old,new,normalize=False):
   # Keep original PostgreSQL jsonb text for full pre/post numeric fidelity.
   def expr(v):return 'NULL::jsonb' if v is None else literal(v)+'::jsonb'
   transitions.append('SELECT '+literal(TABLES[kind])+"::text AS relation,"+literal(op)+"::text AS operation,"+expr(old)+(' - \'activated_at\'' if normalize and old is not None else '')+' AS before_row,'+expr(new)+(' - \'activated_at\'' if normalize and new is not None else '')+' AS after_row')
  if action=='reconcile':continue
  if action=='rollback':
   if kind=='route':
    # Build disabled route in SQL, avoiding Python numeric serialization.
    transitions.append('SELECT '+literal(TABLES[kind])+"::text,'UPDATE'::text,"+literal(r['post_text'])+"::jsonb,jsonb_set("+literal(r['post_text'])+"::jsonb,'{enabled}','false'::jsonb)")
   else:entry('UPDATE' if kind=='orders' else 'DELETE',r['post_text'],r['pre_text'] if kind=='orders' else None)
  elif kind=='route':
   route=dict(after);route['enabled']=False;route.pop('activated_at',None);draft=json.dumps(route,sort_keys=True)
   entry('INSERT',None,draft,True);entry('UPDATE',draft,r['post_text'],True)
  else:entry('UPDATE' if kind=='orders' else 'INSERT',r['pre_text'],r['post_text'])
 body=' UNION ALL '.join(transitions) if transitions else "SELECT NULL::text relation,NULL::text operation,NULL::jsonb before_row,NULL::jsonb after_row WHERE false"
 return "WITH transitions AS ("+body+"), plan AS (SELECT coalesce(jsonb_agg(jsonb_build_object('table',relation,'operation',operation,'before_sha256',CASE WHEN before_row IS NOT NULL THEN encode(sha256(convert_to(before_row::text,'UTF8')),'hex') END,'after_sha256',CASE WHEN after_row IS NOT NULL THEN encode(sha256(convert_to(after_row::text,'UTF8')),'hex') END) ORDER BY relation,operation,before_row::text,after_row::text),'[]'::jsonb) rows FROM transitions) INSERT INTO tracekit_issue585_lock.mutation_plans(backend_pid,backend_start,transaction_id,action,authority_sha256,authorization_sha256,plan_sha256,receipt_sha256,transitions) SELECT "+str(int(request['backend_pid']))+','+literal(request['backend_start'])+'::timestamptz,'+literal(request['transaction_id'])+'::xid8,'+literal(action)+','+literal(request['authority_sha256'])+','+literal(request['authorization_sha256'])+",encode(sha256(convert_to(rows::text,'UTF8')),'hex'),"+('NULL' if receipt_sha256 is None else literal(receipt_sha256))+',rows FROM plan;'
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--records',type=Path,required=True);p.add_argument('--records-sha256',required=True);p.add_argument('--request',type=Path,required=True);p.add_argument('--request-sha256',required=True);p.add_argument('--action',choices=['publish','rollback','reconcile'],required=True);p.add_argument('--sealed-receipt-sha256');p.add_argument('--output',type=Path,required=True);a=p.parse_args()
 raw=a.records.read_bytes();req=a.request.read_bytes()
 if hashlib.sha256(raw).hexdigest()!=a.records_sha256 or hashlib.sha256(req).hexdigest()!=a.request_sha256:raise SystemExit('checksum mismatch')
 out=compile_sql(json.loads(raw),json.loads(req),a.action,a.sealed_receipt_sha256)
 if not a.output.is_absolute() or a.output.parent.stat().st_mode&0o077:raise SystemExit('absolute private output directory required')
 fd=os.open(a.output,os.O_WRONLY|os.O_CREAT|os.O_EXCL|getattr(os,'O_NOFOLLOW',0),0o600)
 with os.fdopen(fd,'w') as f:f.write(out+'\n');f.flush();os.fsync(f.fileno())
 print(json.dumps({'authorized':False,'sql_sha256':hashlib.sha256((out+'\n').encode()).hexdigest()}))
