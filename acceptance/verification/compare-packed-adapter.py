"""Compare the base and a local LoRA sidecar on the held-out coding fixtures."""

import argparse
import json
import os
import re
import secrets
import socket
import subprocess
import time
from pathlib import Path
from urllib.error import URLError
from urllib.request import Request, urlopen


def runner_environment(runner):
    backend = runner.parent / "cuda_v13" / "ggml-cuda.dll"
    if not backend.is_file():
        raise FileNotFoundError(backend)
    allowed = {"SYSTEMROOT", "WINDIR", "SYSTEMDRIVE", "TEMP", "TMP", "USERPROFILE", "PROGRAMDATA"}
    env = {key: value for key, value in os.environ.items() if key.upper() in allowed}
    env.update(
        PATH=os.pathsep.join((str(runner.parent), str(backend.parent), str(Path(os.environ["SystemRoot"]) / "System32"))),
        GGML_BACKEND_PATH=str(backend),
        CUDA_VISIBLE_DEVICES="0",
    )
    return env


def compare(args):
    source = Path(__file__).resolve().parent.parent / "held-out"
    args.output.mkdir(parents=True, exist_ok=False)
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        port = listener.getsockname()[1]
    key = secrets.token_hex(32)
    key_file = args.output / "runner.key"
    key_file.write_text(key + "\n", encoding="ascii")

    def request(path, data=None, timeout=30):
        headers = {"Authorization": f"Bearer {key}", "Content-Type": "application/json"}
        body = None if data is None else json.dumps(data).encode()
        api = Request(f"http://127.0.0.1:{port}/{path}", data=body, headers=headers)
        with urlopen(api, timeout=timeout) as reply:
            return json.load(reply)

    command = [
        str(args.runner), "--model", str(args.base), "--lora", str(args.adapter),
        "--lora-init-without-apply", "--api-key-file", str(key_file),
        "--host", "127.0.0.1", "--port", str(port), "--alias", "adapter-evaluation",
        "--offline", "--no-webui", "--jinja", "--no-context-shift",
        "--device", "CUDA0", "-ngl", "999", "-np", "1", "-c", str(args.context),
        "--flash-attn", "on", "--cache-type-k", "q8_0", "--cache-type-v", "q8_0",
        "--cache-ram", "256", "-b", "512", "-ub", "128", "--spec-type", "none",
        "--chat-template-kwargs", '{"enable_thinking":false}',
    ]
    runner = None
    try:
        with (args.output / "runner.log").open("wb") as log:
            runner = subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=log,
                                      stderr=subprocess.STDOUT, cwd=args.runner.parent,
                                      env=runner_environment(args.runner), creationflags=subprocess.CREATE_NO_WINDOW)
            deadline = time.monotonic() + 120
            while time.monotonic() < deadline:
                if runner.poll() is not None:
                    raise RuntimeError(f"Runner exited with code {runner.returncode}. See runner.log.")
                try:
                    if request("health", timeout=3)["status"] == "ok":
                        break
                except (URLError, TimeoutError):
                    time.sleep(1)
            else:
                raise TimeoutError("The runner did not become ready.")

            adapters = request("lora-adapters")
            if len(adapters) != 1 or adapters[0]["id"] != 0 or adapters[0]["scale"] != 0:
                raise RuntimeError("The adapter did not load in the expected disabled state.")
            props = request("props")
            if props["default_generation_settings"]["n_ctx"] != args.context:
                raise RuntimeError("The runner reported a different context size.")
            record = []
            for name in ("rollup", "job-queue", "time-windows"):
                prompt = (source / f"{name}-prompt.md").read_text(encoding="utf-8")
                seed = (source / f"{name}.mjs").read_text(encoding="utf-8")
                messages = [{"role": "user", "content": (
                    f"{prompt}\nCurrent module:\n```javascript\n{seed}\n```\n"
                    "Return only the complete revised module in one JavaScript code block."
                )}]
                for label, scale in (("base", 0), ("adapter", 1)):
                    request("lora-adapters", [{"id": 0, "scale": scale}])
                    if request("lora-adapters")[0]["scale"] != scale:
                        raise RuntimeError("The runner did not apply the requested LoRA scale.")
                    started = time.monotonic()
                    reply = request("v1/chat/completions", {
                        "model": "adapter-evaluation", "messages": messages, "temperature": 0,
                        "seed": 3407, "max_tokens": 640, "cache_prompt": False,
                    }, timeout=120)
                    elapsed = time.monotonic() - started
                    body = reply["choices"][0]["message"].get("content") or ""
                    target = args.output / f"{label}-{name}"
                    target.with_suffix(".json").write_text(json.dumps(reply, indent=2), encoding="utf-8")
                    block = re.fullmatch(r"\s*```(?:javascript|js|mjs)?\s*\n(.*?)\n```\s*", body, re.S)
                    target.with_suffix(".mjs").write_text(block.group(1) if block else body, encoding="utf-8")
                    record.append({
                        "task": name, "model": label, "wall_seconds": elapsed,
                        "timings": reply.get("timings"), "usage": reply.get("usage"),
                    })
                    print(f"{label} {name} generated", flush=True)
            (args.output / "comparison.json").write_text(json.dumps(record, indent=2), encoding="utf-8")
    finally:
        try:
            if runner is not None and runner.poll() is None:
                runner.terminate()
                runner.wait(timeout=20)
        finally:
            key_file.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("runner", "base", "adapter", "output"):
        parser.add_argument(name, type=Path)
    parser.add_argument("--context", type=int, choices=(4096, 65536, 131072), default=131072)
    compare(parser.parse_args())


if __name__ == "__main__":
    main()
