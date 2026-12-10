"""Project or install the reviewed AWAC release in already-drained Maintenance."""

import argparse
import ctypes
import hashlib
import json
from pathlib import Path
import sys


BEFORE = "D634647BA7EC4D1413496401345244E8B775278A9ECDAC0FBCF7DD4D152D6E48"
AFTER = "D021DD6742C9FE000CD0E238208D6E77E04D51902C969B52BBEED4604084B8C4"
PINS = {
    "gateway_control.py": ("1C585ED8513FD052778C4073C1432E2B3A4277A1C1D5E2AA0E498FFFAE6A5DEB",
                           "DFD386BBA4851BF72419CE119844412F1A4D57CDD3E88CE6CF6AD1BB37E36BFB"),
    "renewal.py": ("95BED89C1E1C8D6888D0B3324E34963930954153D07D461FFA14E51D62312D13",
                   "B93953FC8659A9306855BD2C3EEE8EF2130E35CA16A1BDEF7DA858A4A292F343"),
    "native-residency/compose.native-relay-image.yaml": (
        "022C2ABF7DE9D40F9E04F9D4DC7F49EAF1DDB845AB6F2DBA4B6878204BB90907",
        "D520E410813864BEA2780B549432E031852DE25B2633EFF07F922E94BE375E1A"),
    "native-residency/relay-image-manifest.json": (BEFORE, AFTER),
    "Start-AWACController.ps1": ("4291B30AE6BB47A50FEE44B4EC1EC3FEE6B1F449E78FFA1D37470906A84BE334",
                                "58EFDB47C40CB8CB4089BB64958B945A8EC7EBFD90B6BC2E89E40890550F8E83"),
}
PRESSURE_RETRY_PATH = "native-residency/code/residency_requests.py"
PRESSURE_RETRY_PINS = ("05DC1317A715EF7FB1FE02DE8C9C072A26882D497E7F57131243729E630F4F94",
                       "0D6C8C4CB2FE01CFAD7758EFA10F93F846A6D79F6AFDA5D8DD395CA9F0E83334")
READY = {"mode": "maintenance", "target": None, "ready": True, "fault": False}


def digest(data):
    return hashlib.sha256(data).hexdigest().upper()


def switch_release(awac, before, after, old_manifest, new_manifest, gates, *, rollback=False):
    installed = awac.installed

    def verify_maintenance(manifest):
        awac.native_fence(immutable=True, manifest=manifest, storage_fenced=False, closed_gates=gates)
        if installed.pipe("status") != READY:
            raise RuntimeError("The controller is not ready in Maintenance.")

    def replace_files(original, candidate):
        for path, data in candidate.items():
            if path.read_bytes() not in (original[path], data):
                raise RuntimeError(f"Unexpected release drift in {path.name}.")
            installed.atomic(path, data)
            if path.read_bytes() != data:
                raise RuntimeError(f"Release read-back failed for {path.name}.")

    started = False
    try:
        with installed.wud_lock():
            verify_maintenance(old_manifest)
            identities = installed.identities()
            if any(path.read_bytes() != data for path, data in before.items()):
                raise RuntimeError("Installed file drift before cutover.")
            suffix = ".before-conflict-diagnostics-rollback" if rollback else ".before-conflict-diagnostics"
            for path, data in before.items():
                backup = awac.STATE / "rollback" / (path.name + suffix)
                if not backup.exists():
                    installed.create(backup, data)
                if backup.read_bytes() != data:
                    raise RuntimeError(f"Rollback backup drift in {backup.name}.")
            started = True
            awac.stop_controller()
            replace_files(before, after)
            awac.recreate_gateway(True, identities, immutable=True, manifest=new_manifest)
        awac.start_controller()
        awac.wait_for(lambda: verify_maintenance(new_manifest), 150)
        installed.task_set(installed.watchdog, True)
    except BaseException as error:
        if started:
            try:
                with installed.wud_lock():
                    installed.coord()
                    if installed.docker("ps", "--filter", "name=^/awac-gateway$", "--format", "{{.Names}}"):
                        installed.drained()
                    awac.stop_controller()
                    replace_files(after, before)
                    awac.recreate_gateway(True, identities, immutable=True, manifest=old_manifest)
                awac.start_controller()
                awac.wait_for(lambda: verify_maintenance(old_manifest), 150)
                installed.task_set(installed.watchdog, True)
            except BaseException as failure:
                error.add_note(f"Rollback remains incomplete in Maintenance: {type(failure).__name__}: {failure}")
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("awac_candidate", type=Path)
    parser.add_argument("package", type=Path)
    parser.add_argument("--with-pressure-retry", action="store_true",
                        help="Include the pinned residency retry candidate in the cutover or rollback")
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--apply", action="store_true")
    action.add_argument("--rollback", action="store_true")
    args = parser.parse_args()
    sys.path.insert(0, str(args.awac_candidate.resolve(strict=True)))
    import activate_native_fenced as awac

    package = args.package.resolve(strict=True)
    current, target = (1, 0) if args.rollback else (0, 1)
    pins = PINS.copy()
    pressure_path = awac.ROOT / "state" / PRESSURE_RETRY_PATH
    if args.with_pressure_retry or (args.rollback and digest(pressure_path.read_bytes()) == PRESSURE_RETRY_PINS[1]):
        pins[PRESSURE_RETRY_PATH] = PRESSURE_RETRY_PINS
    before, after = {}, {}
    for relative, hashes in pins.items():
        path = awac.ROOT / (f"state/{relative}" if relative.startswith("native-residency/") else relative)
        backup = awac.STATE / "rollback" / (path.name + ".before-conflict-diagnostics")
        staged = backup if args.rollback else package / path.name
        before[path], after[path] = path.read_bytes(), staged.read_bytes()
        if (digest(before[path]), digest(after[path])) != (hashes[current], hashes[target]):
            raise RuntimeError(f"Reviewed source or backup drift in {path.name}.")
        if path.suffix == ".py":
            compile(after[path], path.name, "exec")

    old_manifest, new_manifest = (AFTER, BEFORE) if args.rollback else (BEFORE, AFTER)
    awac.verify(old_manifest, native=True, immutable=True)
    image = json.loads(after[awac.IMAGE_MANIFEST])["relay_image"]
    if awac.installed.docker("image", "inspect", image, "--format", "{{.Id}}") != image:
        raise RuntimeError("The reviewed gateway image is missing.")
    print(json.dumps({"source_manifest": old_manifest, "target_manifest": new_manifest,
                      "target_image": image, "files": {path.name: digest(data) for path, data in after.items()}}), flush=True)
    if args.apply or args.rollback:
        if not ctypes.windll.shell32.IsUserAnAdmin():
            raise RuntimeError("Use an elevated PowerShell session for the cutover.")
        gates = {"photoprism": True, "hevc": False,
                 "whisper": (awac.ROOT / "state/gaming-whispersubs-pause.json").is_file()}
        switch_release(awac, before, after, old_manifest, new_manifest, gates, rollback=args.rollback)
        print("AWAC release verified in ready Maintenance.", flush=True)


if __name__ == "__main__":
    main()
