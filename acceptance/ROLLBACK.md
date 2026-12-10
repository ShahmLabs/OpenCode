# Rollback

## WSL cache relief during AWAC's integrated GPU fallback

The scheduled cache-relief task uses `%LOCALAPPDATA%/AWAC/MemoryPressure/Invoke-AwacMemoryRelief.ps1`. The [deployed patch](awac-intel-fallback-cache-relief.patch) allows the existing 512 MiB file-cache reclaim with zero swap only when a lone integrated-GPU 4B runner is present, Windows has under 5 GiB available and Docker has at least 512 MiB of inactive file cache. The existing idle check, second sample and cooldown still apply. Restore the adjacent `Invoke-AwacMemoryRelief.before-intel-pressure-20261209.ps1` to undo the change. Its SHA-256 is `882290F40AC248CA1ABBE3945C114CA21D1F9D675BC53496768D8D1DCFB1B4E8`.

The evaluation uses a separate OpenCode profile and keeps the fixture workspace and raw evidence outside the production profile. Keep the private manifest and raw evidence for resumption.

## AWAC recovery reserve

The operator authorized a production AWAC change to remove the extra 256 MiB recovery margin above the configured 2 GiB VRAM reserve. This changes recovery eligibility after a memory-pressure hold. The existing residency deployment helper stopped and restarted the controller through drained Maintenance. The operator verified the deployed launcher and module hashes and AWAC's return to Normal.

| File | Prior SHA-256 | Deployed SHA-256 |
| --- | --- | --- |
| `Start-AWACController.ps1` | `5D09EBF34ADA8D9C26DD23A17042781473521EB175DA20F1C9BC2B75CAF03AC9` | `796F486A4E5CA990E14CCA6FB67900C92EE8B3856049B3A3A403FECACAFD196C` |
| `residency_requests.py` | `BF5182F1809C5F660023924C3C4CC926D6D326624D65AE6B8A065B5E7C63247F` | `6D459A4476F041299524B8542A720E832F7B120B9F7AF685083C7BB5BE00DB86` |

For rollback, the administrator should verify the installed and prior hashes, then restore the two matched files together using the existing controller deployment workflow in drained Maintenance. The installer placed the originals under `C:/Program Files/AWAC/state/native-residency/rollback` with the suffix `.before-27b-recovery-2gib`. Restart the controller and verify committed Maintenance, then return to Normal and verify the prior launcher hash, service gates and model residency. An administrator verified the forward deployment. The production rollback has not been rehearsed.

## HEVC drain request

At the operator's request, the host run added `coordinator-stop.request` and `maintenance-drain.request.json` under `D:/Docker/Automation/Media-HEVC-Worker`. The coordinator recognizes the stop request at a cycle boundary. The maintenance request guards subsequent encoding and transaction work. Existing processes can finish their current step. To release this pause after the 27B workload ends, verify that the coordinator request identifies OpenCode acceptance and that the maintenance request has transaction `opencode-acceptance-20261208-hevc-drain`. Remove those two matching requests and check the coordinator and AWAC HEVC ticket count before resuming encoding.

## 128K prompt-cache candidate

