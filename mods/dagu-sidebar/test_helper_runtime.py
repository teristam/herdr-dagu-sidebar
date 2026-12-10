"""Native helper invocations must not write inside Herdr's watched mod folder."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from test_read_dagu import server as read_server, dag_response
from test_trigger_dagu import server as mcp_server

class HelperRuntimeTests(unittest.TestCase):
    def test_all_entrypoints_leave_the_mod_folder_unchanged(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            source = Path(__file__).parent
            for name in ('read_dagu.py','trigger_dagu.py','open_folder.py','dagu_location.py'):
                shutil.copyfile(source / name, root / name)
            original = set(root.rglob('*'))
            def run(name, *args):
                result = subprocess.run(
                    [sys.executable,'-B',str(root / name),*args],
                    env={**os.environ,'DAGU_API_KEY':'test-only-runtime-key'},
                    capture_output=True,text=True,timeout=10)
                self.assertEqual(set(root.rglob('*')),original, 'A helper wrote files that would reload the native panel')
                return result
            with read_server({'/api/v1/dags':(dag_response(),200),'/api/v1/dag-runs':({'dagRuns':[]},200)}) as (base,_):
                result = run('read_dagu.py','--server',base,'--dagu-bin','not-an-installed-test-binary')
                self.assertEqual(result.returncode,0,result.stdout+result.stderr)
            with mcp_server() as (base,_):
                result = run('trigger_dagu.py','--server',base,'--name','mock-workflow','--confirm')
                self.assertEqual(result.returncode,0,result.stdout+result.stderr)
            result = run('open_folder.py','--server','https://remote.invalid','--folder',str(root))
            self.assertEqual(result.returncode,1)  # Refused remotely; no file manager is launched.

if __name__ == '__main__':
    unittest.main()
