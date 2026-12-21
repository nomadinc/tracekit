"""Owner-authorized trust handoff only; remains disabled. No SQL or STOP writes."""
import os,json,hashlib,stat,tempfile
from pathlib import Path
ROOT=Path('/private/etc/tracekit-owner-release')
SOURCE=Path('/Users/nomadm/Projects/tracekit-main/.issue585-release/docs/operations/issue-585/local-setup-finalization-20261221')
PINS={'bootstrap-disabled.json': '5ffda29c47964828c095a6080802cd1de4e0771273afe3401e556fa155819674', 'stop-contract.json': '4f489d03d34c85ddec3966edd6530d2966e325c26d834dd82bd0ce50af6c4b21'}
def sha(b):return hashlib.sha256(b).hexdigest()
if os.geteuid()!=0 or os.environ.get('SUDO_UID')!='501':raise SystemExit('Existing nomadm sudo required')
for p in [ROOT,*ROOT.parents]:
 s=p.stat()
 if p.is_symlink() or s.st_uid!=0 or s.st_mode&0o022:raise SystemExit('Root custody drift')
old=ROOT/'issue585-admin.json'
if old.is_symlink() or old.stat().st_uid!=0 or sha(old.read_bytes())!='bc6b4d6df22480f110d75ac6b6a18ae1408986d30ad058dcedc7b20a61005548':raise SystemExit('STOP: bootstrap drift; no overwrite/retry')
if (ROOT/'stop-contract.json').exists():raise SystemExit('STOP: handoff already installed; reconcile')
data={}
for n,h in PINS.items():
 p=SOURCE/n
 if p.is_symlink() or sha(p.read_bytes())!=h:raise SystemExit('STOP: proposed trust bytes drift')
 data[n]=p.read_bytes()
assert json.loads(data['bootstrap-disabled.json'])['enabled'] is False
fd=os.open(ROOT/'stop-contract.json',os.O_CREAT|os.O_EXCL|os.O_WRONLY|os.O_NOFOLLOW,0o444)
with os.fdopen(fd,'wb') as f:f.write(data['stop-contract.json']);f.flush();os.fsync(f.fileno())
fd,path=tempfile.mkstemp(prefix='.bootstrap-',dir=ROOT)
with os.fdopen(fd,'wb') as f:f.write(data['bootstrap-disabled.json']);f.flush();os.fsync(f.fileno());os.fchmod(f.fileno(),0o444)
os.replace(path,old)
assert sha(old.read_bytes())==PINS['bootstrap-disabled.json']
print(json.dumps({'status':'STOP_HANDOFF_INSTALLED_EXECUTION_DISABLED','bootstrap_sha256':PINS['bootstrap-disabled.json'],'stop_contract_sha256':PINS['stop-contract.json'],'existing_stop_changed':False,'sql':False}))
