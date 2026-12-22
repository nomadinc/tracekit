#!/usr/bin/env python3
"""Disposable PG17.6 only. Creates its own cluster; accepts no external DB URL."""
import concurrent.futures as futures
import base64,hashlib,hmac,json,os,pathlib,shutil,socket,subprocess,time,uuid,urllib.request,urllib.error
HERE=pathlib.Path(__file__).resolve().parent
REPO=HERE.parents[3]
OUT=pathlib.Path(os.environ.get('WS001_NATIVE_OUTPUT',str(HERE/'results'))).resolve()
BIN=pathlib.Path(os.environ['PG_BIN']).resolve()
assert os.geteuid()!=0,'Non-root OS operator required'
assert subprocess.check_output([str(BIN/'postgres'),'--version'],text=True).strip()=='postgres (PostgreSQL) 17.6'
OUT.mkdir(parents=True,exist_ok=False)
with socket.socket() as s:s.bind(('127.0.0.1',0));PORT=s.getsockname()[1]
BASE=[str(BIN/'psql'),'-X','-h','127.0.0.1','-p',str(PORT),'-d','postgres','-A','-t','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose']
results=[];counter=0
def uid(n):return str(uuid.UUID(int=n))
def lit(x):return 'null' if x is None else "'"+str(x).replace("'","''")+"'"
def sql(query,role='operator',app='test',expected=None):
 global counter
 counter+=1;seq=counter
 p=subprocess.run(BASE+['-U',role],input=query,text=True,capture_output=True,env={**os.environ,'PGAPPNAME':app},timeout=20)
 (OUT/f'{seq:03d}-{app}.log').write_text(query+'\n--- RESPONSE ---\n'+p.stdout+p.stderr)
 if expected:assert p.returncode!=0 and expected in p.stderr,(app,p.returncode,p.stderr)
 else:assert p.returncode==0,(app,p.stderr)
 return p.stdout.strip()
def state():return json.loads(sql("select jsonb_build_object('overrides',coalesce((select jsonb_agg(to_jsonb(t) order by id) from tracekit_permission_overrides t),'[]'::jsonb),'audits',coalesce((select jsonb_agg(to_jsonb(t) order by id) from tracekit_audit_events t),'[]'::jsonb));",app='snapshot'))
def rpc(op='inspect',operation=None,expected=None,**kw):
 a={'actor':uid(1),'identity':'synthetic-admin','correlation':'native-test','account':uid(11),'org':uid(12),'membership':uid(22),'operation':op,'operation_id':operation,'expected_state':None if expected is None else json.dumps(expected),'reason':None if op=='inspect' else 'synthetic acceptance'};a.update(kw)
 args=[lit(a[k]) for k in ['actor','identity','correlation','account','org','membership','operation','operation_id','expected_state','reason']]
 return 'select public.ws001_set_order_financial_reader('+','.join(args)+');'
def inspect(operation=None):return json.loads(sql(rpc(operation=operation),role='service_role',app='inspect'))
def reset():
 sql("drop trigger if exists native_audit_failure on tracekit_audit_events;drop function if exists native_audit_fault();truncate tracekit_permission_overrides,tracekit_audit_events;update tracekit_memberships set status='active',effective_until=null;",app='reset')
def case(name,fn):
 reset();fn();results.append({'case':name,'result':'PASS'});(OUT/'results.json').write_text(json.dumps(results,indent=2))
def deny(cap='orders.view_financials',org=uid(12)):
 return f"insert into tracekit_permission_overrides(membership_id,capability,effect,organization_id,reason) values('{uid(22)}','{cap}','deny',{lit(org)},'synthetic preserved denial');"
def wait_for(app,event):
 for _ in range(150):
  s=sql("select coalesce(jsonb_agg(jsonb_build_object('pid',pid,'app',application_name,'waitType',wait_event_type,'waitEvent',wait_event,'blocking',pg_blocking_pids(pid))),'[]'::jsonb) from pg_stat_activity where application_name="+lit(app)+";",app='wait-observation')
  rows=json.loads(s)
  if any((r['waitType']=='Lock' if event=='Lock' else r['waitEvent']==event) for r in rows):
   with (OUT/'lock-waits.jsonl').open('a') as f:f.write(json.dumps(rows)+'\n')
   return
  time.sleep(.03)
 raise AssertionError('Expected wait missing: '+app+' '+event)
