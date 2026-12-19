#!/usr/bin/env python3
"""Native local PostgreSQL tests in isolated namespaces; no original table writes."""
from pathlib import Path
import subprocess,json,hashlib,re,time,uuid,sys

root=Path(sys.argv[1]).resolve()
assert str(root).startswith('/private/tmp/commerce-profit-lifecycle-amend/validation/')
manifest=json.loads((root/'candidate-v2/successor-manifest.json').read_text())
original_sql=(root/'candidate-v2/successor.sql').read_text()
ns='lifecycle_amend_'+uuid.uuid4().hex[:10]; storage_ns=ns+'_storage'
command=['docker','exec','-i','supabase_db_tracekit-ws024-pr569-validation','psql','-X','-q','-A','-t','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose']
def run(sql):return subprocess.run(command,input=sql,text=True,capture_output=True)
def ok(sql):
 r=run(sql)
 if r.returncode:raise RuntimeError(r.stderr[:1800])
 return r.stdout.strip()
def data(sql):return json.loads(ok(sql))
lit=lambda value:"'"+str(value).replace("'","''")+"'"
org=manifest['organizationId']; tables=sorted(set(manifest['configuration'])|{guard['table']for guard in manifest['sourceGuards']})
assert all(re.fullmatch('[a-z_]+',table)for table in tables)
def public_snapshot():
 entries=[]
 for table in tables:
  where=('id'if table=='tracekit_organizations'else'organization_id')+'='+lit(org)
  entries.append(lit(table)+f",(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.id),'[]'::jsonb) FROM public.{table} t WHERE {where})")
 entries.append("'objects',(SELECT coalesce(jsonb_agg(to_jsonb(o) ORDER BY o.name),'[]'::jsonb) FROM storage.objects o WHERE bucket_id='commerce-evidence' AND name LIKE "+lit(org+'/%')+")")
 return ok('BEGIN READ ONLY;SELECT jsonb_build_object('+','.join(entries)+');COMMIT;')
before=public_snapshot()
relations=['public.'+table for table in tables]+['storage.buckets','storage.objects']
column_lists=data("SELECT jsonb_object_agg(n.nspname||'.'||c.relname,(SELECT string_agg(quote_ident(a.attname),',' ORDER BY a.attnum) FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped AND a.attgenerated='')) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.oid IN ("+','.join(lit(name)+'::regclass'for name in relations)+');')
catalog=data("SELECT jsonb_build_object('version',version(),'database',current_database(),'constraints',(SELECT jsonb_agg(jsonb_build_object('name',conname,'kind',contype,'definition',pg_get_constraintdef(oid),'validated',convalidated)) FROM pg_constraint WHERE conrelid='public.commerce_evidence_records'::regclass),'trigger',(SELECT pg_get_triggerdef(oid) FROM pg_trigger WHERE tgrelid='public.commerce_evidence_records'::regclass AND NOT tgisinternal),'function',pg_get_functiondef('public.commerce_evidence_immutable_guard()'::regprocedure));")
setup=f'CREATE SCHEMA {ns};CREATE SCHEMA {storage_ns};\n'
for table in tables:
 where=('id'if table=='tracekit_organizations'else'organization_id')+'='+lit(org)
 columns=column_lists['public.'+table]
 setup+=f'CREATE TABLE {ns}.{table} (LIKE public.{table} INCLUDING ALL);INSERT INTO {ns}.{table} ({columns}) OVERRIDING SYSTEM VALUE SELECT {columns} FROM public.{table} WHERE {where};\n'
for table in ['buckets','objects']:
 where="id='commerce-evidence'"if table=='buckets'else"bucket_id='commerce-evidence' AND name LIKE "+lit(org+'/%')
 columns=column_lists['storage.'+table]
 setup+=f'CREATE TABLE {storage_ns}.{table} (LIKE storage.{table} INCLUDING ALL);INSERT INTO {storage_ns}.{table} ({columns}) OVERRIDING SYSTEM VALUE SELECT {columns} FROM storage.{table} WHERE {where};\n'
