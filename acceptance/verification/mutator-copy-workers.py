"""Run Mutator in a trusted disposable fixture using copies for worker inputs."""

import os
from pathlib import Path
import shutil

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


if __name__ == "__main__":
    workers.symlink = copy_worker_input
    main()
