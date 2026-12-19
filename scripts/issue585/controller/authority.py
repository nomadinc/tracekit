"""Both services independently verify the same immutable owner grant custody."""
import json,sys,time
from pathlib import Path
HERE=Path(__file__).resolve().parent
sys.path[:0]=[str(HERE.parent/'production'),str(HERE.parent/'kernel'),str(HERE.parent)]
from authorization import authorize,private_file,canonical,sha,Denied
CONTRACT='issue585-trusted-controller-v1'
class Registry:
 def __init__(self,root,reader=private_file,clock=time.time,runtime_manifest=Path('/opt/tracekit-release/issue585/manifest.json')):self.root=Path(root);self.reader=reader;self.clock=clock;self.runtime_manifest=Path(runtime_manifest)
 def load(self,digest):
  if len(digest)!=64 or any(c not in '0123456789abcdef' for c in digest):raise Denied('grant_digest')
  d=self.root/digest
  c=authorize(d/'grant.json',digest,d/'grant.json.sig',d/'binding.json',self.runtime_manifest,self.clock(),private_reader=self.reader)
  if c['binding']['database_role']!='tracekit_issue585_release':raise Denied('exclusive_release_identity')
  spec=c['grant'].get('controller',{})
  expected={'contract','bundle_sha256','plan_sha256','planned_records_sha256','postdecision_risk_accepted','guard_catalog_sha256'}
  if c['grant']['action']!='publish':expected.add('prior_nonce')
  if set(spec)!=expected or spec['contract']!=CONTRACT or spec['postdecision_risk_accepted'] is not True:raise Denied('owner_contract_required')
  for k in ('bundle_sha256','plan_sha256','planned_records_sha256','guard_catalog_sha256'):
   if len(spec[k])!=64 or any(x not in '0123456789abcdef' for x in spec[k]):raise Denied('controller_pin')
  manifest=self.reader(d/'controller-manifest.json')
  if sha(manifest)!=spec['bundle_sha256']:raise Denied('controller_bundle')
  pins=json.loads(manifest)
  required={p.name for p in HERE.glob('*.py') if not p.name.startswith('test_')}|{'catalog.sql'}
  if set(pins)!=required:raise Denied('complete_controller_manifest_required')
  for name,digest in pins.items():
   if Path(name).name!=name or sha((HERE/name).read_bytes())!=digest:raise Denied('controller_source')
  if sha(self.reader(d/'planned-records.json'))!=spec['planned_records_sha256']:raise Denied('approved_plan_records')
  c['directory']=d;return c
