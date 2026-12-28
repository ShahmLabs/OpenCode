"""Check local titles and manual renames on the installed OpenCode server.

Name: verify-deferred-titles.py
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Manual
Trigger: Developer or acceptance runner
Dependencies: Python and the OpenCode workspace
Permissions: Local evaluator account
Inputs: verify deferred titles configuration and local workspace
Outputs: verify deferred titles results
Logging: Caller output and diagnostics
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: Runs the local check and may create evidence in the evaluation workspace.
Recovery: Preserve the failing output and repeat with the same inputs.
"""

import argparse
import json
import os
import secrets
import socket
import subprocess
import tempfile
import time
from base64 import b64encode
from pathlib import Path
from urllib.request import ProxyHandler, Request, build_opener


LOCAL = Path(os.environ["LOCALAPPDATA"]) / "OpenCode-Local27B"
CLI = LOCAL / "node_modules/@opencode/cli-windows-x64-baseline/bin/opencode.exe"
CANDIDATE = Path(__file__).resolve().parents[2] / "plugins/deferred-title/index.js"
OBSERVER = """
import { appendFileSync } from "node:fs";
const record = (kind, id) => appendFileSync(process.env.TITLE_TEST_EVENTS,
  JSON.stringify({kind, id, at: Date.now()}) + "\\n");
export default {id:"title-order-observer", async setup(ctx) {
  record("setup", null);
  await ctx.session.hook("title", e => record("title-hook", e.sessionID));
  await ctx.session.hook("context", e => record("context-hook", e.sessionID));
  await ctx.session.hook("model.request", e => record(e.kind, e.sessionID));
  await ctx.session.hook("http.request", async e => {
    record("provider-" + e.kind, e.sessionID);
    if (!process.env.TITLE_TEST_ISOLATED) return;
    await new Promise(resolve => setTimeout(resolve, e.kind === "primary" ? 800 : 20));
    const content = e.kind === "primary" ? "ORBIT-74" : "Warehouse Inventory Control";
    const chunk = { id: e.sessionID, object: "chat.completion.chunk", model: e.model.id,
      created: Math.floor(Date.now()/1000), choices: [{ index:0, delta:{ role:"assistant",content }, finish_reason:"stop" }] };
    e.response = new Response("data: "+JSON.stringify(chunk)+"\\n\\ndata: [DONE]\\n\\n",
      {headers:{"Content-Type":"text/event-stream"}});
  }, {providerID:"ollama"});
  const controller = new AbortController();
  void (async () => {
    for await (const e of ctx.event.subscribe({
      types:["session.execution.succeeded", "session.text.ended", "session.renamed"],
      signal:controller.signal,
    })) record(e.type, e.data.sessionID);
  })().catch(() => {});
  return () => controller.abort();
}};
"""


def read_events(path):
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]


