"""Installed PostgreSQL17, disposable Unix-socket-only synthetic test; no production transport."""
import pathlib,subprocess,tempfile,os,time,json,hashlib
PG=pathlib.Path('/opt/homebrew/opt/postgresql@17/bin');BASE=pathlib.Path(tempfile.mkdtemp(prefix='tk585-lease-',dir='/private/tmp'));BASE.chmod(0o700);SOCKET=BASE/'s';SOCKET.mkdir(mode=0o700);DATA=BASE/'data';source=pathlib.Path(__file__).with_name('claim-function-observed.sql').read_bytes();assert hashlib.sha256(source).hexdigest()=='f2073886510f49468f2201bcfdd16fedf708ca2ce6d412917303f9de42b5748f'
env={k:v for k,v in os.environ.items() if not k.startswith('PG')};started=False
args=[str(PG/'psql'),'-XqAt','--no-password','-v','ON_ERROR_STOP=1','-h',str(SOCKET),'-p','55886','-d','postgres']
def sql(q,actor=False):
 r=subprocess.run(args+(['-U','issue585_lease_actor'] if actor else []),input=q,text=True,capture_output=True,env=env,timeout=10)
 if r.returncode:raise AssertionError(r.stderr)
 return r.stdout.strip()
ID='00000000-0000-0000-0000-000000000004'
def claim(owner,webhook=False):
 if webhook:return "SELECT count(*) FROM claim_next29_webhook_order_schedule('"+ID+"','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000003','next29-webhook:00000000-0000-0000-0000-000000000001');"
 return "SELECT count(*) FROM claim_next29_resource_schedule('"+ID+"',clock_timestamp(),'"+owner+"',300);"
