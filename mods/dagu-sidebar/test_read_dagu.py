import contextlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import threading
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

spec = importlib.util.spec_from_file_location("read_dagu", Path(__file__).with_name("read_dagu.py"))
reader = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reader)
TOKEN = "test-only-do-not-emit-this-credential"

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.server.requests.append((self.path, self.headers.get("Authorization")))
        path = urlsplit(self.path).path
        body, status = self.server.responses.get(path, ({}, 404))
        self.send_response(status)
        if status == 302:
            self.send_header("Location", self.server.redirect)
        self.end_headers()
        self.wfile.write(body if isinstance(body, bytes) else json.dumps(body).encode())
    def log_message(self, *_):
        pass

@contextlib.contextmanager
def server(responses):
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    httpd.responses, httpd.requests = responses, []
    httpd.redirect = f"http://127.0.0.1:{httpd.server_port}/destination"
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{httpd.server_port}", httpd
    finally:
        httpd.shutdown()
        httpd.server_close()
        thread.join()

def dag_response():
    return {
        "dags": [{
            "fileName": "daily-backup",
            "dag": {"name": "Daily backup", "description": "Safe description", "env": ["PRIVATE=secret"],
                    "schedule": [{"expression": "0 2 * * *", "paramOverrides": {"SECRET": TOKEN}}],
                    "params": [TOKEN], "workspace": "ops"},
            "latestDAGRun": {"name": "Daily backup", "dagRunId": "one", "status": 4,
                             "statusLabel": "succeeded", "params": TOKEN, "log": TOKEN},
            "suspended": True,
        }],
        "pagination": {"totalRecords": 201},
    }

class ReaderTests(unittest.TestCase):
    def setUp(self):
        location = patch.object(reader, 'folder_location', return_value={'path':'','local':True,'available':False})
        location.start()
        self.addCleanup(location.stop)

    def test_safe_server_urls(self):
        for value in ["http://localhost:8080", "http://127.0.0.1:8080", "http://[::1]:8080"]:
            self.assertEqual(reader.server_url(value), value)
        self.assertEqual(reader.server_url("https://dagu.test/prefix/api/v1/"), "https://dagu.test/prefix")
        for value in ["http://remote.test", "https://user:secret@dagu.test", "https://dagu.test?key=secret",
                      "https://dagu.test/#x", "file:///tmp/x", "http://localhost:bad", None]:
            with self.subTest(value=value), self.assertRaises(reader.PanelError):
                reader.server_url(value)

    def test_reads_only_bounded_metadata(self):
        responses = {"/api/v1/dags": (dag_response(), 200), "/api/v1/dag-runs": ({"dagRuns": []}, 200)}
        with server(responses) as (base, httpd):
            data = reader.read_snapshot(base, TOKEN, now=2_000_000_000)
            self.assertEqual(data["total"], 201)
            self.assertEqual(data["workflows"][0]["latestRun"]["statusLabel"], "succeeded")
            self.assertEqual(data["workflows"][0]["schedule"], [{"expression":"0 2 * * *"}])
            self.assertTrue(data["workflows"][0]["suspended"])
            self.assertNotIn(TOKEN, json.dumps(data))
            self.assertNotIn("params", json.dumps(data))
            self.assertEqual(len(httpd.requests), 2)
            queries = {urlsplit(p).path: parse_qs(urlsplit(p).query) for p, _ in httpd.requests}
            self.assertEqual(queries["/api/v1/dags"]["sort"], ["lastRun"])
            self.assertEqual(queries["/api/v1/dags"]["perPage"], ["12"])
            self.assertEqual(queries["/api/v1/dag-runs"]["limit"], ["8"])
            self.assertEqual(queries["/api/v1/dag-runs"]["fromDate"], [str(2_000_000_000 - 7 * 86400)])
            self.assertTrue(all(auth == "Bearer " + TOKEN for _, auth in httpd.requests))

    def test_history_failure_is_not_an_empty_history_claim(self):
        with server({"/api/v1/dags": (dag_response(), 200), "/api/v1/dag-runs": ({}, 403)}) as (base, _):
            data = reader.read_snapshot(base, TOKEN)
            self.assertEqual(len(data["workflows"]), 1)
            self.assertIn("denied", data["runsWarning"])

    def test_authentication_errors_are_fixed_and_safe(self):
        for status, message in [(401, "Set DAGU_API_KEY"), (403, "denied"), (500, "HTTP 500")]:
            with self.subTest(status=status), server({"/api/v1/dags": ({"error": TOKEN}, status)}) as (base, _):
                with self.assertRaises(reader.PanelError) as caught:
                    reader.get_json(base, "/dags", TOKEN, "DAGU_API_KEY")
                self.assertIn(message, str(caught.exception))
                self.assertNotIn(TOKEN, str(caught.exception))

    def test_redirect_is_not_followed(self):
        with server({"/api/v1/dags": ({}, 302)}) as (base, httpd):
            with self.assertRaisesRegex(reader.PanelError, "redirected"):
                reader.get_json(base, "/dags", TOKEN, "DAGU_API_KEY")
            self.assertEqual(len(httpd.requests), 1)

    def test_shape_and_json_errors(self):
        for body in [b"<html>sign in</html>", []]:
            with self.subTest(body=body), server({"/api/v1/dags": (body, 200)}) as (base, _):
                with self.assertRaises(reader.PanelError):
                    reader.get_json(base, "/dags", None, "DAGU_API_KEY")
        with self.assertRaises(reader.PanelError):
            reader.normalize_workflow({"unexpected": {}})

    def test_calendar_and_one_off_schedules_are_kept_without_inputs(self):
        schedules = reader.schedules_summary([
            {"at": "2026-12-11T01:00:00Z", "kind": "at"},
            {"expression":"0 9 * * *", "calendar":"office", "businessDays":[-1, 1], "profile":"night",
             "paramOverrides":{"TOKEN":TOKEN}}, "@daily"])
        self.assertEqual(schedules[0]["at"], "2026-12-11T01:00:00Z")
        self.assertEqual(schedules[1]["businessDays"], [-1, 1])
        self.assertNotIn(TOKEN, json.dumps(schedules))
        self.assertEqual(schedules[2], {"expression":"@daily"})

    def test_only_the_named_environment_variable_is_read(self):
        with patch.dict(os.environ, {"PANEL_TEST_KEY":TOKEN}):
            self.assertEqual(reader.environment("PANEL_TEST_KEY"), TOKEN)

    def test_cli_does_not_print_the_credential(self):
        responses = {"/api/v1/dags": (dag_response(), 200), "/api/v1/dag-runs": ({"dagRuns":[]}, 200)}
        with server(responses) as (base, _):
            env = {**os.environ, "DAGU_API_KEY":TOKEN}
            result = subprocess.run([sys.executable, str(Path(reader.__file__)), "--server", base, "--dagu-bin", "not-an-installed-test-binary"],
                                    env=env, capture_output=True, text=True, timeout=10)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertNotIn(TOKEN, result.stdout + result.stderr)
            self.assertFalse(json.loads(result.stdout)["demo"])

if __name__ == "__main__":
    unittest.main()
