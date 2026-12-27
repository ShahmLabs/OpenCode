"""Install or revert reviewed AWAC fixes in a drained Maintenance cycle.

Name: deploy-awac-drain-retry.py
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Reviewed deployment
Trigger: Operator after draining AWAC
Dependencies: Python and the OpenCode workspace
Permissions: AWAC maintenance operator
Inputs: Reviewed release files, live fingerprints and AWAC maintenance state
Outputs: Deployment status and verification evidence
Logging: Caller output and diagnostics
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: Can change protected AWAC files during maintenance.
Recovery: Keep AWAC drained until the prior release is restored and verified.
"""

import argparse
from contextlib import closing
import ctypes
from hashlib import sha256
import hmac
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
from tempfile import TemporaryDirectory


ROOT = Path(r"C:\Program Files\HomeLab\AWAC\Controller")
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
DISPLAY_RELEASE_PINS = (
    "918F66EC73FFA1A2F8AD17A4044B030851870287F7F9057119E78EF091CB8677",
    "DDA22F100C4784B4FAB44C2E52F141D0B8B2BA0C464EA0464CA85F5BE0486D2E",
)
DISPLAY_RELEASE_LAUNCHER_PINS = (
    MICROBATCH_128_LAUNCHER_PINS[1],
    "1CE31684E913D701F05E95F992A8D83D293E1576898F7629752501E6623F25BE",
)
TRAINING_RECOVERY_STATE_PINS = (
    MODULE_PINS[1],
    "3BDD7C701936225DCF0CDE45A74CED931C7A90F65CB91B2D45211E9E4C88E52C",
)
TRAINING_RECOVERY_HOST_PINS = (
    DISPLAY_RELEASE_PINS[1],
    "374C037488578C96DD7ECAAE3A6EDA33C5B40F477F7BF0D7F64E693944090001",
)
TRAINING_RECOVERY_LAUNCHER_PINS = (
    DISPLAY_RELEASE_LAUNCHER_PINS[1],
    "3326CD942547D962F5324E7B1A48EC04FB26C9AFDADC7878113B208C126E1BC0",
)
DESKTOP_ACQUISITION_PINS = (
    TRAINING_RECOVERY_HOST_PINS[1],
    "29A9C35042ACDCFF4FDE2E05FDBEF346C0594FDF14CD1FC5E5D01E8BEC64E02F",
)
DESKTOP_ACQUISITION_LAUNCHER_PINS = (
    TRAINING_RECOVERY_LAUNCHER_PINS[1],
    "68205288DD97C1752D0ED2128ABF6B8D7FDB9AB4EA988A806334D6B24BB64372",
)


def digest(data):
    return sha256(data).hexdigest().upper()


def project_patch(original, rollback, source_name, change):
    patch = Path(__file__).resolve().with_name(f"awac-{change}.patch")
    command = ["git", "-c", "core.autocrlf=false", "apply"]
    if change == "gateway-challenge-retry":
        command.append("--unidiff-zero")  # Both full-source hashes are verified.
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


