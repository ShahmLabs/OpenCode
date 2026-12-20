"""Run Mutator in a trusted disposable fixture using copies for worker inputs.

Name: mutator-copy-workers.py
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Manual
Trigger: Developer or acceptance runner
Dependencies: Python and the OpenCode workspace
Permissions: Local evaluator account
Inputs: mutator copy workers configuration and local workspace
Outputs: mutator copy workers results
Logging: Caller output and diagnostics
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: Creates or changes disposable test inputs and runs the verification workers.
Recovery: Discard the mutated copies and restore a clean fixture.
"""

import os
from pathlib import Path
import shutil
import signal
import subprocess

import tree_sitter_language_pack as pack
from mutator import workers
from mutator.cli import main


root = Path.cwd().resolve()
worker_root = root / "target" / "mutation-workers"
pack.configure(pack.PackConfig(cache_dir=os.environ["ACCEPTANCE_GRAMMAR_CACHE"]))


def copy_worker_input(destination: Path, source: Path) -> None:
    destination = destination.resolve()
    source = source.resolve(strict=True)
    if not destination.is_relative_to(worker_root) or not source.is_relative_to(root):
        raise ValueError("Mutation worker copy must stay within its fixture")

    destination.parent.mkdir(parents=True, exist_ok=True)
    if source.is_dir():
        shutil.copytree(source, destination)
    else:
        shutil.copy2(source, destination)


def terminate_windows_worker(pid: int, _signal: int) -> None:
    taskkill = Path(os.environ["SystemRoot"]) / "System32" / "taskkill.exe"
    subprocess.run(
        [str(taskkill), "/PID", str(pid), "/T", "/F"],
        capture_output=True,
        check=True,
        creationflags=subprocess.CREATE_NO_WINDOW,
        timeout=10,
    )


if __name__ == "__main__":
    workers.symlink = copy_worker_input
    if os.name == "nt":
        # Mutator uses the POSIX timeout branch after starting a worker.
        os.killpg = terminate_windows_worker
        signal.SIGKILL = signal.SIGTERM
    main()
