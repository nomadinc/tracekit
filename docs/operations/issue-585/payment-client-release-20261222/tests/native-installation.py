"""Focused envelope proof only, on the dedicated disposable local PG17 cluster.
Ignores all production connection environment/URLs. Never invokes provider APIs.
"""
from pathlib import Path
import subprocess,json,hashlib,time,os
S='/private/tmp/tracekit-shared-payment-pg-release-20261222';PSQL='/opt/homebrew/opt/postgresql@17/bin/psql';HERE=Path(__file__).resolve().parents[1];R=Path('/private/tmp/issue585-payment-release-preflight-20261222');env={'PATH':'/usr/bin:/bin','PGOPTIONS':'-c client_min_messages=warning'}
def run(body,role='postgres',ok=True):
 p=subprocess.run([PSQL,'-U',role,'-XqAt','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-h',S,'-p','55439','-d','postgres'],input=body,text=True,capture_output=True,env=env,timeout=15)
 if ok and p.returncode:raise RuntimeError(p.stderr)
 return p
run('DO $$ BEGIN CREATE ROLE postgres LOGIN CREATEROLE CREATEDB NOSUPERUSER NOBYPASSRLS NOREPLICATION; EXCEPTION WHEN duplicate_object THEN NULL; END $$; ALTER DATABASE postgres OWNER TO postgres;',role='fixture_admin')
assert run("SELECT oid FROM pg_roles WHERE rolname='postgres'").stdout.strip()=='16384','Dedicated fixture must match accepted production postgres OID'
assert run("SELECT (NOT rolsuper AND NOT rolbypassrls AND NOT rolreplication) FROM pg_roles WHERE rolname='postgres'").stdout.strip()=='t'
def reset():
 run('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS supabase_migrations CASCADE; CREATE SCHEMA public AUTHORIZATION postgres;',role='fixture_admin')
 run((R/'installation-fixture.sql').read_text())
 for i in range(12):run("INSERT INTO payment_transactions(platform,event_type,transaction_id,amount,currency,workspace_id) VALUES('%s','payment','synthetic-legacy-%d',1.25,'USD','default')"%('paypal' if i==11 else 'nmi',i))
def business():return run("SELECT encode(sha256(convert_to(jsonb_agg(jsonb_build_array(id,platform,transaction_id,amount,currency,workspace_id) ORDER BY transaction_id)::text,'UTF8')),'hex') FROM payment_transactions").stdout.strip()
def state():return json.loads(run("SELECT json_build_object('ledger',(SELECT count(*) FROM supabase_migrations.schema_migrations),'scoped_column',(SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='payment_transactions' AND column_name='organization_id'),'payment_functions',(SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname LIKE 'payment_%'),'function_digest',(SELECT md5(string_agg(p.proname||pg_get_function_identity_arguments(p.oid)||p.prosrc||coalesce(p.proconfig::text,'')||p.prosecdef::text,'' ORDER BY p.proname,pg_get_function_identity_arguments(p.oid))) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname LIKE 'payment_%'))").stdout)
def check_ledger():
 plan=json.loads((HERE/'migration-plan.json').read_text())
 for m in plan['B_from_current']:
  got=run("SELECT encode(sha256(convert_to(array_to_string(statements,E'\\n'),'UTF8')),'hex') FROM supabase_migrations.schema_migrations WHERE version='%s'"%m['version']).stdout.strip();assert got==m['sha256']
results=[]
reset();before=business();run((HERE/'install-a.sql').read_text());assert state()['ledger']==2 and business()==before;run((HERE/'install-b-after-a.sql').read_text());expected=state();assert expected['ledger']==5 and business()==before;check_ledger();results.append({'case':'A_then_B_ordinary_postgres','PASS':True,'ledger':5,'legacy_financial_rows_unchanged':12,'function_digest':expected['function_digest']})
p=run((HERE/'install-a.sql').read_text(),ok=False);assert p.returncode and 'P0001' in p.stderr and state()==expected and business()==before;results.append({'case':'replay_rejected_no_state_change','PASS':True,'sqlstate':'P0001'})
reset();before=business();run((HERE/'install-all.sql').read_text());assert state()==expected and business()==before;check_ledger();results.append({'case':'combined_atomic_matches_incremental','PASS':True,'ledger':5,'legacy_financial_rows_unchanged':12})
reset();before=business();p=run((HERE/'install-all.sql').read_text().removesuffix('COMMIT;\n')+'SELECT 1/0;\nCOMMIT;\n',ok=False);after=state();assert p.returncode and '22012' in p.stderr and after['ledger']==0 and after['scoped_column']==0 and after['payment_functions']==0 and business()==before;results.append({'case':'late_failure_atomic_rollback','PASS':True,'sqlstate':'22012','poststate':after})
p=run((HERE/'install-all.sql').read_text(),role='fixture_admin',ok=False);assert p.returncode and 'P0001' in p.stderr and state()==after and business()==before;results.append({'case':'wrong_installer_identity','PASS':True,'sqlstate':'P0001','poststate_unchanged':True})
locker=subprocess.Popen([PSQL,'-U','postgres','-XqAt','-h',S,'-p','55439','-d','postgres'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,env=env)
locker.stdin.write("BEGIN; LOCK TABLE public.payment_transactions IN ACCESS EXCLUSIVE MODE; SELECT 'held'; SELECT pg_sleep(4); ROLLBACK;\n");locker.stdin.close();assert locker.stdout.readline().strip()=='held';started=time.monotonic();p=run((HERE/'install-all.sql').read_text(),ok=False);elapsed=time.monotonic()-started;assert p.returncode and '55P03' in p.stderr and state()==after and business()==before;locker.wait(timeout=8);results.append({'case':'DDL_contention_times_out_without_partial_install','PASS':True,'sqlstate':'55P03','elapsed_seconds':round(elapsed,3),'poststate_unchanged':True})
out={'status':'PASS','tests':len(results),'postgres':'17','transport':'dedicated local Unix socket; no TCP','installer':'postgres ordinary NOSUPERUSER NOBYPASSRLS NOREPLICATION, OID16384','fixture':'existing minimal payment fixture; no full-schema replay','production_connections':0,'results':results};(R/'native-installation.json').write_text(json.dumps(out,indent=2)+'\n');print(json.dumps(out,indent=2))
