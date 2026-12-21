import subprocess,os,json,uuid
from pathlib import Path
S=Path('/Users/nomadm/Projects/tracekit-main/.issue585-release');O=S/'docs/operations/issue-585/schedule-hold-amendment-20261221-r2';F=json.loads(Path('/private/tmp/tk585/p-execution-r1/hold-failure-state.private.json').read_text());DB='issue585_control_r2_'+uuid.uuid4().hex[:8];ROLE=DB+'_admin';logs=[]
base=['/opt/homebrew/Cellar/postgresql@17/17.11/bin/psql','-XqAt','--no-password','-v','ON_ERROR_STOP=1','-h','/private/tmp/tracekit-585/op01-native/socket','-p','55885'];env={k:v for k,v in os.environ.items() if not k.startswith('PG')}
def run(sql,db=DB,fail=False,role=False):
 p=subprocess.run(base+['-d',db],input=('SET ROLE '+ROLE+';\n' if role else '')+sql,text=True,capture_output=True,env=env);logs.append(p.stdout+p.stderr)
 assert (p.returncode!=0) if fail else (p.returncode==0),p.stderr
 return p.stdout.strip()
run('CREATE ROLE '+ROLE+' NOLOGIN NOSUPERUSER NOBYPASSRLS; CREATE DATABASE '+DB,db='postgres')
try:
 extra='sync_frequency,deep_reconciliation_interval,deep_request_budget,quota_minimum_remaining,next_deep_reconciliation_at,last_deep_reconciliation_at,last_deep_reconciliation_run_id'.split(',')
 run('CREATE TABLE commerce_sync_schedules(id uuid PRIMARY KEY,connection_id uuid,enabled boolean,activation_state text,lease_owner text,lease_expires_at timestamptz,schedule_version bigint NOT NULL DEFAULT 7,'+','.join(x+' text' for x in extra)+'); ALTER TABLE commerce_sync_schedules OWNER TO '+ROLE+'; ALTER TABLE commerce_sync_schedules ENABLE ROW LEVEL SECURITY; CREATE FUNCTION guard_commerce_sync_schedule_version_v1() RETURNS trigger LANGUAGE plpgsql AS $fn$'+F['triggers'][0]['body']+'$fn$; CREATE TRIGGER commerce_sync_schedule_version_guard_v1 BEFORE UPDATE ON commerce_sync_schedules FOR EACH ROW EXECUTE FUNCTION guard_commerce_sync_schedule_version_v1();')
 guards={x['id']:x['sha256'] for x in F['schedules']};ids=sorted(guards)
 def state():return json.loads(run('SELECT jsonb_agg(to_jsonb(s) ORDER BY id) FROM commerce_sync_schedules s'))
 def reset():
  run('TRUNCATE commerce_sync_schedules; INSERT INTO commerce_sync_schedules(id,connection_id,enabled,activation_state,schedule_version) VALUES'+','.join("('%s','4e644c93-7839-4a82-8470-1c6f25825f26',true,'synthetic',7)"%x for x in ids))
 def body():
  rs=json.loads(run("SELECT jsonb_agg(jsonb_build_object('id',id,'h',encode(sha256(convert_to(to_jsonb(s)::text,'UTF8')),'hex'))) FROM commerce_sync_schedules s"));s=(O/'schedule-hold-body.sql').read_text()
  for r in rs:s=s.replace(guards[r['id']],r['h'])
  return s
 def hold():return json.loads(run('BEGIN;'+body()+'COMMIT;',role=True).splitlines()[-1])
 def restore(c):
  v=json.dumps(c).replace("'","''")
  return "CREATE TEMP TABLE restore AS SELECT value r FROM jsonb_array_elements('"+v+"'::jsonb); CREATE TEMP TABLE restored AS WITH changed AS(UPDATE commerce_sync_schedules s SET enabled=(r->'pre'->>'enabled')::boolean FROM restore WHERE s.id=(r->>'id')::uuid AND to_jsonb(s)=r->'post' RETURNING s.id,to_jsonb(s) post) SELECT r,c.post FROM restore JOIN changed c ON c.id=(r->>'id')::uuid; DO $$ BEGIN IF(SELECT count(*) FROM restored)<>3 OR EXISTS(SELECT1 FROM restored WHERE post IS DISTINCT FROM jsonb_set(jsonb_set(r->'post','{enabled}',r->'pre'->'enabled'),'{schedule_version}',to_jsonb((r->'post'->>'schedule_version')::bigint+1))) THEN RAISE EXCEPTION 'CAS/version resume mismatch'; END IF; END $$; SELECT jsonb_agg(post ORDER BY post->>'id') FROM restored;".replace('SELECT1','SELECT 1')
 reset();before=state();c=hold();assert len(c)==3 and all(x['post']==dict(x['pre'],enabled=False,schedule_version=8) for x in c);print('PASS1: exact3hold captures native managedversion7->8; otherfields unchanged')
 run("UPDATE commerce_sync_schedules SET activation_state='drift' WHERE id='"+ids[0]+"'");drift=state();run('BEGIN;'+restore(c)+'COMMIT;',fail=True,role=True);assert state()==drift;print('PASS2: stale heldpostimage CAS rejected; exact databasepoststate preserved')
 reset();before=state();c=hold();restored=json.loads(run('BEGIN;'+restore(c)+'COMMIT;',role=True).splitlines()[-1]);assert restored==[dict(x,schedule_version=9) for x in before];print('PASS3: exact3resume restores enabled/config/cursors; native version8->9; no versionreset')
 reset();before=state();run('BEGIN;UPDATE commerce_sync_schedules SET schedule_version=schedule_version+1;COMMIT;',fail=True,role=True);assert state()==before;print('PASS4: direct managedversion change rejected; zero committedchanges')
 b=body();bad=b.replace("'enabled'", "'enabled'",1);rs=json.loads(run("SELECT jsonb_agg(encode(sha256(convert_to(to_jsonb(s)::text,'UTF8')),'hex')) FROM commerce_sync_schedules s"));bad=b.replace(rs[0],'0'*64);run('BEGIN;'+bad+'COMMIT;',fail=True,role=True);assert state()==before;print('PASS5: wrong fullpreimage rejected beforeCOMMIT')
 run("CREATE FUNCTION unexpected_side_effect() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.activation_state:='unexpected'; RETURN NEW; END $$; CREATE TRIGGER extra_side_effect BEFORE UPDATE ON commerce_sync_schedules FOR EACH ROW EXECUTE FUNCTION unexpected_side_effect();");run('BEGIN;'+body()+'COMMIT;',fail=True,role=True);assert state()==before;print('PASS6: unexpected trigger/capability rejected; zero committedchanges')
 print('RESULT6/6PASS: syntheticordinaryrole/PG17; actualproductiontriggerbody; no productionconnection or credentials')
finally:
 run('DROP DATABASE '+DB,db='postgres');run('DROP ROLE '+ROLE,db='postgres')
