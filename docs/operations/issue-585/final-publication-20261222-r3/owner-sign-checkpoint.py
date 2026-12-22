"""Owner Terminal only. Signs exact observed artifacts; never connects to DB."""
from pathlib import Path
import os,sys,json,time,hashlib,subprocess
assert os.getuid()==501 and sys.stdin.isatty(),'Owner private Terminal required'
ROOT=Path('/private/etc/tracekit-owner-release');EXEC=Path('/private/tmp/tk585/final-publication-r3-execution')
EXPECTED='25077107a2daf12a8c281bd251f629e0f3ffb1bad1929521270e7a87a381605e'
sha=lambda b:hashlib.sha256(b).hexdigest()
assert (EXEC/'grant-ready.json').is_file(),'Not ready: actual authorized holds/drain/grant required; no signing or SQL'
ready=json.loads((EXEC/'grant-ready.json').read_bytes());assert ready['parent_request_sha256']==EXPECTED
b=json.loads((ROOT/'issue585-admin.json').read_bytes());package=Path(b['package']);sys.path[:0]=[str(package/'admin_release'),str(package/'production'),str(package/'kernel')]
from admin_authority import root_file,owner_file,validate
from engine import stage_evidence
from operation import plan_digest
G=EXEC/'grant.json';C=EXEC/'control-resume-request.json';raw=owner_file(G,b);control_raw=owner_file(C,b);g=json.loads(raw);c=json.loads(control_raw)
assert sha(raw)==ready['grant_sha256'] and sha(control_raw)==ready['control_resume_request_sha256'] and g['control_resume_request_sha256']==sha(control_raw)
assert g['parent_owner_request_sha256']==c['parent_request_sha256']==EXPECTED and g['nonce']==c['nonce']
assert c['restore_before_client_acceptance'] is True and sorted((x['kind'],x['rows']) for x in c['controls'])==[('readiness',1),('schedules',3)]
for x in c['controls']:assert sha(owner_file(x['capture_path'],b))==x['capture_sha256']
m=root_file(package/'manifest.json');validate(g,b,m,time.time());context={'grant':g,'binding':b,'authority':g['authority'],'package':str(package)}
assert plan_digest(context,root_file(package/'cohort/current-cohort.json'))==g['plan_sha256']
stage_evidence(context,b['stage_evidence'],lambda p:owner_file(p,b),time.time())
assert not Path(b['stop_path']).exists(),'STOP: no signing'
for p in [G,C]:assert not Path(str(p)+'.sig').exists(),'Existing signature: stop without retry'
print('Exact publication grant SHA256: '+sha(raw));print('Exact separate4control restoration SHA256: '+sha(control_raw));print('158orders/155people/475privatecapture; SETLOCALgeneric planning; existing timeout limits. Signature only; no SQL.')
assert input('Type SIGN to approve and sign these exact artifacts: ').strip()=='SIGN'
stage_evidence(context,b['stage_evidence'],lambda p:owner_file(p,b),time.time())
key=Path.home()/'.ssh/nomad-agent-01';namespace='tracekit-issue585-admin-release'
for p in [G,C]:
 r=subprocess.run(['/usr/bin/ssh-keygen','-Y','sign','-f',str(key),'-n',namespace,str(p)]);assert r.returncode==0,'Signing stopped; preserve partial artifacts, no retry'
 r=subprocess.run(['/usr/bin/ssh-keygen','-Y','verify','-f',b['allowed_signers'],'-I',b['owner_principal'],'-n',namespace,'-s',str(p)+'.sig'],input=p.read_bytes(),capture_output=True);assert r.returncode==0,'Signature verification failed; no SQL'
print(json.dumps({'status':'R3_OWNER_SIGNATURES_VERIFIED_READY_FOR_SUPERVISOR','grant_sha256':sha(raw),'control_resume_request_sha256':sha(control_raw),'database_operations':0}))
