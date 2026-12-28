"""Observe a private OpenCode server across atomic profile edits.

Name: verify-context-reload.py
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Manual
Trigger: Developer or acceptance runner
Dependencies: Python and the OpenCode workspace
Permissions: Local evaluator account
Inputs: verify context reload configuration and local workspace
Outputs: verify context reload results
Logging: Caller output and diagnostics
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: Runs the local check and may create evidence in the evaluation workspace.
Recovery: Preserve the failing output and repeat with the same inputs.
"""

import argparse
import base64
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import secrets
import shutil
import socket
import subprocess
from tempfile import TemporaryDirectory
from threading import Thread
import time
from urllib.request import ProxyHandler, Request, build_opener


def synchronize(watchdog, source, destination):
    command = r"""
$ErrorActionPreference = 'Stop'
$parsed = [System.Management.Automation.Language.Parser]::ParseFile($env:TEST_WATCHDOG, [ref]$null, [ref]$null)
$body = $parsed.Find({ param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
    $node.Name -eq 'Sync-OpenCodeResidentContext' }, $false)
if (!$body) { throw 'The watchdog context synchronization function is missing.' }
. ([scriptblock]::Create($body.Extent.Text))
Sync-OpenCodeResidentContext $env:TEST_PROFILE_SOURCE $env:TEST_PROFILE_DESTINATION $env:TEST_SYNC_HELPER
"""
    environment = dict(os.environ, TEST_WATCHDOG=str(watchdog), TEST_PROFILE_SOURCE=str(source),
                       TEST_PROFILE_DESTINATION=str(destination),
                       TEST_SYNC_HELPER=str(watchdog.with_name("SyncAWACContext.mjs")))
    result = subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", command],
                            env=environment, capture_output=True, text=True, timeout=15,
                            creationflags=subprocess.CREATE_NO_WINDOW)
    if result.returncode:
        raise RuntimeError(result.stderr.strip() or f"Watchdog sync exit {result.returncode}")