The [deployment helper](deploy-awac-prompt-cache.py) changes the host prompt-cache budget from 2,048 to 256 MiB for the 128K 27B profile. The first deployment exposed a second cache check in native runner placement. AWAC rejected the 128K handoff because that check expected 2,048 MiB and restored 4B. After rollback verified 128K, the corrected candidate installed the profile and placement verifier together. The verifier checks the runner log against the exact cache size from its approved launch arguments. Five launch profiles and twenty matching or mismatching placement checks passed in isolation. The corrected build then passed the live four-request replay. [Measured trade-off](BENCHMARK-COMPARISON.md#128k-prompt-cache-baseline), [llama.cpp prompt-cache configuration](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md#server-specific-params).

The same helper accepts `--pressure-grace` to change the automatic unload delay from 20 to 300 seconds of continuous sampled pressure. A healthy sample or a gap longer than 25 seconds resets the timer. Isolated clock tests reproduced a premature unload on the original module, then verified the 300-second threshold for RAM and VRAM separately, timer resets, and the existing 90-second recovery to the prior context. The flag selects only the pressure policy. Use it with `--apply` in elevated Maintenance or `--rollback` to restore the original pressure delay. Both options validate the launcher and source hashes and restore Normal mode before requesting 128K.

Run the helper in an administrator PowerShell or elevated SSH session with the AWAC candidate directory and `--apply`. It verifies the installed hashes, uses drained Maintenance, installs the pinned profile, returns AWAC to Normal, and verifies the pinned 27B at 128K. Use the same helper with `--rollback` to restore the prior profile through the same checks. Keep the HEVC drain during the comparison.

## Kuma UDP heartbeat timing

The 17:22 UTC collector run on December 8, 2026 finished 97.226 seconds after the last UDP heartbeat and skipped the push under the 115-second minimum. The 17:24 run then exceeded the two-minute schedule. Task Scheduler skipped the overlapping run, and Kuma reported a missed heartbeat before receiving an UP at 17:26:17 UTC. The live UDP publisher at `D:/Docker/Maintenance/Kuma-Collectors/Measure-UdpUtilization-V1.ps1` now requests a heartbeat after 90 seconds. Its self-tests passed, the incident timings now produce a push decision, and Kuma acknowledged the next scheduled push at 17:30:32 UTC. The monitor keeps its 180-second timeout.

The publisher directory has no Git repository. The previous script is in `D:/Docker/Maintenance/Kuma-Collectors/Measure-UdpUtilization-V1.ps1.bak-udp-cadence-20261208-172853`. Its SHA-256 is `6D50CC8E3F0667F99ED4B20973B32DAA1B89110ABCFB1F3A1188887CE2802CE6`. Restore that file over the live publisher to revert the timing change and verify the hash before the next collector run.

## WhisperSubs runtime verifier

The approved configuration and image were restored before restarting AWAC. The protected `C:/Program Files/AWAC/wud_strict.py` was then replaced atomically with the verified environment-order fix. A fresh process checked both live containers against their original fingerprints and confirmed that changing a worker environment value still fails. The controller imports the update at its next start. To revert, an administrator can restore `C:/Program Files/AWAC/state/wud_strict.before-compose-env-order.py` over `wud_strict.py` and verify the original SHA-256 `8374391DBA489A0BD258945D12F1E652460FFD1285DE0E569A29AAE2E1EAF621`. The installed SHA-256 is `19C2B37A958BF74AF3CFB2C6F2D31EAF9A4C44FF5D43527D4F8D2F63C4264E36`.

For future experiments, capture the harness config hashes, repository commit, active runner digest, context and residency before changing anything. Use a disposable guest snapshot, per-run config and separate adapter/output paths. Restore the guest snapshot or discard the candidate and verify the original route and fixture results before repeating a baseline. Keep full raw traces private and preserve earlier results as append-only run evidence.

## Windows prerequisites

The Windows-MCP approval rule matches the `windows-mcp_*` permission action. A namespaced one-tool replay confirmed that a refused approval prevented the status call. After editing the profile, run `OpenCode.cmd reload` and check the MCP connection. If a specific tool needs a different policy, scope the change to that tool. The old generic `mcp` rule produced no approval prompt in the replay.

The desktop activity wrapper is deployed at `D:/AI/OpenCode-Windows-MCP/WindowsMcpActivity.py`. To revert it, restore the previous `windows-mcp.command` in `opencode.json`, which ran `uvx --offline --python 3.14 windows-mcp@0.9.1 serve --transport stdio --no-control --exclude-tools PowerShell,Registry,FileSystem`. Run the launcher to sync the profile, then reconnect Windows-MCP.

The Windows-MCP tool exclusion is a one-line profile change in `73897f1`. To restore the previous tool catalog, revert that change and invoke the OpenCode launcher to refresh the active profile. Verify the catalog before restoring access to `FileSystem`, which exposes a separate filesystem operation path.

Windows Sandbox was enabled with restart suppressed. An administrator can roll the optional feature back using `Disable-WindowsOptionalFeature -Online -FeatureName Containers-DisposableClientVM -NoRestart`, followed by a separately authorized restart if Windows requests one.

## Docker recovery after a reboot

On December 9, Windows booted at 03:31:32 local time. The recovery watchdog issued a Docker restart at 03:42:33. The existing ten-minute boot grace had expired, and Docker Desktop had started only 47 seconds earlier. Until the first successful engine and container-listing check of a boot, the [watchdog patch](docker-watchdog-startup-grace.patch) allows a late Docker Desktop start five minutes to come up, with a 25-minute limit from Windows boot. The existing ten-minute minimum and the thresholds for later outages still apply. Deadline tests covered the observed startup, an already healthy engine, no running Desktop, and the upper bound. A live scheduled run verified Docker and its dependent checks after rollout. No further reboot was performed for this verification.

The deployed script is `D:/Docker/Maintenance/Docker-Network-Watchdog/Watch-Docker-Network.ps1` with SHA-256 `3441BEF75F97F5FCD1F42B9D53CAB685EEB6DA02D6870821699A468E3A937D42`. Restore `Watch-Docker-Network.ps1.before-docker-startup-grace-20261209.bak` in the same directory to revert it. The prior SHA-256 is `2E3F9F6CA5EE8EA0129EAE086302DD1D871A8E0CB5D062A5CAB9A8B75D91865E`.

## AWAC startup after Docker

AWAC exhausted its startup retries while the Docker API was unavailable after the reboot and exited with code 1. Starting the controller once Docker listed containers restored Normal mode. The [startup retry patch](awac-docker-startup-retry.patch) extends the existing retry delay budget from four to about 25 minutes for Docker read failures. The checks for integrity drift and a startup fence still fail immediately. An isolated harness verified a startup delayed beyond the old budget and both fail-closed cases. The updated overlay and its matching launcher pins are installed for the next controller start.

To revert, restore both `.before-docker-startup-20261209.bak` files together, for `C:/Program Files/AWAC/Start-AWACController.ps1` and `C:/Program Files/AWAC/state/boot_gate_resilient.py`. Their previous SHA-256 values are `EC7F5B52F00AF16B9784BBD89A404BAF4207D9DC341C83D0FE291FBC592CDFC7` and `9DB4B71B805BAFE048147A016F1AB4C758E48156DBFD68230C9DADD4E53C3F0F` respectively.
## AWAC gateway drain retry

The recovery patch keeps admission closed and retries when the authenticated drain times out. A local regression check verified that the controller stays fenced until the drain completes and that a timeout outside the drain still surfaces. The patch changes recovery after a renewal fault. The cause of the renewal fault itself remains open.

The approved installation ran through drained Maintenance on December 9. The controller booted with launcher SHA-256 `8461FE19E0364638EC6F966DFF53995D3EB69E8C975DA2E658512EF309545985` and recovery module SHA-256 `758F5E6103458012947D8D8DB21607369F0E147A706349F75D5896946FAA32D6`. AWAC reported ready in Normal mode. A rollback preview matched both backup hashes.

The paired recovery source and launcher are pinned by [deploy-awac-drain-retry.py](deploy-awac-drain-retry.py). Pass the AWAC candidate directory and `--preview-rollback` to check the reverse hashes. The `--rollback` action requires an elevated session and uses a drained Maintenance cycle. The installation helper retains the two originals under `C:/Program Files/AWAC/state/native-residency/rollback` with the suffix `.before-runtime-drain-retry`. After rollback, restore and verify the original 128K residency through AWAC, Ollama and OpenCode.

## AWAC renewal diagnostics

Pass `--renewal-diagnostics --preview-rollback` to the same launcher to verify the reverse projection. Use `--renewal-diagnostics --rollback` from the existing elevated shell to restore `renewal.py` and its pinned launcher. The installation helper keeps both originals under the same rollback directory with the suffix `.before-renewal-diagnostics`. Reverse the diagnostics before reverting the gateway drain retry. After rollback, verify Normal and reload the existing 27B at its selected context.

## OpenCode shell policy

Revert the read-only heuristic change and run `OpenCode.cmd --version` to copy the prior policy back into the profile. New OpenCode processes load that copy. The isolated ACP trace `shell-policy-heuristic-20261209-161438` records one whitelist approval, two heuristic approvals, one user permission request, and one hard denial.

Revert the shell policy commit and remove its installed `shell-policy.js` from `%LOCALAPPDATA%\OpenCode-Local27B\config\opencode\plugins`. Run `OpenCode.cmd reload` after reverting the launcher copy step. OpenCode's existing shell whitelist, default approval prompt and Guardian preflight remain the baseline policy. The isolated ACP test `shell-policy-20261209-151830` verified two silent approvals, one permission request and one policy denial before the plugin was copied into the production profile.

### Working-directory validation for shell inspections

The heuristic now requires a regular working directory for filesystem inspection. It accepts either of the shell tool's directory argument names and requests approval if both disagree. Relative targets must be regular files or directories reachable without traversing a symbolic link or junction. Missing targets and non-drive Windows paths remain in the approval flow. The existing fixed command rules and denials stay in place.

Six shell and desktop policy tests passed, including the filesystem and hook checks. A fresh isolated live OpenCode session completed the directory listing and existing-file inspection without approval. Only the absent-file check requested approval, and the noninteractive client declined it. The first trial revealed that the live shell client submitted `workdir`; the corrected run supports both argument names.

The first verified plugin was copied into the production profile without restarting the shared service. Restore `previous-production-shell-policy.js` from `D:/AI/OpenCode-Acceptance/2026-12-08/shell-policy-workspace-20261210-051020` and revert the shell policy commits to roll back both revisions. Reload the shared service while it is idle or start a new process to load the restored plugin.

The shared service now uses the plugin's verified session location when a shell request omits both directory arguments. An explicitly supplied directory outside that location still requires approval. The first in-place reload exposed the omission case. A second idle-only reload returned HTTP 204 without changing the service PID. An existing-file inspection with no directory argument then completed without approval, while the missing-file check requested approval and was declined. All four MCP servers reconnected and the pinned 27B remained at 128K. The synthetic session was archived. Evidence is in `D:/AI/OpenCode-Acceptance/2026-12-08/shell-policy-shared-location-20261210`.

## OpenCode desktop denial guard

To revert the guard, remove its copy step from `OpenCode.cmd`, then remove only `%LOCALAPPDATA%\OpenCode-Local27B\config\opencode\plugins\desktop-denial-policy.js` and run `OpenCode.cmd reload`. Confirm that Windows-MCP reconnects and its named approval rule is still present. The installed guard before rollback has SHA-256 `CC34BE7378837F803F4F58951633E51139B0BB09CB26684E858E01EBD3D2E737`.

## AWAC Docker inventory retry

Use `--docker-inventory-retry --preview-rollback` with [deploy-awac-drain-retry.py](deploy-awac-drain-retry.py) and the AWAC candidate directory to verify the reverse projection. `--docker-inventory-retry --rollback` restores the reviewed boot gate and launcher during drained Maintenance. The backup suffix is `.before-docker-inventory-retry`. Reverse this change before earlier launcher changes. After rollback, verify Normal and reload the existing 27B at its selected context.

## AWAC 1 GiB VRAM reserve

Use `--vram-reserve-1gib --preview-rollback` with the same deployment helper and candidate directory to verify the reverse projection. Pass `--vram-reserve-1gib --rollback` in the elevated session to restore the 2 GiB startup, commit, and recovery reserve during drained Maintenance. The backup suffix is `.before-vram-reserve-1gib`. Reverse this change before earlier launcher changes. Verify Normal, the 27B at 128K, and zero active HEVC tickets after rollback.

## AWAC 128K prefill microbatch

Use `--128k-microbatch-128 --preview-rollback` to check the reverse projection. Pass `--128k-microbatch-128 --rollback` in the elevated session to restore the microbatch of 64 during drained Maintenance. The backup suffix is `.before-128k-microbatch-128`. Reload the pinned 27B at 128K and verify Normal and zero active HEVC tickets after rollback.

## AWAC display-aware lease release

Use `--display-aware-release --preview-rollback` to check the reverse projection. Pass `--display-aware-release --rollback` in the elevated session from Normal to restore strict zero-utilization release through drained Maintenance. Source and launcher backups use `.before-display-aware-release`. A protected controller database backup was made when the patch was installed during the authenticated, drained Training state. The release change applies a 1,536 MiB used and 30% utilization allowance only to an active WDDM display on held-lease release. Training acquisition keeps the original idle test and the release still checks producer drains and empty model inventory.

## AWAC Training topology recovery

Use `--training-recovery --preview-rollback` with the same deployment helper and candidate directory to verify the original source and launcher hashes. `--training-recovery --rollback` restores both recovery modules and the launcher from ready Normal through drained Maintenance. The backup suffix is `.before-training-recovery-host`. Reverse this change before the display-aware release patch, then reload the pinned 27B at 128K and verify the HEVC drain.

## AWAC desktop-aware acquisition

Use `--desktop-acquisition --preview-rollback` to verify the reverse source and launcher hashes. Run `--desktop-acquisition --rollback` from the elevated session and ready Normal to restore strict acquisition through drained Maintenance. The backup suffix is `.before-desktop-acquisition`. Roll back this change before the Training recovery patch. Reload the pinned 27B at 128K and verify both HEVC drain markers afterward.

## AWAC 128K MTP serving profile

Pass `--mtp-128k --preview-rollback` to [the deployment helper](deploy-awac-drain-retry.py) with the AWAC candidate directory. The verified reverse projection restores the three original modules and launcher hash `68205288DD97C1752D0ED2128ABF6B8D7FDB9AB4EA988A806334D6B24BB64372`. Pass `--mtp-128k --rollback` from elevated, ready Normal to restore those files through drained Maintenance, then reload 128K and verify the RTX 27B, Intel 4B, both HEVC drain markers and OpenCode's reported limit.

The MTP cache has its own directory under AWAC's protected native-residency state. The previous profile uses `cuda-cache-27b`. The pilot's first cold-cache attempt is preserved in `cuda-cache-27b-mtp-cold-attempt`.

## AWAC exact GPU process identity

Pass `--native-gpu-pid --preview-rollback` to [the deployment helper](deploy-awac-drain-retry.py) to verify the inverse projection. Pass `--native-gpu-pid --rollback` from elevated, ready Normal to restore the preceding MTP launcher and native runner in drained Maintenance. Roll back this patch before reversing the 128K MTP profile. Verify ready Normal, the requested 27B context and both HEVC drain markers afterward.

## Interrupted AWAC acquisition rollback

Run the deployment helper with `--unapplied-acquisition --preview-rollback` to verify the inverse host-module and launcher hashes. Use `--unapplied-acquisition --rollback` in the existing elevated session to restore the prior pinned controller during drained Maintenance. The backup suffix is `.before-unapplied-acquisition`. Verify ready Normal, both model routes, the 128K OpenCode catalog and the retained HEVC drain markers after returning to service.

## Automatic OpenCode profile synchronization

Revert the watchdog synchronization commit and restart the existing `OpenCode Watchdog (Boot)` task to restore launcher-only context synchronization. The OpenCode service can stay running. Check AWAC, Ollama and OpenCode context agreement after restarting the watchdog.

## Deferred automatic titles

To restore native title ordering, revert the deferred-title change and regenerate the active profile with the existing sync-awac-context.mjs helper in resident-only mode. The profile reloads on the existing OpenCode listener. Verify the plugin catalog no longer lists local-deferred-title and that both context limits still match the AWAC 27B.

## AWAC gateway challenge retry

The reviewed deployment helper accepts --gateway-challenge-retry. With no action flag it prints the forward hashes without changing production. The projection verifies the precise installed renewal.py and launcher hashes before applying either direction. The forward preview and byte-for-byte reverse projections passed. The apply and rollback actions use the existing drained Maintenance cycle and paired backup handling. After a deployment, verify Normal, restore the existing 128K model, and check the OpenCode context and dedicated VRAM reserve.

The installed backups use the suffix .before-gateway-challenge-retry in C:/Program Files/AWAC/state/native-residency/rollback. On this deployment, --preview-rollback verified both original hashes. The active launcher hash starts with 4291B30A and its matched serving check recorded residency epoch 447.

## Staged AWAC conflict diagnostics release

The diagnostics package in `D:/AI/OpenCode-FineTuning/awac-conflict-diagnostics-20261210-065617` now contains the candidate image reference, both projected Python modules, the image manifest, the Compose override and the launcher. The installed manifest pins the live image and override, while the launcher pins the manifest and both host modules. The current controller deployment helper also pins the original manifest. These dependencies make a gateway-only deployment incompatible with the live topology checks.

The forward projection targets gateway image `sha256:ed5c32e8ed2d21ed921f60d3c81543aa342bcb6a7336b009bd0cc51c402260d8`, manifest SHA-256 `D021DD6742C9FE000CD0E238208D6E77E04D51902C969B52BBEED4604084B8C4`, and launcher SHA-256 `58EFDB47C40CB8CB4089BB64958B945A8EC7EBFD90B6BC2E89E40890550F8E83`. The Compose dry run matched the complete live configuration after substituting only the gateway image. The reverse projections reproduced the original launcher, manifest and override text. No files in the installed release or live container were replaced.

A maintenance rollout must preserve the prior image and capture byte-for-byte rollback copies of all files affected by the release. Validate the helper against both manifests before using it for the transaction. Restore the original image, manifest, override and host files together if startup or serving checks fail. The current live image remains `sha256:1fbcccfd4084289ce1aec80a306f18bbb233797bf5f21a80548c6cac4b60f048` and the installed manifest SHA-256 remains `D634647BA7EC4D1413496401345244E8B775278A9ECDAC0FBCF7DD4D152D6E48`.

The [read-only verifier](verification/verify-awac-gateway-candidate.py) loaded both manifests and applied AWAC's existing immutable relay checks. It verified the live gateway and then substituted the candidate image into the live container description. The projected state preserved the loopback bindings, Compose ownership, network aliases, read-only credential mounts, dropped capabilities, runtime configuration and restart policy. Evidence is in `immutable-validation.json` in the staged package. The projected container was not started, and the existing installer still requires the prior manifest. A live rollout needs a maintenance transaction that supports both image identities and verifies rollback across the gateway and controller together.

The [diagnostics cutover helper](deploy-awac-conflict-diagnostics.py) supports both pinned releases. Pass the AWAC candidate source directory and diagnostics package directory with no action flag for an inspection-only preview. The preview verified all five source projections, the currently installed immutable relay, and that the target image is already available locally. The preview output is `cutover-preview.json` in the staged package.

`--apply` requires elevated, ready Maintenance and takes the existing update interlock before touching files. It backs up all five originals, replaces the protected files and recreates only the gateway. It starts the controller and verifies ready Maintenance before enabling the watchdog. `--rollback` uses the protected originals with the same fence. If a gateway or controller operation fails, the helper attempts to restore the preceding release and verifies it before returning the original error. Four isolated tests covered forward cutover, file drift, gateway failure and controller startup failure. The live transaction and its rollback remain unexercised. The helper leaves AWAC in Maintenance until the operator restores Normal and verifies the pinned 128K model and monitor readiness.

## Combined AWAC maintenance candidate

The [cutover helper](deploy-awac-conflict-diagnostics.py) now accepts `--with-pressure-retry`. The combined package adds the pinned residency module to the same Maintenance transaction and backs it up with the gateway diagnostics files. The diagnostics-only invocation still verifies its original five files. The combined preview verified six files, the same installed topology and the same locally available gateway image.

The isolation suite passed six cutover tests, including a failed second module write and an explicit rollback preserving both released modules. The staged residency source separately passed all four pressure tests. The live gateway image and residency module still have their prior hashes, and the 27B has not been stopped for this package.

Both preview receipts and the package are in `D:/AI/OpenCode-FineTuning/awac-combined-maintenance-candidate-20261210`. For an authorized combined Maintenance rollback, use the same package and add `--rollback --with-pressure-retry`. Production cutover and live recovery verification remain pending.

### Combined launcher startup gate

The first combined preview confirmed package file hashes but missed that the launcher independently pinned the old residency module. That package would have been rejected by the launcher during startup. The corrected combined launcher updates that one native pin and has SHA-256 `81582D5ECA30738297572F364CC94BC4E3BF32B6A9EAD8A8AF8EC36565BFAF66`. Its reverse projection reproduces the diagnostics-only launcher byte for byte.

The helper now compiles the embedded bootstrap and checks every native module pin against the projected sources before cutover. Both read-only previews passed all 19 native pin checks for their source and target releases. The regression test rejects the obsolete launcher when paired with the new residency module. All seven cutover tests passed. Automatic rollback selection recognizes the combined launcher hash. The corrected package remains staged for the authorized Maintenance window.

## Desktop workspace path cutover

The OpenCode boot watchdog already launches from D:/AI/OpenCode-Local27B. The shared skill directory resolves there through a junction. The configured AWAC and Windows-MCP OpenCode launch paths also point to D:. The audit found two remaining Desktop launch dependencies outside the shared OpenCode profile.

The Obsidian compaction scheduled task now launches from D:/Scripts/TaskLaunchers/ObsidianCompaction. Both scripts match their original hashes. Exported task XML differed only in the launcher path. A background verification run returned exit code 0. The Obsidian volume had 24.9 GB free, above the compaction trigger. To revert, restore the previous task action using Compact Obsidian Vault.before.xml from D:/AI/OpenCode-Acceptance/2026-12-08/durable-runtime-cutover-20261210.

The Desktop workspace's Codex AWAC definition now points to D:/AI/AWAC-MCP, and the durable D:/AI workspace has the same definition. A fresh stdio client launched that exact configuration, listed 16 tools and received a successful read-only status response. The worker attached to the existing chat still uses its old path. Its source remains present until that client is restarted or replaced. The original TOML backup and the connector receipt are in the same cutover evidence directory. The staged AWAC maintenance preview now uses its durable source bundle on D:. The pinned production model still reports 128K.

### Durable AWAC maintenance source

The maintenance helper's nine source files and input indexes were copied byte-for-byte to D:/AI/AWAC-Maintenance-Source. The copy receipt records SHA-256 hashes for all nine. The elevated read-only diagnostics-only and combined previews matched their earlier Desktop-based receipts exactly. Both validated all 19 launcher pins at the installed and projected states. Neither preview entered Maintenance or changed AWAC. The production route remained at 128K on epoch 453.

Use D:/AI/AWAC-Maintenance-Source as the source argument for the staged release helper. The two retest receipts are under D:/AI/OpenCode-Acceptance/2026-12-08/durable-runtime-cutover-20261210. This verifies the dependency path for this cutover package. The older Codex worker and the unreviewed historical helpers are outside this migration.
