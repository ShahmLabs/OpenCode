"""Install or revert reviewed AWAC fixes in a drained Maintenance cycle."""

import argparse
import ctypes
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory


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
RENEWAL_PINS = (
    "EF54286E148E2E9055E3EE24C578F1E4906313026A8111C8E3ADB13361262315",
    "87774916E43457CACEE131A06A9CE0859EC45B2C66D424D40EB912879EF99563",
)
RENEWAL_LAUNCHER_PINS = (
    LAUNCHER_PINS[1],
    "16F18AA72CD45130D03F82FB92B25089C2712E3F9EA175B8855C547700E3D3F9",
)
INVENTORY_PINS = (
    "B86BD1275F4098049B07C6A2A51DC813BC1E10BEB722179095878F3A5F65CBC8",
    "F24F41762B9225BB1E968C739785289A03C1BDE0EDBFAEA622834F337FA5A908",
)
INVENTORY_LAUNCHER_PINS = (
    RENEWAL_LAUNCHER_PINS[1],
    "63817A7BCAE9D105E38D1DCA536D111D8DB149F8C3CA295E40B3B5E48B8D4267",
)
VRAM_RESERVE_PINS = (
    "E6854D20E59450361144436165C154671B70D2E2EEB877D40902AEA835389106",
    "509236607B01E7831DAD0A802A3220B61223EDDC6FE7E0F032EAEB0AEC728241",
)
VRAM_RESERVE_LAUNCHER_PINS = (
    INVENTORY_LAUNCHER_PINS[1],
    "84FEF887B11BFDA22F4956CEC0E8BE875A55976526831F282828B096CC7B5622",
)
MICROBATCH_128_PINS = (
    "807948D66F725144CF2C2E60453126C50C95B65FEF587A59F0F7D2EE087D975F",
    "A157DA52339C58F2A6E7FCD6A9AA8C5E97795DD9DE0C9034145167637B888CDD",
)
MICROBATCH_128_LAUNCHER_PINS = (
    VRAM_RESERVE_LAUNCHER_PINS[1],
    "349BDAD51611EEDDE9CDB0E516EFCE1514103DFCC3C20F04B8B19F67EEBCC3E2",
)


def digest(data):
    return sha256(data).hexdigest().upper()


def project_patch(original, rollback, source_name, change):
    patch = Path(__file__).resolve().with_name(f"awac-{change}.patch")
    command = ["git", "-c", "core.autocrlf=false", "apply"]
    if rollback:
        command.append("--reverse")
    with TemporaryDirectory(prefix="awac-runtime-") as directory:
        source = Path(directory) / source_name
        source.write_bytes(original.replace(b"\r\n", b"\n"))
        subprocess.run([*command, str(patch)], cwd=directory, check=True, creationflags=subprocess.CREATE_NO_WINDOW)
        result = source.read_bytes()
        return result.replace(b"\n", b"\r\n") if b"\r\n" in original else result


def project_drain_retry(original, rollback):
    hunk = Path(__file__).with_name("awac-recovery-drain-retry.patch").read_bytes().splitlines()[3:]
    newline = b"\r\n" if b"\r\n" in original else b"\n"
    before = newline.join(line[1:] for line in hunk if line.startswith((b" ", b"-")))
    after = newline.join(line[1:] for line in hunk if line.startswith((b" ", b"+")))
    if rollback:
        before, after = after, before
    if original.count(before) != 1:
        raise RuntimeError("The reviewed recovery hunk must match exactly once.")
    return original.replace(before, after)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("awac_candidate", type=Path)
    release = parser.add_mutually_exclusive_group()
    release.add_argument("--renewal-diagnostics", action="store_true")
    release.add_argument("--docker-inventory-retry", action="store_true")
    release.add_argument("--vram-reserve-1gib", action="store_true")
    release.add_argument("--128k-microbatch-128", action="store_true", dest="microbatch_128")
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
    if args.renewal_diagnostics:
        module, pins, launcher_pins = ROOT / "renewal.py", RENEWAL_PINS, RENEWAL_LAUNCHER_PINS
        pin_count, change = 1, "renewal-diagnostics"
    elif args.docker_inventory_retry:
        module, pins, launcher_pins = ROOT / "state/boot_gate_resilient.py", INVENTORY_PINS, INVENTORY_LAUNCHER_PINS
        pin_count, change = 2, "docker-inventory-retry"
    elif args.vram_reserve_1gib:
        module = ROOT / "state/native-residency/code/production_native_factory.py"
        pins, launcher_pins = VRAM_RESERVE_PINS, VRAM_RESERVE_LAUNCHER_PINS
        pin_count, change = 1, "vram-reserve-1gib"
    elif args.microbatch_128:
        module = ROOT / "state/native-residency/code/residency_runtime.py"
        pins, launcher_pins = MICROBATCH_128_PINS, MICROBATCH_128_LAUNCHER_PINS
        pin_count, change = 1, "128k-microbatch-128"
    else:
        module, pins, launcher_pins = MODULE, MODULE_PINS, LAUNCHER_PINS
        pin_count, change = 2, "runtime-drain-retry"
    original = module.read_bytes()
    if digest(original) != pins[earlier]:
        raise RuntimeError(f"The installed {module.name} differs from the reviewed source.")
    updated = (project_drain_retry(original, earlier == 1) if module == MODULE
               else project_patch(original, earlier == 1, module.name, change))
    sources = [(module, updated, pins[earlier], pins[later], pin_count)]
    prior, projected = prepare_reviewed_controller_sources(sources, launcher_pins[earlier])
    if digest(projected[LAUNCHER]) != launcher_pins[later]:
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
        suffix = f"{change}-rollback" if args.rollback else change
        print(install_reviewed_controller_sources(sources, launcher_pins[earlier], suffix, closed_gates=gates), flush=True)
    finally:
        wait_for(lambda: require_mode("maintenance"), 150)
        change_mode("normal")
    print("AWAC Normal mode verified.", flush=True)


if __name__ == "__main__":
    main()
