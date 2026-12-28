"""Check the candidate gateway against the live immutable relay contract without changing either.

Name: verify-awac-gateway-candidate.py
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Manual
Trigger: Developer or acceptance runner
Dependencies: Python and the OpenCode workspace
Permissions: Local evaluator account
Inputs: verify AWAC gateway candidate configuration and local workspace
Outputs: verify AWAC gateway candidate results
Logging: Caller output and diagnostics
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: Runs the local check and may create evidence in the evaluation workspace.
Recovery: Preserve the failing output and repeat with the same inputs.
"""

import argparse
import json
from pathlib import Path
import sys


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("relay_source", type=Path)
    parser.add_argument("package", type=Path)
    args = parser.parse_args()
    sys.path.insert(0, str(args.relay_source.resolve(strict=True)))
    import relay_projection as relay

    candidate = args.package.resolve(strict=True)
    projection = json.loads((candidate / "projection.json").read_text(encoding="utf-8"))
    original_pin = "d634647ba7ec4d1413496401345244e8b775278a9ecdac0fbcf7dd4d152d6e48"
    original = relay.load_manifest(original_pin, immutable=True)
    manifest_path = relay.IMAGE_MANIFEST
    compose_path = relay.IMAGE_OVERRIDE

    def inspect(kind, reference):
        [record] = json.loads(relay.docker(kind, "inspect", reference))
        return record

    original_image = inspect("image", original["relay_image"])
    [container] = json.loads(relay.docker("inspect", "awac-gateway"))
    volume = inspect("volume", relay.VOLUME)
    relay.verify_container(container, original_image, volume, True, immutable=True)

    try:
        relay.IMAGE_MANIFEST = candidate / manifest_path.name
        relay.IMAGE_OVERRIDE = candidate / compose_path.name
        manifest_pin = relay.sha(relay.IMAGE_MANIFEST)
        projected = relay.load_manifest(manifest_pin, immutable=True)
    finally:
        relay.IMAGE_MANIFEST = manifest_path
        relay.IMAGE_OVERRIDE = compose_path

    expected = {**original, "override": relay.sha(candidate / compose_path.name),
                "relay_image": projection["candidateImage"],
                "runtime": {**original["runtime"], "gateway_control.py": projection["gatewayDigest"].lower()}}
    relay.require(projected, expected, "candidate manifest fields")
    image = inspect("image", projected["relay_image"])
    relay.require(image["Id"], projected["relay_image"], "candidate image ID")
    # Keep all observed container settings and substitute the one reviewed image.
    relay.verify_container({**container, "Image": image["Id"]}, image, volume, True, immutable=True)
    print(json.dumps({"live_manifest": original_pin, "candidate_manifest": manifest_pin,
                      "original_image": original_image["Id"], "projected_image": image["Id"],
                      "live_topology_verified": True, "projected_topology_verified": True}))


if __name__ == "__main__":
    main()