for constraint in catalog['constraints']:
 if constraint['kind']=='f':
  definition=re.sub(r'REFERENCES (?:public\.)?(commerce_provider_accounts|commerce_sync_runs)\(',lambda m:'REFERENCES '+ns+'.'+m[1]+'(',constraint['definition'])
  assert 'REFERENCES '+ns+'.'in definition
  setup+=f'ALTER TABLE {ns}.commerce_evidence_records ADD CONSTRAINT "{constraint["name"]}" {definition};\n'
setup+=catalog['trigger'].replace('ON public.commerce_evidence_records','ON '+ns+'.commerce_evidence_records').replace('EXECUTE FUNCTION commerce_evidence_immutable_guard()','EXECUTE FUNCTION public.commerce_evidence_immutable_guard()')+';\n'
setup='BEGIN;\n'+setup+'COMMIT;\n'
(root/('NATIVE-SETUP-'+ns+'.sql')).write_text(setup);ok(setup)
sql=original_sql.replace('public.',ns+'.').replace('storage.',storage_ns+'.')
(root/'NATIVE-SUPERSESSION.sql').write_text(sql)
def evidence():return ok(f"SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM {ns}.commerce_evidence_records t;")
baseline=evidence();cases=[]
def reject(statement,label,code=None):
 result=run(statement)
 assert result.returncode!=0,(label,'unexpected success')
 if code:assert code in result.stderr,(label,result.stderr[:800])
 assert evidence()==baseline,label+' changed predecessor metadata'
 cases.append({'case':label,'status':'PASS','sqlstate':code or re.search(r'ERROR:\s+([A-Z0-9]{5})',result.stderr).group(1)})
for record in manifest['records'][:2]:
 ok(f"INSERT INTO {storage_ns}.objects(bucket_id,name,metadata) VALUES('commerce-evidence',{lit(record['path'])},jsonb_build_object('size',{record['byteCount']}));")
reject(sql,'partial two-of-three Storage metadata cannot retire predecessors','P0001')
record=manifest['records'][2]
ok(f"INSERT INTO {storage_ns}.objects(bucket_id,name,metadata) VALUES('commerce-evidence',{lit(record['path'])},jsonb_build_object('size',{record['byteCount']}));")
reject(sql.replace('INSERT INTO '+ns+'.commerce_evidence_records',"RAISE EXCEPTION 'injected after retirement'; INSERT INTO "+ns+'.commerce_evidence_records'),'failure after retirement atomically rolls back all markers','P0001')
old=manifest['predecessors'][0]
reject(f"UPDATE {ns}.commerce_evidence_records SET payload_hash=repeat('0',64) WHERE id={lit(old['id'])};",'actual immutable trigger rejects payload mutation','55000')
reject(f"DELETE FROM {ns}.commerce_evidence_records WHERE id={lit(old['id'])};",'actual immutable trigger rejects deletion','55000')
row={**old,'id':str(uuid.uuid4()),'provider_account_id':str(uuid.uuid4()),'storage_reference':old['storage_reference']+'-foreign-'+uuid.uuid4().hex}
reject(f"INSERT INTO {ns}.commerce_evidence_records SELECT * FROM jsonb_populate_record(NULL::{ns}.commerce_evidence_records,{lit(json.dumps(row))}::jsonb);",'actual provider-account ownership foreign key rejects cross-scope metadata','23503')
reject(sql.replace(old['payload_hash'],'0'*64),'exact full predecessor preimage mismatch rejects','P0001')
ok(f'UPDATE {storage_ns}.buckets SET public=true;');reject(sql,'public bucket rejects','P0001');ok(f'UPDATE {storage_ns}.buckets SET public=false;')
rule=manifest['configuration']['tracekit_product_cost_rules'][0]['id']
ok(f'UPDATE {ns}.tracekit_product_cost_rules SET package_cost=package_cost+1 WHERE id={lit(rule)};');reject(sql,'native configuration drift rejects','P0001');ok(f'UPDATE {ns}.tracekit_product_cost_rules SET package_cost=package_cost-1 WHERE id={lit(rule)};')
# Real concurrent server sessions. A holds the governed advisory lock while B
# acquires its SERIALIZABLE snapshot and blocks. The accepted two-second lock
# bound may reject B before A commits; serialization is the other safe outcome.
hold=sql.replace('DO $successor$','SELECT pg_sleep(15);\nDO $successor$',1)
logs=[]
def start(name,statement):
 out=(root/(name+'.stdout')).open('w');err=(root/(name+'.stderr')).open('w');logs.extend([out,err])
 process=subprocess.Popen(command,stdin=subprocess.PIPE,stdout=out,stderr=err,text=True);process.stdin.write("SET application_name="+lit(ns+'_'+name)+';\n'+statement);process.stdin.close();return process
