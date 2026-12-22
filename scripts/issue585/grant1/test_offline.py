import hashlib,json,os,subprocess,sys,tempfile,unittest
from pathlib import Path
HERE=Path(__file__).resolve().parent;ROOT=HERE.parents[2]
sys.path.insert(0,str(HERE))
from prepare_request import prepare
from render_permissions import render
class OfflineTests(unittest.TestCase):
 def test_review_bundle_is_disabled_private_exact_and_fenced(self):
  with tempfile.TemporaryDirectory() as tmp:
   out=Path(tmp)/'bundle';r=prepare(out,60);self.assertFalse(r['authorized']);self.assertEqual(out.stat().st_mode&0o777,0o700)
   sql=(out/'identities-ready-for-studio.sql').read_text();self.assertNotIn('\\if',sql);self.assertNotIn(":'",sql);self.assertIn('NOLOGIN',sql)
   self.assertEqual(hashlib.sha256(sql.encode()).hexdigest(),r['sql_sha256']);self.assertEqual((out/'identities-ready-for-studio.sql').stat().st_mode&0o777,0o600)
   with self.assertRaises(FileExistsError):prepare(out,60)
   with self.assertRaises(ValueError):prepare(Path(tmp)/'bad',121)
 def test_permission_artifacts_reproduce_accepted_cohort(self):
  raw=(ROOT/'docs/operations/issue-585/evidence/historical-current/current-cohort.json').read_bytes();self.assertEqual(hashlib.sha256(raw).hexdigest(),'a49d9818220321278da5533b50a8b6d35a193e9746aeb6a300019074136487dc')
  a,b=render(json.loads(raw)['guards']);base=ROOT/'docs/operations/issue-585/grant1'
  self.assertEqual(a,(base/'grant2-source-acl-rls.sql').read_text());self.assertEqual(b,(base/'grant2-publication-acl-rls.sql').read_text())
  with self.assertRaises(ValueError):render(json.loads(raw)['guards'][:-1])
 def test_mutation_plan_compiler_rejects_bad_action_counts_context_and_digest(self):
  from mutation_plan import compile_sql
  records=[]
  for kind in ['orders','approvals','publications']:
   for i in range(158):
    before={'id':i,'business_context_id':None};after={'id':i,'business_context_id':'stem-labs-8f6bb14b'}
    records.append({'kind':kind,'key':str(i),'pre_text':json.dumps(before) if kind=='orders' else None,'post_text':json.dumps(after)})
  records.append({'kind':'route','key':'fixed-route','pre_text':None,'post_text':json.dumps({'enabled':True,'activated_at':'synthetic'})})
  request={'backend_pid':123,'backend_start':'2026-12-19T00:00:00Z','transaction_id':'456','action':'publish','authority_sha256':'a'*64,'authorization_sha256':'b'*64}
  sql=compile_sql(records,request,'publish');self.assertIn('mutation_plans',sql);self.assertIn('sha256',sql)
  for bad_records,bad_request,action in [(records[:-1],request,'publish'),(records,{**request,'action':'rollback'},'publish'),(records,{**request,'authority_sha256':'invalid'},'publish')]:
   with self.assertRaises(ValueError):compile_sql(bad_records,bad_request,action)
  records[0]['pre_text']=json.dumps({'business_context_id':'wrong'})
  with self.assertRaises(ValueError):compile_sql(records,request,'publish')
 def test_credential_helper_is_disabled_before_prompt_or_write(self):
  with tempfile.TemporaryDirectory() as tmp:
   path=Path(tmp)/'no-secret';env={k:v for k,v in os.environ.items() if k!='TRACEKIT_ISSUE585_CREDENTIAL_ACTIVATION'}
   p=subprocess.run([sys.executable,str(HERE/'private_passfile.py'),'--role','tracekit_issue585_release','--path',str(path)],capture_output=True,env=env)
   self.assertNotEqual(p.returncode,0);self.assertFalse(path.exists())
 def test_revocation_exact_predicate_and_foreign_role_rejected(self):
  with tempfile.TemporaryDirectory() as tmp:
   base=Path(tmp);receipt=base/'receipt.json';receipt.write_text(json.dumps([{'pid':12345,'role':'tracekit_issue585_release','backend_start':'2026-12-19T00:00:00Z','application_name':'synthetic'}]));out=base/'close.sql'
   def run(target):return subprocess.run([sys.executable,str(HERE/'prepare_revocation.py'),'--receipt',str(receipt),'--sha256',hashlib.sha256(receipt.read_bytes()).hexdigest(),'--output',str(target)],capture_output=True)
   self.assertEqual(run(out).returncode,0);sql=out.read_text()
   for predicate in ['a.pid=12345','a.backend_start=','a.usename=','a.application_name=','a.pid<>pg_backend_pid()','NOT(r.rolsuper']:self.assertIn(predicate,sql)
   receipt.write_text(json.dumps([{'pid':12345,'role':'postgres'}]));self.assertNotEqual(run(base/'denied.sql').returncode,0);self.assertFalse((base/'denied.sql').exists())
if __name__=='__main__':unittest.main(verbosity=2)
