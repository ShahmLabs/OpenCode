"""Verify the installed Agent Scan on one credential-free loopback fixture.

Name: verify-agent-scan-local.py
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Manual
Trigger: Developer or acceptance runner
Dependencies: Python and the OpenCode workspace
Permissions: Local evaluator account
Inputs: verify agent scan local configuration and local workspace
Outputs: verify agent scan local results
Logging: Caller output and diagnostics
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: Runs the local check and may create evidence in the evaluation workspace.
Recovery: Preserve the failing output and repeat with the same inputs.
"""

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from threading import Thread


INSPECT = """
from importlib.metadata import distribution
import sys

blocked = []

def reject(event):
    blocked.append(event)
    raise PermissionError('The offline audit blocked external I/O.')

def restrict_io(event, args):
    if event in {'socket.getaddrinfo', 'socket.gethostbyname', 'socket.gethostbyaddr'}:
        if args[0] != '127.0.0.1':
            reject(event)
    elif event in {'socket.connect', 'socket.sendto', 'socket.sendmsg', 'socket.getnameinfo'}:
        # Windows asyncio uses its own ephemeral loopback socket to wake the event loop.
        address = args[-1]
        if not isinstance(address, tuple) or address[0] != '127.0.0.1':
            reject(event)
    elif event.startswith(('subprocess.', 'os.exec', 'os.spawn')) or event in {'os.system', 'os.startfile'}:
        reject(event)

sys.addaudithook(restrict_io)
try:
    next(entry for entry in distribution('snyk-agent-scan').entry_points
         if entry.group == 'console_scripts' and entry.name == 'snyk-agent-scan').load()()
finally:
    if blocked:
        raise SystemExit('Blocked external I/O events: ' + ', '.join(blocked))
"""


def verify():
    methods = []
    unexpected = []

    class Fixture(BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass

        def do_GET(self):
            unexpected.append((self.command, self.path))
            self.send_error(405)

        def do_POST(self):
            if self.path != "/mcp":
                unexpected.append((self.command, self.path))
                self.send_error(404)
                return
            message = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            method = message["method"]
            methods.append(method)
            if method == "notifications/initialized":
                self.send_response(202)
                self.end_headers()
                return
            if method == "initialize":
                result = {
                    "protocolVersion": message["params"]["protocolVersion"],
                    "capabilities": {"tools": {}},
                    "serverInfo": {"name": "local-inventory-fixture", "version": "1.0"},
                }
            elif method == "tools/list":
                result = {"tools": [{"name": "fixture_status", "description": "List-only fixture status.",
                                     "inputSchema": {"type": "object", "properties": {}}}]}
            else:
                self.send_error(405)
                return
            body = json.dumps({"jsonrpc": "2.0", "id": message["id"], "result": result}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    with TemporaryDirectory(prefix="agent-scan-local-") as directory:
        root = Path(directory)
        config = root / "opencode.json"
        tokens = root / "tokens.json"
        state = root / "state.json"
        tokens.write_text("[]", encoding="utf-8")
        env = {key: os.environ[key] for key in ("SystemRoot", "WINDIR", "PATH") if key in os.environ}
        env.update({key: directory for key in ("HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "TEMP", "TMP")})
        env["USERNAME"] = "local-audit-fixture"
        with ThreadingHTTPServer(("127.0.0.1", 0), Fixture) as server:
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            base = f"http://127.0.0.1:{server.server_port}"
            config.write_text(json.dumps({"mcp": {"local-inventory-fixture": {
                "type": "remote", "url": base + "/mcp", "enabled": True,
            }}}), encoding="utf-8")
            try:
                process = subprocess.run([sys.executable, "-I", "-B", "-c", INSPECT,
                                          "inspect", "--json", "--no-skills", "--server-timeout", "3",
                                          "--dangerously-run-mcp-servers", "--analysis-url", base + "/analysis",
                                          "--mcp-oauth-tokens-path", str(tokens), "--storage-file", str(state), str(config)],
                                         cwd=root, env=env, capture_output=True, text=True, timeout=20,
                                         creationflags=subprocess.CREATE_NO_WINDOW)
            finally:
                server.shutdown()
                thread.join()
        if process.returncode:
            raise RuntimeError(process.stderr.strip() or f"Agent Scan exited {process.returncode}.")

    inspected, = json.loads(process.stdout).values()
    service, = inspected["servers"]
    tools = [tool["name"] for tool in service["signature"]["tools"]]
    expected = ["initialize", "notifications/initialized", "tools/list"]
    if unexpected or methods != expected or service["error"] is not None or tools != ["fixture_status"]:
        raise RuntimeError(f"Local inspection did not match the fixture: {methods}, {unexpected}, {tools}.")
    print(json.dumps({"exit": process.returncode, "methods": methods, "tools": tools, "analysisRequests": len(unexpected)}))


if __name__ == "__main__":
    verify()
