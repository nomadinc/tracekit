"""Local-only path renderer. Does not authenticate, upload or change providers."""
from pathlib import Path
import json,hashlib,sys,subprocess
source=Path(sys.argv[1]).resolve();out=Path(sys.argv[2]);here=Path(__file__).resolve().parent
expected='460a6030eb4cbd13ef1605b84db574bd96ddbc79'
assert (source/'api/src/index.ts').is_file()
# Require a clean dedicated exact checkout: never bundle unrelated worktree edits.
assert subprocess.check_output(['git','-C',str(source),'rev-parse','HEAD'],text=True).strip()==expected
assert not subprocess.check_output(['git','-C',str(source),'status','--porcelain','--untracked-files=no'],text=True).strip()
v=json.loads((here/'core-preserving-template.json').read_text());v['main']=str(source/'api/src/index.ts')
raw=(json.dumps(v,sort_keys=True,indent=2)+'\n').encode()
with out.open('xb') as f:f.write(raw)
print(json.dumps({'status':'CONFIG_RENDERED_NOT_UPLOADED','source':expected,'config_sha256':hashlib.sha256(raw).hexdigest(),'production_mutations':0}))
