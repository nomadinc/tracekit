import subprocess,os,json,hashlib,uuid
from pathlib import Path
S=Path('/Users/nomadm/Projects/tracekit-main/.issue585-release');O=S/'docs/operations/issue-585/grant-p-20261221-r1';DB='issue585_grantp_controls_'+uuid.uuid4().hex[:8];ROLE=DB+'_admin'
base=['/opt/homebrew/Cellar/postgresql@17/17.11/bin/psql','-XqAt','--no-password','-v','ON_ERROR_STOP=1','-h','/private/tmp/tracekit-585/op01-native/socket','-p','55885']
env={k:v for k,v in os.environ.items() if not k.startswith('PG')};logs=[]
def run(sql,db=DB,fail=False,role=False):
 p=subprocess.run(base+['-d',db],input=('SET ROLE '+ROLE+';\n' if role else '')+sql,text=True,capture_output=True,env=env);logs.append(p.stdout+p.stderr)
 if fail:assert p.returncode!=0,'Expected rejection'
 else:assert p.returncode==0,p.stderr
 return p.stdout.strip()
run('CREATE ROLE '+ROLE+' NOLOGIN NOSUPERUSER NOBYPASSRLS; CREATE DATABASE '+DB,db='postgres')
try:
 guards=json.loads((O/'request.json').read_text())['schedule_guards'];ids=sorted(guards)
 values=','.join("('%s','4e644c93-7839-4a82-8470-1c6f25825f26',true,'synthetic-unchanged',NULL,NULL)"%x for x in ids)
 run("CREATE TABLE commerce_sync_schedules(id uuid PRIMARY KEY,connection_id uuid,enabled boolean,activation_state text,lease_owner text,lease_expires_at timestamptz); INSERT INTO commerce_sync_schedules VALUES"+values+"; CREATE TABLE tracekit_publication_onboarding_runtime(singleton boolean PRIMARY KEY CHECK(singleton),revision text NOT NULL,enabled boolean NOT NULL,allow_scheduler_controls boolean NOT NULL); ALTER TABLE commerce_sync_schedules OWNER TO "+ROLE+"; ALTER TABLE tracekit_publication_onboarding_runtime OWNER TO "+ROLE+"; ALTER TABLE commerce_sync_schedules ENABLE ROW LEVEL SECURITY; ALTER TABLE tracekit_publication_onboarding_runtime ENABLE ROW LEVEL SECURITY;")
 rows=json.loads(run("SELECT jsonb_agg(jsonb_build_object('id',id,'hash',encode(sha256(convert_to(to_jsonb(s)::text,'UTF8')),'hex'))) FROM commerce_sync_schedules s"))
 body=(O/'schedule-hold-body.sql').read_text()
 for row in rows:body=body.replace(guards[row['id']],row['hash'])
 before=json.loads(run('SELECT jsonb_agg(to_jsonb(s) ORDER BY id) FROM commerce_sync_schedules s'))
 output=run('BEGIN;'+body+'COMMIT;',role=True).splitlines();capture=json.loads(output[-1]);assert len(capture)==3 and all(x['post']==dict(x['pre'],enabled=False) for x in capture)
 print('PASS 1: ordinary synthetic table-owner holds exactly3rows; exact private capture shapes')
 cap=json.dumps(capture).replace("'","''")
 restore="CREATE TEMP TABLE restore AS SELECT value r FROM jsonb_array_elements('"+cap+"'::jsonb); WITH changed AS (UPDATE commerce_sync_schedules s SET enabled=(r->'pre'->>'enabled')::boolean FROM restore WHERE s.id=(r->>'id')::uuid AND to_jsonb(s)=r->'post' RETURNING s.id) SELECT count(*) FROM changed;"
 # Inject source drift, then exact full-postimage CAS must fail all-or-nothing.
 run("UPDATE commerce_sync_schedules SET activation_state='drift' WHERE id='"+ids[0]+"'")
 run('BEGIN;'+restore+"DO $$ BEGIN IF (SELECT count(*) FROM commerce_sync_schedules WHERE enabled)<>3 THEN RAISE EXCEPTION 'CAS rejected'; END IF; END $$; COMMIT;",fail=True,role=True)
 assert run('SELECT count(*) FROM commerce_sync_schedules WHERE enabled')=='0'
 run("UPDATE commerce_sync_schedules SET activation_state='synthetic-unchanged' WHERE id='"+ids[0]+"'")
 assert run('BEGIN;'+restore+'COMMIT;',role=True).splitlines()[-1]=='3'
 assert json.loads(run('SELECT jsonb_agg(to_jsonb(s) ORDER BY id) FROM commerce_sync_schedules s'))==before
 print('PASS 2: exact3postimage CAS rollback; drift rejection leaves database poststate unchanged')
 wrong=body.replace(rows[0]['hash'],'0'*64)
 run('BEGIN;'+wrong+'COMMIT;',fail=True,role=True)
 assert json.loads(run('SELECT jsonb_agg(to_jsonb(s) ORDER BY id) FROM commerce_sync_schedules s'))==before
 print('PASS 3: wrong full-preimage guard rejected with zero committed control changes')
 run("CREATE FUNCTION drift_trigger() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.activation_state:='unexpected'; RETURN NEW; END $$; CREATE TRIGGER synthetic_side_effect BEFORE UPDATE ON commerce_sync_schedules FOR EACH ROW EXECUTE FUNCTION drift_trigger();")
 run('BEGIN;'+body+'COMMIT;',fail=True,role=True)
 assert json.loads(run('SELECT jsonb_agg(to_jsonb(s) ORDER BY id) FROM commerce_sync_schedules s'))==before
 print('PASS 4: unexpected trigger side effect rejected with exact baseline poststate')
 ready=(O/'onboarding-readiness-body.sql').read_text();first=json.loads(run('BEGIN;'+ready+'COMMIT;',role=True).splitlines()[-1]);assert first=={'singleton':True,'revision':'ee97c6671d81413626fa38d1e22a539326d0f916','enabled':True,'allow_scheduler_controls':True}
 run('BEGIN;'+ready+'COMMIT;',fail=True,role=True)
 assert json.loads(run('SELECT to_jsonb(r) FROM tracekit_publication_onboarding_runtime r'))==first
 print('PASS 5: exact1readiness row; nonempty-preimage rejection preserves committed row')
 print('RESULT 5/5 PASS; PostgreSQL17; synthetic ordinary-role scope only; production credentials never used')
finally:
 run('DROP DATABASE '+DB,db='postgres');run('DROP ROLE '+ROLE,db='postgres')
