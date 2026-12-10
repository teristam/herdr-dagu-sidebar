"""Open only an explicitly configured, existing local DAG directory."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
from urllib.parse import urlsplit
from read_dagu import PanelError, server_url

def validated_folder(server, folder):
    server = server_url(server)
    if urlsplit(server).hostname not in ('localhost', '127.0.0.1', '::1'):
        raise PanelError('The DAG folder belongs to a remote server; open it on that machine.')
    if not isinstance(folder, str) or any(ord(c) < 32 for c in folder):
        raise PanelError('The DAG folder path is invalid.')
    path = Path(folder).expanduser()
    if not path.is_absolute() or str(path).startswith(('\\\\', '//')):
        raise PanelError('Choose an absolute local DAG folder, not a network path.')
    path = path.resolve(strict=True)
    if str(path).startswith(('\\\\', '//')) or not path.is_dir():
        raise PanelError('The DAG folder is not an available local directory.')
    return str(path)

def open_folder(server, folder):
    path = validated_folder(server, folder)
    if os.name == 'nt':
        os.startfile(path, 'explore')
    else:
        subprocess.Popen(['open' if sys.platform == 'darwin' else 'xdg-open', path],
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                         start_new_session=True)
    return {'opened': True}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--server', required=True)
    parser.add_argument('--folder', required=True)
    args = parser.parse_args()
    print(json.dumps(open_folder(args.server, args.folder)))

if __name__ == '__main__':
    try:
        main()
    except (PanelError, OSError) as error:
        message = str(error) if isinstance(error, PanelError) else 'The local DAG folder could not be opened.'
        print(json.dumps({'error': message}))
        sys.exit(1)