def deploy_to_held_training(prior, projected, change):
    """Restart a drained controller while retaining the authenticated operator's lease."""
    from activate_native_fenced import STATE, installed, start_controller, stop_controller, wait_for
    from win_pipe import API

    token = installed.ps("$p=Join-Path $env:LOCALAPPDATA 'OpenCode-FineTuning/awac-training-lease.xml'; "
                         "$receipt=Import-Clixml -LiteralPath $p; "
                         "[PSCredential]::new('AWAC',$receipt).GetNetworkCredential().Password")
    token_hash = sha256(token.encode()).hexdigest()
    sid = API().process_sid()
    db_path = ROOT / "state/controller.db"

    def verify_owner(backup=None):
        with closing(sqlite3.connect(db_path.resolve().as_uri() + "?mode=ro", uri=True, timeout=3)) as db:
            db.execute("BEGIN")
            state = json.loads(db.execute("SELECT data FROM coordination WHERE id=1").fetchone()[0])
            lease = db.execute("SELECT owner,digest FROM ownership WHERE id=1").fetchone()
            if (state["mode"] != "training" or state["target"] is not None or not lease or lease[0] != sid
                    or not hmac.compare_digest(lease[1], token_hash) or db.execute("SELECT 1 FROM lease_intent").fetchone()):
                raise RuntimeError("The existing training lease is not settled or belongs to another operator.")
            if backup is not None:
                with closing(sqlite3.connect(backup)) as destination:
                    db.backup(destination)

    def verify_fenced():
        expected = {"mode": "training", "target": None, "ready": True, "fault": False}
        if installed.pipe("status") != expected:
            raise RuntimeError("AWAC must be ready in committed Training.")
        status = installed.pipe("native-storage-status")
        if (status["gateway"] != {"admitting": False, "active": 0, "drained": True}
                or set(status["gates"]) != {"photoprism", "hevc", "whisper"}
                or any(gate != {"closed": True, "active": 0} for gate in status["gates"].values())):
            raise RuntimeError("A gateway or producer remains active.")
        if installed.ps("(Get-Process -Name 'llama-server','ollama','ollama app' -ErrorAction SilentlyContinue | "
                        "Measure-Object).Count") != "0":
            raise RuntimeError("A native inference or benchmark process remains active.")
        verify_owner()

    changed = False
    try:
        verify_fenced()
        with installed.wud_lock():
            verify_owner()
            for path, data in prior.items():
                if path.read_bytes() != data:
                    raise RuntimeError(f"Protected source changed before deployment: {path.name}.")
                backup = STATE / "rollback" / (path.name + ".before-" + change)
                if not backup.exists():
                    installed.create(backup, data)
                if backup.read_bytes() != data:
                    raise RuntimeError(f"Rollback backup does not match: {backup.name}.")
            changed = True
            stop_controller()
            verify_owner(STATE / "rollback" / ("controller.before-" + change + ".db"))
            for path, data in projected.items():
                installed.atomic(path, data)
        start_controller()
        wait_for(verify_fenced, 240)
        installed.task_set(installed.watchdog, True)
    except Exception as exc:
        if changed:
            try:
                with installed.wud_lock():
                    stop_controller()
                    verify_owner()
                    for path, data in prior.items():
                        if path.read_bytes() not in (data, projected[path]):
                            raise RuntimeError(f"Unexpected deployment drift: {path.name}.")
                        installed.atomic(path, data)
                start_controller()
                wait_for(verify_fenced, 240)
                installed.task_set(installed.watchdog, True)
            except Exception as rollback:
                exc.add_note(f"Controller rollback requires reconciliation: {rollback}")
        raise
    print("AWAC restarted in Training with the original lease and drain intact.", flush=True)


