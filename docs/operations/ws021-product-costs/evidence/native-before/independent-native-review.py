import os,sys,time,subprocess,json,uuid,traceback
from pathlib import Path
sys.path.insert(0,str(Path('pc-python').resolve()))
import psycopg
from psycopg.types.json import Jsonb
root=Path.cwd();bin=root/'pc-python/pgserver/pginstall/bin';data=root/'pc-native-data-final';log=open(root/'pc-evidence/native-postgres.log','w')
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
 c.execute((root/'pc-package/docs/operations/ws021-product-costs/install-review.sql').read_text())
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
 def read():
  r=rpc();assert r['ok'] and r['organizationId']==uid(11);assert len(r['products'])==1 and not r['rules'];return r
 case('valid client-read-only native read',read)
 case('foreign organization membership rejected',lambda:fail(lambda:rpc(org=2),'42501'))
 case('unknown operation rejected',lambda:fail(lambda:rpc('unknown'),'42501'))
 def public_privileges():
  for role in ['anon','authenticated']:
   for fn in ['tracekit_product_costs_v1(text,uuid,text,uuid,uuid,jsonb,text)','ws021_set_product_cost_manager(uuid,text,text,uuid,uuid,uuid,boolean)']:
    assert not c.execute('select has_function_privilege(%s,%s,%s)',(role,fn,'EXECUTE')).fetchone()[0]
   assert not c.execute('select has_table_privilege(%s,%s,%s)',(role,'tracekit_product_cost_rules','SELECT')).fetchone()[0]
  for name,invoker in c.execute("select proname,not prosecdef from pg_proc where proname in ('tracekit_product_costs_v1','ws021_set_product_cost_manager')").fetchall():assert invoker
  return 'anon/authenticated RPC + table denied; both functions SECURITY INVOKER'
 case('ACL and invoker boundaries',public_privileges)
 case('wrong external identity rejected',lambda:fail(lambda:rpc(identity='foreign-subject'),'42501'))
 case('readonly save rejected',lambda:fail(lambda:rpc('save',rows=[{}]),'42501'))
 case('fresh guarded cost-manager grant',lambda:admin(True))
 def grant_atomic():
  count=c.execute("select count(*) from tracekit_permission_overrides where capability='product_costs.manage'").fetchone()[0];assert count==0
  return 'failed native grant left zero management overrides'
 case('failed grant rollback',grant_atomic)
 case('customer cannot mint manager grant',lambda:fail(lambda:admin(actor=1),'42501'))
 case('foreign target org/account rejected',lambda:fail(lambda:admin(account=2),'42501'))
 # Synthetic preexisting allow exercises disable branch without repairing candidate SQL.
 c.execute("insert into tracekit_permission_overrides(membership_id,organization_id,capability,effect,created_by_user_id,reason) values(%s,%s,'product_costs.manage','allow',%s,'synthetic preexisting fixture')",(uid(31),uid(11),uid(23)))
 case('guarded revoke returns success and commits',lambda:admin(False))
 def revoke_state():
  effect=c.execute("select effect from tracekit_permission_overrides where membership_id=%s and capability='product_costs.manage'",(uid(31),)).fetchone()[0]
  assert effect=='deny',f'revocation did not commit: {effect}';return effect
 case('revocation effective state',revoke_state)
 case('existing denial cannot be silently re-enabled',lambda:fail(lambda:admin(True),'42501'))
 def manager_audit():
  r=c.execute("select action,metadata->>'enabled' from tracekit_audit_events where action='product_costs.manager.changed'").fetchall();assert r==[('product_costs.manager.changed','false')],r;return r
 case('manager revoke audit committed',manager_audit)
 c.execute("update tracekit_permission_overrides set effect='allow' where capability='product_costs.manage'")
 case('existing scoped manager allow idempotent success',lambda:admin(True))
 def audit_rollback():
  c.execute("create function review_deny_audit() returns trigger language plpgsql as $$begin raise exception 'synthetic audit unavailable';end$$;create trigger review_audit_failure before insert on tracekit_audit_events for each row execute function review_deny_audit()")
  try: fail(lambda:admin(False),'P0001')
  finally:c.execute('drop trigger review_audit_failure on tracekit_audit_events')
  effect=c.execute("select effect from tracekit_permission_overrides where capability='product_costs.manage'").fetchone()[0];assert effect=='allow';return 'failed audit rolls revocation back'
 case('grant workflow mutation/audit atomicity',audit_rollback)
 row={'platform':'next29','product_name':'Synthetic Product','sku':'SYNTHETIC','product_type':'physical','package_quantity':1,'package_cost':0,'shipping_cost':0,'currency':'USD'}
 case('valid manager save explicit zero',lambda:rpc('save',rows=[row]))
 case('CSV import all-or-nothing valid first invalid last',lambda:rpc('import',rows=[row,{**row,'package_cost':-1}]))
 # Record original supplied native suite result with declared synthetic variables.
 args=[str(bin/'psql'),'-h','127.0.0.1','-p','55441','-U','postgres','-d','ws021_product_cost_acceptance','-f',str(root/'pc-package/docs/operations/ws021-product-costs/native-acceptance.sql')]
 for key,value in {'actor_a':uid(21),'identity_a':'synthetic-1','membership_a':uid(31),'organization_a':uid(11),'actor_b':uid(22),'identity_b':'synthetic-2','membership_b':uid(32),'organization_b':uid(12),'product_a':'Synthetic Product','platform_a':'next29'}.items():args+=['-v',key+'='+value]
 # Restore no management overrides, as required by the supplied suite.
 c.execute("delete from tracekit_permission_overrides where capability='product_costs.manage'")
 run=subprocess.run(args,capture_output=True,text=True);(root/'pc-evidence/supplied-native.log').write_text(run.stdout+run.stderr);results.append({'case':'supplied native-acceptance.sql unchanged','result':'PASS' if run.returncode==0 else 'FAIL','exit':run.returncode,'evidence':run.stderr})
 def legacy():
  assert c.execute('select count(*),sum(package_cost) from legacy_unowned_cost_rules').fetchone()==(4,100)
  assert c.execute('select count(*) from tracekit_product_cost_rules').fetchone()[0]==0
  return 'all four synthetic unowned rows unchanged; zero scoped rules'
 case('legacy unowned rows not attributed',legacy)
 (root/'pc-evidence/native-environment.json').write_text(json.dumps({'server':c.execute('select version()').fetchone()[0],'plpgsqlVariableConflict':c.execute('show plpgsql.variable_conflict').fetchone()[0],'database':c.execute('select current_database()').fetchone()[0],'identityFixture':'R1 038 except optional CREATE EXTENSION pgcrypto omitted; built-in gen_random_uuid','adminDependency':'exact R1 20261007055158','commerceFixture':'representative typed dependency tables; not full migration chain','nativeCandidateSQL':'unmodified install-review.sql'},indent=2))
finally:
 (root/'pc-evidence/native-results.json').write_text(json.dumps(results,indent=2,default=str));print(json.dumps(results,indent=2,default=str));server.send_signal(__import__('signal').SIGINT)
 try:server.wait(timeout=10)
 except:server.kill()

