"""Authorized local installation only. No database/network/STOP/credential operation."""
import hashlib,json,os,stat,subprocess,sys
from pathlib import Path
STAGE=Path('/private/tmp/issue585-admin-local-setup-20261221')
ROOT=Path('/private/etc/tracekit-owner-release')
PINS={'manifest.json': 'e877847e043717f5af85ca59bd2de1cd519af7f570637a1af552af3e09c2d82b', 'admin_release/admin_authority.py': 'a278de50ff018c2beabe4903d608ce9f10fba14c1cb0150656f9de6686cb8dc7', 'admin_release/builder.py': '6d5ace9123c40a73eecf705095648289d0fdf21d6ef2fa92124ecacc9f1da944', 'admin_release/catalog.sql': 'e8cddcd07d941b6bf8f1ad781faa9dd8495814eee28ba5f8349856dc19b2a505', 'admin_release/cli.py': 'c2ffced7acdd117fc740f158f5c764ee3c850f41ed93a2f24652f525c9232fd1', 'admin_release/decision.py': 'fb6fa26815c9eb5002dd95cb1d9a7ee07c96345ea32b4a9ed3ebf88bab0ae7d9', 'admin_release/execution_artifact.py': '852bdbd8e485dc1bf0790b54d21458cb6891555ea86471625c2efb7f247c9ce7', 'admin_release/ledger.py': '1d00553ba3089a15e568d0926c518953b5f9adb5976a1c2b4c7391910e50ad8a', 'admin_release/operation.py': 'b994c48777989e124bb85a454bcab07ce10241fd3c95ad0c5a3998d167afb3f2', 'admin_release/protocol.py': '79b960e0736d10e961b637860bcf7bc109974c4208a938252fe26dc3f4cf267d', 'cohort/current-cohort.json': 'a49d9818220321278da5533b50a8b6d35a193e9746aeb6a300019074136487dc', 'kernel/guarded-apply.sql': 'd343ddda95c18acf3f80a125fe5c738da252cd040b3f3421033ab29cf7d008c0', 'kernel/private_operation.py': '20de3480099d8cf1d70e3e8ad9484d511659e839c8650cb0670ef83fd3864b88', 'kernel/rollback.sql': '6db4efae61257e4b87d2dc31cad5b8e6820d06c70ddc5abf8caad4f1b8d46e1b', 'production/authorization.py': '54f38eb044e51aa97d1db2247e3e416dad91c0737269a0879d1d04ba3e47bc64', 'production/backend_identity.py': '8f78d823b96bbb54137941327468621a5af32a80af0988bf33922be261c0438a', 'production/catalog.sql': '60207e4eccfa22da377b93c4af12277b8a0d3a7000e8761d5c3cf44b176fc16a', 'production/cli.py': 'a86f65217905b35b9d8177a74c6dcd754e2aecdd5a9d27efd7aef1e067039a3d', 'production/engine.py': 'd3521e7f9593bb92bcc0a67b63026a0e792f2167de34e334eef37f881e7df3ab', 'production/lock-broker-catalog.sql': '95a8aa53877dd7e947a9c31b4e3414d7752cbe18e2569a970721d1ebe9808f18', 'production/lock-broker.sql': 'd4738617719ecd956754d4594c7a179c050ab755587fe29855a456226bd4a9e0', 'production/lock_broker.py': '631d07bc8368bed5ea93622839f091de708709d0a8f3a32e05237a830b8bf733', 'production/supervisor.py': '5d0d6af5c04682f36a6da5807448e63b27e7871e400ba81b61aebd57ed8132a1', 'production/transport.py': 'd75237ae99a73c6e5ee102736b3abde5a793f765de5011c1a2459051943795c7'}
PAYLOAD={'allowed_signers': 'ba65a2ab4d6424f43d2587b0bd257422428b088a7f3de4634248c28b59244d46', 'mac-acceptance.txt': '12c714c5419e0d67cb6dbeca45ba41f2975803266907678ece0989b29ee6e91a', 'issue585-admin.json': 'bc6b4d6df22480f110d75ac6b6a18ae1408986d30ad058dcedc7b20a61005548'}
PSQL=Path('/opt/homebrew/Cellar/postgresql@17/17.11/bin/psql')
PSQL_SHA='489412cf78f2745d95a5cf5778b6d2731406e98529ff32964007140135011557'
def digest(b):return hashlib.sha256(b).hexdigest()
def regular(path):
 if path.is_symlink() or not stat.S_ISREG(path.stat().st_mode):raise SystemExit('STOP: file custody '+str(path))
 return path.read_bytes()