def two(first,second,first_wait='PgSleep',second_code=None):
 with futures.ThreadPoolExecutor() as pool:
  a=pool.submit(sql,first,'service_role','race-first')
  wait_for('race-first',first_wait)
  b=pool.submit(sql,second,'service_role','race-second',second_code)
  wait_for('race-second','Lock')
  return a.result(),b.result()
started=False;pgr=None
try:
 (OUT/'runtime.json').write_text(json.dumps({'operator_uid':os.geteuid(),'postgres_binary_sha256':hashlib.sha256((BIN/'postgres').read_bytes()).hexdigest(),'postgres_version':subprocess.check_output([str(BIN/'postgres'),'--version'],text=True).strip(),'listen':'127.0.0.1 only','port':PORT},indent=2))
 subprocess.run([str(BIN/'initdb'),'-D',str(OUT/'data'),'-U','operator','-A','trust','--no-locale'],check=True,stdout=(OUT/'initdb.log').open('w'),stderr=subprocess.STDOUT)
 subprocess.run([str(BIN/'pg_ctl'),'-D',str(OUT/'data'),'-l',str(OUT/'server.log'),'-o',f"-h 127.0.0.1 -p {PORT} -c unix_socket_directories=''",'start'],check=True,capture_output=True);started=True
 identity=(REPO/'supabase/migrations/038_persistent_identity_and_tenancy.sql').read_text()
 tables=['tracekit_users','tracekit_accounts','tracekit_agencies','tracekit_organizations','tracekit_roles','tracekit_memberships','tracekit_permission_overrides','tracekit_audit_events']
 ddl=[]
 for table in tables:
  start=identity.index('create table if not exists public.'+table+' (');end=identity.index('\n);',start)+3;ddl.append(identity[start:end])
 fixture="create role anon login;create role authenticated login;create role service_role login bypassrls;create role ordinary_login login;\n"+'\n'.join(ddl)
 fixture+="\ngrant usage on schema public to service_role;grant select,insert,update,delete on all tables in schema public to service_role;"
 fixture+='\n'+''.join('alter table public.'+t+' enable row level security;alter table public.'+t+' force row level security;\n' for t in tables)
 (OUT/'synthetic-schema.sql').write_text(fixture);sql(fixture,app='schema')
 source=(REPO/'supabase/migrations/20261007055158_ws021_platform_admin_provisioning.sql').read_text();start=source.index('create or replace function public.ws021_assert_admin');end=source.index('end $$;',start)+len('end $$;');authority=source[start:end]+"\nrevoke all on function public.ws021_assert_admin(uuid,text,text) from public,anon,authenticated;grant execute on function public.ws021_assert_admin(uuid,text,text) to service_role;"
 (OUT/'existing-authority.sql').write_text(authority);sql(authority,app='existing-authority')
 cost_source=(REPO/'docs/operations/ws021-product-costs/install-review.sql').read_text();cs=cost_source.index('create function public.ws021_set_product_cost_manager');ce=cost_source.index('end $$;',cs)+len('end $$;');legacy=cost_source[cs:ce]+"\nrevoke all on function public.ws021_set_product_cost_manager(uuid,text,text,uuid,uuid,uuid,boolean) from public,anon,authenticated;grant execute on function public.ws021_set_product_cost_manager(uuid,text,text,uuid,uuid,uuid,boolean) to service_role;"
 (OUT/'existing-manager.sql').write_text(legacy);sql(legacy,app='existing-manager')
 seed=f"""insert into tracekit_users(id,workos_user_id,primary_email,display_name) values('{uid(1)}','synthetic-admin','admin@example.invalid','Synthetic admin'),('{uid(2)}','synthetic-client','client@example.invalid','Synthetic client');
 insert into tracekit_accounts(id,account_type,name) values('{uid(10)}','platform','Synthetic platform'),('{uid(11)}','client','Synthetic tenant'),('{uid(13)}','client','Foreign tenant');
 insert into tracekit_organizations(id,owning_account_id,name) values('{uid(12)}','{uid(11)}','Synthetic organization'),('{uid(14)}','{uid(13)}','Foreign organization');
 insert into tracekit_roles(id,role_key,name,account_type) values('{uid(20)}','platform-owner','Owner','platform'),('{uid(21)}','client-read-only','Reader','client');
 insert into tracekit_memberships(id,user_id,account_id,organization_id,role_id) values('{uid(23)}','{uid(1)}','{uid(10)}',null,'{uid(20)}'),('{uid(22)}','{uid(2)}',null,'{uid(12)}','{uid(21)}');"""
 sql(seed,app='seed');installer=(HERE.parent/'install.sql').read_text();sql(installer,app='install');(OUT/'installer-sha256.txt').write_text(hashlib.sha256(installer.encode()).hexdigest()+'\n')
 def positive():
  protected=sql("select jsonb_build_object('memberships',(select jsonb_agg(to_jsonb(m) order by id) from tracekit_memberships m),'roles',(select jsonb_agg(to_jsonb(r) order by id) from tracekit_roles r));",app='protected-before')
  before=state();assert inspect()['state']==[];oid=uid(100);r=json.loads(sql(rpc('grant',oid,[]),'service_role','grant'));assert r['changed'] and r['affectedRows']==1 and len(state()['audits'])==1
  granted=state()['overrides'];s=inspect()['state'];assert len(s)==1 and s[0]['managed'];r=json.loads(sql(rpc('revoke',uid(101),s),'service_role','revoke'));assert r['changed'] and inspect()['state']==[];assert len(state()['audits'])==2
  (OUT/'fresh-session-overrides.json').write_text(json.dumps({'before':before['overrides'],'granted':granted,'revoked':state()['overrides']},indent=2))
  assert sql("select jsonb_build_object('memberships',(select jsonb_agg(to_jsonb(m) order by id) from tracekit_memberships m),'roles',(select jsonb_agg(to_jsonb(r) order by id) from tracekit_roles r));",app='protected-after')==protected
 case('grant-revoke-exact-acknowledgment-and-fresh-independent-read',positive)
 def rollback():
  before=state();sql('begin;'+rpc('grant',uid(102),[])+'rollback;','service_role','rollback');assert state()==before
 case('explicit-transaction-rollback-no-partial-audit-or-grant',rollback)
 for cap in ['orders.view_financials','financials.view','orders.view','product_costs.view']:
  def denied(cap=cap):
   sql(deny(cap),app='seed-denial');before=state();sql(rpc('grant',uid(103),inspect()['state']),'service_role','denied','42501');assert state()==before
  case('preserve-explicit-denial-'+cap,denied)
 def global_deny():
  sql(deny(org=None),app='global-deny');before=state();sql(rpc('grant',uid(104),inspect()['state']),'service_role','denied-global','42501');assert state()==before
 case('preserve-global-denial',global_deny)
 for name,args in [('foreign-org',{'org':uid(14)}),('foreign-account',{'account':uid(13)}),('wrong-physical-actor',{'identity':'forged'}),('ordinary-actor',{'actor':uid(2),'identity':'synthetic-client'})]:
  def bad(args=args):
   before=state();sql(rpc('grant',uid(105),[],**args),'service_role','bad-scope','42501');assert state()==before
  case(name,bad)
 for role in ['anon','authenticated','ordinary_login']:
  case('physical-role-execute-denial-'+role,lambda role=role:sql(rpc(),role,'role-denied','42501'))
 case('role-escalation-denied',lambda:sql('set role operator;','service_role','escalation','42501'))
 def idem():
  request=rpc('grant',uid(110),[]);r=json.loads(sql(request,'service_role','initial'));r2=json.loads(sql(request,'service_role','replay'));assert r2['replayed'] and r2['auditId']==r['auditId'] and len(state()['audits'])==1
  sql(rpc('revoke',uid(111),inspect()['state']),'service_role','revoke');r3=json.loads(sql(request,'service_role','historical-replay'));assert r3['replayed'] and r3['currentState']==[] and len(state()['audits'])==2
  sql(rpc('grant',uid(110),[],reason='contradiction'),'service_role','nonce-conflict','23505')
 case('idempotency-digest-conflict-and-no-regrant-after-revoke',idem)
 def lost():
  sql(rpc('grant',uid(112),[]),'service_role','lost-response-discarded');r=inspect(uid(112));assert r['operationReceipt']['operationId']==uid(112) and len(state()['audits'])==1
  assert inspect(uid(999))['operationReceipt'] is None and len(state()['audits'])==1
 case('lost-acknowledgment-authoritative-receipt-and-absent-remains-unknown',lost)
 def concurrent():
  a,b=two('begin;'+rpc('grant',uid(120),[])+'select pg_sleep(1);commit;',rpc('grant',uid(121),[]),second_code='PT409');assert len(state()['overrides'])==1 and len(state()['audits'])==1
 case('concurrent-different-operations-one-winner-stale-preimage-denied',concurrent)
 def duplicate():
  request=rpc('grant',uid(122),[]);a,b=two('begin;'+request+'select pg_sleep(1);commit;',request);assert json.loads(b)['replayed'] and len(state()['audits'])==1
 case('concurrent-identical-operation-exactly-once',duplicate)
 def grant_revoke():
  two('begin;'+rpc('grant',uid(140),[])+'select pg_sleep(1);commit;',rpc('revoke',uid(141),[]),second_code='PT409');assert len(state()['overrides'])==1 and len(state()['audits'])==1
 case('concurrent-grant-revoke-rejects-stale-revoke-preimage',grant_revoke)
 def revoke_grant():
  sql(rpc('grant',uid(142),[]),'service_role','seed-grant');s=inspect()['state'];two('begin;'+rpc('revoke',uid(143),s)+'select pg_sleep(1);commit;',rpc('grant',uid(144),s),second_code='PT409');assert state()['overrides']==[] and len(state()['audits'])==2
 case('concurrent-revoke-grant-rejects-stale-regrant',revoke_grant)
 def deny_first():
  two('begin;'+deny()+'select pg_sleep(1);commit;',rpc('grant',uid(123),[]),second_code='PT409');assert len(state()['overrides'])==1 and state()['overrides'][0]['effect']=='deny' and len(state()['audits'])==0
 case('deny-wins-table-gate-race-before-grant',deny_first)
 def grant_first():
  two('begin;'+rpc('grant',uid(124),[])+'select pg_sleep(1);commit;',deny());s=state();assert len(s['overrides'])==2 and any(o['effect']=='deny' for o in s['overrides']) and len(s['audits'])==1
 case('grant-wins-then-denial-serializes-and-still-denies',grant_first)
 def fk_order():
  with futures.ThreadPoolExecutor() as pool:
   a=pool.submit(sql,f"begin;select id from tracekit_accounts where id='{uid(11)}' for no key update;select id from tracekit_organizations where id='{uid(12)}' for no key update;select id from tracekit_memberships where id='{uid(22)}' for no key update;select pg_sleep(1);lock table tracekit_permission_overrides in share row exclusive mode;commit;",'service_role','fk-holder')
   wait_for('fk-holder','PgSleep');sql(deny(),'service_role','fk-denial-completes');a.result();assert len(state()['overrides'])==1
 case('no-key-update-preserves-deny-insert-FK-progress-before-table-gate',fk_order)
 legacy_call=f"select public.ws021_set_product_cost_manager('{uid(1)}','synthetic-admin','legacy-race','{uid(11)}','{uid(12)}','{uid(22)}',true);"
 def legacy_first():
  two('begin;'+legacy_call+'select pg_sleep(1);commit;',rpc('grant',uid(160),[]));assert len(state()['overrides'])==2 and len(state()['audits'])==2
 case('existing-cost-manager-first-lock-order-compatibility',legacy_first)
 def financial_first():
  two('begin;'+rpc('grant',uid(161),[])+'select pg_sleep(1);commit;',legacy_call);assert len(state()['overrides'])==2 and len(state()['audits'])==2
 case('financial-reader-first-existing-cost-manager-compatibility',financial_first)
 def expiry():
  sql("update tracekit_memberships set effective_until=clock_timestamp()+interval '.5 seconds' where id='"+uid(22)+"';",app='expire-setup')
  two('begin;lock table tracekit_permission_overrides in row exclusive mode;select pg_sleep(1);commit;',rpc('grant',uid(125),[]),second_code='42501');assert state()['overrides']==[] and state()['audits']==[]
 case('target-expiry-rechecked-after-real-lock-wait',expiry)
 def revoked():
  two(f"begin;update tracekit_memberships set status='removed' where id='{uid(22)}';select pg_sleep(1);commit;",rpc('grant',uid(126),[]),second_code='42501');assert state()['overrides']==[] and state()['audits']==[]
 case('target-revocation-before-waiter-proceeds',revoked)
 def bounded_timeout():
  two(f"begin;select id from tracekit_memberships where id='{uid(22)}' for update;select pg_sleep(6);commit;",rpc('grant',uid(147),[]),second_code='PT409');assert state()['overrides']==[] and state()['audits']==[]
 case('lock-timeout-is-bounded-nonretryable-conflict-with-no-partial-writes',bounded_timeout)
 def actor_revoked():
  two(f"begin;update tracekit_memberships set status='removed' where id='{uid(23)}';select pg_sleep(1);commit;",rpc('grant',uid(145),[]),second_code='42501');assert state()['overrides']==[] and state()['audits']==[]
 case('administrator-revocation-before-shared-authority-lock',actor_revoked)
 def actor_expiry():
  sql("update tracekit_memberships set effective_until=clock_timestamp()+interval '.5 seconds' where id='"+uid(23)+"';",app='actor-expire-setup')
  two('begin;lock table tracekit_permission_overrides in row exclusive mode;select pg_sleep(1);commit;',rpc('grant',uid(146),[]),second_code='42501');assert state()['overrides']==[] and state()['audits']==[]
 case('administrator-expiry-after-override-gate-wait',actor_expiry)
 def fault():
  sql("create function native_audit_fault() returns trigger language plpgsql as $$begin raise exception 'synthetic audit failure';end$$;create trigger native_audit_failure before insert on tracekit_audit_events for each row execute function native_audit_fault();",app='audit-fault-install');before=state();sql(rpc('grant',uid(130),[]),'service_role','audit-failure','P0001');assert state()==before
 case('audit-failure-rolls-back-grant',fault)
 def audit_expiry():
  sql("update tracekit_memberships set effective_until=clock_timestamp()+interval '.5 seconds' where id='"+uid(22)+"';create function native_audit_fault() returns trigger language plpgsql as $$begin perform pg_sleep(1);return new;end$$;create trigger native_audit_failure before insert on tracekit_audit_events for each row execute function native_audit_fault();",app='audit-expiry-setup');before=state();sql(rpc('grant',uid(131),[]),'service_role','audit-expiry','42501');assert state()==before
 case('expiry-during-audit-rolls-back-audit-and-grant',audit_expiry)
 def legacy():
  sql(f"insert into tracekit_permission_overrides(membership_id,capability,effect,organization_id,reason) values('{uid(22)}','orders.view_financials','allow','{uid(12)}','legacy');",app='legacy-grant');before=state();sql(rpc('revoke',uid(132),inspect()['state']),'service_role','legacy-revoke','42501');assert state()==before
 case('legacy-allow-not-adopted-or-removed',legacy)
 def forged_marker():
  sql(f"insert into tracekit_permission_overrides(membership_id,capability,effect,organization_id,created_by_user_id,reason) values('{uid(22)}','orders.view_financials','allow','{uid(12)}','{uid(1)}','ws001:order-financial-reader:{uid(135)}');",app='unverified-marker')
  before=state();s=inspect()['state'];assert not s[0]['managed'];sql(rpc('revoke',uid(136),s),'service_role','unverified-marker-revoke','42501');assert state()==before
 case('marker-without-original-grant-audit-is-not-adopted',forged_marker)
 def preserve():
  sql(f"insert into tracekit_permission_overrides(membership_id,capability,effect,organization_id,reason) values('{uid(22)}','product_costs.manage','allow','{uid(12)}','unrelated');",app='unrelated');before=state()['overrides'];sql(rpc('grant',uid(133),[]),'service_role','grant');sql(deny(),app='deny-after-grant');s=inspect()['state'];sql(rpc('revoke',uid(134),s),'service_role','revoke-with-deny');after=state()['overrides'];assert any(o['id']==before[0]['id'] for o in after) and any(o['effect']=='deny' for o in after)
 case('revoke-preserves-explicit-denial-and-unrelated-allow',preserve)
 def ambiguous():
  sql("insert into tracekit_audit_events(action,result,correlation_id) values ('orders.financial_reader.changed','success','ws001:financial-reader:"+uid(150)+"'),('orders.financial_reader.changed','success','ws001:financial-reader:"+uid(150)+"');",app='ambiguous-custody')
  before=state();sql(rpc('grant',uid(150),[]),'service_role','ambiguous-receipt','23505');assert state()==before
 case('ambiguous-audit-custody-fails-closed',ambiguous)
 def malformed_receipt():
  sql("insert into tracekit_audit_events(action,result,correlation_id) values ('orders.financial_reader.changed','success','ws001:financial-reader:"+uid(151)+"');",app='malformed-custody');sql(rpc(operation=uid(151)),'service_role','malformed-receipt','42501')
 case('receipt-readback-rejects-null-or-incomplete-authority-binding',malformed_receipt)
 def nonce_scope():
  sql(f"insert into tracekit_memberships(id,user_id,organization_id,role_id) values('{uid(25)}','{uid(2)}','{uid(14)}','{uid(21)}');",app='other-synthetic-membership')
  sql(rpc('grant',uid(152),[]),'service_role','nonce-first');sql(rpc('grant',uid(152),[],account=uid(13),org=uid(14),membership=uid(25)),'service_role','nonce-foreign-binding','23505');assert len(state()['overrides'])==1
 case('operation-identity-cannot-be-rebound-to-another-tenant',nonce_scope)
 case('ordinary-role-private-table-read-denied',lambda:sql('select * from tracekit_permission_overrides;','ordinary_login','table-read-denied','42501'))
 def nested():
  sql("create function public.native_nested() returns jsonb language sql security invoker set search_path='' as $$"+rpc()[:-1]+"$$;grant execute on function public.native_nested() to authenticated,service_role;",app='nested-install')
  sql('select public.native_nested();','authenticated','nested-denied','42501');assert json.loads(sql('select public.native_nested();','service_role','nested-allowed'))['ok']
 case('direct-and-nested-invoker-privilege-parity',nested)
 case('repeatable-read-rejected',lambda:sql('begin isolation level repeatable read;'+rpc()+'rollback;','service_role','repeatable-read','25001'))
 if os.environ.get('POSTGREST_BIN'):
  pbin=pathlib.Path(os.environ['POSTGREST_BIN']).resolve();version=subprocess.check_output([str(pbin),'--version'],text=True).strip();assert version=='PostgREST 14.5'
  sql('create role authenticator login noinherit;grant anon,authenticated,service_role to authenticator;',app='http-authenticator')
  sql("create function public.native_session_identity() returns jsonb language sql security invoker as $$select jsonb_build_object('session_user',session_user,'current_user',current_user)$$;revoke all on function public.native_session_identity() from public;grant execute on function public.native_session_identity() to service_role;",app='http-session-fixture')
  with socket.socket() as s:s.bind(('127.0.0.1',0));http_port=s.getsockname()[1]
  secret='ws001-disposable-native-fixture-only-not-a-production-key'
  config=f'''db-uri="postgresql://authenticator@127.0.0.1:{PORT}/postgres"
db-schemas="public"
db-anon-role="anon"
jwt-secret="{secret}"
server-host="127.0.0.1"
server-port={http_port}
''';(OUT/'postgrest.conf').write_text(config)
  pgr=subprocess.Popen([str(pbin),str(OUT/'postgrest.conf')],stdout=(OUT/'postgrest.log').open('w'),stderr=subprocess.STDOUT)
  enc=lambda obj:base64.urlsafe_b64encode(json.dumps(obj,separators=(',',':')).encode()).rstrip(b'=')
  prefix=enc({'alg':'HS256','typ':'JWT'})+b'.'+enc({'role':'service_role','exp':int(time.time())+300})
  token=(prefix+b'.'+base64.urlsafe_b64encode(hmac.new(secret.encode(),prefix,hashlib.sha256).digest()).rstrip(b'=')).decode()
  for _ in range(100):
   try:urllib.request.urlopen(f'http://127.0.0.1:{http_port}/',timeout=.2);break
   except Exception:time.sleep(.05)
  def http(path,payload,authorized=True):
   headers={'Content-Type':'application/json'}
   if authorized:headers['Authorization']='Bearer '+token
   req=urllib.request.Request(f'http://127.0.0.1:{http_port}/rpc/'+path,data=json.dumps(payload).encode(),headers=headers,method='POST')
   try:r=urllib.request.urlopen(req,timeout=10)
   except urllib.error.HTTPError as e:r=e
   body=r.read().decode();entry={'path':path,'status':r.status,'body':json.loads(body),'authorized_service_fixture':authorized}
   with (OUT/'postgrest-responses.jsonl').open('a') as f:f.write(json.dumps(entry)+'\n')
   return entry
  args={'p_actor':uid(1),'p_identity':'synthetic-admin','p_correlation':'http-native','p_account':uid(11),'p_org':uid(12),'p_membership':uid(22),'p_operation':'inspect','p_operation_id':None,'p_expected_state':None,'p_reason':None}
  def http_cycle():
   identity=http('native_session_identity',{});assert identity['body']=={'session_user':'authenticator','current_user':'service_role'}
   a=http('ws001_set_order_financial_reader',args);assert a['status']==200 and a['body']['state']==[]
   grant={**args,'p_operation':'grant','p_operation_id':uid(170),'p_expected_state':[],'p_reason':'synthetic HTTP acceptance'}
   a=http('ws001_set_order_financial_reader',grant);assert a['status']==200 and a['body']['affectedRows']==1
   b=http('ws001_set_order_financial_reader',grant);assert b['status']==200 and b['body']['replayed'] and a['body']['auditId']==b['body']['auditId']
   current=http('ws001_set_order_financial_reader',args)['body']['state']
   revoke={**grant,'p_operation':'revoke','p_operation_id':uid(171),'p_expected_state':current};a=http('ws001_set_order_financial_reader',revoke);assert a['status']==200 and a['body']['currentState']==[] and len(state()['audits'])==2
  case('postgrest14.5-physical-role-grant-replay-revoke-parity',http_cycle)
  def http_negative():
   a=http('ws001_set_order_financial_reader',args,False);assert a['status'] in (401,403,404)
   a=http('ws001_set_order_financial_reader',{**args,'p_org':uid(14)});assert a['status']==403 and a['body']['code']=='42501'
   before=state();a=http('ws001_set_order_financial_reader',{**args,'p_operation':'grant','p_operation_id':uid(172),'p_expected_state':[{'tampered':True}],'p_reason':'synthetic HTTP acceptance'});assert a['status']==409 and a['body']['code']=='PT409';assert state()==before
  case('postgrest14.5-denied-cross-tenant-and-stale-preimage',http_negative)
  (OUT/'postgrest-runtime.json').write_text(json.dumps({'version':version,'binary_sha256':hashlib.sha256(pbin.read_bytes()).hexdigest(),'synthetic_jwt_only':True,'listening':'127.0.0.1'},indent=2))
 definitions=sql("select pg_get_functiondef('public.ws001_set_order_financial_reader(uuid,text,text,uuid,uuid,uuid,text,uuid,jsonb,text)'::regprocedure);",app='installed-definition');(OUT/'installed-routine.sql').write_text(definitions+'\n')
 sql("select version(),session_user,current_user;select proname,prosecdef,proowner::regrole,proacl,proconfig from pg_proc where proname='ws001_set_order_financial_reader';select rolname,rolsuper,rolinherit,rolcreaterole,rolbypassrls from pg_roles where rolname in ('operator','service_role','anon','authenticated','ordinary_login');select * from pg_auth_members;select rolname,has_function_privilege(rolname,'public.ws001_set_order_financial_reader(uuid,text,text,uuid,uuid,uuid,text,uuid,jsonb,text)','EXECUTE') from pg_roles where rolname in ('service_role','anon','authenticated','ordinary_login');",app='acl-role-graph')
 sql('select session_user,current_user;','service_role','physical-role')
 (OUT/'installed-routine-sha256.txt').write_text(hashlib.sha256((definitions+'\n').encode()).hexdigest()+'\n')
 print(json.dumps({'result':'PASS','native_cases':len(results),'output':str(OUT)}))
finally:
 if pgr:pgr.terminate();pgr.wait(timeout=10)
 if started:subprocess.run([str(BIN/'pg_ctl'),'-D',str(OUT/'data'),'-m','fast','stop'],capture_output=True)
