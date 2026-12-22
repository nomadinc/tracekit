import unittest,json,pathlib,subprocess,tempfile,datetime,hashlib
P=pathlib.Path(__file__).resolve().parents[1];ROOT=P.parents[3]
class Package(unittest.TestCase):
 def test_preserved_accepted_customer_order_contract(self):
  for v in json.loads((P/'source-identity.json').read_text())['integrated'].values():subprocess.run(['node',str(ROOT/'docs/operations/issue-585/record-deployment-prep-20261222/verify-integration.mjs'),v['commit']],cwd=ROOT,check=True,capture_output=True)
 def test_disabled_private_cli(self):
  r=subprocess.run(['node',str(P/'run-private-vercel.mjs')],capture_output=True,text=True);self.assertNotEqual(r.returncode,0);self.assertIn('Disabled',r.stderr)
 def receipt(self):
  source=json.loads((P/'source-identity.json').read_text())['integrated']['B']['commit'];planned=json.loads((P/'acceptance-targets-unresolved.json').read_text());checks=['missionControlQualifiedData','customersList','customerDetails','ordersList','orderDetails','navigation','financialScopeReconciled','explicitDenialsPreserved','tenantIsolation','ingestionCompatible']
  accounts=[dict(a,sessionKind='actual_client',qualifiedMetricCount=1,selection=planned['selection'],checks={k:True for k in checks},**{k:'a'*64 for k in ['clientSessionReceiptSha256','reportResponseReceiptSha256','inventoryReceiptSha256','permissionReceiptSha256']}) for a in planned['coverage']]
  return {'synthetic_unit_fixture':True,'version':1,'source':source,'phase':'pre','disposition':'PASS','externalServices':'AVAILABLE','observedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'independentReviewReceiptSha256':'a'*64,'selection':planned['selection'],'accounts':accounts,'targets':{'ui':'dpl_'+'S'*24,'core':'12345678-abcd-4000-8000-123456789abc','schema':'sha256:'+'b'*64}}
 def render(self,r):
  with tempfile.TemporaryDirectory(prefix='issue585-package-test-',dir='/private/tmp') as t:
   t=pathlib.Path(t);(t/'pre.json').write_text(json.dumps(r));x=subprocess.run(['python3',str(P/'render-promotion.py'),'--variant','B','--pre',str(t/'pre.json'),'--out',str(t/'request.json')],text=True,capture_output=True)
   return x,json.loads((t/'request.json').read_text()) if (t/'request.json').exists() else None
 def test_exact_targets_emit_unsigned_request_only(self):
  x,r=self.render(self.receipt());self.assertEqual(x.returncode,0,x.stderr);self.assertFalse(r['authorized']);self.assertEqual(r['NMI']['canonical_financial_publication'],'HELD')
 def test_alias_identity_rejected(self):
  r=self.receipt();r['targets']['ui']='app.trace-kit.io';x,out=self.render(r);self.assertNotEqual(x.returncode,0);self.assertIsNone(out)
 def test_wrong_context_positive_control_rejected(self):
  r=self.receipt();r['accounts'][1]['businessContextId']='foreign';x,out=self.render(r);self.assertNotEqual(x.returncode,0);self.assertIsNone(out)
 def test_no_financial_page_shell_acceptance(self):
  r=self.receipt();r['accounts'][0]['qualifiedMetricCount']=0;x,out=self.render(r);self.assertNotEqual(x.returncode,0);self.assertIsNone(out)
if __name__=='__main__':unittest.main()
