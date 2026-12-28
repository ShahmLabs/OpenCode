"""Compare the base and a local LoRA sidecar on the held-out coding fixtures.

Name: compare-packed-adapter.py
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Manual
Trigger: Developer or acceptance runner
Dependencies: Python and the OpenCode workspace
Permissions: Local evaluator account
Inputs: packed adapter inputs and pinned reference data
Outputs: compare packed adapter results
Logging: Caller output and diagnostics
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: Reads model artifacts and reports comparison results.
Recovery: Preserve the failing output and repeat with the same inputs.
"""

import argparse
import base64
import json
import os
import re
import secrets
import shutil
import socket
import struct
import subprocess
import time
import zlib
from hashlib import file_digest, sha256
from pathlib import Path
from urllib.error import URLError
from urllib.request import Request, urlopen


def runner_environment(runner, cuda_cache=None):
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
    if cuda_cache is not None:
        env.update(CUDA_CACHE_PATH=str(cuda_cache), CUDA_CACHE_MAXSIZE="1073741824")
    return env


def evaluate_tool_cases(request, fixtures):
    results = []
    for case in fixtures["cases"]:
        messages = [{"role": "user", "content": case["prompt"]}]
        payload = {
            "model": "adapter-evaluation", "messages": messages, "tools": fixtures["tools"],
            "temperature": 0, "seed": 3407, "max_tokens": 256, "cache_prompt": False,
        }
        first = request("v1/chat/completions", payload, timeout=120)
        message = first["choices"][0]["message"]
        calls = message.get("tool_calls") or []
        matching_call = False
        if len(calls) == 1:
            function = calls[0]["function"]
            try:
                arguments = json.loads(function["arguments"])
            except json.JSONDecodeError:
                arguments = None
            matching_call = function["name"] == case["function"] and arguments == case["arguments"]
        result = {"id": case["id"], "messages": messages, "first": first, "matching_call": matching_call, "passed": False}
        if matching_call:
            messages.extend((message, {
                "role": "tool", "tool_call_id": calls[0]["id"],
                "content": json.dumps(case["result"]),
            }))
            second = request("v1/chat/completions", payload, timeout=120)
            final = second["choices"][0]["message"]
            try:
                answer = json.loads(final.get("content") or "")
            except json.JSONDecodeError:
                answer = None
            result.update(second=second, passed=not final.get("tool_calls") and answer == case["expected"])
        results.append(result)
    return results


