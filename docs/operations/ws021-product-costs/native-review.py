import os,sys,time,subprocess,json,uuid,traceback,argparse,hashlib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
parser=argparse.ArgumentParser()
parser.add_argument('--run-root',type=Path,required=True)
parser.add_argument('--python-root',type=Path,required=True)
parser.add_argument('--source-root',type=Path,default=Path(__file__).resolve().parents[3])
args=parser.parse_args()
source=args.source_root.resolve();root=args.run_root.resolve()
root.mkdir();(root/'pc-evidence').mkdir()
(root/'pc-python').symlink_to(args.python_root.resolve(),target_is_directory=True)
(root/'pc-baseline').symlink_to(source,target_is_directory=True)
(root/'pc-package').symlink_to(source,target_is_directory=True)
sys.path.insert(0,str(args.python_root.resolve()))
import psycopg
from psycopg.types.json import Jsonb
bin=root/'pc-python/pgserver/pginstall/bin';data=root/'pc-native-data-final';log=open(root/'pc-evidence/native-postgres.log','w')
if not data.exists():subprocess.run([str(bin/'initdb'),'-D',str(data),'-U','postgres','-A','trust','--no-locale','--encoding=UTF8'],stdout=log,stderr=log,check=True)
server=subprocess.Popen([str(bin/'postgres'),'-D',str(data),'-h','127.0.0.1','-p','55441','-c','unix_socket_directories='],stdout=log,stderr=log)
results=[]
def conn(db='ws021_product_cost_acceptance'):return psycopg.connect(host='127.0.0.1',port=55441,user='postgres',dbname=db,autocommit=True)
def uid(i):return f'00000000-0000-0000-0000-{i:012d}'
def case(name,fn):
 try:
  evidence=fn();results.append({'case':name,'result':'PASS','evidence':evidence})
 except Exception as e:results.append({'case':name,'result':'FAIL','sqlstate':getattr(e,'sqlstate',None),'error':str(e)} )
def fail(fn,code):
 try:fn()
 except psycopg.Error as e:
  assert e.sqlstate==code,(e.sqlstate,str(e));return {'deniedSQLSTATE':code}
 raise AssertionError('Unexpected success')
