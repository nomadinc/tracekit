"""Offline artifact packaging only. Does not install, activate, sign or connect."""
import argparse,json,os
from pathlib import Path
import authority
from authority import sha,canonical
from build_package import build
HERE=Path(__file__).resolve().parent
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--output',type=Path,required=True);a=p.parse_args()
 if a.output.exists():raise SystemExit('new output directory required')
 build(a.output);out=a.output/'controller';out.mkdir()
 names=sorted([x for x in HERE.glob('*.py') if not x.name.startswith('test_')]+[HERE/'catalog.sql'])
 pins={}
 for f in names:(out/f.name).write_bytes(f.read_bytes());pins[f.name]=sha(f.read_bytes())
 raw=canonical(pins);(a.output/'controller-manifest.json').write_bytes(raw)
 print(json.dumps({'authorized':False,'controller_bundle_sha256':sha(raw),'runtime_manifest_sha256':sha((a.output/'manifest.json').read_bytes())}))