def run_arm(root, config, production, candidate, executable):
    root.mkdir()
    workspace = root / "workspace"
    workspace.mkdir()
    provider = {"package": "@opencode/ai/providers/openai-compatible", **production["providers"]["ollama"]}
    (config / "opencode.json").write_text(json.dumps({
        "model": production["model"],
        "providers": {"ollama": provider},
        "plugins": [CANDIDATE.parent.as_uri() + "/"] if candidate else [],
        "permissions": [{"action":"*", "resource":"*", "effect":"deny"}],
    }), encoding="utf-8")
    with socket.socket() as reservation:
        reservation.bind(("127.0.0.1", 0))
        port = reservation.getsockname()[1]
    password = secrets.token_urlsafe(24)
    auth = "Basic " + b64encode(f"opencode:{password}".encode()).decode()
    client = build_opener(ProxyHandler({}))
    events = root / "events.jsonl"
    env = dict(os.environ, XDG_CONFIG_HOME=str(config.parent), XDG_DATA_HOME=str(root / "data"),
               XDG_STATE_HOME=str(root / "state"), XDG_CACHE_HOME=str(root / "cache"),
               OPENCODE_DB=str(root / "session.db"), OPENCODE_SERVER_USERNAME="opencode",
               OPENCODE_SERVER_PASSWORD=password, TITLE_TEST_EVENTS=str(events),
               DO_NOT_TRACK="1", npm_config_offline="true")

    def request(route, body=None, timeout=45, method=None):
        data = json.dumps(body).encode() if body is not None else None
        req = Request(f"http://127.0.0.1:{port}{route}", data=data, method=method,
                      headers={"Authorization":auth, "Content-Type":"application/json"})
        with client.open(req, timeout=timeout) as response:
            raw = response.read()
            return json.loads(raw) if raw else None

    with (root / "server.log").open("wb") as log:
        server = subprocess.Popen([str(executable), "serve", "--hostname", "127.0.0.1", "--port", str(port)],
                                  cwd=workspace, env=env, stdout=log, stderr=log,
                                  creationflags=subprocess.CREATE_NO_WINDOW)
        try:
            for attempt in range(50):
                try:
                    request("/api/info", timeout=2)
                    break
                except OSError:
                    if server.poll() is not None or attempt == 49:
                        raise
                    time.sleep(.2)
            rows = []
            cases = [(None, None), ("Manual inventory title", None), (None, "Renamed during response")]
            for given, rename in (cases if candidate else cases[:1]):
                created = request("/api/session", {"title": given} if given else {})
                sid = (created.get("data") or created)["id"]
                prompt = "Topic: Warehouse inventory reconciliation. Reply with exactly ORBIT-74."
                request(f"/api/session/{sid}/prompt", {"text": prompt})
                if rename:
                    deadline = time.monotonic() + 5
                    while not any(event["id"] == sid and event["kind"] == "title-hook"
                                  for event in read_events(events)):
                        if time.monotonic() >= deadline:
                            raise RuntimeError("The deferred title did not start")
                        time.sleep(.025)
                    request(f"/api/session/{sid}", {"title": rename}, method="PATCH")
                if candidate and given is None and not rename:
                    request(f"/api/experimental/session/{sid}/wait", {})
                    saved = request(f"/api/session/{sid}")
                    initial = (saved.get("data") or saved).get("title")
                    deadline = time.monotonic() + 8
                    while (not initial or initial.startswith("New ")) and time.monotonic() < deadline:
                        time.sleep(.2)
                        saved = request(f"/api/session/{sid}")
                        initial = (saved.get("data") or saved).get("title")
                    assert initial and any(word in initial.lower() for word in ("warehouse", "inventory", "stock")), initial
                    request(f"/api/session/{sid}/prompt", {"text": "Check the stock count. Reply only ORBIT-74."})
                    # Desktop regenerates with an empty title, including during an active turn.
                    request(f"/api/session/{sid}", {"title": ""}, method="PATCH")
                request(f"/api/experimental/session/{sid}/wait", {})
                deadline = time.monotonic() + 12
                while True:
                    saved = request(f"/api/session/{sid}")
                    title = (saved.get("data") or saved).get("title")
                    if title or time.monotonic() >= deadline:
                        break
                    time.sleep(.2)
                if rename:
                    time.sleep(3)
                    saved = request(f"/api/session/{sid}")
                    title = (saved.get("data") or saved).get("title")
                if candidate and not given and not rename:
                    assert title and title != initial, (initial, title)
                transcript = request(f"/api/experimental/session/{sid}/export")
                transcript = transcript.get("data") or transcript
                answer = "".join(part["text"] for message in transcript["messages"]
                                 if message["type"] == "assistant"
                                 for part in message["content"] if part["type"] == "text")
                completed = [event for event in read_events(events) if event["id"] == sid]
                row = {"candidate":candidate, "manual":given or rename, "title":title,
                       "answer": answer.strip(),
                       "events": completed}
                print(json.dumps(row), flush=True)
                rows.append(row)
            return rows
        finally:
            server.terminate()
            server.wait(timeout=10)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--opencode-executable", type=Path, default=CLI)
    executable = parser.parse_args().opencode_executable.resolve(strict=True)
    production = json.loads((LOCAL / "config/opencode/opencode.json").read_text(encoding="utf-8-sig"))
    with tempfile.TemporaryDirectory(prefix="opencode-deferred-title-") as directory:
        root = Path(directory)
        config = root / "config/opencode"
        (config / "plugins").mkdir(parents=True)
        (config / "plugins/00-observer.js").write_text(OBSERVER, encoding="utf-8")
        control = run_arm(root / "control", config, production, False, executable)[0]
        automatic, manual, renamed = run_arm(root / "candidate", config, production, True, executable)
        for row in (control, manual, renamed):
            assert row["answer"] == "ORBIT-74" and row["title"], row
        assert automatic["answer"] == "ORBIT-74ORBIT-74", automatic
        for row in (manual, renamed):
            assert row["title"] == row["manual"], row
        for row in (automatic, manual, renamed):
            assert not any(event["kind"] == "provider-title" for event in row["events"]), row
        baseline = {event["kind"]: event["at"] for event in control["events"]}
        assert baseline["provider-title"] < baseline["session.text.ended"], control
        assert any(word in automatic["title"].lower() for word in ("stock", "warehouse", "inventory")), automatic
        expected = {event["kind"]: event["at"] for event in automatic["events"]}
        assert sum(event["kind"] == "title-hook" for event in automatic["events"]) == 2, automatic
        assert "session.renamed" in expected and "session.text.ended" in expected, automatic
