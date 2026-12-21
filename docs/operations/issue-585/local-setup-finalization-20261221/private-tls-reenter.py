"""Owner interactive terminal only; uses existing administrator password, no rotation."""
import datetime,getpass,hashlib,json,os,stat,subprocess,sys
from pathlib import Path
R=Path('/private/tmp/tk585');ROOT=Path('/private/etc/tracekit-owner-release')
if os.getuid()!=501 or not sys.stdin.isatty() or not sys.stderr.isatty():raise SystemExit('Private owner Terminal required')
if R.is_symlink() or R.stat().st_uid!=501 or stat.S_IMODE(R.stat().st_mode)!=0o700:raise SystemExit('Private root custody')
for name in ['pg_service.conf','ca.crt']:
 p=R/name
 if p.is_symlink() or p.stat().st_uid!=501 or stat.S_IMODE(p.stat().st_mode)!=0o600:raise SystemExit('Private file custody')
if hashlib.sha256((R/'ca.crt').read_bytes()).hexdigest()!='700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7':raise SystemExit('CA drift')
b=json.loads((ROOT/'issue585-admin.json').read_text());exe=Path(b['psql'])
if exe.is_symlink() or exe.stat().st_uid!=0 or hashlib.sha256(exe.read_bytes()).hexdigest()!=b['psql_sha256']:raise SystemExit('Root executable custody')
prior=R/'pgpass';retained=R/'pgpass.rejected-1'
if prior.is_symlink() or not prior.is_file() or prior.stat().st_uid!=501 or stat.S_IMODE(prior.stat().st_mode)!=0o600 or retained.exists():raise SystemExit('STOP: rejected passfile custody drift')
print('Re-enter the EXISTING project DATABASE postgres password. No password reset, API key or account-password substitution.')
password=getpass.getpass('Existing Supabase postgres password (private; not recorded): ')
if not password or any(x in password for x in ['\n','\r','\x00']):raise SystemExit('Invalid password')
secret=password.replace('\\','\\\\').replace(':','\\:');password=None
os.rename(prior,retained)
fd=os.open(R/'pgpass',os.O_CREAT|os.O_EXCL|os.O_WRONLY|os.O_NOFOLLOW,0o600)
with os.fdopen(fd,'w') as f:f.write('db.uoeosoiegatlqtzemsfv.supabase.co:5432:postgres:postgres:'+secret+'\n');f.flush();os.fsync(f.fileno())
secret=None
query="SELECT json_build_object('current_user',current_user,'session_user',session_user,'database',current_database(),'operator_oid',(SELECT oid FROM pg_roles WHERE rolname=current_user),'ssl',ssl,'server_version_num',current_setting('server_version_num')) FROM pg_stat_ssl WHERE pid=pg_backend_pid();"
env={'PATH':'/usr/bin:/bin','LANG':'C.UTF-8','PGSERVICEFILE':str(R/'pg_service.conf'),'PGPASSFILE':str(R/'pgpass'),'PGOPTIONS':'-c default_transaction_read_only=on -c statement_timeout=10000'}
fd=os.open(R/'reentry-1.private-stderr',os.O_CREAT|os.O_EXCL|os.O_WRONLY|os.O_NOFOLLOW,0o600)
with os.fdopen(fd,'w') as err:p=subprocess.run([str(exe),'-XqAt','--no-password','-v','ON_ERROR_STOP=1','service=issue585-admin','-c',query],env=env,stdout=subprocess.PIPE,stderr=err,text=True,timeout=20)
if p.returncode:raise SystemExit('STOP: login check failed; private stderr retained at /private/tmp/tk585/reentry-1.private-stderr. No retry or password printed.')
r=json.loads(p.stdout)
if not (r['current_user']==r['session_user']=='postgres' and r['database']=='postgres' and int(r['operator_oid'])==16384 and r['ssl'] is True):raise SystemExit('STOP: identity or TLS drift')
receipt={'utc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'status':'READ_ONLY_TLS_IDENTITY_PASS','identity':r,'publication':False,'credential_changed':False}
raw=(json.dumps(receipt,sort_keys=True,indent=2)+'\n').encode();fd=os.open(R/'authenticated-tls-receipt.json',os.O_CREAT|os.O_EXCL|os.O_WRONLY|os.O_NOFOLLOW,0o600)
with os.fdopen(fd,'wb') as f:f.write(raw);f.flush();os.fsync(f.fileno())
print(json.dumps(receipt));print('receipt_sha256='+hashlib.sha256(raw).hexdigest())
