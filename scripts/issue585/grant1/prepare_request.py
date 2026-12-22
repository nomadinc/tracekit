"""Offline owner-review bundle. Never connects, signs, executes SQL or activates credentials."""
import argparse,datetime as dt,hashlib,json,os
from pathlib import Path
ROOT=Path(__file__).resolve().parents[3];PACKAGE=ROOT/'docs/operations/issue-585/grant1'
def sha(raw):return hashlib.sha256(raw).hexdigest()
def prepare(out,minutes=60):
 if not 5<=minutes<=120:raise ValueError('5..120 minute window required')
 out=Path(out);out.mkdir(mode=0o700,parents=False,exist_ok=False)
 now=dt.datetime.now(dt.timezone.utc);expiry=now+dt.timedelta(minutes=minutes)
 request={'schema_version':1,'authorized':False,'grant':'1A INACTIVE IDENTITIES ONLY','accepted_source':'a4b59a33c11c259b00730c3d629644d32e6561fb','project':'uoeosoiegatlqtzemsfv','created_at':now.isoformat(),'expires_at':expiry.isoformat(),'schema_operator_nomination':'Anthony McCabe via existing Supabase postgres session','permit_custodian_nomination':'dedicated automated service; activation requires bounded independent acceptance','sql_template_sha256':sha((PACKAGE/'grant1-identities.sql').read_bytes()),'compiler_sha256':sha(Path(__file__).read_bytes()),'publication':False,'credentials':False,'helper_installation':False,'permission_installation':False}
 raw=(json.dumps(request,sort_keys=True,indent=2)+'\n').encode();request_sha=sha(raw)
 sql=(PACKAGE/'grant1-identities.sql').read_text();sql=sql[sql.index("SELECT set_config"):];sql=sql.replace(":'expires_at'","'"+request['expires_at']+"'").replace(":'owner_grant_sha256'","'"+request_sha+"'")
 for name,body in [('owner-request.json',raw),('identities-ready-for-studio.sql',sql.encode())]:
  p=out/name;fd=os.open(p,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
  with os.fdopen(fd,'wb') as f:f.write(body);f.flush();os.fsync(f.fileno())
 receipt={p.name:sha(p.read_bytes()) for p in out.iterdir()};(out/'SHA256SUMS').write_text(''.join(v+'  '+k+'\n' for k,v in sorted(receipt.items())));(out/'SHA256SUMS').chmod(0o600)
 return {'output':str(out),'authorized':False,'expires_at':request['expires_at'],'request_sha256':request_sha,'sql_sha256':receipt['identities-ready-for-studio.sql']}
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--output',required=True);p.add_argument('--minutes',type=int,default=60);a=p.parse_args();print(json.dumps(prepare(a.output,a.minutes),indent=2))
