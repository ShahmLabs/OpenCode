"""Apply or revert a bounded 27B prompt-cache candidate via AWAC Maintenance."""

import argparse
import ctypes
from hashlib import sha256
import json
from pathlib import Path
import sys
from urllib.request import urlopen


LAUNCHER_PIN = '796F486A4E5CA990E14CCA6FB67900C92EE8B3856049B3A3A403FECACAFD196C'
PROFILE_PIN = '046F15B83F7A9108C4A768A57697755202E18E7FDA0DED0A8BCAD6789C84B6BE'
MODEL_DIGEST = 'b0ea21f0484288689102d58e3ac3f45528dd5b42441627b4cab1df027d6aa10b'
OLD_CACHE = b"'--cache-ram', '2048'"
NEW_CACHE = b"'--cache-ram', '256' if backend == 'rtx-27b' and context == 131072 else '2048'"


def pin(data):
    return sha256(data).hexdigest().upper()


def reviewed_sources(root, launcher):
    original = (root / 'runner_profile.py').read_bytes()
    if pin(original) != PROFILE_PIN or original.count(OLD_CACHE) != 1:
        raise RuntimeError('The local runner profile does not match the deployed reference')
    candidate = original.replace(OLD_CACHE, NEW_CACHE)
    compile(candidate, 'runner_profile.py', 'exec')
    candidate_pin = pin(candidate)
    if launcher.count(PROFILE_PIN.encode()) == 1 and pin(launcher) == LAUNCHER_PIN:
        projected = launcher.replace(PROFILE_PIN.encode(), candidate_pin.encode())
    elif launcher.count(candidate_pin.encode()) == 1:
        restored = launcher.replace(candidate_pin.encode(), PROFILE_PIN.encode())
        if pin(restored) != LAUNCHER_PIN:
            raise RuntimeError('The deployed launcher differs from the reviewed candidate')
        projected = launcher
    else:
        raise RuntimeError('The deployed launcher does not match either reviewed version')
    return original, candidate, pin(projected)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('awac_candidate', type=Path)
    action = parser.add_mutually_exclusive_group()
    action.add_argument('--apply', action='store_true')
    action.add_argument('--rollback', action='store_true')
    args = parser.parse_args()
    root = args.awac_candidate.resolve(strict=True)
    launcher = Path(r'C:\Program Files\AWAC\Start-AWACController.ps1').read_bytes()
    original, candidate, launcher_after = reviewed_sources(root, launcher)
    print(json.dumps({'beforeLauncher': LAUNCHER_PIN, 'afterLauncher': launcher_after,
                      'beforeProfile': PROFILE_PIN, 'afterProfile': pin(candidate)}), flush=True)
    if not (args.apply or args.rollback):
        return
    if not ctypes.windll.shell32.IsUserAnAdmin():
        raise RuntimeError('Start this deployment from an administrator PowerShell or elevated SSH session')

    sys.path.insert(0, str(root))
    from activate_native_fenced import STATE, install_reviewed_controller_sources, installed, prepare_reviewed_controller_sources, wait_for
    from win_pipe import client

    module = STATE / 'code' / 'runner_profile.py'
    before, after = (candidate, original) if args.rollback else (original, candidate)
    launcher_pin = launcher_after if args.rollback else LAUNCHER_PIN
    sources = ((module, after, pin(before), pin(after), 1),)
    already_applied = pin(launcher) == (LAUNCHER_PIN if args.rollback else launcher_after)
    if already_applied:
        if module.read_bytes() != after:
            raise RuntimeError('The launcher and runner profile do not match')
    else:
        prepare_reviewed_controller_sources(sources, launcher_pin)
    suffix = '27b-prompt-cache-256-rollback' if args.rollback else '27b-prompt-cache-256'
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
