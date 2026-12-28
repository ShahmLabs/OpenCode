"""Summary: Check the combined AWAC gateway and its resource headroom.
Description: Require a reviewed launcher and both HEVC drain markers before testing long-context, vision, coding and small-model requests.
Name: VerifyAWACCombinedServing.py
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Manual Python evaluation on Windows
Trigger: Operator during a reviewed HEVC drain
Parameters: Required output directory, which must not already exist
Dependencies: Python, local AWAC gateway, compare-packed-adapter.py, Windows memory APIs and nvidia-smi
Permissions: Read the installed controller and HEVC state, call the local gateway and create the report directory
Inputs: Launcher digest, model inventory, drain requests and held-out test cases
Outputs: results.json, dedicated-vram.csv, windows-memory.csv and a JSON summary
Logging: Console diagnostics and files under the output directory
ExitCodes: 0 for a passing run, 1 for a failed check or uncaught exception and 2 for invalid arguments
SideEffects: Sends inference requests and samples GPU and host memory. Does not create drain markers.
Recovery: Keep partial evidence and verify the approved launcher, HEVC state and resident models before retrying.
Example: python -B VerifyAWACCombinedServing.py --help
"""

import argparse
from contextlib import ExitStack
import csv
import ctypes
import json
import os
from hashlib import sha256
from pathlib import Path
from runpy import run_path
import subprocess
import threading
import time
from urllib.request import ProxyHandler, Request, build_opener


MODEL = "DavidAU/Qwen3.8-27B-Turbo-Fable-Cold-Fusion:iq4_xs"
SMALL = "qwen3.5:4b-q4_K_M"
DIGEST = "b0ea21f0484288689102d58e3ac3f45528dd5b42441627b4cab1df027d6aa10b"
MTP_LAUNCHER_PIN = "6aaea11656a40240b9e03d2623fff41517f9817167e264d2f9a2520772e064e1"
ACQUISITION_RECOVERY_LAUNCHER_PIN = "eda24458cd662c557430bd8c11b5006054083eb9db67838568fa55441d3548de"
DEVICE_PROBE_RETRY_LAUNCHER_PIN = "a57e3161ee63416de7caaa9e950b73d536e58877798a505c651efd014568575e"
GATEWAY_CHALLENGE_RETRY_LAUNCHER_PIN = "4291b30ae6bb47a50fee44b4ec1ec3fee6b1f449e78ffa1d37470906a84be334"
HEVC_STATE = Path("D:/Services/HEVC/State")
LOCAL = build_opener(ProxyHandler({}))
CASES = run_path(str(Path(__file__).with_name("compare-packed-adapter.py")))


def request(path, body=None, timeout=30):
    data = None if body is None else json.dumps(body).encode()
    req = Request("http://127.0.0.1:11434/" + path, data=data,
                  headers={"Content-Type": "application/json"})
    with LOCAL.open(req, timeout=timeout) as response:
        return json.load(response)


def launcher_digest():
    launcher = Path(os.environ["ProgramFiles"]) / "HomeLab/AWAC/Controller/Start-AWACController.ps1"
    return sha256(launcher.read_bytes()).hexdigest()


def inventory():
    if launcher_digest() not in (MTP_LAUNCHER_PIN, ACQUISITION_RECOVERY_LAUNCHER_PIN,
                                 DEVICE_PROBE_RETRY_LAUNCHER_PIN, GATEWAY_CHALLENGE_RETRY_LAUNCHER_PIN):
        raise RuntimeError("The reviewed 128K MTP baseline is not installed.")
    if not all((HEVC_STATE / name).is_file() for name in
               ("CoordinatorStop.request", "MaintenanceDrain.request.json")):
        raise RuntimeError("Both HEVC drain requests must be present during 27B serving.")
    models = {row["name"]: row for row in request("api/ps")["models"]}
    large, small = models[MODEL], models[SMALL]
    if (large.get("digest") != DIGEST or large.get("device") != "CUDA0"
            or large.get("context_length") != 131072
            or not str(small.get("device")).startswith("Vulkan")
            or small.get("context_length") != 16384):
        raise RuntimeError("The expected 128K CUDA and independent 16K Intel runners must be resident.")
    return {name: {key: models[name].get(key) for key in
                   ("digest", "device", "context_length", "residency_epoch")} for name in (MODEL, SMALL)}


