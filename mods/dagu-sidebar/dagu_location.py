"""Read only the resolved DAG directory from the matching local Dagu config CLI."""
import os
from pathlib import Path
import re
import shutil
import subprocess
from urllib.parse import urlsplit
from xml.etree import ElementTree


def service_paths(binary):
    """The Windows installer places its service declaration beside the executable.

    Keep only directory env entries. Never return args, auth, keys, or XML text.
    """
    path = Path(binary).parent / 'dagu-service.xml'
    try:
        if path.stat().st_size > 64 * 1024:
            return {}
        root = ElementTree.parse(path).getroot()
        allowed = {'DAGU_HOME', 'DAGU_DAGS_DIR', 'DAGU_CONFIG'}
        return {item.get('name'): item.get('value') for item in root.findall('env')
                if item.get('name') in allowed and item.get('value')}
    except (OSError, ElementTree.ParseError):
        return {}


def dagu_directory(server, binary=None, home=None, config=None, env_reader=os.environ.get):
    local = urlsplit(server).hostname in ('localhost', '127.0.0.1', '::1')
    empty = {'path': '', 'local': local, 'available': False, 'source': 'Dagu config'}
    if not local:
        return empty
    binary = binary or shutil.which('dagu')
    if not binary and os.name == 'nt':
        candidate = Path(os.environ.get('ProgramFiles', 'C:/Program Files')) / 'Dagu' / 'dagu.exe'
        if candidate.is_file():
            binary = str(candidate)
    if not binary:
        return empty
    # The service's path environment takes precedence over an unrelated GUI shell.
    service = service_paths(binary) if os.name == 'nt' else {}
    command = [str(binary), '--context', 'local', 'config']
    home = home or service.get('DAGU_HOME') or env_reader('DAGU_HOME')
    config = config or service.get('DAGU_CONFIG') or env_reader('DAGU_CONFIG')
    if home:
        command += ['--dagu-home', home]
    if config:
        command += ['--config', config]
    environment = dict(os.environ)
    environment.update(service)
    for name in ('DAGU_HOME', 'DAGU_DAGS_DIR', 'DAGU_CONFIG'):
        if name not in service and env_reader(name):
            environment[name] = env_reader(name)
    try:
        result = subprocess.run(command, capture_output=True, text=True, encoding='utf-8',
                                errors='replace', env=environment, timeout=4,
                                creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        if result.returncode != 0:
            return empty
        # Plain `dagu config` reports resolved paths only. Never request --values.
        match = re.search(r'^DAGs directory:\s*(.+)$', result.stdout, re.MULTILINE)
        if not match:
            return empty
        value = match.group(1).strip()
        if not value or len(value) > 4096 or any(ord(c) < 32 for c in value):
            return empty
        path = Path(value).expanduser()
        available = path.is_absolute() and not str(path).startswith(('\\\\', '//')) and path.is_dir()
        return {'path': str(path), 'local': True, 'available': bool(available), 'source': 'Dagu config'}
    except (OSError, subprocess.TimeoutExpired):
        return empty