def main():
 if sys.argv[1:] not in ([],['--check-only']):raise SystemExit('Fixed installation only')
 check=bool(sys.argv[1:])
 if not check and (os.geteuid()!=0 or os.environ.get('SUDO_UID')!='501'):raise SystemExit('Run with sudo from existing nomadm UID501')
 if ROOT.exists() or ROOT.is_symlink():raise SystemExit('STOP: destination already exists; reconcile, no reinstall')
 for parent in [ROOT.parent,*ROOT.parent.parents]:
  s=parent.stat()
  if parent.is_symlink() or s.st_uid!=0 or s.st_mode&0o022:raise SystemExit('STOP: root parent custody')
 data={}
 for name,h in {**PINS,**PAYLOAD}.items():
  p=STAGE/name
  if '..' in Path(name).parts or Path(name).is_absolute():raise SystemExit('STOP: scope')
  if any(x.is_symlink() for x in [p,*p.parents]):raise SystemExit('STOP: symlink')
  body=regular(p)
  if digest(body)!=h:raise SystemExit('STOP: source drift '+name)
  data[name]=body
 binary=regular(PSQL)
 if digest(binary)!=PSQL_SHA:raise SystemExit('STOP: psql drift')
 if digest(regular(Path('/usr/bin/python3')))!='506cb2ddd061e2992c8ee7c53853340688b53d9fcec94c3aa936524cea5b40cb':raise SystemExit('STOP: Python drift')
 if check:print(json.dumps({'status':'PRECHECK_PASS','files':len(data),'root_writes':0,'sql':False}));return
 os.umask(0o022);ROOT.mkdir(mode=0o755)
 def write(p,body,mode=0o444):
  p.parent.mkdir(mode=0o755,parents=True,exist_ok=True)
  fd=os.open(p,os.O_CREAT|os.O_EXCL|os.O_WRONLY|os.O_NOFOLLOW,mode)
  with os.fdopen(fd,'wb') as f:f.write(body);f.flush();os.fsync(f.fileno())
  if p.stat().st_uid!=0 or digest(p.read_bytes())!=digest(body):raise SystemExit('STOP: installation readback')
 for n in PINS:write(ROOT/'issue585'/n,data[n])
 for n in PAYLOAD:write(ROOT/n,data[n])
 write(ROOT/'bin/psql',binary,0o555)
 subprocess.run([str(ROOT/'bin/psql'),'--version'],check=True)
 subprocess.run(['/usr/bin/python3','-I','-B',str(ROOT/'issue585/admin_release/cli.py'),'inspect'],check=True)
 receipt={'status':'INSTALLED_DISABLED','files':len(data),'manifest_sha256':PINS['manifest.json'],'bootstrap_sha256':PAYLOAD['issue585-admin.json'],'sql':False,'stop_changed':False,'credential_read':False,'psql_sha256':PSQL_SHA,'psql_library_policy':'Existing Homebrew shared libraries retained under the trusted administrator; no library or Homebrew ownership changes.'}
 write(ROOT/'setup-receipt.json',(json.dumps(receipt,sort_keys=True,indent=2)+'\n').encode());print(json.dumps(receipt))
if __name__=='__main__':main()
