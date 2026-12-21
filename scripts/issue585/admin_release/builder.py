"""Offline immutable one-shot candidate builder. No config installation or activation."""
import hashlib,json,shutil,sys
from pathlib import Path
HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[2]
def build(output):
 output=Path(output);output.mkdir(mode=0o700)
 pins={}
 def copy(source,target):
  dst=output/target;dst.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(source,dst);pins[target]=hashlib.sha256(dst.read_bytes()).hexdigest()
 for name in ('authorization.py','transport.py','supervisor.py','engine.py','cli.py','catalog.sql','lock_broker.py','lock-broker.sql','lock-broker-catalog.sql','backend_identity.py'):copy(HERE.parent/'production'/name,'production/'+name)
 for name in ('private_operation.py','guarded-apply.sql','rollback.sql'):copy(HERE.parent/name,'kernel/'+name)
 for name in ('operation.py','admin_authority.py','cli.py','builder.py','decision.py','catalog.sql'):copy(HERE/name,'admin_release/'+name)
 for name in ('ledger.py','protocol.py'):copy(HERE.parent/'controller'/name,'admin_release/'+name)
 copy(ROOT/'docs/operations/issue-585/evidence/historical-current/current-cohort.json','cohort/current-cohort.json')
 manifest={'schema_version':1,'enabled':False,'contract':'issue585-administrator-supervised-v1','accepted_source':'6bfa1e3cc6fe8e530817d5ad3ff2090bfeabc62c','accepted_kernel_sha256':pins['kernel/private_operation.py'],'files':pins}
 raw=(json.dumps(manifest,sort_keys=True,indent=2)+'\n').encode();(output/'manifest.json').write_bytes(raw)
 return {'enabled':False,'manifest_sha256':hashlib.sha256(raw).hexdigest(),'files':len(pins)}
if __name__=='__main__':print(json.dumps(build(sys.argv[1])))
