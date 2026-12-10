import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch


def load(name):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(name + '.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

location = load('dagu_location')
folder = load('open_folder')

class LocationTests(unittest.TestCase):
    def test_reads_resolved_directory_from_config_not_a_guessed_path(self):
        with tempfile.TemporaryDirectory() as tmp:
            response = SimpleNamespace(returncode=0, stdout='Base config: hidden\nDAGs directory: ' + tmp + '\nLog directory: not-for-panel\n', stderr='')
            with patch.object(location.subprocess, 'run', return_value=response) as run:
                data = location.dagu_directory('http://localhost:8080', binary='test-dagu', home=tmp, env_reader=lambda _:None)
            self.assertEqual(Path(data['path']), Path(tmp))
            self.assertTrue(data['available'])
            self.assertEqual(data['source'], 'Dagu config')
            command = run.call_args.args[0]
            self.assertEqual(command[:4], ['test-dagu','--context','local','config'])
            self.assertIn('--dagu-home', command)
            self.assertNotIn('--values', command)
            self.assertNotIn('not-for-panel', json.dumps(data))

    def test_remote_servers_never_run_a_local_config_command(self):
        with patch.object(location.subprocess, 'run') as run:
            data = location.dagu_directory('https://dagu.remote.test', binary='dagu')
            self.assertFalse(data['local'])
            self.assertFalse(data['available'])
            run.assert_not_called()

    def test_windows_service_discovery_returns_only_directory_entries(self):
        with tempfile.TemporaryDirectory() as tmp:
            Path(tmp, 'dagu-service.xml').write_text('<service><env name="DAGU_HOME" value="C:/data/dagu"/><env name="DAGU_API_KEY" value="never-return-this"/><arguments>private</arguments></service>')
            result = location.service_paths(Path(tmp, 'dagu.exe'))
            self.assertEqual(result, {'DAGU_HOME':'C:/data/dagu'})
            self.assertNotIn('never-return-this', json.dumps(result))

    def test_unavailable_config_is_explicit_and_never_guessed(self):
        with patch.object(location.subprocess, 'run', side_effect=subprocess.TimeoutExpired('dagu',4)):
            data = location.dagu_directory('http://localhost:8080', binary='test-dagu')
            self.assertEqual(data['path'], '')
            self.assertFalse(data['available'])

    def test_open_folder_accepts_only_existing_absolute_local_directories(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(Path(folder.validated_folder('http://localhost:8080', tmp)), Path(tmp).resolve())
            for server, value in [('https://remote.test',tmp),('http://localhost:8080','relative/path'),('http://localhost:8080','//remote/share')]:
                with self.subTest(server=server,value=value), self.assertRaises(folder.PanelError):
                    folder.validated_folder(server,value)

    def test_open_uses_the_native_file_manager_without_a_shell(self):
        with tempfile.TemporaryDirectory() as tmp:
            if os.name == 'nt':
                with patch.object(folder.os, 'startfile') as opener:
                    self.assertTrue(folder.open_folder('http://localhost:8080', tmp)['opened'])
                    opener.assert_called_once_with(str(Path(tmp).resolve()), 'explore')
            else:
                with patch.object(folder.subprocess, 'Popen') as opener:
                    self.assertTrue(folder.open_folder('http://localhost:8080', tmp)['opened'])
                    self.assertNotIn('shell', opener.call_args.kwargs)
                    self.assertEqual(opener.call_args.args[0][-1], str(Path(tmp).resolve()))

if __name__ == '__main__':
    unittest.main()
