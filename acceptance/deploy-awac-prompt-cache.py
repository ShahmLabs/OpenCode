"""Apply or revert a reviewed 27B memory policy via AWAC Maintenance."""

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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('awac_candidate', type=Path)
    parser.add_argument('--pressure-grace', action='store_true',
                        help='Change the sustained pressure unload delay from 20 to 300 seconds.')
    action = parser.add_mutually_exclusive_group()
    action.add_argument('--apply', action='store_true')
    action.add_argument('--rollback', action='store_true')
    args = parser.parse_args()
    root = args.awac_candidate.resolve(strict=True)
    launcher = Path(r'C:\Program Files\AWAC\Start-AWACController.ps1').read_bytes()
    reviewed, launcher_before, launcher_after = reviewed_sources(root, launcher, args.pressure_grace)
    print(json.dumps({'beforeLauncher': launcher_before, 'afterLauncher': launcher_after,
                      'sources': {name: {'before': pin(original), 'after': pin(candidate)}
                                  for name, original, candidate in reviewed}}), flush=True)
    if not (args.apply or args.rollback):
        return
    if not ctypes.windll.shell32.IsUserAnAdmin():
        raise RuntimeError('Start this deployment from an administrator PowerShell or elevated SSH session')

    sys.path.insert(0, str(root))
    from activate_native_fenced import STATE, install_reviewed_controller_sources, installed, prepare_reviewed_controller_sources, wait_for
    from win_pipe import client

    launcher_pin = launcher_after if args.rollback else launcher_before
    sources = []
    for name, original, candidate in reviewed:
        before, after = (candidate, original) if args.rollback else (original, candidate)
        sources.append((STATE / 'code' / name, after, pin(before), pin(after), 1))
    already_applied = pin(launcher) == (launcher_before if args.rollback else launcher_after)
    if already_applied:
        if any(module.read_bytes() != after for module, after, *_ in sources):
            raise RuntimeError('The launcher and installed policy sources do not match')
    else:
        prepare_reviewed_controller_sources(sources, launcher_pin)
    suffix = '27b-pressure-300s' if args.pressure_grace else '27b-prompt-cache-256-verified'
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
            print(install_reviewed_controller_sources(sources, launcher_pin, suffix, closed_gates=gates), flush=True)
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
