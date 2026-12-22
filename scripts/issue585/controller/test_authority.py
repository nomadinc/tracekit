"""Real SSH owner signature verification; no DB connection or production keys."""
import json,os,shutil,subprocess,sys,tempfile,unittest
from pathlib import Path
HERE=Path(__file__).resolve().parent
sys.path[:0]=[str(HERE),str(HERE.parent/'production')]
from test_adapter import AuthorizationTests
from authority import Registry,CONTRACT
from authorization import canonical,sha
from unittest.mock import patch
class OwnerContractTests(AuthorizationTests):
 def bundle(self):
  pins={p.name:sha(p.read_bytes()) for p in HERE.glob('*.py') if not p.name.startswith('test_')};pins['catalog.sql']=sha((HERE/'catalog.sql').read_bytes())
  manifest=canonical(pins);records=b'[]'
  self.b['database_role']='tracekit_issue585_release';self.g['authority']['database_role']=self.b['database_role'];self.g['binding_sha256']=sha(canonical(self.b));self.g['authority_sha256']=sha(canonical(self.g['authority']))
  self.g['controller']={'contract':CONTRACT,'bundle_sha256':sha(manifest),'plan_sha256':'f'*64,'planned_records_sha256':sha(records),'guard_catalog_sha256':'e'*64,'postdecision_risk_accepted':True}
  g,b,s=self.materialize();digest=sha(g.read_bytes());store=g.parent/'store';d=store/digest;d.mkdir(parents=True,mode=0o700)
  for src,name in [(g,'grant.json'),(b,'binding.json'),(s,'grant.json.sig')]:shutil.copyfile(src,d/name)
  (d/'controller-manifest.json').write_bytes(manifest);(d/'planned-records.json').write_bytes(records);shutil.copytree(self.package,d/'runtime')
  return Registry(store,reader=lambda p:Path(p).read_bytes(),clock=lambda:self.now,runtime_manifest=d/'runtime/manifest.json'),digest,d
 def test_contract_owner_signature_and_all_code_pins(self):
  registry,digest,d=self.bundle()
  with patch.dict(os.environ,{'TRACEKIT_ISSUE585_PRODUCTION_ENABLE':'EXACT_SIGNED_OWNER_GRANT'}):self.assertEqual(registry.load(digest)['grant']['controller']['contract'],CONTRACT)
 def test_contract_signature_plan_and_incomplete_manifest_reject(self):
  for damage in ['signature','records','manifest']:
   registry,digest,d=self.bundle()
   if damage=='signature':(d/'grant.json.sig').write_bytes(b'forged')
   if damage=='records':(d/'planned-records.json').write_bytes(b'changed')
   if damage=='manifest':(d/'controller-manifest.json').write_bytes(b'{}')
   with patch.dict(os.environ,{'TRACEKIT_ISSUE585_PRODUCTION_ENABLE':'EXACT_SIGNED_OWNER_GRANT'}),self.assertRaises(Exception):registry.load(digest)
 def test_contract_synthetic_publisher_os_denials(self):
  # Real macOS sandbox, intentionally synthetic. Does NOT certify Hetzner/Linux.
  if not Path('/usr/bin/sandbox-exec').exists():self.skipTest('macOS sandbox unavailable; no host isolation claim')
  with tempfile.TemporaryDirectory(dir='/private/tmp') as tmp:
   root=Path(tmp);secret=root/'private';secret.mkdir();(secret/'publication.pgpass').write_text('SYNTHETIC');(secret/'issuer-ledger').write_text('SYNTHETIC');(secret/'STOP').write_text('SYNTHETIC')
   profile='(version 1)(allow default)(deny file-read* file-write* (subpath "'+str(secret)+'"))(deny network*)'
   code='import pathlib,socket,json; p=pathlib.Path('+repr(str(secret))+'); out=[]\nfor n in ["publication.pgpass","issuer-ledger","STOP"]:\n try:(p/n).read_bytes();out.append(False)\n except PermissionError:out.append(True)\ntry:(p/"controller.py").write_text("bad");out.append(False)\nexcept PermissionError:out.append(True)\ntry:s=socket.socket();s.connect(("127.0.0.1",5432));out.append(False)\nexcept PermissionError:out.append(True)\nprint(json.dumps(out))'
   p=subprocess.run(['/usr/bin/sandbox-exec','-p',profile,sys.executable,'-c',code],capture_output=True)
   self.assertEqual(p.returncode,0,p.stderr);self.assertEqual(json.loads(p.stdout),[True]*5)
if __name__=='__main__':
 names=[n for n in unittest.defaultTestLoader.getTestCaseNames(OwnerContractTests) if n.startswith('test_contract_')];result=unittest.TextTestRunner(verbosity=2).run(unittest.TestSuite(OwnerContractTests(n) for n in names));raise SystemExit(0 if result.wasSuccessful() else 1)