MTP_128K_LAUNCHER_PINS = (
    "68205288DD97C1752D0ED2128ABF6B8D7FDB9AB4EA988A806334D6B24BB64372",
    "E4E55FD0C14244ADEFACF0B7388120C98F9CF959ECB9739728872EB60B39B3FF",
)
MTP_128K_MODULE_PINS = {
    "runner_profile.py": (
        "4D4E20B3B0709D4A330DAE9BD348DC31FA2D616670D87899C44A7CC9284FCE3F",
        "0D7343473D3180EF75F2F8CA9E5B694CDD7DEEF4BAA49329CE0A166EA5F47061",
    ),
    "residency_runtime.py": (
        "A157DA52339C58F2A6E7FCD6A9AA8C5E97795DD9DE0C9034145167637B888CDD",
        "F84E574510884008F14F3A4ED351A2F350B8997094175EEF42BC73B6DD17F6E3",
    ),
    "native_runner.py": (
        "A4DD990B4716D1A3E64951DDC4EBE6AF2714AEAC508FDE89135AC7D9BEDD4480",
        "FA69C7C8984ADF9C5BF806CF502BF0C09927597DDD2C065D40389CD83C0C0E66",
    ),
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("awac_candidate", type=Path)
    release = parser.add_mutually_exclusive_group()
    release.add_argument("--ram-2g", action="store_true")
    release.add_argument("--auto-effort", action="store_true")
    release.add_argument("--effort-27b", action="store_true")
    release.add_argument("--renewal-diagnostics", action="store_true")
    release.add_argument("--gateway-challenge-retry", action="store_true")
    release.add_argument("--docker-inventory-retry", action="store_true")
    release.add_argument("--vram-reserve-1gib", action="store_true")
    release.add_argument("--128k-microbatch-128", action="store_true", dest="microbatch_128")
    release.add_argument("--display-aware-release", action="store_true")
    release.add_argument("--training-recovery", action="store_true")
    release.add_argument("--desktop-acquisition", action="store_true")
    release.add_argument("--mtp-128k", action="store_true")
    release.add_argument("--native-gpu-pid", action="store_true")
    release.add_argument("--unapplied-acquisition", action="store_true")
    release.add_argument("--rtx-device-probe-retry", action="store_true")
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--apply", action="store_true")
    action.add_argument("--rollback", action="store_true")
    action.add_argument("--preview-rollback", action="store_true")
    args = parser.parse_args()
    sys.path.insert(0, str(args.awac_candidate.resolve(strict=True)))
    from activate_native_fenced import install_reviewed_controller_sources, installed, prepare_reviewed_controller_sources, wait_for
    from win_pipe import client

    if args.ram_2g or args.effort_27b or args.auto_effort:
        import activate_native_fenced as awac
        # Match the immutable relay verified by the installed Gemma controller.
        awac.IMAGE_MANIFEST_PIN = "0EAC0D59947299289BEEB25C28ECE90C73778198A19B299F654692B85C4DB08C"
        awac.verify(awac.IMAGE_MANIFEST_PIN, native=True, immutable=True)

    earlier = 1 if args.rollback or args.preview_rollback else 0
    later = 1 - earlier
    repair_projector = args.mtp_128k and earlier == 0 and digest(LAUNCHER.read_bytes()) == (
        "A1617186EFC7C7B848EE5EFE4ACD7E8DF1A0FD3D2E1A5397670327DA54D4E0AF"
    )
    if args.ram_2g:
        module = ROOT / "state/native-residency/code-rp-gemma4-12b-v1/residency_runtime.py"
        pins = ("275B41EE601F56F120656C921728E3C1F357F5A8F6235DA4010A3236F97EA92E",
                "2D871F2DBDE8DC3A53D27B0872877EFAF064D44E2B8294EB47AE41BF1C748612")
        launcher_pins = ("3363024D4A23B8A86F3A92AD42AFFCBCCC494724AFB3ABCAB92916B3EFCFBAE7",
                         "FEF21894D3271C4BE7C832E6888C19F6FE2D2B640834B4EEB55507191C00ED88")
        pin_count, change = 1, "ram-2g-residency_runtime"
    elif args.auto_effort:
        module = ROOT / "state/native-residency/code-rp-gemma4-12b-v1/gateway.py"
        pins = ("277BA004222D72EB9C92696E356E3A960D5DE6C3F682EC1D799C19EEAB191741",
                "3166E181DAEA9364E755885F9497886DF54BBFE8AB939AA2F044CD55B761FEEF")
        launcher_pins = ("D5DC166C729B8B960BCA1C71B037DAC8ED5350BEBE6DB0DC04AC897E253988B4",
                         "F09C2F1B8C142FD5720099CCCD96D3F1FFF266CB4DCB5002EDE943F1F95BCF72")
        pin_count, change = 1, "27b-auto"
    elif args.effort_27b:
        module = ROOT / "state/native-residency/code-rp-gemma4-12b-v1/gateway.py"
        pins = ("2B34C002301E279D181BFDC5CE1350C6662948BB80EAC24EF8E78C4F8FB724E2",
                "277BA004222D72EB9C92696E356E3A960D5DE6C3F682EC1D799C19EEAB191741")
        launcher_pins = ("FEF21894D3271C4BE7C832E6888C19F6FE2D2B640834B4EEB55507191C00ED88",
                         "D5DC166C729B8B960BCA1C71B037DAC8ED5350BEBE6DB0DC04AC897E253988B4")
        pin_count, change = 1, "27b-effort"
    elif args.renewal_diagnostics:
        module, pins, launcher_pins = ROOT / "renewal.py", RENEWAL_PINS, RENEWAL_LAUNCHER_PINS
        pin_count, change = 1, "renewal-diagnostics"
    elif args.gateway_challenge_retry:
        module = ROOT / "renewal.py"
        pins = (RENEWAL_PINS[1], "95BED89C1E1C8D6888D0B3324E34963930954153D07D461FFA14E51D62312D13")
        launcher_pins = ("A57E3161EE63416DE7CAAA9E950B73D536E58877798A505C651EFD014568575E",
                         "4291B30AE6BB47A50FEE44B4EC1EC3FEE6B1F449E78FFA1D37470906A84BE334")
        pin_count, change = 1, "gateway-challenge-retry"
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
    elif args.display_aware_release:
        module = ROOT / "state/production_host_acceptance.py"
        pins, launcher_pins = DISPLAY_RELEASE_PINS, DISPLAY_RELEASE_LAUNCHER_PINS
        pin_count, change = 2, "display-aware-release"
    elif args.training_recovery:
        module = ROOT / "state/production_host_acceptance.py"
        pins, launcher_pins = TRAINING_RECOVERY_HOST_PINS, TRAINING_RECOVERY_LAUNCHER_PINS
        pin_count, change = 2, "training-recovery-host"
    elif args.desktop_acquisition:
        module = ROOT / "state/production_host_acceptance.py"
        pins, launcher_pins = DESKTOP_ACQUISITION_PINS, DESKTOP_ACQUISITION_LAUNCHER_PINS
        pin_count, change = 2, "desktop-acquisition"
    elif args.rtx_device_probe_retry:
        module = ROOT / "state/native-residency/code/native_runner.py"
        pins = ("6B0A18CC79B29EB3578E508A3A566594FC6B7E67E186240A9EADD560A5B34988",
                "637FE505BE33B92ED3BEE09D7562280135E34B502C76BBD2F1D03FB506E0AE26")
        launcher_pins = ("EDA24458CD662C557430BD8C11B5006054083EB9DB67838568FA55441D3548DE",
                         "A57E3161EE63416DE7CAAA9E950B73D536E58877798A505C651EFD014568575E")
        pin_count, change = 1, "rtx-device-probe-retry"
    elif args.unapplied_acquisition:
        module = ROOT / "state/production_host_acceptance.py"
        pins = (DESKTOP_ACQUISITION_PINS[1],
                "E4A50EA935F92A3B9BC6B60639435B372E052830172EB266D4FC01AB14160C39")
        launcher_pins = ("6AAEA11656A40240B9E03D2623FFF41517F9817167E264D2F9A2520772E064E1",
                         "EDA24458CD662C557430BD8C11B5006054083EB9DB67838568FA55441D3548DE")
        pin_count, change = 2, "unapplied-acquisition"
    elif args.native_gpu_pid:
        module = ROOT / "state/native-residency/code/native_runner.py"
        pins = (MTP_128K_MODULE_PINS[module.name][1],
                "6B0A18CC79B29EB3578E508A3A566594FC6B7E67E186240A9EADD560A5B34988")
        launcher_pins = (MTP_128K_LAUNCHER_PINS[1],
                         "6AAEA11656A40240B9E03D2623FFF41517F9817167E264D2F9A2520772E064E1")
        pin_count, change = 1, "native-gpu-pid"
    elif repair_projector:
        module = ROOT / "state/native-residency/code/runner_profile.py"
        pins = ("669F43E79BFE7FE028D4206AE69CBD8F43F2F054C10E5FE61A741519E33FE2A1",
                MTP_128K_MODULE_PINS[module.name][1])
        launcher_pins = ("A1617186EFC7C7B848EE5EFE4ACD7E8DF1A0FD3D2E1A5397670327DA54D4E0AF",
                         MTP_128K_LAUNCHER_PINS[1])
        pin_count, change = 1, "mtp-projector-selector"
    elif args.mtp_128k:
        module = ROOT / "state/native-residency/code/runner_profile.py"
        pins, launcher_pins = MTP_128K_MODULE_PINS[module.name], MTP_128K_LAUNCHER_PINS
        pin_count, change = 1, "mtp-128k"
    else:
        module, pins, launcher_pins = MODULE, MODULE_PINS, LAUNCHER_PINS
        pin_count, change = 2, "runtime-drain-retry"
    original = module.read_bytes()
    if digest(original) != pins[earlier]:
        raise RuntimeError(f"The installed {module.name} differs from the reviewed source.")
    updated = (project_drain_retry(original, earlier == 1) if module == MODULE
               else project_patch(original, earlier == 1, module.name,
                                  f"{change}-{module.stem}" if args.mtp_128k and not repair_projector else change))
    sources = [(module, updated, pins[earlier], pins[later], pin_count)]
    if args.ram_2g:
        factory = module.with_name("production_native_factory.py")
        factory_pins = ("993F49E1A6C25EF39999450DF4621CA96F175489930E9B6A37B4AA34B3F9B6A9",
                        "616339BEC3929FDEB48D041135D2AE4F7B102CB5BFE1D8153FEE9E2C4563CB2E")
        candidate = project_patch(factory.read_bytes(), earlier == 1, factory.name, "ram-2g-production_native_factory")
        sources.append((factory, candidate, factory_pins[earlier], factory_pins[later], 1))
    if args.training_recovery:
        state_source = MODULE.read_bytes()
        state_pins = TRAINING_RECOVERY_STATE_PINS
        if digest(state_source) != state_pins[earlier]:
            raise RuntimeError(f"The installed {MODULE.name} differs from the reviewed source.")
        state_updated = project_patch(state_source, earlier == 1, MODULE.name, "training-recovery-state")
        sources.append((MODULE, state_updated, state_pins[earlier], state_pins[later], 2))
    if args.mtp_128k and not repair_projector:
        for name, module_pins in MTP_128K_MODULE_PINS.items():
            if name == module.name:
                continue
            extra = module.with_name(name)
            original = extra.read_bytes()
            if digest(original) != module_pins[earlier]:
                raise RuntimeError(f"The installed {name} differs from the reviewed source.")
            updated = project_patch(original, earlier == 1, name, f"{change}-{extra.stem}")
            sources.append((extra, updated, module_pins[earlier], module_pins[later], 1))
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
    if args.display_aware_release and args.apply and installed.pipe("status")["mode"] == "training":
        deploy_to_held_training(prior, projected, change)
        return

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
