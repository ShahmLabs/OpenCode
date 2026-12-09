"""Install or revert the reviewed AWAC runtime recovery drain retry."""

import argparse
import ctypes
from hashlib import sha256
import json
from pathlib import Path
import sys


ROOT = Path(r"C:\Program Files\AWAC")
MODULE = ROOT / "state/runtime_recovery_r9.py"
LAUNCHER = ROOT / "Start-AWACController.ps1"
MODULE_PINS = (
    "AF6321E8EF73B2726747A5E4F5EFD1D803F4563710675FA5665FB4E656F1A80D",
    "758F5E6103458012947D8D8DB21607369F0E147A706349F75D5896946FAA32D6",
)
LAUNCHER_PINS = (
    "A0A885575697A046BD3B694DA03B2BA64A99889744F0F903293E7AFAE9980A1D",
    "8461FE19E0364638EC6F966DFF53995D3EB69E8C975DA2E658512EF309545985",
)


def digest(data):
    return sha256(data).hexdigest().upper()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("awac_candidate", type=Path)
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--apply", action="store_true")
    action.add_argument("--rollback", action="store_true")
    action.add_argument("--preview-rollback", action="store_true")
    args = parser.parse_args()
    sys.path.insert(0, str(args.awac_candidate.resolve(strict=True)))
    from activate_native_fenced import install_reviewed_controller_sources, installed, prepare_reviewed_controller_sources, wait_for
    from win_pipe import client

    earlier = 1 if args.rollback or args.preview_rollback else 0
    later = 1 - earlier
    original = MODULE.read_bytes()
    if digest(original) != MODULE_PINS[earlier]:
        raise RuntimeError("The installed recovery module differs from the reviewed source.")
    hunk = Path(__file__).with_name("awac-recovery-drain-retry.patch").read_bytes().splitlines()[3:]
    newline = b"\r\n" if b"\r\n" in original else b"\n"
    before = newline.join(line[1:] for line in hunk if line.startswith((b" ", b"-")))
    after = newline.join(line[1:] for line in hunk if line.startswith((b" ", b"+")))
    if earlier == 1:
        before, after = after, before
    if original.count(before) != 1:
        raise RuntimeError("The reviewed recovery hunk must match exactly once.")
    updated = original.replace(before, after)
    sources = [(MODULE, updated, MODULE_PINS[earlier], MODULE_PINS[later], 2)]
    prior, projected = prepare_reviewed_controller_sources(sources, LAUNCHER_PINS[earlier])
    if digest(projected[LAUNCHER]) != LAUNCHER_PINS[later]:
        raise RuntimeError("The projected launcher differs from the reviewed release.")
    print(json.dumps({
        "before": {path.name: digest(data) for path, data in prior.items()},
        "after": {path.name: digest(data) for path, data in projected.items()},
    }), flush=True)
    if not (args.apply or args.rollback):
        return
    if not ctypes.windll.shell32.IsUserAnAdmin():
        raise RuntimeError("Use an elevated PowerShell session for the deployment.")

    def require_mode(mode):
        if installed.pipe("status") != {"mode": mode, "target": None, "ready": True, "fault": False}:
            raise RuntimeError(f"AWAC has not committed ready {mode}.")

    def change_mode(mode):
        try:
            response = client("AWAC-Production", {"action": mode}, timeout=180)
        except TimeoutError:
            pass  # The authenticated transition can outlive its caller.
        else:
            if response.get("ok") is not True:
                raise RuntimeError(f"AWAC rejected {mode}.")
        wait_for(lambda: require_mode(mode), 150)

    require_mode("normal")
    change_mode("maintenance")
    try:
        gates = {"photoprism": True, "hevc": False,
                 "whisper": (ROOT / "state/gaming-whispersubs-pause.json").is_file()}
        suffix = "runtime-drain-retry-rollback" if args.rollback else "runtime-drain-retry"
        print(install_reviewed_controller_sources(sources, LAUNCHER_PINS[earlier], suffix, closed_gates=gates), flush=True)
    finally:
        wait_for(lambda: require_mode("maintenance"), 150)
        change_mode("normal")
    print("AWAC Normal mode verified.", flush=True)


if __name__ == "__main__":
    main()
