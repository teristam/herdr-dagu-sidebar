"""Start exactly one named Dagu workflow, only after explicit UI confirmation."""
import argparse
import json
import re
import sys
import uuid
from urllib.error import HTTPError, URLError
from urllib.request import Request, build_opener
from read_dagu import MAX_BYTES, NoRedirect, PanelError, environment, server_url


class StartError(PanelError):
    def __init__(self, message, uncertain=False, run=None):
        super().__init__(message)
        self.uncertain = uncertain
        self.run = run


class MCP:
    def __init__(self, server, key):
        self.server, self.key, self.session = server, key, None
        self.opener = build_opener(NoRedirect())

    def headers(self):
        headers = {'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream',
                   'MCP-Protocol-Version': '2024-11-05'}
        if self.key:
            headers['Authorization'] = 'Bearer ' + self.key
        if self.session:
            headers['Mcp-Session-Id'] = self.session
        return headers

    def call(self, method, params=None, request_id=1):
        payload = {'jsonrpc': '2.0', 'method': method}
        if request_id is not None:
            payload['id'] = request_id
        if params is not None:
            payload['params'] = params
        request = Request(self.server + '/mcp', data=json.dumps(payload).encode(), headers=self.headers(), method='POST')
        try:
            with self.opener.open(request, timeout=6) as response:
                self.session = response.headers.get('Mcp-Session-Id', self.session)
                raw = response.read(MAX_BYTES + 1)
                if len(raw) > MAX_BYTES:
                    raise PanelError('Dagu returned too much MCP data.')
                if request_id is None and not raw:
                    return None
                raw = raw.decode('utf-8')
                try:
                    data = json.loads(raw)
                except ValueError:
                    # Some MCP servers use a finite SSE response even with JSON accepted.
                    events = [json.loads(block[5:].strip()) for block in raw.splitlines() if block.startswith('data:')]
                    data = next(event for event in events if event.get('id') == request_id)
                if not isinstance(data, dict) or data.get('id') != request_id or 'error' in data or not isinstance(data.get('result'), dict):
                    raise PanelError('Dagu did not acknowledge the run-control request.')
                return data['result']
        except HTTPError as error:
            code = error.code
            error.close()
            if code in (401, 403):
                raise StartError('Dagu denied run control. DAGU_API_KEY needs MCP workflow-run permission.') from None
            if 300 <= code < 400:
                raise StartError('Dagu redirected run control. Configure its final base URL; no redirect was followed.') from None
            raise PanelError(f'Dagu run control returned HTTP {code}.') from None
        except (URLError, TimeoutError, OSError, ValueError, StopIteration):
            raise PanelError('The Dagu run-control response could not be confirmed.') from None

    def close(self):
        if not self.session:
            return
        try:
            request = Request(self.server + '/mcp', headers=self.headers(), method='DELETE')
            self.opener.open(request, timeout=2).close()
        except Exception:
            pass


def start_workflow(server, key, name, client_factory=MCP, run_id=None):
    if not isinstance(name, str) or not name.strip() or len(name) > 300 or any(ord(c) < 32 for c in name):
        raise StartError('Choose a valid named workflow to run.')
    run = {'name': name, 'dagRunId': run_id or str(uuid.uuid4())}
    client = client_factory(server, key)
    submitted = False
    try:
        client.call('initialize', {'protocolVersion': '2024-11-05', 'capabilities': {},
                                  'clientInfo': {'name': 'herdr-dagu-sidebar', 'version': '1.0.0'}})
        client.call('notifications/initialized', request_id=None)
        submitted = True
        result = client.call('tools/call', {'name': 'dagu_execute', 'arguments': {
            'action': 'start', 'name': name, 'dagRunId': run['dagRunId'], 'singleton': True, 'wait': False,
        }}, request_id=2)
        if result.get('isError') or not (isinstance(result.get('content'), list) or isinstance(result.get('structuredContent'), dict)):
            raise PanelError('Dagu did not confirm the start. Check its run history and default parameters.')
        return {'accepted': True, 'run': run, 'server': server}
    except StartError:
        raise  # An explicit 401/403/redirect is a refusal, not a reason to try a different key.
    except Exception:
        message = ('Start outcome unknown. Check this run in Dagu before starting again.' if submitted
                   else 'Could not connect to Dagu run control. No start request was sent.')
        raise StartError(message, uncertain=submitted, run=run if submitted else None) from None
    finally:
        client.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--name', required=True)
    parser.add_argument('--confirm', action='store_true')
    parser.add_argument('--server')
    parser.add_argument('--key-env', default='DAGU_API_KEY')
    args = parser.parse_args()
    if not args.confirm:
        raise StartError('Explicit confirmation is required before starting a workflow.')
    if not re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]*', args.key_env):
        raise StartError('Use an environment variable name, not a key value.')
    server = server_url(args.server or environment('DAGU_URL') or 'http://localhost:8080')
    key = environment(args.key_env)
    if key and (not isinstance(key, str) or '\n' in key or '\r' in key):
        raise StartError('The API key environment variable has an invalid value.')
    print(json.dumps(start_workflow(server, key, args.name)))


if __name__ == '__main__':
    try:
        main()
    except StartError as error:
        print(json.dumps({'error': str(error), 'uncertain': error.uncertain, 'run': error.run}))
        sys.exit(1)
    except PanelError as error:
        print(json.dumps({'error': str(error), 'uncertain': False}))
        sys.exit(1)
    except Exception:
        print(json.dumps({'error': 'Start outcome unknown. Check Dagu before trying again.', 'uncertain': True}))
        sys.exit(1)
