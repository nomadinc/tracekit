"""Offline Mac path selection and unchanged root-file custody; no installation."""
import json,os,runpy,subprocess,sys,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
HERE=Path(__file__).resolve().parent
sys.path[:0]=[str(HERE),str(HERE.parent/'production'),str(HERE.parent/'controller'),str(HERE.parent)]
import admin_authority as authority

class BootstrapPathTests(unittest.TestCase):
 def selected(self,platform):
  with patch.object(sys,'platform',platform):return runpy.run_path(str(HERE/'admin_authority.py'))['BOOTSTRAP']
 def test_darwin_uses_one_fixed_canonical_private_etc_path(self):
  self.assertEqual(self.selected('darwin'),Path('/private/etc/tracekit-owner-release/issue585-admin.json'))
 def test_linux_path_is_unchanged(self):
  self.assertEqual(self.selected('linux'),Path('/etc/tracekit-owner-release/issue585-admin.json'))
 def test_caller_environment_cannot_redirect_bootstrap(self):
  with patch.dict(os.environ,{'TRACEKIT_ISSUE585_BOOTSTRAP':'/tmp/forged','BOOTSTRAP':'/tmp/forged'}):
   self.assertEqual(self.selected('darwin'),Path('/private/etc/tracekit-owner-release/issue585-admin.json'))
   self.assertEqual(self.selected('linux'),Path('/etc/tracekit-owner-release/issue585-admin.json'))
 @unittest.skipUnless(sys.platform=='darwin','physical Mac filesystem check')
 def test_actual_mac_etc_alias_is_rejected_but_canonical_root_public_file_is_readable(self):
  self.assertTrue(Path('/etc').is_symlink());self.assertFalse(Path('/private/etc').is_symlink())
  # hosts is a public root-owned file, not a credential or bootstrap. Nothing is
  # printed, created or modified in /etc or /private/etc.
  with self.assertRaisesRegex(Exception,'ROOT_PARENT_CUSTODY'):authority.root_file('/etc/hosts')
  self.assertEqual(authority.root_file('/private/etc/hosts'),Path('/private/etc/hosts').read_bytes())
 def test_direct_symlink_and_nonroot_source_remain_rejected(self):
  with tempfile.TemporaryDirectory(prefix='issue585-path-',dir='/private/tmp') as temp:
   file=Path(temp)/'source';file.write_text('{}');file.chmod(0o600)
   alias=Path(temp)/'link';alias.symlink_to(file)
   with self.assertRaisesRegex(Exception,'ROOT_CUSTODY'):authority.root_file(alias)
   if os.getuid()!=0:
    with self.assertRaisesRegex(Exception,'ROOT_CUSTODY'):authority.root_file(file)
 def test_cli_still_disabled_by_default(self):
  p=subprocess.run([sys.executable,'-I',str(HERE/'cli.py'),'inspect'],capture_output=True,text=True)
  self.assertEqual(p.returncode,0);self.assertFalse(json.loads(p.stdout)['enabled'])

if __name__=='__main__':unittest.main(verbosity=2)
