import copy
import datetime as dt
import hashlib
import io
import json
import os
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch,MagicMock

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE));sys.path.insert(0,str(HERE.parent))
from authorization import *
from build_package import build
from supervisor import supervise
from backend_identity import application_name
from transport import validate_preflight,ProductionSession

class AuthorizationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root=Path(tempfile.mkdtemp(prefix='adapter-auth-',dir='/private/tmp/tracekit-585'));os.chmod(cls.root,0o700)
        cls.package=cls.root/'package';build(cls.package)
        cls.key=cls.root/'test-owner-key'
        subprocess.run(['/usr/bin/ssh-keygen','-q','-t','ed25519','-N','','-f',str(cls.key)],check=True)
        cls.signers=cls.root/'allowed_signers';cls.signers.write_text('test-owner '+Path(str(cls.key)+'.pub').read_text());cls.signers.chmod(0o600)
    def setUp(self):
        self.now=utc('2026-12-18T09:10:00Z')
        self.b={'enabled':True,'project':PROJECT,'host':HOST,'port':5432,'database':'postgres','transport':'direct-libpq-tls-verify-full','database_role':'synthetic_release_operator','execution_hostname':'synthetic-host','stop_authority_host':'synthetic-host','stop_path':'/etc/nomad-control/STOP','catalog_fingerprint':'f'*64,'ca_sha256':'f'*64,'psql_sha256':'f'*64,'python_sha256':'f'*64,'allowed_signers':str(self.signers),'allowed_signers_sha256':sha(self.signers.read_bytes()),'owner_principal':'test-owner','server_version_num':170011,'lock_broker_fingerprint':'e'*64,'lock_helper_installer':'synthetic-installer','lock_permit_custodian':'synthetic-custodian'}
        a={'project':PROJECT,'scope':SCOPE,'accepted_head':ACCEPTED,'cohort_sha256':COHORT,'database_role':self.b['database_role'],'lock_mode':'candidate-row','maintenance_impact_accepted':True,'forward_from':'2026-12-18T09:00:00Z','window_start':'2026-12-18T09:00:00Z','window_end':'2026-12-18T10:00:00Z','deadline_seconds':30,'deadline_backend_termination_accepted':True,'cleanup_grace_seconds':10,'operators':dict.fromkeys(['database','cloudflare','vercel','stop_custodian'],'synthetic-operator'),'deployments':{'core_version':'synthetic-version','vercel_deployment':'synthetic-deployment','mitch_user_id':'synthetic-client','core_rollback':CORE_ROLLBACK,'vercel_rollback':UI_ROLLBACK,'hostname':'app.trace-kit.io'},'host_first_empty_state_accepted':True,'stop_custodian_decision':'EXACT_OPERATION_AUTHORIZED_NO_STOP_BYPASS'}
        self.g={'schema_version':1,'enabled':True,'action':'publish','nonce':'c'*64,'binding_sha256':sha(canonical(self.b)),'manifest_sha256':sha((self.package/'manifest.json').read_bytes()),'authority':a,'authority_sha256':sha(canonical(a))}
    def materialize(self):
        folder=self.root/('run-'+str(time.time_ns()));folder.mkdir(mode=0o700)
        grant=folder/'grant.json';grant.write_bytes(canonical(self.g));grant.chmod(0o600)
        binding=folder/'binding.json';binding.write_bytes(canonical(self.b));binding.chmod(0o600)
        subprocess.run(['/usr/bin/ssh-keygen','-Y','sign','-f',str(self.key),'-n','tracekit-issue585-release',str(grant)],check=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
        return grant,binding,Path(str(grant)+'.sig')
    def test_signed_exact_grant_is_verified_offline(self):
        g,b,s=self.materialize()
        with patch.dict(os.environ,{'TRACEKIT_ISSUE585_PRODUCTION_ENABLE':'EXACT_SIGNED_OWNER_GRANT'}):
            result=authorize(g,sha(g.read_bytes()),s,b,self.package/'manifest.json',self.now,private_reader=lambda p:Path(p).read_bytes())
        self.assertEqual(result['authority']['lock_mode'],'candidate-row')
    def test_disabled_before_file_read_or_network(self):
        with patch.dict(os.environ,{},clear=True):
            with self.assertRaisesRegex(Denied,'disabled'):authorize(None,None,None,None,None,self.now)
    def test_wrong_signature_rejected(self):
        g,b,s=self.materialize();s.write_bytes(b'invalid')
        with patch.dict(os.environ,{'TRACEKIT_ISSUE585_PRODUCTION_ENABLE':'EXACT_SIGNED_OWNER_GRANT'}):
            with self.assertRaisesRegex(Denied,'signature'):authorize(g,sha(g.read_bytes()),s,b,self.package/'manifest.json',self.now,private_reader=lambda p:Path(p).read_bytes())
    def test_checksum_mismatch_rejected(self):
        g,b,s=self.materialize()
        with patch.dict(os.environ,{'TRACEKIT_ISSUE585_PRODUCTION_ENABLE':'EXACT_SIGNED_OWNER_GRANT'}):
            with self.assertRaisesRegex(Denied,'checksum'):authorize(g,'0'*64,s,b,self.package/'manifest.json',self.now,private_reader=lambda p:Path(p).read_bytes())
    def test_required_release_gates(self):
        for kind in ['global','scope','cohort','expired','deadline','operator','target','privileged','unbound-role','transport','stop-host','cleanup','empty-risk','fingerprint']:
            with self.subTest(kind=kind):
                g=copy.deepcopy(self.g);b=copy.deepcopy(self.b);a=g['authority']
                if kind=='global':a['lock_mode']='global'
                if kind=='scope':a['scope']['provider']='shopify'
                if kind=='cohort':a['cohort_sha256']='0'*64
                if kind=='expired':a['window_end']='2026-12-18T09:01:00Z'
                if kind=='deadline':a['deadline_seconds']=1000
                if kind=='operator':a['operators']['database']='UNBOUND'
                if kind=='target':a['deployments']['vercel_deployment']='UNBOUND'
                if kind=='privileged':b['database_role']='postgres';a['database_role']='postgres'
                if kind=='unbound-role':b['database_role']=None;a['database_role']=None
                if kind=='transport':b['host']='other.supabase.co'
                if kind=='stop-host':b['stop_authority_host']='other-host'
                if kind=='cleanup':a['deadline_backend_termination_accepted']=False
                if kind=='empty-risk':a['host_first_empty_state_accepted']=False
                if kind=='fingerprint':b['catalog_fingerprint']=None
                g['authority_sha256']=sha(canonical(a));g['binding_sha256']=sha(canonical(b))
                with self.assertRaises(Denied):validate_payload(g,b,(self.package/'manifest.json').read_bytes(),self.now)
    def test_untrusted_file_custody_rejected(self):
        p=self.root/'bad.json';p.write_text('{}');p.chmod(0o644)
        with self.assertRaises(Denied):private_file(p,uid=os.getuid())
    def test_catalog_rejects_bypass_missing_privilege_and_changed_fingerprint(self):
        o={'database':'postgres','session_user':self.b['database_role'],'current_user':self.b['database_role'],'origin':True,'row_security':True,'tls':True,'scope_matches':True,'table_lock_permissions':True,'lock_permissions':True,'publication_permissions':True,'privileged_roles':[],'owned_source_tables':[],'rls_missing':[],'catalog_fingerprint':'f'*64,'server_version_num':170011,'backend_pid':123,'backend_start':'synthetic-start','application_name':application_name(self.g['nonce'],'d'*64),'lock_broker':{'valid':True,'fingerprint':'e'*64}}
        o['can_set_replication_role']=False
        self.assertEqual(validate_preflight(o,{'binding':self.b,'grant':self.g,'authorization_sha256':'d'*64})['pid'],123)
        for k,v in [('application_name','incorrect'),('lock_broker',{'valid':False,'fingerprint':'e'*64}),('lock_broker',{'valid':True,'fingerprint':'0'*64}),('tls',False),('origin',False),('table_lock_permissions',False),('lock_permissions',False),('publication_permissions',False),('privileged_roles',['postgres']),('owned_source_tables',['people']),('rls_missing',['people']),('catalog_fingerprint','0'*64),('session_user','other')]:
            bad={**o,k:v}
            with self.subTest(k=k),self.assertRaises(Denied):validate_preflight(bad,{'binding':self.b,'grant':self.g,'authorization_sha256':'d'*64})
    def test_transport_rejects_ssl_downgrade_before_popen(self):
        service=self.root/'service.conf';service.write_text('[release]\nhost=other\nsslmode=disable\n')
        b={**self.b,'service_file':str(service),'service_name':'release','ca_file':'/synthetic/ca','passfile':'/synthetic/passfile'}
        with patch('transport.subprocess.Popen') as spawn:
            with self.assertRaisesRegex(Denied,'service_policy'):ProductionSession({'binding':b},None,self.root/'never.log',private_reader=lambda p:Path(p).read_bytes())
            spawn.assert_not_called()
    def test_supervisor_independent_wall_clock_deadline(self):
        with tempfile.TemporaryFile() as out,tempfile.TemporaryFile() as err:
            result=supervise([sys.executable,'-c','import time;time.sleep(20)'],.15,out,err,on_timeout=lambda:{'status':'synthetic-cleanup'})
        self.assertEqual(result['status'],'DEADLINE_EXCEEDED_COMMIT_UNKNOWN_NO_RETRY');self.assertLess(result['elapsed_seconds'],2)
    def test_supervisor_stop_gate_kills_worker(self):
        with tempfile.TemporaryFile() as out,tempfile.TemporaryFile() as err:
            result=supervise([sys.executable,'-c','import time;time.sleep(20)'],5,out,err,stop_requested=lambda:True)
        self.assertEqual(result['status'],'DEADLINE_EXCEEDED_COMMIT_UNKNOWN_NO_RETRY')
    def test_stale_or_wrong_host_first_evidence_rejected(self):
        from engine import stage_evidence
        context={'grant':{},'authority':self.g['authority']}
        raw=canonical({'observed_at_epoch':self.now-121});context['grant']['stage_evidence_sha256']=sha(raw)
        with self.assertRaisesRegex(Denied,'stale'):stage_evidence(context,'unused',lambda p:raw,self.now)
        raw=canonical({'observed_at_epoch':self.now});context['grant']['stage_evidence_sha256']=sha(raw)
        with self.assertRaisesRegex(Denied,'host_first'):stage_evidence(context,'unused',lambda p:raw,self.now)
    def test_unsigned_artifact_edit_rejected(self):
        folder=self.root/('edited-'+str(time.time_ns()));build(folder)
        g,b,s=self.materialize();self.g['manifest_sha256']=sha((folder/'manifest.json').read_bytes());g.write_bytes(canonical(self.g));s.unlink()
        subprocess.run(['/usr/bin/ssh-keygen','-Y','sign','-f',str(self.key),'-n','tracekit-issue585-release',str(g)],check=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
        (folder/'production/engine.py').write_text('# tampered')
        with patch.dict(os.environ,{'TRACEKIT_ISSUE585_PRODUCTION_ENABLE':'EXACT_SIGNED_OWNER_GRANT'}):
            with self.assertRaisesRegex(Denied,'source_hash'):authorize(g,sha(g.read_bytes()),s,b,folder/'manifest.json',self.now,private_reader=lambda p:Path(p).read_bytes())


if __name__=='__main__':unittest.main(verbosity=2)
