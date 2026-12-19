"""Materialize a reviewable local package. Never install, deploy or enable it."""
import hashlib
import json
import shutil
import sys
from pathlib import Path

def build(output):
    here=Path(__file__).resolve().parent;root=here.parents[2];output=Path(output);output.mkdir(mode=0o700)
    files={}
    for name in ['authorization.py','transport.py','supervisor.py','engine.py','cli.py','catalog.sql','lock_broker.py','lock-broker.sql','lock-broker-catalog.sql','backend_identity.py']:
        target=output/'production'/name;target.parent.mkdir(exist_ok=True);shutil.copyfile(here/name,target);files[str(target.relative_to(output))]=hashlib.sha256(target.read_bytes()).hexdigest()
    for name in ['private_operation.py','guarded-apply.sql','rollback.sql']:
        target=output/'kernel'/name;target.parent.mkdir(exist_ok=True);shutil.copyfile(here.parent/name,target);files[str(target.relative_to(output))]=hashlib.sha256(target.read_bytes()).hexdigest()
    target=output/'cohort/current-cohort.json';target.parent.mkdir();shutil.copyfile(root/'docs/operations/issue-585/evidence/historical-current/current-cohort.json',target);files[str(target.relative_to(output))]=hashlib.sha256(target.read_bytes()).hexdigest()
    manifest={'schema_version':1,'enabled':False,'accepted_head':'4c281321da95d0509266a67b1c8926db498c3614','accepted_kernel_sha256':'20de3480099d8cf1d70e3e8ad9484d511659e839c8650cb0670ef83fd3864b88','files':files}
    raw=(json.dumps(manifest,sort_keys=True,indent=2)+'\n').encode();(output/'manifest.json').write_bytes(raw)
    return {'manifest_sha256':hashlib.sha256(raw).hexdigest(),'enabled':False,'files':len(files)}
if __name__=='__main__':print(json.dumps(build(sys.argv[1])))
