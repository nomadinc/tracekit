"""Read-only capability receipt; no service, namespace, permission or STOP changes."""
import hashlib,json,os,platform,shutil,socket,ssl,stat,struct,subprocess,sys
from pathlib import Path
HOST='db.uoeosoiegatlqtzemsfv.supabase.co'
def cmd(argv):
 try:
  p=subprocess.run(argv,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=5,text=True);return p.stdout.strip() if p.returncode==0 else 'UNAVAILABLE'
 except Exception:return 'UNAVAILABLE'
report={'hostname':socket.gethostname(),'platform':platform.platform(),'euid':os.geteuid(),'python':sys.version.split()[0],'runtime_binaries':{},'credentials_read':False,'mutations':False}
for name in ['python3','psql','bwrap','systemd-run','podman','docker','firecracker','qemu-system-x86_64']:
 path=shutil.which(name);report['runtime_binaries'][name]={'path':path}
 if path:
  p=Path(path).resolve();s=p.stat();report['runtime_binaries'][name].update(uid=s.st_uid,mode=oct(stat.S_IMODE(s.st_mode)),sha256=hashlib.sha256(p.read_bytes()).hexdigest())
report['kvm_present']=Path('/dev/kvm').exists();report['user_namespaces_setting']=cmd(['sysctl','-n','kernel.unprivileged_userns_clone'])
stop=Path('/etc/nomad-control/STOP')
try:
 s=stop.lstat();report['stop']={'present':True,'uid':s.st_uid,'gid':s.st_gid,'mode':oct(stat.S_IMODE(s.st_mode)),'inode':s.st_ino,'size':s.st_size,'symlink':stop.is_symlink()}
except FileNotFoundError:report['stop']={'present':False,'absence_is_not_release_authorization':True}
except PermissionError:report['stop']={'observation':'permission_denied'}
try:
 addresses=socket.getaddrinfo(HOST,5432,type=socket.SOCK_STREAM);rows=[]
 for af,kind,proto,canonical,address in addresses:
  s=socket.socket(af,kind,proto);s.settimeout(4)
  try:s.connect(address);state='REACHABLE'
  except Exception as e:state=type(e).__name__
  finally:s.close()
  rows.append({'family':af,'address':address[0],'tcp5432':state})
 report['postgres_direct']=rows
except Exception as e:report['postgres_direct']={'error':type(e).__name__}
if sys.platform.startswith('linux'):
 units=cmd(['systemctl','list-unit-files','--no-legend','--no-pager'])
 report['agent_units']=[line.split()[0] for line in units.splitlines() if any(x in line.lower() for x in ['nomad','review','tracekit','permit'])][:40]
 report['unit_isolation']={}
 for unit in report['agent_units']:
  data=cmd(['systemctl','show',unit,'--no-pager','-p','User','-p','NoNewPrivileges','-p','ProtectSystem','-p','PrivateUsers','-p','RootDirectory','-p','CapabilityBoundingSet','-p','RestrictNamespaces'])
  report['unit_isolation'][unit]=dict(line.split('=',1) for line in data.splitlines() if '=' in line)
print(json.dumps(report,indent=2,sort_keys=True))
