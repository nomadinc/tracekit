#!/usr/bin/env python3
"""Disposable, Unix-socket-only application-schema replay. Never reads DB URLs.
Host Storage/cron contracts are explicit inert fixtures, not hosted Supabase proof.
"""
import argparse, hashlib, json, os, re, subprocess, uuid
from pathlib import Path
from datetime import datetime, timezone
p=argparse.ArgumentParser(); p.add_argument('--source',type=Path,required=True);p.add_argument('--receipt',type=Path,required=True);p.add_argument('--resume',type=Path);p.add_argument('--socket',default='/private/tmp/tracekit-shared-payment-pg-20261222');args=p.parse_args()
socket=args.socket
if not re.fullmatch(r'/private/tmp/tracekit-shared-payment-pg-[A-Za-z0-9_-]+',socket): raise SystemExit('isolated private test socket required')
prior=json.loads(args.resume.read_text()) if args.resume else None
database=prior['database'] if prior else 'payment_full_'+uuid.uuid4().hex
if not re.fullmatch(r'payment_full_[a-f0-9]{32}',database): raise SystemExit('isolated rehearsal database required')
source=args.source.resolve(); receipt=args.receipt.resolve();receipt.mkdir(parents=True,exist_ok=True)
env={'PATH':os.environ['PATH'],'HOME':os.environ['HOME'],'PGOPTIONS':'-c client_min_messages=warning'}
def sql(body,db=database):
 r=subprocess.run(['psql','-U','postgres','-X','-qAt','-v','ON_ERROR_STOP=1','-h',socket,'-p','55439','-d',db],input=body,text=True,capture_output=True,env=env)
 if r.returncode: raise RuntimeError(r.stderr[-14000:])
 return r.stdout.strip()
manifest={'started_at':datetime.now(timezone.utc).isoformat(),'database':database,'socket_only':True,'production_connections':False,'source':str(source),'host_fixtures':['inert Storage bucket/object catalog','inert cron schedule/job catalog','Supabase API roles/default privileges','pgcrypto extension namespace'],'migrations':[],'status':'RUNNING'}
try:
 if not prior:
  sql('CREATE DATABASE '+database+" ENCODING 'UTF8' TEMPLATE template0",'postgres')
  sql('''DO $$ BEGIN CREATE ROLE postgres SUPERUSER NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN CREATE ROLE authenticator NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  DO $$ BEGIN CREATE ROLE service_role NOLOGIN BYPASSRLS; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  SET ROLE postgres;
  CREATE SCHEMA extensions; CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
  CREATE SCHEMA storage; CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
  CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),bucket_id text,name text); ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
  CREATE SCHEMA cron; CREATE TABLE cron.job(jobid bigserial PRIMARY KEY,jobname text UNIQUE,schedule text,command text);
  CREATE FUNCTION cron.schedule(text,text,text) RETURNS bigint LANGUAGE sql AS $$ INSERT INTO cron.job(jobname,schedule,command) VALUES($1,$2,$3) ON CONFLICT(jobname) DO UPDATE SET schedule=excluded.schedule,command=excluded.command RETURNING jobid $$;
  CREATE FUNCTION cron.unschedule(bigint) RETURNS boolean LANGUAGE plpgsql AS $$ BEGIN DELETE FROM cron.job WHERE jobid=$1; RETURN FOUND; END $$;
  GRANT USAGE ON SCHEMA public TO service_role,anon,authenticated;
  ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO service_role;
  ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;
  CREATE TABLE public.payment_rehearsal_migrations(version text PRIMARY KEY,sha256 text NOT NULL);
  ''')
 # Supabase's existing service_role bypasses RLS; mirror that host role ONLY in this disposable cluster.
 sql('ALTER ROLE service_role NOSUPERUSER BYPASSRLS NOLOGIN;')
 existing={row['version']:row['sha256'] for row in json.loads(sql("SELECT coalesce(json_agg(row_to_json(t)),'[]') FROM payment_rehearsal_migrations t"))}
 for f in sorted((source/'supabase/migrations').glob('[0-9]*.sql')):
  if f.name in existing:
   if existing[f.name]!=hashlib.sha256(f.read_bytes()).hexdigest(): raise RuntimeError('rehearsed migration source changed: '+f.name)
   manifest['migrations'].append({'file':f.name,'sha256':existing[f.name],'reused_prior_application':True})
   continue
  if f.name.startswith('20261001210243_'):
   sql('SET ROLE postgres; SET search_path=public,extensions;\n'+(source/'supabase/tests/fixtures/m15_stem_labs_workspace_prerequisites.sql').read_text())
   manifest['m15_test_only_fixture']=True
  if f.name.startswith('20261222122632_'):
   sql('SET ROLE postgres; SET search_path=public,extensions;\n'+(Path(__file__).parent/'full-schema-legacy-fixture.sql').read_text())
   manifest['legacy_before_migration_fixture']=True
  original=f.read_text(); digest=hashlib.sha256(f.read_bytes()).hexdigest()
  # Only host pg_cron installation is replaced. ALL application DDL is intact.
  body,n=re.subn(r'create extension if not exists pg_cron\s*;', '-- HOST-ONLY: inert cron fixture already installed.',original,flags=re.I)
  print('APPLY',f.name,flush=True)
  try: sql('SET ROLE postgres; SET search_path=public,extensions;\n'+body)
  except Exception as e:
   manifest['failed_migration']=f.name; raise
  sql("INSERT INTO payment_rehearsal_migrations VALUES('"+f.name+"','"+digest+"')")
  manifest['migrations'].append({'file':f.name,'sha256':digest,'host_extension_substitutions':n})
 manifest['schema_counts']=json.loads(sql("SELECT json_build_object('public_tables',(SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r'),'public_functions',(SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'))"))
 manifest['schema_counts']['application_tables']=manifest['schema_counts']['public_tables']-1
 manifest['migration_count']=len(manifest['migrations'])
 manifest['status']='PASS_APPLICATION_SCHEMA_REPLAY'
 proof=sql('SET ROLE postgres; SET search_path=public,extensions;\n'+(Path(__file__).parent/'full-schema-payment-proof.sql').read_text())
 manifest['payment_proof']=json.loads(proof)
 (receipt/'payment-proof.json').write_text(json.dumps(manifest['payment_proof'],indent=2)+'\n')
 if (source/'supabase/migrations/20261222154713_nmi_merchant_key_access_binding.sql').exists():
  manifest['nmi_access_proof']=json.loads(sql('SET ROLE postgres; SET search_path=public,extensions;\n'+(Path(__file__).parent/'full-schema-nmi-proof.sql').read_text()))
  (receipt/'nmi-access-proof.json').write_text(json.dumps(manifest['nmi_access_proof'],indent=2)+'\n')
except Exception as e:
 manifest['status']='FAIL';manifest['error']=str(e);print(str(e),flush=True)
finally:
 manifest['finished_at']=datetime.now(timezone.utc).isoformat();(receipt/'replay.json').write_text(json.dumps(manifest,indent=2)+'\n')
 # Preserve the isolated database for bounded verification/reproduction; no hosted reset.
 print(json.dumps({k:manifest[k] for k in ['database','status','finished_at']}),flush=True)
if manifest['status']=='FAIL':raise SystemExit(1)