def verify(executable, profile, workspace, watchdog):
    with TemporaryDirectory(prefix="opencode-context-") as directory:
        root = Path(directory)
        config_root = root / "config"
        config_file = config_root / "opencode/opencode.json"
        config_file.parent.mkdir(parents=True)
        shutil.copyfile(profile / "opencode.json", config_file)
        config = json.loads(config_file.read_text(encoding="utf-8-sig"))
        config["mcp"] = {"servers": {}}
        config["plugins"] = []
        config_file.write_text(json.dumps(config), encoding="utf-8")
        model = config["model"].removeprefix("ollama/").partition("#")[0]
        source = root / "profile.json"
        limit = config["providers"]["ollama"]["models"][model]["limit"]
        if limit.get("context") != 131072 or limit.get("input") != 131072:
            raise ValueError("The private source profile must start at 128K.")
        password = secrets.token_urlsafe(24)
        authorization = "Basic " + base64.b64encode(f"opencode:{password}".encode()).decode()
        with socket.socket() as reservation:
            reservation.bind(("127.0.0.1", 0))
            port = reservation.getsockname()[1]
        url = f"http://127.0.0.1:{port}"
        request = Request(url + "/api/model", headers={"Authorization": authorization})
        client = build_opener(ProxyHandler({}))
        environment = dict(os.environ, XDG_CONFIG_HOME=str(config_root), XDG_DATA_HOME=str(root / "data"),
                           XDG_STATE_HOME=str(root / "state"), OPENCODE_DB=str(root / "session.db"),
                           DO_NOT_TRACK="1", npm_config_offline="true",
                           OPENCODE_SERVER_USERNAME="opencode", OPENCODE_SERVER_PASSWORD=password)

        def limits():
            with client.open(request, timeout=3) as response:
                rows = json.load(response)["data"]
            return next((row["limit"] for row in rows if row.get("providerID") == "ollama" and row.get("id") == model), None)

        with (root / "server.log").open("wb") as log:
            server = subprocess.Popen([str(executable), "serve", "--hostname", "127.0.0.1", "--port", str(port)],
                                      cwd=workspace, env=environment, stdout=log, stderr=log,
                                      creationflags=subprocess.CREATE_NO_WINDOW)
            try:
                for attempt in range(36):
                    if server.poll() is not None:
                        raise RuntimeError(f"Private server exited with {server.returncode}.")
                    try:
                        current = limits()
                        break
                    except OSError:
                        if attempt == 35:
                            raise
                        time.sleep(.5)
                if current is None:
                    catalog = subprocess.run([str(executable), "models", "--server", url],
                                             cwd=workspace, env=environment, capture_output=True,
                                             creationflags=subprocess.CREATE_NO_WINDOW, timeout=40)
                    print("catalog initialization exit", catalog.returncode, flush=True)
                    current = limits()
                if not current or current.get("context") != 131072 or current.get("input") != 131072:
                    raise RuntimeError(f"The initial catalog limit is missing or wrong: {current}.")
                print(json.dumps({"pid": server.pid, "initial": current}), flush=True)
                all_matched = True
                resident = {"name": model, "device": "CUDA0",
                            "digest": "b0ea21f0484288689102d58e3ac3f45528dd5b42441627b4cab1df027d6aa10b"}

                class Status(BaseHTTPRequestHandler):
                    def log_message(self, *args):
                        pass

                    def do_GET(self):
                        if self.path == "/api/ps":
                            data = {"models": [resident]}
                        elif self.path == "/v1/models":
                            data = {"object": "list", "data": [{"id": model, "object": "model"}]}
                        else:
                            self.send_error(404)
                            return
                        self.send_response(200)
                        self.send_header("Content-Type", "application/json")
                        self.end_headers()
                        self.wfile.write(json.dumps(data).encode())

                with ThreadingHTTPServer(("127.0.0.1", 0), Status) as mock:
                    mock_thread = Thread(target=mock.serve_forever, daemon=True)
                    mock_thread.start()
                    config["providers"]["ollama"]["settings"]["baseURL"] = f"http://127.0.0.1:{mock.server_port}/v1"
                    del config["providers"]["ollama"]["models"][model]["limit"]
                    source.write_text(json.dumps(config), encoding="utf-8")
                    try:
                        resident["context_length"] = 131072
                        synchronize(watchdog, source, config_file)
                        original = config_file.read_bytes()
                        assert json.loads(original)["compaction"]["buffer"] == "15%"
                        synchronize(watchdog, source, config_file)
                        if config_file.read_bytes() != original:
                            raise RuntimeError("The matching context unexpectedly rewrote the profile.")
                        digest = resident["digest"]
                        resident.update(digest="0" * 64, context_length=65536)
                        synchronize(watchdog, source, config_file)
                        subprocess.run(["node", str(watchdog.with_name("SyncAWACContext.mjs")),
                                        str(source), str(config_file), "--resident-only"],
                                       check=True, timeout=10, creationflags=subprocess.CREATE_NO_WINDOW)
                        if config_file.read_bytes() != original:
                            raise RuntimeError("An unverified runner unexpectedly rewrote the profile.")
                        damaged = root / "damaged-profile.json"
                        damaged.write_text(original.decode("utf-8-sig"), encoding="utf-8-sig")
                        subprocess.run(["node", str(watchdog.with_name("SyncAWACContext.mjs")),
                                        str(source), str(damaged)], check=True, timeout=10,
                                       creationflags=subprocess.CREATE_NO_WINDOW)
                        last_profile = json.loads(damaged.read_text(encoding="utf-8-sig"))
                        limit = last_profile["providers"]["ollama"]["models"][model]["limit"]
                        if limit.get("context") != 131072 or limit.get("input") != 131072:
                            raise RuntimeError("The launcher did not retain the valid cached 128K limit.")
                        damaged.write_text("{broken", encoding="utf-8")
                        synchronize(watchdog, source, damaged)
                        if damaged.read_text(encoding="utf-8") != "{broken":
                            raise RuntimeError("The watchdog replaced a damaged profile without a verified runner.")
                        subprocess.run(["node", str(watchdog.with_name("SyncAWACContext.mjs")),
                                        str(source), str(damaged)], check=True, timeout=10,
                                       creationflags=subprocess.CREATE_NO_WINDOW)
                        fallback = json.loads(damaged.read_text(encoding="utf-8"))
                        limit = fallback["providers"]["ollama"]["models"][model]["limit"]
                        if limit.get("context") != 65536 or limit.get("input") != 65536:
                            raise RuntimeError("The launcher did not regenerate a damaged profile at 64K.")
                        resident["digest"] = digest
                        resident["context_length"] = 131072
                        damaged.write_text("{broken", encoding="utf-8")
                        synchronize(watchdog, source, damaged)
                        repaired = json.loads(damaged.read_text(encoding="utf-8"))
                        limit = repaired["providers"]["ollama"]["models"][model]["limit"]
                        if limit.get("context") != 131072 or limit.get("input") != 131072:
                            raise RuntimeError("The watchdog did not recover a damaged profile at the resident limit.")
                        print("Scoped recovery passed for both startup and a verified runner.", flush=True)
                        print("Matching and unverified contexts did not write the profile.", flush=True)
                        for context in (32768, 65536, 196608, 262144, 131072):
                            resident["context_length"] = context
                            started = time.monotonic()
                            synchronize(watchdog, source, config_file)
                            observed = None
                            while time.monotonic() - started < 12:
                                if server.poll() is not None:
                                    raise RuntimeError("Private server stopped during the profile change.")
                                observed = limits()
                                if observed and observed.get("context") == observed.get("input") == context:
                                    break
                                time.sleep(.4)
                            matched = bool(observed and observed.get("context") == observed.get("input") == context)
                            written = json.loads(config_file.read_text(encoding="utf-8-sig"))
                            assert written["model"] == config["model"]
                            assert written["compaction"]["buffer"] == ("15%" if context == 131072 else "5%")
                            compaction = any(isinstance(url, str) and url.endswith("/plugins/compaction-64k/")
                                             for url in written.get("plugins", []))
                            if compaction != (context == 65536):
                                raise RuntimeError("The profile did not preserve the 64K-only compaction plugin scope.")
                            print(json.dumps({"pid": server.pid, "configured": context, "observed": observed,
                                              "matched": matched, "elapsed_seconds": time.monotonic() - started}), flush=True)
                            all_matched &= matched
                    finally:
                        mock.shutdown()
                        mock_thread.join()
                return int(not all_matched)
            finally:
                if server.poll() is None:
                    server.terminate()
                    server.wait(timeout=10)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("executable", type=Path)
    parser.add_argument("profile", type=Path)
    parser.add_argument("workspace", type=Path)
    parser.add_argument("--watchdog", type=Path, default=Path(__file__).resolve().parents[2] / "watchdog" / "Watch-OpenCode.ps1")
    args = parser.parse_args()
    raise SystemExit(verify(args.executable.resolve(strict=True), args.profile.resolve(strict=True),
                            args.workspace.resolve(strict=True), args.watchdog.resolve(strict=True)))
