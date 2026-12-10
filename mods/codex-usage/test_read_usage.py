"""Exercise the real protocol reader with a small subprocess, without network/auth."""
import json
import sys
import unittest
from read_usage import read_limits


SERVER = '''
import json, sys, time
init = json.loads(sys.stdin.readline())
assert init['method'] == 'initialize'
print(json.dumps({'id': init['id'], 'result': {}}), flush=True)
assert json.loads(sys.stdin.readline())['method'] == 'initialized'
request = json.loads(sys.stdin.readline())
assert request['method'] == 'account/rateLimits/read'
MODE
'''


class UsageProtocolTests(unittest.TestCase):
    def command(self, behavior):
        return [sys.executable, '-u', '-c', SERVER.replace('MODE', behavior)]

    def test_reads_limits_and_ignores_notifications(self):
        command = self.command("print('{}', flush=True); print(json.dumps({'id': request['id'], 'result': {'rateLimits': {'primary': {'usedPercent': 81}}}}), flush=True)")
        self.assertEqual(read_limits(command, timeout=3)['rateLimits']['primary']['usedPercent'], 81)

    def test_reports_account_error(self):
        command = self.command("print(json.dumps({'id': request['id'], 'error': {'message': 'Sign in to Codex'}}), flush=True)")
        with self.assertRaisesRegex(RuntimeError, 'Sign in'):
            read_limits(command, timeout=3)

    def test_bounds_unresponsive_server(self):
        command = self.command('time.sleep(10)')
        with self.assertRaisesRegex(RuntimeError, 'timed out'):
            read_limits(command, timeout=0.5)


if __name__ == '__main__':
    unittest.main()
