"""Render upload configuration for the already compiled, hash-pinned Core only.
Offline; never uploads, alters traffic, settings or reads credentials.
"""
import pathlib,json,hashlib,argparse
p=argparse.ArgumentParser();p.add_argument('--bundle',type=pathlib.Path,required=True);p.add_argument('--out',type=pathlib.Path,required=True);a=p.parse_args();here=pathlib.Path(__file__).resolve().parent
expected=json.loads((here/'build-artifacts.json').read_text())['Core']['sha256'];assert hashlib.sha256(a.bundle.read_bytes()).hexdigest()==expected,'Core bundle drift'
v=json.loads((here.parent/'record-deployment-prep-20261222/core-preserving-template.json').read_text());v['main']=str(a.bundle.resolve());v['no_bundle']=True
assert v['preview_urls'] is False and v['keep_vars'] is True,'No preview or variable mutation in upload'
raw=(json.dumps(v,sort_keys=True,indent=2)+'\n').encode()
with a.out.open('xb') as f:f.write(raw)
print(json.dumps({'status':'CONFIG_PREPARED_NO_UPLOAD','bundle_sha256':expected,'config_sha256':hashlib.sha256(raw).hexdigest(),'actual_version_id':None}))