try:
 for i in range(100):
  try:c=conn('postgres');break
  except psycopg.OperationalError:time.sleep(.05)
 else:raise Exception('PostgreSQL startup timeout')
 if not c.execute("select 1 from pg_database where datname='ws021_product_cost_acceptance'").fetchone():c.execute('create database ws021_product_cost_acceptance')
 c.close();c=conn();c.execute('create role anon; create role authenticated; create role service_role bypassrls')
 # PostgreSQL 16 has built-in gen_random_uuid. Distribution lacks optional pgcrypto;
 # omit only CREATE EXTENSION pgcrypto from the historical fixture migration.
 sql=(root/'pc-baseline/supabase/migrations/038_persistent_identity_and_tenancy.sql').read_text().replace('create extension if not exists pgcrypto;','-- fixture: builtin gen_random_uuid(); optional pgcrypto unavailable')
 c.execute(sql)
 c.execute((root/'pc-baseline/supabase/migrations/20261007055158_ws021_platform_admin_provisioning.sql').read_text())
 # Representative commerce dependencies, exact column types used by candidate;
 # not a complete migration-chain or installed-schema certification.
 c.execute('''create table commerce_provider_connections(id uuid primary key,organization_id uuid references tracekit_organizations(id),provider text);
 create table commerce_provider_products(id uuid primary key,organization_id uuid references tracekit_organizations(id),connection_id uuid references commerce_provider_connections(id),provider_product_id text,title text,currency text,metadata jsonb,mapping_status text);
 grant select on commerce_provider_connections,commerce_provider_products to service_role;
 create table legacy_unowned_cost_rules(id bigint primary key,package_cost numeric);insert into legacy_unowned_cost_rules values(2,10),(3,20),(4,30),(5,40);''')
 installer=root/'pc-package/docs/operations/ws021-product-costs/install-review.sql'
 c.execute(installer.read_text())
 for i,typ in [(1,'client'),(2,'client'),(3,'platform')]:c.execute('insert into tracekit_accounts(id,account_type,name) values(%s,%s,%s)',(uid(i),typ,'Synthetic '+str(i)))
 for i in [1,2]:c.execute('insert into tracekit_organizations(id,owning_account_id,name) values(%s,%s,%s)',(uid(10+i),uid(i),'Synthetic '+str(i)))
 for i in [1,2,3]:
  c.execute('insert into tracekit_users(id,workos_user_id,primary_email,display_name) values(%s,%s,%s,%s)',(uid(20+i),'synthetic-'+str(i),'fixture'+str(i)+'@example.invalid','Fixture '+str(i)))
  c.execute('insert into tracekit_memberships(id,user_id,organization_id,account_id,role_id) select %s,%s,%s,%s,id from tracekit_roles where role_key=%s',(uid(30+i),uid(20+i),uid(10+i) if i<3 else None,uid(3) if i==3 else None,'client-read-only' if i<3 else 'platform-owner'))
 for i in [1,2]:
  c.execute('insert into commerce_provider_connections values(%s,%s,%s)',(uid(40+i),uid(10+i),'next29'))
  c.execute('insert into commerce_provider_products values(%s,%s,%s,%s,%s,%s,%s,%s)',(uid(50+i),uid(10+i),uid(40+i),'8','Synthetic Product','USD',Jsonb({'sku':'SYNTHETIC'}),'mapped'))
 def rpc(op='read',actor=1,org=1,identity=None,rows=None):
  with conn() as x:
   x.execute('set role service_role')
   return x.execute('select tracekit_product_costs_v1(%s,%s,%s,%s,%s,%s,%s)',(op,uid(20+actor),identity or 'synthetic-'+str(actor),uid(30+actor),uid(10+org),Jsonb(rows or []),'independent-synthetic')).fetchone()[0]
 def admin(enabled=True,actor=3,target=1,account=1,org=1):
  with conn() as x:
   x.execute('set role service_role')
   return x.execute('select ws021_set_product_cost_manager(%s,%s,%s,%s,%s,%s,%s)',(uid(20+actor),'synthetic-'+str(actor),'independent-grant',uid(account),uid(10+org),uid(30+target),enabled)).fetchone()[0]
 # Capture business-row values, not nontransactional identity sequence positions.
 def state():
  return (c.execute('select * from tracekit_product_cost_rules order by id').fetchall(),c.execute('select * from tracekit_audit_events order by id').fetchall())
 def reject_unchanged(fn,code):
  before=state();e=fail(fn,code);assert state()==before,'Business/audit state changed on rejection';return e
 def override(member,org,capability,effect,reason='synthetic fixture'):
  return c.execute('insert into tracekit_permission_overrides(membership_id,organization_id,capability,effect,created_by_user_id,reason) values(%s,%s,%s,%s,%s,%s) returning id',(uid(30+member),uid(10+org) if org else None,capability,effect,uid(23),reason)).fetchone()[0]
 def acl():
  for role in ['anon','authenticated']:
   for fn in ['tracekit_product_costs_v1(text,uuid,text,uuid,uuid,jsonb,text)','ws021_set_product_cost_manager(uuid,text,text,uuid,uuid,uuid,boolean)']:
    assert not c.execute('select has_function_privilege(%s,%s,%s)',(role,fn,'EXECUTE')).fetchone()[0]
   assert not c.execute('select has_table_privilege(%s,%s,%s)',(role,'tracekit_product_cost_rules','SELECT')).fetchone()[0]
  assert all(not x[0] for x in c.execute("select prosecdef from pg_proc where proname in ('tracekit_product_costs_v1','ws021_set_product_cost_manager')"))
  with conn() as x:
   x.execute('set role service_role');assert x.execute('select current_user').fetchone()[0]=='service_role'
   # PostgreSQL registers this GUC when PL/pgSQL first loads in a session.
   # An empty block loads it without changing the conflict policy or any data.
   x.execute('do $$begin null;end$$')
   assert x.execute('show plpgsql.variable_conflict').fetchone()[0]=='error'
  return 'Both SECURITY INVOKER; no public RPC/table reads; service_role; variable_conflict=error'
 case('ACL, effective runtime role and stock conflict policy',acl)
 def read_a():
  result=rpc();assert result['ok'] is True and result['organizationId']==uid(11)
  assert [r['id'] for r in result['products']]==[uid(51)] and result['rules']==[];return result
 case('authorized organization A read',read_a)
 case('foreign organization membership denial',lambda:reject_unchanged(lambda:rpc(org=2),'42501'))
 case('wrong WorkOS subject denial',lambda:reject_unchanged(lambda:rpc(identity='foreign-subject'),'42501'))
 case('unknown operation denial',lambda:reject_unchanged(lambda:rpc('unknown'),'42501'))
 case('readonly write denial',lambda:reject_unchanged(lambda:rpc('save',rows=[{}]),'42501'))
 def denied_read():
  key=override(1,1,'product_costs.view','deny')
  try:return reject_unchanged(lambda:rpc(),'42501')
  finally:c.execute('delete from tracekit_permission_overrides where id=%s',(key,))
 case('explicit cost-view denial',denied_read)
 unrelated=[override(1,1,'orders.view_financials','deny'),override(1,1,'connectors.view','allow')]
 preserved_memberships=c.execute('select * from tracekit_memberships order by id').fetchall()
 preserved_unrelated=c.execute("select * from tracekit_permission_overrides where capability<>'product_costs.manage' order by id").fetchall()
 def fresh_grant():
  result=admin(True);assert result['ok'] is True
  rows=c.execute("select membership_id,organization_id,effect,created_by_user_id,reason from tracekit_permission_overrides where capability='product_costs.manage'").fetchall()
  assert len(rows)==1;member,org,effect,actor,reason=rows[0]
  assert (str(member),str(org),effect,str(actor))==(uid(31),uid(11),'allow',uid(23))
  assert reason and reason.strip() and all(v in reason for v in [uid(23),uid(31),uid(11),'users.manage_permissions','independent-grant'])
  audit=c.execute("select actor_user_id,target_id,organization_id,permission_evaluated,correlation_id from tracekit_audit_events where action='product_costs.manager.changed'").fetchall()
  assert len(audit)==1 and tuple(map(str,audit[0]))==(uid(23),uid(31),uid(11),'users.manage_permissions','independent-grant')
  return {'reason':reason,'ok':True}
 case('fresh guarded grant with nonempty attributed reason and audit',fresh_grant)
 def idempotent():
  before=c.execute("select * from tracekit_permission_overrides where capability='product_costs.manage' order by id").fetchall()
  assert admin(True)['ok'];assert c.execute("select * from tracekit_permission_overrides where capability='product_costs.manage' order by id").fetchall()==before
  return 'One allow, unchanged original reason and attribution'
 case('idempotent manager grant',idempotent)
 case('customer cannot grant management',lambda:reject_unchanged(lambda:admin(actor=1),'42501'))
 case('foreign account cannot be targeted by grant',lambda:reject_unchanged(lambda:admin(account=2),'42501'))
 def revoke():
  assert admin(False)['ok'];assert c.execute("select effect from tracekit_permission_overrides where membership_id=%s and capability='product_costs.manage'",(uid(31),)).fetchone()[0]=='deny'
  assert c.execute("select metadata->>'enabled' from tracekit_audit_events where action='product_costs.manager.changed' order by occurred_at desc,id desc limit 1").fetchone()[0]=='false'
  return 'Grant retained as denial; revocation audit committed'
 case('manager revocation preserves record and audit',revoke)
 case('existing explicit denial cannot be silently re-enabled',lambda:reject_unchanged(lambda:admin(True),'42501'))
 case('revoked manager cannot write',lambda:reject_unchanged(lambda:rpc('save',rows=[{}]),'42501'))
 # Synthetic fixture reset, not a workaround in application SQL: a manager is
 # needed for the remaining positive cost cases. Reason/role remain unchanged.
 c.execute("update tracekit_permission_overrides set effect='allow' where membership_id=%s and capability='product_costs.manage'",(uid(31),))
 def audit_failure(fn,assertion):
  before=state()
  c.execute("create or replace function review_deny_audit() returns trigger language plpgsql as $$begin raise exception 'synthetic audit unavailable';end$$;create trigger review_audit_failure before insert on tracekit_audit_events for each row execute function review_deny_audit()")
  try:fail(fn,'P0001')
  finally:c.execute('drop trigger review_audit_failure on tracekit_audit_events')
  assert state()==before,'Audit failure left business/audit changes';assertion();return 'Mutation and audit rolled back atomically'
 def unchanged_allow():assert c.execute("select effect from tracekit_permission_overrides where membership_id=%s and capability='product_costs.manage'",(uid(31),)).fetchone()[0]=='allow'
 case('revocation audit failure rollback',lambda:audit_failure(lambda:admin(False),unchanged_allow))
 def no_b_grant():assert c.execute("select count(*) from tracekit_permission_overrides where membership_id=%s and capability='product_costs.manage'",(uid(32),)).fetchone()[0]==0
 case('fresh grant audit failure rollback',lambda:audit_failure(lambda:admin(True,target=2,account=2,org=2),no_b_grant))
 row={'platform':'next29','product_name':'Synthetic Product','sku':'SYNTHETIC','product_type':'physical','package_quantity':1,'package_cost':0,'shipping_cost':0,'currency':'USD'}
 def zero():
  assert rpc('save',rows=[row])['inserted']==1
  r=rpc()['rules'];assert len(r)==1 and r[0]['package_cost']==0 and r[0]['shipping_cost']==0
  return {'id':r[0]['id'],'packageCost':r[0]['package_cost']}
 case('authorized create preserves explicit zero cost',zero)
 a_id=c.execute('select id from tracekit_product_cost_rules where organization_id=%s',(uid(11),)).fetchone()
 a_id=a_id[0] if a_id else -1
 def edit():
  assert rpc('save',rows=[{**row,'id':a_id,'package_quantity':3,'package_cost':12.5,'shipping_cost':1.5}])['updated']==1
  r=rpc()['rules'][0];assert (r['id'],r['package_quantity'],r['package_cost'],r['shipping_cost'])==(a_id,3,12.5,1.5)
  return r
 case('authorized edit preserves package quantity and costs',edit)
 preview_rows=[{**row,'package_quantity':2,'package_cost':2},{**row,'package_quantity':5,'package_cost':4}]
 def preview():
  before=state();result=rpc('preview',rows=preview_rows);assert result['total_rows']==2 and result['new_rules']==2
  assert state()==before;return 'No cost or audit writes'
 case('CSV preview has zero business/audit writes',preview)
 def valid_import():
  result=rpc('import',rows=preview_rows);assert result['inserted']==2
  rules=rpc()['rules'];assert {(r['package_quantity'],r['package_cost']) for r in rules}=={(3,12.5),(2,2),(5,4)}
  return result
 case('valid CSV rows import atomically without multiplying package cost',valid_import)
 def repeat_import():
  n=c.execute('select count(*) from tracekit_product_cost_rules').fetchone()[0]
  result=rpc('import',rows=preview_rows);assert result['inserted']==0 and result['updated']==2
  assert c.execute('select count(*) from tracekit_product_cost_rules').fetchone()[0]==n;return result
 case('repeated CSV rows do not create duplicates',repeat_import)
 case('invalid final CSV row rolls earlier row and audit back',lambda:reject_unchanged(lambda:rpc('import',rows=[{**row,'package_quantity':7},{**row,'package_quantity':8,'package_cost':-1}]),'P0001'))
 for label,change in [('missing',{}),('null',{'package_cost':None}),('negative',{'package_cost':-1}),('NaN',{'package_cost':'NaN'}),('Infinity',{'package_cost':'Infinity'})]:
  value={k:v for k,v in row.items() if k!='package_cost'};value.update(change)
  case(label+' cost rejected without changes',lambda value=value:reject_unchanged(lambda:rpc('save',rows=[value]),'P0001'))
 case('malformed numeric cost rejected without changes',lambda:reject_unchanged(lambda:rpc('save',rows=[{**row,'package_cost':'not-a-number'}]),'22P02'))
 case('cost create audit failure rolls back',lambda:audit_failure(lambda:rpc('save',rows=[{**row,'package_quantity':9}]),lambda:None))
 case('cost edit audit failure rolls back',lambda:audit_failure(lambda:rpc('save',rows=[{**row,'id':a_id,'package_cost':100}]),lambda:None))
 case('cost import audit failure rolls back all rows',lambda:audit_failure(lambda:rpc('import',rows=[{**row,'package_quantity':10},{**row,'package_quantity':11}]),lambda:None))
 case('cost delete audit failure rolls back',lambda:audit_failure(lambda:rpc('delete',rows=[{'id':a_id}]),lambda:None))
 case('authorized organization B manager grant',lambda:admin(True,target=2,account=2,org=2))
 case('foreign rule edit rejected despite identical SKU/title',lambda:reject_unchanged(lambda:rpc('save',actor=2,org=2,rows=[{**row,'id':a_id,'package_cost':99}]),'42501'))
 case('foreign rule delete rejected despite identical SKU/title',lambda:reject_unchanged(lambda:rpc('delete',actor=2,org=2,rows=[{'id':a_id}]),'42501'))
 def same_sku():
  assert rpc('save',actor=2,org=2,rows=[{**row,'package_cost':99}])['inserted']==1
  a=rpc();b=rpc(actor=2,org=2)
  assert all(r['organization_id']==uid(11) for r in a['rules']) and all(r['organization_id']==uid(12) for r in b['rules'])
  assert [p['id'] for p in b['products']]==[uid(52)]
  assert len(b['rules'])==1 and b['rules'][0]['package_cost']==99
  assert all(r['package_cost']!=99 for r in a['rules']);return 'Same SKU/title, independent tenant prices and rule lists'
 case('identical SKU cannot cross organization read/write boundaries',same_sku)
 def concurrent_import():
  values=[{**row,'package_quantity':12,'package_cost':6}]
  with ThreadPoolExecutor(max_workers=2) as pool:responses=list(pool.map(lambda _:rpc('import',rows=values),range(2)))
  assert sum(r['inserted'] for r in responses)==1 and sum(r['updated'] for r in responses)==1
  assert c.execute('select count(*) from tracekit_product_cost_rules where organization_id=%s and package_quantity=12',(uid(11),)).fetchone()[0]==1
  return 'Two independent connections; one row, one insert and one update'
 case('concurrent same-tenant import does not create duplicate rules',concurrent_import)
 def delete():
  assert rpc('delete',rows=[{'id':a_id}])['ok'];assert not c.execute('select 1 from tracekit_product_cost_rules where id=%s',(a_id,)).fetchone();return 'Only the scoped rule deleted; success audit persisted'
 case('authorized scoped delete succeeds',delete)
 case('missing rule delete rejected without changes',lambda:reject_unchanged(lambda:rpc('delete',rows=[{'id':999999}]),'42501'))
 def legacy():
  assert c.execute('select id,package_cost from legacy_unowned_cost_rules order by id').fetchall()==[(2,10),(3,20),(4,30),(5,40)]
  return 'Four synthetic unowned legacy rows exactly unchanged'
 case('legacy unowned cost rules unchanged',legacy)
 def preserved():
  assert c.execute('select * from tracekit_memberships order by id').fetchall()==preserved_memberships
  assert c.execute("select * from tracekit_permission_overrides where capability<>'product_costs.manage' order by id").fetchall()==preserved_unrelated
  return 'Roles, memberships, financial denial and unrelated grant unchanged'
 case('membership roles and unrelated permissions preserved',preserved)
 # Reset only synthetic cost-manager fixtures to the supplied suite's declared
 # no-manager starting condition. The submitted SQL suite itself stays unchanged.
 c.execute("delete from tracekit_permission_overrides where capability='product_costs.manage'")
 arguments=[str(bin/'psql'),'-h','127.0.0.1','-p','55441','-U','postgres','-d','ws021_product_cost_acceptance','-f',str(root/'pc-package/docs/operations/ws021-product-costs/native-acceptance.sql')]
 for key,value in {'actor_a':uid(21),'identity_a':'synthetic-1','membership_a':uid(31),'organization_a':uid(11),'actor_b':uid(22),'identity_b':'synthetic-2','membership_b':uid(32),'organization_b':uid(12),'product_a':'Synthetic Product','platform_a':'next29'}.items():arguments+=['-v',key+'='+value]
 before=state();run=subprocess.run(arguments,capture_output=True,text=True)
 (root/'pc-evidence/supplied-native.log').write_text(run.stdout+run.stderr)
 def supplied():
  assert run.returncode==0,run.stderr;assert state()==before,'Supplied rollback suite changed business state'
  return {'exit':run.returncode,'suiteSHA256':hashlib.sha256((source/'docs/operations/ws021-product-costs/native-acceptance.sql').read_bytes()).hexdigest()}
 case('supplied native-acceptance.sql unchanged passes and rolls back',supplied)
 environment={'server':c.execute('select version()').fetchone()[0],'plpgsqlVariableConflict':c.execute('show plpgsql.variable_conflict').fetchone()[0],'database':c.execute('select current_database()').fetchone()[0],'runtimeRole':'service_role','installerSHA256':hashlib.sha256(installer.read_bytes()).hexdigest(),'identityFixture':'actual R1 038; only optional pgcrypto extension omitted; builtin gen_random_uuid used','adminDependency':'actual R1 20261007055158','commerceFixture':'representative typed dependencies; not complete production migration chain','productionAccess':False}
 (root/'pc-evidence/native-environment.json').write_text(json.dumps(environment,indent=2))
except Exception as error:
 results.append({'case':'harness execution','result':'FAIL','error':str(error),'traceback':traceback.format_exc()})
finally:
 (root/'pc-evidence/native-results.json').write_text(json.dumps(results,indent=2,default=str))
 print(json.dumps({'PASS':sum(x['result']=='PASS' for x in results),'FAIL':sum(x['result']=='FAIL' for x in results),'results':results},indent=2,default=str))
 server.send_signal(__import__('signal').SIGINT)
 try:server.wait(timeout=10)
 except subprocess.TimeoutExpired:server.kill();server.wait()
 log.close()
sys.exit(1 if not results or any(x['result']=='FAIL' for x in results) else 0)