def chat(model, message, limit, timeout=120):
    return request("api/chat", {"model": model, "stream": False, "think": False,
                               "messages": [message],
                               "options": {"temperature": 0, "seed": 3407, "num_predict": limit}}, timeout)


def vision_request(path, body, timeout):
    if path != "v1/chat/completions":
        raise ValueError(f"Unexpected image-probe route {path}")
    text, images = [], []
    for part in body["messages"][0]["content"]:
        if part["type"] == "text":
            text.append(part["text"])
        else:
            images.append(part["image_url"]["url"].split(",", 1)[1])
    reply = chat(MODEL, {"role": "user", "content": "\n".join(text), "images": images},
                 body["max_tokens"], timeout)
    return {"choices": [{"message": reply["message"]}],
            "usage": {"prompt_tokens": reply.get("prompt_eval_count"),
                      "completion_tokens": reply.get("eval_count")}}


def sample_memory(output, stop):
    class PerformanceInfo(ctypes.Structure):
        _fields_ = [("length", ctypes.c_ulong)] + [
            (name, ctypes.c_size_t)
            for name in ("commit", "commit_limit", "commit_peak", "physical_total", "physical_available",
                         "system_cache", "kernel_total", "kernel_paged", "kernel_nonpaged", "page_size")
        ] + [(name, ctypes.c_ulong) for name in ("handles", "processes", "threads")]

    api = ctypes.WinDLL("psapi", use_last_error=True).GetPerformanceInfo
    api.argtypes = (ctypes.POINTER(PerformanceInfo), ctypes.c_ulong)
    api.restype = ctypes.c_int
    info = PerformanceInfo()
    with output.open("w", encoding="utf-8", newline="") as file:
        writer = csv.writer(file)
        writer.writerow(("epoch_seconds", "available_bytes", "committed_bytes"))
        while not stop.is_set():
            if not api(ctypes.byref(info), ctypes.sizeof(info)):
                raise ctypes.WinError(ctypes.get_last_error())
            writer.writerow((time.time(), info.physical_available * info.page_size, info.commit * info.page_size))
            file.flush()
            stop.wait(1)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    before = inventory()
    args.output.mkdir(parents=True, exist_ok=False)
    results = {"launcher_sha256": launcher_digest(), "inventory_before": before}
    system = Path(os.environ["SystemRoot"]) / "System32"
    gpu_output = args.output / "dedicated-vram.csv"
    ram_output = args.output / "windows-memory.csv"
    with ExitStack() as resources:
        samples = resources.enter_context(gpu_output.open("wb"))
        monitor = subprocess.Popen(
            [str(system / "nvidia-smi.exe"), "--query-gpu=memory.free", "--format=csv,noheader,nounits", "-lms", "1000"],
            stdout=samples, stderr=subprocess.STDOUT, creationflags=subprocess.CREATE_NO_WINDOW)
        resources.callback(monitor.wait, 10)
        resources.callback(monitor.terminate)
        stop = threading.Event()
        sampler = threading.Thread(target=sample_memory, args=(ram_output, stop))
        sampler.start()
        resources.callback(sampler.join, 10)
        resources.callback(stop.set)
        try:
            small = chat(SMALL, {"role": "user", "content": "Reply OK."}, 8)
            results["4b"] = small
            results["vision"] = CASES["evaluate_projector"](vision_request)
            print("Completed 4B and image probes.", flush=True)
            held_out = Path(__file__).resolve().parent.parent / "held-out"
            coding = (held_out / "job-queue-prompt.md").read_text(encoding="utf-8")
            seed = (held_out / "job-queue.mjs").read_text(encoding="utf-8")
            coding_reply = chat(MODEL, {"role": "user", "content": (
                f"{coding}\nCurrent module:\n```javascript\n{seed}\n```\n"
                "Return only the complete revised module in one JavaScript code block."
            )}, 640)
            results["coding"] = {
                "reply": coding_reply,
                "tokens_per_second": coding_reply["eval_count"] * 1e9 / coding_reply["eval_duration"],
            }
            print("Completed short coding probe.", flush=True)
            expected = {"manifest": "SABLE-5739", "module": "lib/renewal-clock.mjs", "limit": 173}

            def archive(count):
                rows = [f"Archive row {index}: sample {sha256(str(index).encode()).hexdigest()[:32]}."
                        for index in range(count)]
                for index, (field, value) in zip((count // 16, count // 2, count * 15 // 16), expected.items()):
                    rows[index] = f"Active deployment handoff field {field} = {json.dumps(value)}."
                return "\n".join([
                    "This is an archive of samples and three active deployment handoff fields.",
                    *rows,
                    'Return exactly one JSON object with the active fields "manifest", "module", and "limit".',
                ])

            calibrated = chat(MODEL, {"role": "user", "content": archive(256)}, 1)["prompt_eval_count"]
            if calibrated < 256:
                raise RuntimeError(f"Insufficient archive calibration: {calibrated} tokens")
            message = {"role": "user", "content": archive(256 * 117000 // calibrated)}
            for phase in ("long", "repeat_long"):
                started = time.monotonic()
                reply = chat(MODEL, message, 128, 450)
                elapsed = time.monotonic() - started
                try:
                    recalled = json.loads(reply["message"].get("content") or "")
                except json.JSONDecodeError:
                    recalled = None
                results[phase] = {"reply": reply, "wall_seconds": elapsed, "expected": expected,
                                  "recall_passed": recalled == expected,
                                  "tokens_per_second": reply["eval_count"] * 1e9 / reply["eval_duration"]}
                print(f"Completed {phase} recall probe.", flush=True)
            results["4b_after"] = chat(SMALL, {"role": "user", "content": "Reply OK."}, 8)
            results["inventory_after"] = inventory()
        finally:
            resources.close()
            values = [int(line) for line in gpu_output.read_text().splitlines() if line.strip().isdigit()]
            results["free_dedicated_mib_min"] = min(values, default=None)
            with ram_output.open(encoding="utf-8", newline="") as samples:
                memory = list(csv.DictReader(samples))
            if memory:
                results["available_ram_mib_min"] = min(int(row["available_bytes"]) for row in memory) / 1024**2
                results["commit_mib_max"] = max(int(row["committed_bytes"]) for row in memory) / 1024**2
            (args.output / "results.json").write_text(json.dumps(results, indent=2), encoding="utf-8")
    result = results["long"]
    print(json.dumps({"near_limit_input_tokens": result["reply"]["prompt_eval_count"],
                      "tokens_per_second": result["tokens_per_second"],
                      "recall_passed": result["recall_passed"],
                      "free_dedicated_mib_min": results["free_dedicated_mib_min"]}), flush=True)
    return not (before == results["inventory_after"]
                and all(reply.get("done") is True and reply.get("eval_count", 0) > 0
                        and reply["message"].get("content", "").strip().rstrip(".").lower() == "ok"
                        for reply in (small, results["4b_after"]))
                and all(item["passed"] for item in results["vision"])
                and all(item["recall_passed"] and 114688 <= item["reply"]["prompt_eval_count"] <= 122880
                        and item["tokens_per_second"] >= 40 for item in (result, results["repeat_long"]))
                and results["coding"]["tokens_per_second"] >= 40
                and results.get("available_ram_mib_min") is not None
                and (results["free_dedicated_mib_min"] or 0) >= 1024)


if __name__ == "__main__":
    raise SystemExit(main())
