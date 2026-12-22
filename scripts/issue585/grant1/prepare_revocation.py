"""Offline exact-session revocation SQL; input checksum must be owner-approved."""
import argparse,hashlib,json
from pathlib import Path
p=argparse.ArgumentParser();p.add_argument('--receipt',required=True);p.add_argument('--sha256',required=True);p.add_argument('--output',required=True);a=p.parse_args();raw=Path(a.receipt).read_bytes()
if hashlib.sha256(raw).hexdigest()!=a.sha256:raise SystemExit('Receipt checksum mismatch')
rows=json.loads(raw)
if not isinstance(rows,list) or len(rows)>5:raise SystemExit('Expected at most five dedicated-role sessions')
def lit(v):return "'"+str(v).replace("'","''")+"'"
sql=['-- Owner-approved dedicated-role revocation receipt '+a.sha256]
for r in rows:
 if r.get('role') not in ('tracekit_issue585_release','tracekit_issue585_permit_operator') or type(r.get('pid')) is not int or r['pid']<=0:raise SystemExit('Unapproved session role/PID')
 sql.append("SELECT pg_terminate_backend(a.pid) FROM pg_stat_activity a JOIN pg_roles r ON r.oid=a.usesysid WHERE a.pid="+str(r['pid'])+" AND a.backend_start="+lit(r['backend_start'])+"::timestamptz AND a.usename="+lit(r['role'])+" AND a.application_name="+lit(r['application_name'])+" AND a.pid<>pg_backend_pid() AND a.backend_type='client backend' AND NOT(r.rolsuper OR r.rolbypassrls OR r.rolreplication OR r.rolcreaterole OR r.rolcreatedb);")
out=Path(a.output)
with out.open('x') as f:f.write('\n'.join(sql)+'\n')
out.chmod(0o600);print(hashlib.sha256(out.read_bytes()).hexdigest())
