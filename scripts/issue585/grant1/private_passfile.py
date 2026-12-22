"""Owner-only future activation step; never prints a password or sends credentials."""
import argparse,getpass,os,stat
from pathlib import Path
p=argparse.ArgumentParser();p.add_argument('--role',choices=['tracekit_issue585_release','tracekit_issue585_permit_operator'],required=True);p.add_argument('--path',required=True);a=p.parse_args()
if os.environ.get('TRACEKIT_ISSUE585_CREDENTIAL_ACTIVATION')!='EXPLICIT_OWNER_GRANT':raise SystemExit('BLOCKED: separate explicit credential/custodian acceptance required')
path=Path(a.path)
if not path.is_absolute() or path.exists() or path.parent.is_symlink() or stat.S_IMODE(path.parent.stat().st_mode)!=0o700:raise SystemExit('Private existing0700 directory and new absolute file required')
secret=getpass.getpass('Existing approved role password (private terminal only): ')
if not secret or '\n' in secret or '\r' in secret:raise SystemExit('Invalid password')
escaped=secret.replace('\\','\\\\').replace(':','\\:')
fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
with os.fdopen(fd,'w') as f:f.write('db.uoeosoiegatlqtzemsfv.supabase.co:5432:postgres:'+a.role+':'+escaped+'\n');f.flush();os.fsync(f.fileno())
print('Private passfile created; no connection attempted.')
