import contextlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import threading
import unittest

spec = importlib.util.spec_from_file_location('trigger_dagu', Path(__file__).with_name('trigger_dagu.py'))
trigger = importlib.util.module_from_spec(spec)
spec.loader.exec_module(trigger)
TOKEN = 'test-only-run-control-credential'

class FakeMCP:
    def __init__(self, fail_at=None, denied=False):
        self.calls, self.closed = [], False
        self.fail_at, self.denied = fail_at, denied
    def call(self, method, params=None, request_id=1):
        self.calls.append((method, params))
        if method == self.fail_at:
            if self.denied:
                raise trigger.StartError('Dagu denied run control.')
            raise trigger.PanelError('Network timed out')
        return {'content': [{'type':'text', 'text':'Run requested.'}]}
    def close(self):
        self.closed = True

class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        payload = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        self.server.calls.append((payload, self.headers.get('Authorization')))
        if payload['method'] == 'notifications/initialized':
            self.send_response(204)
            self.end_headers()
            return
        self.send_response(200)
        self.send_header('Mcp-Session-Id', 'test-session')
        self.end_headers()
        self.wfile.write(json.dumps({'jsonrpc':'2.0', 'id':payload['id'], 'result':{
            'content':[{'type':'text','text':'Run requested.'}]
        }}).encode())
    def do_DELETE(self):
        self.server.closed = True
        self.send_response(204)
        self.end_headers()
    def log_message(self, *_):
        pass

@contextlib.contextmanager
def server():
    httpd = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    httpd.calls, httpd.closed = [], False
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    try:
        yield f'http://127.0.0.1:{httpd.server_port}', httpd
    finally:
        httpd.shutdown()
        httpd.server_close()
        thread.join()

class TriggerTests(unittest.TestCase):
    def test_starts_exactly_once_with_defaults_and_closes_session(self):
        client = FakeMCP()
        receipt = trigger.start_workflow('http://localhost:8080', TOKEN, 'daily-backup',
                                         client_factory=lambda *_:client, run_id='one-run')
        self.assertTrue(receipt['accepted'])
        self.assertTrue(client.closed)
        self.assertEqual([method for method, _ in client.calls], ['initialize','notifications/initialized','tools/call'])
        args = client.calls[-1][1]['arguments']
        self.assertEqual(args, {'action':'start','name':'daily-backup','dagRunId':'one-run','singleton':True,'wait':False})
        self.assertNotIn(TOKEN, json.dumps(receipt))

    def test_uncertain_start_has_an_inspectable_id_and_is_never_retried(self):
        client = FakeMCP(fail_at='tools/call')
        with self.assertRaises(trigger.StartError) as caught:
            trigger.start_workflow('http://localhost:8080', TOKEN, 'daily-backup',
                                   client_factory=lambda *_:client, run_id='inspect-this-run')
        self.assertTrue(caught.exception.uncertain)
        self.assertEqual(caught.exception.run['dagRunId'], 'inspect-this-run')
        self.assertEqual(len([m for m, _ in client.calls if m == 'tools/call']), 1)
        self.assertTrue(client.closed)

    def test_no_start_is_sent_if_initialization_fails(self):
        client = FakeMCP(fail_at='initialize')
        with self.assertRaises(trigger.StartError) as caught:
            trigger.start_workflow('http://localhost:8080', TOKEN, 'daily-backup',client_factory=lambda *_:client)
        self.assertFalse(caught.exception.uncertain)
        self.assertNotIn('tools/call', [m for m, _ in client.calls])

    def test_denial_does_not_fall_back_to_rest_or_another_key(self):
        client = FakeMCP(fail_at='tools/call', denied=True)
        with self.assertRaisesRegex(trigger.StartError, 'denied') as caught:
            trigger.start_workflow('http://localhost:8080', TOKEN, 'daily-backup',client_factory=lambda *_:client)
        self.assertFalse(caught.exception.uncertain)
        self.assertEqual(len(client.calls), 3)

    def test_real_http_protocol_against_a_mock_server_only(self):
        with server() as (base, httpd):
            receipt = trigger.start_workflow(base, TOKEN, 'daily-backup',run_id='one-run')
            self.assertTrue(receipt['accepted'])
            self.assertTrue(httpd.closed)
            self.assertEqual(len(httpd.calls), 3)
            self.assertTrue(all(auth == 'Bearer '+TOKEN for _, auth in httpd.calls))
            self.assertNotIn(TOKEN, json.dumps(receipt))

    def test_cli_requires_confirmation_without_connecting(self):
        result = subprocess.run([sys.executable, trigger.__file__, '--name','daily-backup'],
                                capture_output=True, text=True, timeout=5)
        self.assertEqual(result.returncode, 1)
        self.assertIn('confirmation', json.loads(result.stdout)['error'])

    def test_invalid_workflow_names_fail_before_any_request(self):
        for name in ['', '\n', 'x'*301]:
            with self.subTest(name=name), self.assertRaises(trigger.StartError):
                trigger.start_workflow('http://localhost:8080', TOKEN, name)

if __name__ == '__main__':
    unittest.main()
