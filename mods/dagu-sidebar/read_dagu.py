"""Read-only Dagu REST metadata. Stdlib only; never emit credentials or logs."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import ipaddress
import json
import os
import re
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit, urlunsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

MAX_BYTES = 2 * 1024 * 1024


class PanelError(Exception):
    """A message that is safe to display publicly."""


def environment(name):
    """Only look up the explicitly named variable; support an already-running Windows GUI."""
    value = os.environ.get(name)
    if value or os.name != 'nt':
        return value
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, 'Environment') as registry:
            return winreg.QueryValueEx(registry, name)[0]
    except OSError:
        return None


def server_url(value):
    try:
        parts = urlsplit(value.strip())
        # No secrets or ambiguous query strings in URLs, output, or command arguments.
        if parts.scheme not in ('http', 'https') or not parts.hostname or parts.username is not None or parts.password is not None or parts.query or parts.fragment:
            raise ValueError()
        host = parts.hostname.lower()
        try:
            loopback = ipaddress.ip_address(host).is_loopback
        except ValueError:
            loopback = host == 'localhost'
        if parts.scheme != 'https' and not loopback:
            raise PanelError('Use HTTPS for a remote Dagu server; HTTP is allowed only on loopback.')
        _ = parts.port  # Reject invalid ports before any request.
        path = parts.path.rstrip('/')
        if path.endswith('/api/v1'):
            path = path[:-7]
        return urlunsplit((parts.scheme, parts.netloc, path, '', '')).rstrip('/')
    except (AttributeError, ValueError):
        raise PanelError('DAGU_URL must be an HTTP(S) base URL without credentials, query, or fragment.') from None


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        # Never forward a Bearer credential to a redirect destination.
        return None


def get_json(server, path, key, key_env):
    headers = {'Accept': 'application/json', 'User-Agent': 'herdr-dagu-sidebar/1.0'}
    if key:
        headers['Authorization'] = 'Bearer ' + key
    request = Request(server + '/api/v1' + path, headers=headers, method='GET')
    try:
        with build_opener(NoRedirect()).open(request, timeout=6) as response:
            raw = response.read(MAX_BYTES + 1)
            if len(raw) > MAX_BYTES:
                raise PanelError('Dagu response exceeded the 2 MiB safety limit.')
            data = json.loads(raw)
            if not isinstance(data, dict):
                raise PanelError('Dagu returned an unexpected response shape.')
            return data
    except HTTPError as error:
        code = error.code
        error.close()
        if code == 401:
            raise PanelError(f'Dagu authentication required. Set {key_env} to a valid read-only API key.') from None
        if code == 403:
            raise PanelError('Dagu denied this read. The API key needs workflow and run read access.') from None
        if 300 <= code < 400:
            raise PanelError('Dagu redirected the request. Configure its final base URL directly.') from None
        raise PanelError(f'Dagu returned HTTP {code}.') from None
    except (URLError, TimeoutError, OSError):
        raise PanelError('Cannot reach Dagu. Check its URL and that the server is running.') from None
    except (ValueError, UnicodeError):
        raise PanelError('Dagu did not return valid JSON metadata.') from None


def text(value, limit=300):
    # Strip controls and cap text so server content cannot flood the native UI.
    return re.sub(r'[\x00-\x1f\x7f]', ' ', value)[:limit] if isinstance(value, str) else ''


def folder_location(server, binary=None, home=None, config=None):
    from dagu_location import dagu_directory
    return dagu_directory(server, binary, home, config, environment)


def run_summary(run):
    run = run if isinstance(run, dict) else {}
    return {name: text(run.get(name)) for name in (
        'name', 'dagRunId', 'statusLabel', 'startedAt', 'finishedAt', 'queuedAt', 'workspace')}


def schedules_summary(items):
    result = []
    for item in items[:20] if isinstance(items, list) else []:
        if isinstance(item, str):
            result.append({'expression': text(item)})
        elif isinstance(item, dict):
            schedule = {name: text(item.get(name)) for name in ('expression', 'at', 'kind', 'calendar', 'profile') if item.get(name)}
            if isinstance(item.get('businessDays'), list):
                schedule['businessDays'] = [day for day in item['businessDays'][:46] if isinstance(day, int)]
            # Never emit paramOverrides: they can contain sensitive runtime inputs.
            if schedule:
                result.append(schedule)
    return result


def normalize_workflow(item):
    if not isinstance(item, dict) or not isinstance(item.get('dag'), dict):
        raise PanelError('Dagu returned an unexpected workflow shape.')
    dag = item['dag']
    return {
        'name': text(dag.get('name')), 'fileName': text(item.get('fileName') or dag.get('name')),
        'workspace': text(dag.get('workspace')), 'description': text(dag.get('description'), 500),
        'schedule': schedules_summary(dag.get('schedule')), 'suspended': item.get('suspended') is True,
        'invalid': bool(item.get('errors')), 'latestRun': run_summary(item.get('latestDAGRun')),
    }


def read_snapshot(server, key, key_env='DAGU_API_KEY', limit=12, workspace=None, now=None, dagu_bin=None, dagu_home=None, dagu_config=None):
    now = time.time() if now is None else now
    common = {'workspace': workspace} if workspace else {}
    dags_query = urlencode({**common, 'page': 1, 'perPage': limit, 'sort': 'lastRun', 'order': 'desc'})
    runs_query = urlencode({**common, 'limit': 8, 'fromDate': int(now - 7 * 86400)})
    with ThreadPoolExecutor(max_workers=2) as pool:
        dags_future = pool.submit(get_json, server, '/dags?' + dags_query, key, key_env)
        runs_future = pool.submit(get_json, server, '/dag-runs?' + runs_query, key, key_env)
        dags = dags_future.result()
        # A failed history read must never look like an empty run history.
        runs_warning = None
        try:
            runs = runs_future.result()
        except PanelError as error:
            runs = {'dagRuns': []}
            runs_warning = str(error)
    if not isinstance(dags.get('dags'), list) or not isinstance(runs.get('dagRuns'), list):
        raise PanelError('Dagu returned an unexpected list shape.')
    pagination = dags.get('pagination') or {}
    count = pagination.get('totalRecords')
    total = count if isinstance(count, int) and count >= 0 else len(dags['dags'])
    return {
        'server': server, 'demo': False, 'total': total, 'dagFolder': folder_location(server, dagu_bin, dagu_home, dagu_config),
        'workflows': [normalize_workflow(item) for item in dags['dags'][:limit]],
        'runs': sorted([run_summary(run) for run in runs['dagRuns'][:8]], key=lambda run: run['startedAt'] or run['queuedAt'], reverse=True),
        'updatedAt': datetime.fromtimestamp(now, timezone.utc).isoformat(),
        'warning': 'Dagu reported list warnings; ordering may have fallen back to name.' if dags.get('errors') else None,
        'runsWarning': runs_warning,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--server')
    parser.add_argument('--key-env', default='DAGU_API_KEY')
    parser.add_argument('--limit', type=int, default=12, choices=range(1, 51))
    parser.add_argument('--workspace')
    parser.add_argument('--dagu-bin')
    parser.add_argument('--dagu-home')
    parser.add_argument('--dagu-config')
    args = parser.parse_args()
    if not re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]*', args.key_env):
        raise PanelError('Use an environment variable name, not an API key, in keyEnv.')
    if args.workspace and not re.fullmatch(r'[A-Za-z0-9_-]{1,64}', args.workspace):
        raise PanelError('The workspace name is invalid.')
    server = server_url(args.server or environment('DAGU_URL') or 'http://localhost:8080')
    key = environment(args.key_env)
    if key and (not isinstance(key, str) or '\n' in key or '\r' in key):
        raise PanelError('The API key environment variable has an invalid value.')
    print(json.dumps(read_snapshot(server, key, args.key_env, args.limit, args.workspace, dagu_bin=args.dagu_bin, dagu_home=args.dagu_home, dagu_config=args.dagu_config)))


if __name__ == '__main__':
    try:
        main()
    except PanelError as error:
        print(json.dumps({'error': str(error)}))
        sys.exit(1)
    except Exception:
        # Do not serialize exceptions, request objects, server bodies, or credential values.
        print(json.dumps({'error': 'Unable to read Dagu metadata. Check the helper configuration.'}))
        sys.exit(1)
