"""Apply or revert a reviewed 27B memory policy via AWAC Maintenance.

Name: deploy-awac-prompt-cache.py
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
import ctypes
from hashlib import sha256
import json
from pathlib import Path
import sys
from urllib.request import urlopen


LAUNCHER_PIN = '796F486A4E5CA990E14CCA6FB67900C92EE8B3856049B3A3A403FECACAFD196C'
PROFILE_PIN = '046F15B83F7A9108C4A768A57697755202E18E7FDA0DED0A8BCAD6789C84B6BE'
RUNNER_PIN = '09F3F0A93689008F6294EF0032CFC68A1A513CE36BEB78A8C3F7AA522BAC93E0'
PRESSURE_PIN = '6D459A4476F041299524B8542A720E832F7B120B9F7AF685083C7BB5BE00DB86'
MODEL_DIGEST = 'b0ea21f0484288689102d58e3ac3f45528dd5b42441627b4cab1df027d6aa10b'
OLD_CACHE = b"'--cache-ram', '2048'"
NEW_CACHE = b"'--cache-ram', '256' if backend == 'rtx-27b' and context == 131072 else '2048'"


def pin(data):
    return sha256(data).hexdigest().upper()


def reviewed_sources(root, launcher, pressure_grace=False):
    restored = launcher
    before_launcher = after_launcher = launcher
    sources = []
    for is_pressure, module, expected, replacements in (
        (False, 'runner_profile.py', PROFILE_PIN, ((OLD_CACHE, NEW_CACHE),)),
        (False, 'native_runner.py', RUNNER_PIN, (
            (b"load_mode, microbatch, strict_weights, warmup, mtp)\n",
             b"load_mode, microbatch, strict_weights, warmup, mtp, int(args[args.index('--cache-ram')+1]))\n"),
            (b'load_mode, microbatch, strict_weights, warmup, mtp = self._live',
             b'load_mode, microbatch, strict_weights, warmup, mtp, cache_mib = self._live'),
            (b"r'prompt cache is enabled, size limit: 2048 MiB'",
             b"rf'prompt cache is enabled, size limit: {cache_mib} MiB\\b'"),
        )),
        (True, 'residency_requests.py', PRESSURE_PIN, ((b'delay = 20', b'delay = 300'),)),
    ):
        reference = (root / module).read_bytes()
        if pin(reference) != expected or any(reference.count(old) != 1 for old, _ in replacements):
            raise RuntimeError(f'{module} does not match the deployed reference')
        updated = reference
        for old, new in replacements:
            updated = updated.replace(old, new)
        compile(updated, module, 'exec')
        before, after = expected.encode(), pin(updated).encode()
        if launcher.count(before) + launcher.count(after) != 1:
            raise RuntimeError(f'The launcher does not pin a reviewed {module}')
        restored = restored.replace(after, before)
        if is_pressure == pressure_grace:
            sources.append((module, reference, updated))
            before_launcher = before_launcher.replace(after, before)
            after_launcher = after_launcher.replace(before, after)
    if pin(restored) != LAUNCHER_PIN:
        raise RuntimeError('The deployed launcher contains unreviewed changes')
    if launcher not in (before_launcher, after_launcher):
        raise RuntimeError('The selected policy is only partially installed')
    return sources, pin(before_launcher), pin(after_launcher)


def coding_memory_sources(launcher, reverse):
    root = Path(r'C:\Program Files\HomeLab\AWAC\Controller\state\native-residency\code-direct-27b-v1')
    baseline = 'C9D552C1BF5173FB3DC9DA42E98CF777C6135B32F9CFDF6E1E76BCD351ACA905'
    before = after = launcher
    reviewed = []
    for module, edits in (
        ('residency_requests.py', (
            (b'PRESSURE_RAM_MIB = 1536', b'PRESSURE_RAM_MIB = 1024'),
            (b'PRESSURE_RECOVERY_RAM_MIB = 4608', b'PRESSURE_RECOVERY_RAM_MIB = PRESSURE_RAM_MIB'))),
        ('production_native_factory.py', (
            (b"if free_ram() < RP_POLICY['critical']:", b'if free_ram() < 1024:'),
            (b'Available physical RAM below 2 GiB', b'Available physical RAM below 1 GiB'))),
        ('residency_diagnostics.py', (
            (b'Available physical RAM below 2 GiB', b'Available physical RAM below 1 GiB'),
            (b'Available system RAM fell below 2 GiB.', b'Available system RAM fell below 1 GiB.'))),
    ):
        live = candidate = (root / module).read_bytes()
        for old, new in edits:
            if reverse:
                old, new = new, old
            if candidate.count(old) != 1:
                raise RuntimeError(f'Unexpected RAM policy in {module}')
            candidate = candidate.replace(old, new)
        compile(candidate, module, 'exec')
        original, updated = (candidate, live) if reverse else (live, candidate)
        current = pin(live).encode()
        if launcher.count(current) != 1:
            raise RuntimeError(f'Unexpected launcher reference for {module}')
        before = before.replace(current, pin(original).encode())
        after = after.replace(current, pin(updated).encode())
        reviewed.append(('code-direct-27b-v1/' + module, original, updated))
    if pin(before) != baseline:
        raise RuntimeError('Unexpected baseline launcher or RAM policy')
    return reviewed, baseline, pin(after)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('awac_candidate', type=Path)
    policy = parser.add_mutually_exclusive_group()
    policy.add_argument('--cache-4g', action='store_true')
    policy.add_argument('--coding-ram-1g', action='store_true')
    policy.add_argument('--pressure-grace', action='store_true',
                        help='Change the sustained pressure unload delay from 20 to 300 seconds.')
    action = parser.add_mutually_exclusive_group()
    action.add_argument('--apply', action='store_true')
    action.add_argument('--rollback', action='store_true')
    args = parser.parse_args()
    root = args.awac_candidate.resolve(strict=True)
    launcher = Path(r'C:\Program Files\HomeLab\AWAC\Controller\Start-AWACController.ps1').read_bytes()
    production = args.cache_4g or args.coding_ram_1g
    if args.coding_ram_1g:
        reviewed, launcher_before, launcher_after = coding_memory_sources(launcher, args.rollback)
    elif args.cache_4g:
        name = 'code-direct-27b-v1/runner_profile.py'
        # Roll back the pinned installed build even if the development checkout has advanced.
        if args.rollback:
            live = (Path(r'C:\Program Files\HomeLab\AWAC\Controller\state\native-residency') / name).read_bytes()
            updated = live.replace(b"cache = '2560'", b"cache = '4096'")
        else:
            updated = (root / name).read_bytes()
        original = updated.replace(b"cache = '4096'", b"cache = '2560'")
        launcher_before = 'C9D552C1BF5173FB3DC9DA42E98CF777C6135B32F9CFDF6E1E76BCD351ACA905'
        launcher_after = '0EF1E05C902FAF7FC458253E43F677B0D27FCD0EA0D78771B0D200A7F3F3F4A4'
        if (pin(updated) != 'F91ECFE0BF52BE7736819E2EBA09A057C049B74158B487AE8BFAC00C37F9DD08'
                or pin(original) != 'D965A544ABF53CDE54777B91D3D2ABAF819FE42A8B00225A06475D28D2955D1B'
                or pin(launcher) not in (launcher_before, launcher_after)):
            raise RuntimeError('Unexpected cache profile or launcher')
        reviewed = [(name, original, updated)]
    else:
        reviewed, launcher_before, launcher_after = reviewed_sources(root, launcher, args.pressure_grace)
    print(json.dumps({'beforeLauncher': launcher_before, 'afterLauncher': launcher_after,
                      'sources': {name: {'before': pin(original), 'after': pin(candidate)}
                                  for name, original, candidate in reviewed}}), flush=True)
    if not (args.apply or args.rollback):
        return
    if not ctypes.windll.shell32.IsUserAnAdmin():
        raise RuntimeError('Start this deployment from an administrator PowerShell or elevated SSH session')
    if production:
        log = Path.home() / 'AppData/Local/OpenCode-Local27B/awac-deployment.log'
        log.parent.mkdir(parents=True, exist_ok=True)
        sys.stdout = sys.stderr = log.open('a', buffering=1)

    sys.path.insert(0, str(root))
    from activate_native_fenced import STATE, install_reviewed_controller_sources, installed, prepare_reviewed_controller_sources, wait_for
    from win_pipe import client
    if production:
        import activate_native_fenced as awac
        verifier = STATE / 'code-direct-27b-v1/relay_projection_image.py'
        if pin(verifier.read_bytes()) != '4C3232EA55F46DE14DC33C7B946EC8B2E9800F7119FDDC56F765C10514BDAE75':
            raise RuntimeError('Relay verifier differs from the production launcher')
        sys.path.insert(0, str(verifier.parent))
        from relay_projection_image import verify
        awac.IMAGE_MANIFEST_PIN = '31E3D2503025C08E132874D45B166C667C623525948757D67B099E261B065BBE'
        awac.verify = verify
        verify(awac.IMAGE_MANIFEST_PIN, native=True, immutable=True)
        print('Production relay verified')

    launcher_pin = launcher_after if args.rollback else launcher_before
    sources = []
    for name, original, candidate in reviewed:
        before, after = (candidate, original) if args.rollback else (original, candidate)
        sources.append(((STATE if production else STATE / 'code') / name, after, pin(before), pin(after), 1))
    already_applied = pin(launcher) == (launcher_before if args.rollback else launcher_after)
    if already_applied:
        if any(module.read_bytes() != after for module, after, *_ in sources):
            raise RuntimeError('The launcher and installed policy sources do not match')
    else:
        prepare_reviewed_controller_sources(sources, launcher_pin)
    suffix = '27b-pressure-300s' if args.pressure_grace else '27b-prompt-cache-256-verified'
    if args.cache_4g:
        suffix = '27b-cache4096-1220'
    if args.coding_ram_1g:
        suffix = '27b-ram1024-1220'
    if args.rollback:
        suffix += '-rollback'
    gates = {'photoprism': True, 'hevc': False,
             'whisper': (STATE.parent / 'gaming-whispersubs-pause.json').is_file()}

    def committed(mode):
        return {'mode': mode, 'target': None, 'ready': True, 'fault': False}

    def require_mode(mode):
        if installed.pipe('status') != committed(mode):
            raise RuntimeError(f'AWAC has not committed {mode}')

    def change_mode(mode):
        print('Requesting', mode, flush=True)
        try:
            reply = client('AWAC-Production', {'action': mode}, timeout=180)
        except TimeoutError:
            pass  # The controller can finish after the requesting connection closes.
        else:
            if reply.get('ok') is not True:
                raise RuntimeError(f'AWAC rejected {mode}')
        wait_for(lambda: require_mode(mode), 150)

    current = installed.pipe('status')
    if current not in (committed('normal'), committed('maintenance')):
        raise RuntimeError('AWAC must be ready in Normal or Maintenance')
    if already_applied:
        if current == committed('maintenance'):
            change_mode('normal')
    else:
        if current == committed('normal'):
            change_mode('maintenance')
        try:
            if production:
                status = installed.pipe('native-storage-status')
                print('Maintenance gates', status['gates'], flush=True)
                if status['gates'] != {key: {'active': 0, 'closed': value} for key, value in gates.items()}:
                    raise RuntimeError('Unexpected producer state')
            print(install_reviewed_controller_sources(sources, launcher_pin, suffix, closed_gates=gates), flush=True)
        except Exception as error:
            print('Deployment failed', type(error).__name__, str(error)[:300], flush=True)
            raise
        finally:
            wait_for(lambda: require_mode('maintenance'), 150)
            change_mode('normal')
    require_mode('normal')
    print('AWAC Normal mode verified', flush=True)
    if installed.pipe('residency-load-128k') != {'accepted': True}:
        raise RuntimeError('AWAC did not accept the 128K residency request')

    def require_128k():
        with urlopen('http://127.0.0.1:11434/api/ps', timeout=5) as response:
            models = json.load(response)['models']
        if not any(item.get('digest') == MODEL_DIGEST and item.get('context_length') == 131072 for item in models):
            raise RuntimeError('The pinned 128K runner is unavailable')

    wait_for(require_128k, 150)
    print('Pinned 27B runner at 128K verified', flush=True)


if __name__ == '__main__':
    main()