a=start('session_a',hold)
for _ in range(60):
 active=data("SELECT coalesce(jsonb_agg(jsonb_build_object('application_name',application_name,'wait_event',wait_event,'wait_event_type',wait_event_type)),'[]'::jsonb) FROM pg_stat_activity WHERE application_name="+lit(ns+'_session_a')+';')
 if any(item['wait_event']=='PgSleep'for item in active):break
 if a.poll()is not None:raise RuntimeError((root/'session_a.stderr').read_text()[:1200])
 time.sleep(.1)
else:raise RuntimeError('Native A lock barrier not observed')
b=start('session_b',sql);blocking=[]
for _ in range(60):
 blocking=data("SELECT coalesce(jsonb_agg(jsonb_build_object('application_name',application_name,'wait_event',wait_event,'wait_event_type',wait_event_type,'blockers',pg_blocking_pids(pid))),'[]'::jsonb) FROM pg_stat_activity WHERE application_name IN ("+lit(ns+'_session_a')+','+lit(ns+'_session_b')+');')
 if any(item['application_name']==ns+'_session_b'and item['wait_event_type']=='Lock'and item['blockers']for item in blocking):break
 if a.poll()is not None or b.poll()is not None:raise RuntimeError('No observed concurrent lock contention')
 time.sleep(.1)
else:raise RuntimeError('Native B advisory wait not observed')
a.wait(timeout=45);b.wait(timeout=45)
for log in logs:log.close()
assert a.returncode==0,(root/'session_a.stderr').read_text()[:1500]
b_error=(root/'session_b.stderr').read_text()
assert b.returncode!=0 and any(code in b_error for code in ['55P03','40001']),b_error[:1500]
after_rows=json.loads(evidence());original_rows=json.loads(baseline)
assert len(after_rows)==114 and sum(row['source_object_type']=='financial_reconciliation_v1'and row['deleted_at']is None for row in after_rows)==3
for prior in manifest['predecessors']:
 current=next(row for row in after_rows if row['id']==prior['id']);previous=next(row for row in original_rows if row['id']==prior['id'])
 assert current['deleted_at']is not None and {**current,'deleted_at':None}==previous
assert [row for row in after_rows if row['source_object_type']!='financial_reconciliation_v1']==[row for row in original_rows if row['source_object_type']!='financial_reconciliation_v1']
cases.append({'case':'two actual SERIALIZABLE sessions contend on advisory lock; exactly one commits, loser fails closed within governed bounds','status':'PASS','loserSqlstate':re.search(r'ERROR:\s+([A-Z0-9]{5})',b_error).group(1),'observedBlocking':blocking})
repeat=run(sql);assert repeat.returncode!=0;cases.append({'case':'repeat execution rejects','status':'PASS'})
assert public_snapshot()==before,'Original local source or Storage metadata changed'
result={'status':'PASS','engine':catalog['version'],'database':catalog['database'],'nativePostgreSQL':True,'pglite':False,'isolatedSchemas':[ns,storage_ns],'originalPublicFixtureAndStorageMetadataUnchanged':True,'catalog':catalog,'cases':cases,'originalSqlSha256':hashlib.sha256(original_sql.encode()).hexdigest(),'nativeNamespacedSqlSha256':hashlib.sha256(sql.encode()).hexdigest(),'schemaMappingOnly':True,'storageUploads':0,'productionMutations':0,'actualByteVerification':'LIVE-LOCAL-PRESERVATION.json; test namespace Storage rows do not claim uploaded bytes','verifiedAt':time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime())}
(root/'NATIVE-POSTGRESQL-SUPERSESSION-PASS.json').write_text(json.dumps(result,indent=2)+'\n')
print(json.dumps({'status':'PASS','nativePostgreSQL':True,'cases':len(cases),'schemasPreserved':[ns,storage_ns]}))