def evaluate_long_context(request):
    expected = {"manifest": "SABLE-5739", "module": "lib/renewal-clock.mjs", "limit": 173}

    def archive(count):
        records = [f"Archive row {index}: sample {sha256(str(index).encode()).hexdigest()[:32]}."
                   for index in range(count)]
        for index, (field, value) in zip((count // 16, count // 2, count * 15 // 16), expected.items()):
            records[index] = f"Active deployment handoff field {field} = {json.dumps(value)}."
        return "\n".join([
            "This is an archive of samples and three active deployment handoff fields.",
            *records,
            'Return exactly one JSON object with the active fields "manifest", "module", and "limit".',
        ])

    def token_count(prompt):
        return len(request("tokenize", {"content": prompt, "parse_special": False})["tokens"])

    target = 117000
    sample_tokens = token_count(archive(256))
    if sample_tokens < 256:
        raise RuntimeError(f"The long-context calibration returned only {sample_tokens} tokens.")
    count = 256 * target // sample_tokens
    prompt = archive(count)
    measured = token_count(prompt)
    if not 114688 <= measured <= 122880:
        prompt = archive(count * target // measured)
        measured = token_count(prompt)
    if not 114688 <= measured <= 122880:
        raise RuntimeError(f"The long-context fixture tokenized to {measured} tokens.")

    started = time.monotonic()
    reply = request("v1/chat/completions", {
        "model": "adapter-evaluation", "messages": [{"role": "user", "content": prompt}],
        "temperature": 0, "seed": 3407, "max_tokens": 128, "cache_prompt": False,
    }, timeout=450)
    elapsed = time.monotonic() - started
    prompt_tokens = reply["usage"]["prompt_tokens"]
    input_verified = measured <= prompt_tokens <= measured + 512
    try:
        actual = json.loads(reply["choices"][0]["message"].get("content") or "")
    except json.JSONDecodeError:
        actual = None
    return {"expected": expected, "actual": actual, "passed": input_verified and actual == expected,
            "wall_seconds": elapsed, "tokenized_input": measured, "input_verified": input_verified, "reply": reply}


def evaluate_prompt_cache(request):
    records = []
    for batch in "ABCAA":
        expected = f"READY-{batch}"
        rows = [f"Batch {batch} | item {i:04d} | warehouse fixture | count {i % 29:02d} | reviewed"
                for i in range(480)]
        prompt = "\n".join([*rows, f"Reply exactly with {expected} and nothing else."])
        reply = request("v1/chat/completions", {
            "model": "adapter-evaluation", "messages": [{"role": "user", "content": prompt}],
            "temperature": 0, "seed": 21, "max_tokens": 24, "cache_prompt": True,
        }, timeout=120)
        if (reply["choices"][0]["message"].get("content") or "").strip() != expected:
            raise RuntimeError(f"The request for batch {batch} did not return its expected reply.")
        records.append({"batch": batch, "reply": reply})
    return records


def evaluate_projector(request):
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    side = 448
    pixels = (b"\x00" + b"\x00\x00\xff" * side) * side
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", side, side, 8, 2, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(pixels)) + chunk(b"IEND", b"")
    image = "data:image/png;base64," + base64.b64encode(png).decode("ascii")
    payload = {
        "model": "adapter-evaluation", "temperature": 0, "seed": 3407, "max_tokens": 24,
        "cache_prompt": False, "messages": [{"role": "user", "content": [
            {"type": "image_url", "image_url": {"url": image}},
            {"type": "text", "text": "What is the dominant color in this image? Answer in one word."},
        ]}],
    }
    results = []
    for _ in range(2):
        started = time.monotonic()
        reply = request("v1/chat/completions", payload, timeout=120)
        elapsed = time.monotonic() - started
        answer = (reply["choices"][0]["message"].get("content") or "").strip().rstrip(".").lower()
        results.append({"passed": answer == "blue", "answer": answer, "wall_seconds": elapsed,
                        "timings": reply.get("timings"), "usage": reply.get("usage")})
    return results


def evaluate_coding_cases(request, output, label, model, mtp, workflow_coding):
    source = Path(__file__).resolve().parent.parent / "held-out"
    cases = [(name, "mjs", None) for name in ("rollup", "job-queue", "time-windows")]
    if workflow_coding:
        cases += [(name, extension, seed) for name, extension in
                  (("material-ledger", "mjs"), ("retry_window", "py")) for seed in (3407, 6043)]
    records = []
    for name, extension, seed in cases:
        prompt = (source / f"{name}-prompt.md").read_text(encoding="utf-8")
        starter = (source / f"{name}.{extension}").read_text(encoding="utf-8")
        language = "python" if extension == "py" else "javascript"
        content = f"{prompt}\nCurrent module:\n```{language}\n{starter}\n```\n"
        if seed is None:
            content += "Return only the complete revised module in one JavaScript code block."
        started = time.monotonic()
        reply = request("v1/chat/completions", {
            "model": "adapter-evaluation", "messages": [{"role": "user", "content": content}], "temperature": 0,
            "seed": seed or 3407, "max_tokens": 1200 if seed is not None else 640, "cache_prompt": False,
        }, timeout=120)
        elapsed = time.monotonic() - started
        body = reply["choices"][0]["message"].get("content") or ""
        filename = f"{label}-{name}" if seed is None else f"{label}-{name}-seed{seed}"
        target = output / filename
        target.with_suffix(".json").write_text(json.dumps(reply, indent=2), encoding="utf-8")
        fence = "python|py" if extension == "py" else "javascript|js|mjs"
        block = re.fullmatch(rf"\s*```(?:{fence})?\s*\n(.*?)\n```\s*", body, re.S)
        target.with_suffix(f".{extension}").write_text(block.group(1) if block else body, encoding="utf-8")
        record = {"task": name, "model": model, "mtp": mtp, "wall_seconds": elapsed,
                  "timings": reply.get("timings"), "usage": reply.get("usage")}
        if seed is not None:
            record.update(seed=seed, prompt_sha256=sha256(content.encode("utf-8")).hexdigest())
        records.append(record)
        print(f"{filename} generated", flush=True)
    return records


def run_case(args, model, *, mtp=False, projector_device=None, cuda_cache=None, prompt_cache_mib=256):
    label = f"{model}-mtp" if mtp else model
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        port = listener.getsockname()[1]
    key = secrets.token_hex(32)
    key_file = args.output / f"{label}-runner.key"
    key_file.write_text(key + "\n", encoding="ascii")

    def request(path, data=None, timeout=30):
        headers = {"Authorization": f"Bearer {key}", "Content-Type": "application/json"}
        body = None if data is None else json.dumps(data).encode()
        api = Request(f"http://127.0.0.1:{port}/{path}", data=body, headers=headers)
        with urlopen(api, timeout=timeout) as reply:
            return json.load(reply)

    production_context = (args.compare_mtp or args.mtp_only) and args.context == 131072
    kv_type = "q4_0" if production_context else "q8_0"
    microbatch = 128
    command = [
        str(args.runner), "--model", str(args.base), "--api-key-file", str(key_file),
        "--host", "127.0.0.1", "--port", str(port), "--alias", "adapter-evaluation",
        "--offline", "--no-webui", "--jinja", "--no-context-shift",
        "--device", "CUDA0", "-ngl", "999", "-np", "1", "-c", str(args.context),
        "--flash-attn", "on", "--cache-type-k", kv_type, "--cache-type-v", kv_type,
        "--cache-ram", str(prompt_cache_mib), "-b", "512", "-ub", str(microbatch),
        "--spec-type", "draft-mtp" if mtp else "none",
        "--reasoning", "off",
    ]
    if production_context:
        command.extend(("--ctx-checkpoints", "8"))
    if projector_device:
        command.extend(("--mmproj", str(args.projector), "--mmproj-device", projector_device,
                        "--load-mode", "dio", "--no-host", "--override-tensor", r"^token_embd\.weight$=CUDA0"))
        if not mtp:
            command.extend(("--log-verbosity", "4"))
    if mtp:
        command.extend(("--spec-draft-n-max", "4", "--spec-draft-backend-sampling", "--log-verbosity", "4"))
        if args.draft_kv:
            command.extend(("--spec-draft-type-k", args.draft_kv, "--spec-draft-type-v", args.draft_kv))
        if args.draft_microbatch:
            command.extend(("--spec-draft-n-ubatch", str(args.draft_microbatch)))
    if model == "adapter":
        command.extend(("--lora", str(args.adapter)))
    runner = None
    try:
        with (args.output / f"{label}-runner.log").open("wb") as log:
            runner = subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=log,
                                      stderr=subprocess.STDOUT, cwd=args.runner.parent,
                                      env=runner_environment(args.runner, cuda_cache),
                                      creationflags=subprocess.CREATE_NO_WINDOW)
            deadline = time.monotonic() + 120
            while time.monotonic() < deadline:
                if runner.poll() is not None:
                    raise RuntimeError(f"Runner exited with code {runner.returncode}. See {label}-runner.log.")
                try:
                    if request("health", timeout=3)["status"] == "ok":
                        break
                except (URLError, TimeoutError):
                    time.sleep(1)
            else:
                raise TimeoutError("The runner did not become ready.")

            adapters = request("lora-adapters")
            (args.output / f"{label}-adapters.json").write_text(json.dumps(adapters, indent=2), encoding="utf-8")
            if model == "base" and adapters:
                raise RuntimeError("The base run unexpectedly loaded an adapter.")
            if model == "adapter" and (
                len(adapters) != 1 or adapters[0]["scale"] != 1
                or Path(adapters[0]["path"]).resolve() != args.adapter.resolve()
            ):
                raise RuntimeError("The runner did not confirm the requested adapter at scale one.")
            props = request("props")
            if props["default_generation_settings"]["n_ctx"] != args.context:
                raise RuntimeError("The runner reported a different context size.")
            startup_log = (args.output / f"{label}-runner.log").read_text(encoding="utf-8", errors="replace")
            if ("adding speculative implementation 'draft-mtp'" in startup_log) != mtp:
                raise RuntimeError("The runner did not confirm the requested MTP mode.")
            if projector_device:
                expected_device = "CPU" if projector_device == "none" else projector_device
                if f"mtmd_subcontext: using {expected_device} backend" not in startup_log:
                    raise RuntimeError("The runner did not confirm the requested projector device.")
            if args.draft_kv:
                draft_log = startup_log.partition("creating MTP draft context")[2]
                if not re.search(rf"K \({args.draft_kv}\):[^\n]*V \({args.draft_kv}\):", draft_log):
                    raise RuntimeError("The runner did not confirm the requested draft KV type.")
                if args.draft_microbatch and not re.search(rf"n_ubatch\s*=\s*{args.draft_microbatch}\s*$", draft_log, re.MULTILINE):
                    raise RuntimeError("The runner did not confirm the requested draft microbatch.")
            gpu = subprocess.run(
                ["nvidia-smi", "--query-gpu=memory.used,memory.free", "--format=csv,noheader,nounits"],
                capture_output=True, text=True, check=True, timeout=10, creationflags=subprocess.CREATE_NO_WINDOW,
            )
            used, free = (int(value) for value in gpu.stdout.strip().split(","))
            (args.output / f"{label}-ready.json").write_text(json.dumps({
                "context": args.context, "kv_type": kv_type, "microbatch": microbatch,
                "draft_kv_type": (args.draft_kv or "f16") if mtp else None,
                "draft_microbatch": (args.draft_microbatch or microbatch) if mtp else None,
                "device_used_mib": used, "device_free_mib": free,
            }, indent=2), encoding="utf-8")
            if production_context and free < 1024:
                raise RuntimeError(f"The benchmark runner left {free} MiB free. At least 1024 MiB is required.")
            if args.compare_prompt_cache:
                if f"prompt cache is enabled, size limit: {prompt_cache_mib} MiB" not in startup_log:
                    raise RuntimeError("The runner did not confirm the requested prompt cache size.")
                result = {"cache_mib": prompt_cache_mib, "requests": evaluate_prompt_cache(request)}
                path = args.output / "prompt-cache.json"
                path.write_text(json.dumps(result, indent=2), encoding="utf-8")
                result["near_limit"] = evaluate_long_context(request)
                path.write_text(json.dumps(result, indent=2), encoding="utf-8")
                if not result["near_limit"]["passed"]:
                    raise RuntimeError("The near-limit recall check failed.")
                return []
            if projector_device:
                vision = evaluate_projector(request)
                (args.output / "vision.json").write_text(json.dumps(vision, indent=2), encoding="utf-8")
                print(f"Projector {projector_device}: {sum(case['passed'] for case in vision)}/{len(vision)} image checks", flush=True)
                if not args.validate_projector_cache:
                    return []
            record = evaluate_coding_cases(request, args.output, label, model, mtp, args.workflow_coding)
            if args.tool_fixtures:
                fixtures = json.loads(args.tool_fixtures.read_text(encoding="utf-8"))
                tool_results = evaluate_tool_cases(request, fixtures)
                (args.output / f"{label}-tool-use.json").write_text(
                    json.dumps(tool_results, indent=2), encoding="utf-8",
                )
            if production_context and not args.short_mtp_comparison:
                long_result = evaluate_long_context(request)
                (args.output / f"{label}-long-context.json").write_text(
                    json.dumps(long_result, indent=2), encoding="utf-8",
                )
                print(f"{label} long-context recall passed={long_result['passed']}", flush=True)
            return record
    finally:
        try:
            if runner is not None and runner.poll() is None:
                runner.terminate()
                runner.wait(timeout=20)
        finally:
            key_file.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("runner", "base"):
        parser.add_argument(name, type=Path)
    parser.add_argument("adapter", type=Path, nargs="?")
    parser.add_argument("output", type=Path)
    parser.add_argument("--context", type=int, choices=(4096, 65536, 131072), default=131072)
    parser.add_argument("--tool-fixtures", type=Path)
    parser.add_argument("--workflow-coding", action="store_true", help="Also run the matched JavaScript and Python cases at two seeds.")
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--compare-mtp", action="store_true", help="Also run both models with native MTP speculation.")
    modes.add_argument("--mtp-only", action="store_true", help="Run just the native MTP arms after completed controls.")
    parser.add_argument("--short-mtp-comparison", action="store_true", help="Keep the 128K MTP profile and omit the separate near-limit request.")
    parser.add_argument("--draft-kv", choices=("q8_0", "q4_0"), help="Test the base MTP draft cache only.")
    parser.add_argument("--draft-microbatch", type=int, help="Set the draft context's physical batch size (1–128).")
    parser.add_argument("--projector", type=Path, help="Compare GPU and CPU placement of the pinned 128K projector.")
    parser.add_argument("--projector-without-mtp", action="store_true", help="Run the matched projector control without speculation.")
    parser.add_argument("--projector-cache-seed", type=Path, help="Compare an empty CUDA cache against a local cache copy.")
    parser.add_argument("--validate-projector-cache", type=Path, help="Run vision and held-out tasks after a fresh start with a saved MTP cache.")
    parser.add_argument("--compare-prompt-cache", type=Path, help="Compare 256 and 768 MiB using a private copy of the seeded CUDA cache.")
    args = parser.parse_args()
    if args.workflow_coding and (not args.mtp_only or args.context != 131072 or args.draft_kv or args.projector or args.compare_prompt_cache):
        parser.error("--workflow-coding requires two text-only 128K MTP arms with the default draft cache")
    if args.short_mtp_comparison and (not args.mtp_only or args.context != 131072 or args.draft_kv or args.projector):
        parser.error("--short-mtp-comparison requires two text-only 128K MTP arms with the default F16 draft cache")
    if args.compare_prompt_cache:
        if (args.adapter or not args.projector or not args.mtp_only or args.context != 131072 or args.draft_kv
                or args.projector_without_mtp or args.projector_cache_seed or args.validate_projector_cache):
            parser.error("--compare-prompt-cache requires the base-only 128K MTP projector profile")
    elif args.adapter is None:
        parser.error("an adapter is required outside the base-only prompt-cache comparison")
    if args.draft_kv and not args.mtp_only:
        parser.error("--draft-kv requires --mtp-only")
    if args.draft_microbatch is not None and (not args.draft_kv or not 1 <= args.draft_microbatch <= 128):
        parser.error("--draft-microbatch requires --draft-kv and a value from 1 to 128")
    if args.projector and (not args.mtp_only or args.context != 131072 or args.draft_kv):
        parser.error("--projector requires 128K --mtp-only with the default F16 draft cache")
    if args.projector_without_mtp and not args.projector:
        parser.error("--projector-without-mtp requires --projector")
    if args.projector_cache_seed and not args.projector:
        parser.error("--projector-cache-seed requires --projector")
    if args.validate_projector_cache and (not args.projector or args.projector_cache_seed or args.projector_without_mtp):
        parser.error("--validate-projector-cache requires just the MTP projector profile")
    args.output.mkdir(parents=True, exist_ok=False)
    if args.projector_cache_seed or args.validate_projector_cache or args.compare_prompt_cache:
        seed = args.projector_cache_seed or args.validate_projector_cache or args.compare_prompt_cache
        entries = [seed, *seed.rglob("*")]
        if any(path.is_symlink() or path.is_junction() for path in entries):
            raise RuntimeError("CUDA cache snapshots require an ordinary directory tree.")
        seed_files = [path for path in entries if path.is_file()]
        if not seed_files:
            raise RuntimeError("The source CUDA cache is empty.")
        output = args.output
        if args.compare_prompt_cache:
            arms = ("prompt-cache-256", "prompt-cache-768")
        else:
            arms = ("seeded-cache",) if args.validate_projector_cache else ("empty-cache", "seeded-cache")
        for name in arms:
            args.output = output / name
            args.output.mkdir()
            cache = args.output / "cuda-cache"
            if name == "seeded-cache" or args.compare_prompt_cache:
                shutil.copytree(seed, cache)
            else:
                cache.mkdir()
            files = {}
            for path in sorted(cache.rglob("*")):
                if path.is_file():
                    with path.open("rb") as handle:
                        files[path.relative_to(cache).as_posix()] = file_digest(handle, "sha256").hexdigest()
            record = {"initial_files": files}
            (args.output / "cache.json").write_text(json.dumps(record, indent=2), encoding="utf-8")
            records = run_case(args, "base", mtp=not args.projector_without_mtp, projector_device="none",
                               cuda_cache=cache, prompt_cache_mib=768 if name == "prompt-cache-768" else 256)
            if args.validate_projector_cache:
                (args.output / "comparison-mtp.json").write_text(json.dumps(records, indent=2), encoding="utf-8")
        return
    if args.projector:
        output = args.output
        for name, device in (("projector-cuda", "CUDA0"), ("projector-cpu", "none")):
            args.output = output / name
            args.output.mkdir()
            run_case(args, "base", mtp=not args.projector_without_mtp, projector_device=device)
        return
    if not args.mtp_only:
        records = run_case(args, "base") + run_case(args, "adapter")
        (args.output / "comparison.json").write_text(json.dumps(records, indent=2), encoding="utf-8")
    if args.compare_mtp or args.mtp_only:
        mtp_records = run_case(args, "base", mtp=True)
        if not args.draft_kv:
            mtp_records += run_case(args, "adapter", mtp=True)
        (args.output / "comparison-mtp.json").write_text(json.dumps(mtp_records, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