try:
 subprocess.run([str(PG/'initdb'),'-D',str(DATA),'-A','trust','--no-locale'],env=env,check=True,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE)
 subprocess.run([str(PG/'pg_ctl'),'-D',str(DATA),'-l',str(BASE/'server.log'),'-o',"-c listen_addresses='' -k "+str(SOCKET)+' -p 55886','start'],env=env,check=True,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE);started=True
 sql("""CREATE ROLE anon NOLOGIN;CREATE ROLE authenticated NOLOGIN;CREATE ROLE service_role NOLOGIN;CREATE ROLE issue585_lease_actor LOGIN NOSUPERUSER NOCREATEROLE NOBYPASSRLS; CREATE TABLE lease_test_control(permitted boolean);INSERT INTO lease_test_control VALUES(true);
 CREATE TABLE commerce_sync_schedules(id uuid PRIMARY KEY,organization_id uuid,connection_id uuid,provider_account_id uuid,resource text,enabled boolean,activation_state text,sync_frequency text,next_overlap_at timestamptz,lease_owner text,lease_expires_at timestamptz,lease_heartbeat_at timestamptz,last_enqueued_at timestamptz,updated_at timestamptz,successful_through_at timestamptz,resume_cursor text,schedule_version bigint);
 CREATE FUNCTION commerce_schedule_permitted(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$SELECT permitted FROM lease_test_control$$;
 GRANT USAGE ON SCHEMA public TO issue585_lease_actor;GRANT SELECT ON lease_test_control TO issue585_lease_actor;GRANT SELECT,UPDATE ON commerce_sync_schedules TO issue585_lease_actor;
 INSERT INTO commerce_sync_schedules VALUES('"""+ID+"""','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000003','next29_orders',true,'enabled','5_minutes','2026-12-21T21:59:00Z',null,null,null,null,null,'2026-12-10T00:00:00Z','retained-cursor',4);""")
 migration=(pathlib.Path(__file__).parents[4]/"supabase/migrations/20261222001334_next29_webhook_order_schedule_lease.sql").read_text()
 sql(source.decode());before_install=sql('SELECT row_to_json(s)::text FROM commerce_sync_schedules s');sql(migration);assert sql('SELECT row_to_json(s)::text FROM commerce_sync_schedules s')==before_install
 sql("GRANT service_role TO issue585_lease_actor");assert sql("SELECT rolsuper OR rolbypassrls OR rolcreaterole FROM pg_roles WHERE rolname=current_user",True)=='f'
 p=subprocess.Popen(args+['-U','issue585_lease_actor'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,env=env);p.stdin.write('BEGIN;'+claim('webhook:one',True)+'SELECT pg_sleep(0.4);COMMIT;');p.stdin.close();time.sleep(.05)
 other=sql(claim('scheduler:two'),True);output=p.stdout.read();err=p.stderr.read();assert p.wait()==0,err;assert output.splitlines()[0]=='1' and other=='0';print('PASS1 ordinary-role concurrent webhook/cron claims: exactly one winner')
 assert sql("SELECT (resume_cursor='retained-cursor' AND schedule_version=4 AND successful_through_at='2026-12-10T00:00:00Z'::timestamptz)::text FROM commerce_sync_schedules")=='true';print('PASS2 watermark, cursor and managed version unchanged')
 sql("UPDATE commerce_sync_schedules SET lease_expires_at='2020-01-01'");assert sql(claim('scheduler:new-owner'),True)=='1';assert sql("WITH changed AS(UPDATE commerce_sync_schedules SET lease_owner=null,lease_expires_at=null,lease_heartbeat_at=null WHERE id='"+ID+"' AND lease_owner='next29-webhook:00000000-0000-0000-0000-000000000001' RETURNING id) SELECT count(*) FROM changed",True)=='0';assert sql('SELECT lease_owner FROM commerce_sync_schedules')=='scheduler:new-owner';print('PASS3 stale release cannot clear replacement writer')
 for assignment in ["enabled=false","activation_state='paused'","sync_frequency='manual'","next_overlap_at=clock_timestamp()+interval '1 day'"]:
  sql("UPDATE commerce_sync_schedules SET enabled=true,activation_state='enabled',sync_frequency='5_minutes',next_overlap_at='2026-12-21T21:59Z',lease_owner=null,lease_expires_at=null;UPDATE commerce_sync_schedules SET "+assignment);assert sql(claim('blocked'),True)=='0'
  if 'next_overlap_at' not in assignment:assert sql(claim('blocked',True),True)=='0'
 print('PASS4 scheduler due-time and disabled/manual controls preserved')
 sql("UPDATE commerce_sync_schedules SET next_overlap_at=clock_timestamp()+interval '1 day',lease_owner=null,lease_expires_at=null");assert sql(claim('early',True),True)=='1';print('PASS5 webhook acquires lease between cron due times without advancing next due/cursor')
 sql("UPDATE commerce_sync_schedules SET next_overlap_at='2026-12-21T21:59Z',lease_owner=null,lease_expires_at=null;UPDATE lease_test_control SET permitted=false");assert sql(claim('denied'),True)=='0';assert sql(claim('denied',True),True)=='0';print('PASS6 existing permission gate rejects both claims with no active lease')
 sql('UPDATE lease_test_control SET permitted=true;CREATE ROLE issue585_untrusted LOGIN')
 foreign=claim('foreign',True).replace('00000000-0000-0000-0000-000000000001\',\'00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000099\',\'00000000-0000-0000-0000-000000000002')
 assert sql(foreign,True)=='0';assert sql('SELECT lease_owner IS NULL FROM commerce_sync_schedules')=='t'
 r=subprocess.run(args+['-U','issue585_untrusted'],input=claim('denied',True),text=True,capture_output=True,env=env);assert r.returncode!=0 and 'permission denied for function' in r.stderr;print('PASS7 foreign tenant and unauthorized caller rejected')
 assert sql("SELECT NOT prosecdef AND proconfig=ARRAY['search_path=pg_catalog, public'] FROM pg_proc WHERE oid='claim_next29_webhook_order_schedule(uuid,uuid,uuid,uuid,text)'::regprocedure")=='t'
 assert sql("SELECT has_table_privilege('service_role','commerce_sync_schedules','UPDATE')")=='f';print('PASS8 invoker/search_path preserved; installation changes zero rows and grants no table privilege')
 sql('DROP FUNCTION claim_next29_webhook_order_schedule(uuid,uuid,uuid,uuid,text);ALTER DEFAULT PRIVILEGES GRANT EXECUTE ON FUNCTIONS TO issue585_untrusted')
 r=subprocess.run(args,input=migration,text=True,capture_output=True,env=env);assert r.returncode!=0 and 'Unexpected webhook claim function ACL' in r.stderr
 assert sql("SELECT to_regprocedure('claim_next29_webhook_order_schedule(uuid,uuid,uuid,uuid,text)') IS NULL")=='t';print('PASS9 unexpected default grantee aborts complete installation atomically')
 print(json.dumps({'native_pg17':True,'production_mutations':0,'claim_function_sha256':hashlib.sha256(source).hexdigest(),'passed':9,'production_host_isolation_claimed':False}))
finally:
 if started:subprocess.run([str(PG/'pg_ctl'),'-D',str(DATA),'stop','-m','fast'],env=env,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE)
