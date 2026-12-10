"""Read live Codex limits through its own authenticated app-server; no agent turn."""
import json
import os
import queue
import shutil
import subprocess
import sys
import threading
import time


def read_limits(command=None, timeout=20):
    if command is None:
        codex = shutil.which('codex')
        if not codex:
            raise RuntimeError('Codex is not installed or is not on PATH.')
        command = [codex, 'app-server', '--stdio']
    flags = getattr(subprocess, 'CREATE_NO_WINDOW', 0)
    process = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                               stderr=subprocess.DEVNULL, text=True, encoding='utf-8',
                               creationflags=flags)
    messages = queue.Queue()
    deadline = time.monotonic() + timeout

    def receive():
        for line in process.stdout:
            try:
                message = json.loads(line)
                if isinstance(message, dict):
                    messages.put(message)
            except ValueError:
                pass
        messages.put(None)

    reader = threading.Thread(target=receive, daemon=True)
    reader.start()

    def send(message):
        process.stdin.write(json.dumps(message) + '\n')
        process.stdin.flush()

    def response(request_id):
        while True:
            try:
                message = messages.get(timeout=max(0, deadline - time.monotonic()))
            except queue.Empty:
                raise RuntimeError('Codex usage request timed out.') from None
            if message is None:
                raise RuntimeError('Codex app-server stopped before returning usage limits.')
            if message.get('id') != request_id:
                continue
            if 'error' in message:
                raise RuntimeError(message['error'].get('message', 'Codex could not read usage limits.'))
            if not isinstance(message.get('result'), dict):
                raise RuntimeError('Codex returned an invalid usage response.')
            return message['result']

    try:
        send({'id': 1, 'method': 'initialize', 'params': {
            'clientInfo': {'name': 'herdr_codex_usage', 'version': '1.0.0'}, 'capabilities': {}}})
        response(1)
        send({'method': 'initialized'})
        send({'id': 2, 'method': 'account/rateLimits/read', 'params': None})
        return response(2)
    finally:
        try:
            process.stdin.close()
        except OSError:
            pass
        try:
            process.wait(timeout=2)
        except subprocess.TimeoutExpired:
            # The Windows npm launcher has children: terminate only our own process tree.
            if os.name == 'nt':
                subprocess.run(['taskkill', '/PID', str(process.pid), '/T', '/F'],
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                               creationflags=flags, timeout=3)
            if process.poll() is None:
                process.kill()
            process.wait(timeout=2)
        reader.join(timeout=1)
        process.stdout.close()


if __name__ == '__main__':
    try:
        print(json.dumps(read_limits()))
    except Exception as error:
        print(json.dumps({'error': str(error)}))
        sys.exit(1)
