# Local OpenCode profile

Run `opencode` from the directory you want to work in. The launcher uses the shared OpenCode service and makes this profile's configuration, workflow instructions, and skills available through its private directory under `D:\AI\OpenCode\Runtime`. New sessions default to Qwen 27B with high reasoning through AWAC on loopback. An explicit session or agent choice takes precedence. The launcher strips the variant suffix only for residency matching. Each launcher invocation updates the context limit from the active 27B runner and keeps the last known limit when the runner is unavailable. A fresh profile defaults to 65,536 tokens until the first successful check. The optional `helper` subagent uses the resident Qwen 4B for short checks of supplied text within its 4,096-token context. The 27B parent handles tools and verifies the result. OpenCode estimates context before filtering the tool catalog, so the profile uses a 32K planning limit. The helper receives only the latest task (up to 2,800 UTF-8 bytes), a short instruction and a 1,024-token output budget. The watchdog follows verified Qwen residency and corrects compaction drift. Run `opencode service status` for an immediate refresh.

For an application with a trusted noninteractive session client, set `OPENCODE_SESSION_CLIENTS` in the service environment to a JSON map such as `{"work":["C:/Tools/session-client.exe","check","work"]}` and restart the idle service. Use only fixed, nonsecret arguments and an operator-controlled executable. The client must own its destination, account and secure credential lookup, reuse or refresh the session, and exit 0 only after verifying protected access. Exit 10 indicates missing credentials, 11 an expired session, 12 required user interaction and other failures unavailable service. OpenCode receives only the binding and status. Browser autofill, OAuth and native tools remain available without bindings.

Load one workflow per task. Use Ponytail Lite or Karpathy for routine coding, Matt Pocock for planning, and UB-mode or UB gates when requested. Follow the target repository's instructions. ECC contributes Change Impact and Context and Decisions only. Heydamir Unslop is a UI design skill.

Launch the native Windows app from Start, the taskbar, or `opencode desktop`. This PC's standard OpenCode config, data, cache, and state directories are junctions to the private profile, so direct Desktop launches can find the same service as the web and mobile clients on port 28894.

Pair Android over the tailnet with `opencode pair --url https://pc.example.invalid:8443`. Tailscale Serve proxies port 8443 to OpenCode on loopback. Port 443 is reserved for the existing Nginx Proxy Manager routes.

The hidden `\HomeLab\AI\OpenCode\MonitorBoot` Windows task starts at boot or sign-in under the user's non-interactive S4U identity. At sign-in, the hidden `\HomeLab\AI\OpenCode\MonitorSession` task can restart the shared service in the desktop session so Windows-MCP can reach the user's windows. It waits for active sessions, permission requests, and forms to clear before handing over. The watchdog checks the shared HTTP endpoint every ten seconds and records recovery attempts in `D:\AI\OpenCode\Runtime\watchdog.log`. `watchdog\Register-OpenCodeWatchdog.ps1` registers the boot task from an elevated shell with `-User DOMAIN\Username`.

For HLV deployments, install the coordinator build that supports `--editor-boot` before registering with `-Coordinator`. The limited boot task runs only OpenCode recovery. It exits when MonitorSession takes over. Windows retries the boot task 15 seconds after sign-out or MonitorSession termination. Keep the Task Scheduler and TerminalServices LocalSessionManager operational logs enabled. The original registration remains available for machines without HLV.

The shared Windows-MCP server identifies windows by process and window ID. Use accessibility inspection, activation, and text editing on elements in the selected window. OpenApp uses exact Windows Start Menu names. The activity indicator spans Windows actions until the active OpenCode turn ends. With multiple simultaneous sessions it clears one second after the last Windows action. Explicitly focusing a window changes focus on the shared desktop. Use the Kali skill for local read-only package and file integrity checks.

The desktop and shared service have separate lifetimes. After a plugin update, wait for idle sessions and no pending permissions or forms, then run `.\OpenCode.cmd service restart` from this workspace. Verify the listener on port 28894 has a new process ID and the service responds. Reopening the desktop alone can leave old plugin code running.

Each tool call gets its own decision, including calls grouped in a single assistant message. A 4B inference and an interactive permission request are separate events. OpenCode can ask for permission on an inspection even when the reviewer reports no risk. A completed shell tool can still have a nonzero exit code.

The autoclassifier checks routine observations locally and sends ambiguous actions only to the resident 4B reviewer. It reuses exact low-risk Git inspection approvals within a task until a failure, a potentially changing action or a new prompt. The reviewer gets the current tool and arguments. Ambiguous actions can include a short goal excerpt for scope. The payload limit is 3,500 UTF-8 bytes. Oversized actions, unavailable reviews and timeouts after 20 seconds of active inference use native approval. Publication and material Guardian findings go straight to review. Relevance advice accompanies results without an extra inference. Approving runs the original action.

Guardian 0.19.0 reports categories. Destructive findings in critical mode block execution. Commit wording and truncation warnings go to the agent. Other findings and classifier requests use native approval.

RTK 1.3.0, Fallow, OSV Scanner, OCR, Snyk Agent Scan 0.7.2, and the ECC CLI are available on the Windows user PATH. After reinstalling the official RTK plugin, run `node tools/InstallRTKPolicy.mjs` to restore the Windows executable check. The hook skips grep and unresolved executables and retains RTK’s permission checks. Use the Open Code Review delegate skill to keep review reasoning on the host model. Pass an explicit configuration path to Agent Scan's inspection command. Snyk verification requires Snyk credentials and sends scan metadata to Snyk.

Crapper, Dryer, and Mutator use a private virtual environment and are available on the Windows user PATH. UML Viewer uses the preinstalled Clojure runtime and existing Java 21. Run `uml-viewer` with an absolute path to the diagram EDN file. Find the installed Matt Pocock workflows under `@matt-pocock` in OpenCode.

## Local reliability checks

The profile reserves 5% of the effective context. At 131,072 tokens the nominal ceiling is 124,518, including the next request. The watchdog verifies AWAC model name, digest and device. A temporary outage retains the cached limit. The helper has an independent budget. With the 27B at 128K, AWAC runs the compact 4B on Intel graphics. At 64K and in standalone Qwen mode it uses the RTX.

General web work starts in the built-in browser. Personal browser requests start in Opera GX. A private tab or signed-in task stays there. Browse checks the local Opera installation, default extension connection and tab inventory. If browser consent is required, enable OpenCode Browse in `opera://extensions` and approve pairing in the popup. The × beside the Windows MCP island cancels input. Request Windows MCP again to resume.

When Desktop browser tools are absent, Compose projects can use `local_browser` for requested app tests. Every call launches fresh Chromium and checks Docker's published loopback ports against the current project directory. Keep the full interaction in one call. Use disposable data. The runner blocks requests to other origins and reports visible controls, assertion results and HTTP statuses without cookies or response bodies. For a fresh installation, install the runtime and matching Chromium shell from PowerShell.

```powershell
$runtime = 'D:\AI\OpenCode\Runtime\tools\local-browser'
npm.cmd install --prefix $runtime --ignore-scripts --save-exact playwright-core@1.65.2
node "$runtime\node_modules\playwright-core\cli.js" install chromium --only-shell
```

Task checkpoints live under `D:\AI\OpenCode\Runtime\state\workflow`. They include a shortened goal, task list, file references, check results and operation fingerprints. Treat these files as private. Recovery checks inactive calls against session history after 90 seconds. Unconfirmed jobs remain blocked. Strategy matching uses normalized inputs and error signatures and can miss new equivalents.

### Acceptance on 19 December 2026

- Desktop CLI 2.6.4, AWAC Qwen 27B at 131,072 and Qwen 4B at 4,096. Tested on one Windows display. The service restarted with 26 Browse tools and 11 Windows MCP tools.
- The installed browser returned an inventory object with a tabs array. After correcting the null-count loop, Desktop listed tabs, opened and closed a blank tab, and verified zero remaining. Opera Browse 0.5.1 returned connected. Launch, relay outage, reconnect and pairing paths used simulated states to preserve the live browser. This sample cannot establish a general browser success rate.
- Native regeneration during a response, manual renames and a delayed title after a vague opening passed. A private server with simulated usage kept 66K and 120K turns and compacted near 124,518 including the following request. Its model catalog followed five simulated capacities from 32K to 256K in under two seconds per change.
- The real island with simulated target input cancelled a drag and queue in 37 ms and movement in 20 ms. Already dispatched native actions cannot be undone.
- For six alternating local trials with an 8,081-token priming request, a real `git branch --show-current` and an 8,102-token follow-up, median AWAC time to first token fell from 7,378 ms with a separate 27B review to 470 ms without it. Each arm had three samples. This 93.6% reduction applies to preapproved inspections. Other shell work still receives review.

Run the targeted Node tests in `acceptance/verification` for autoclassifier, shell-policy, recovery, browser-routing, guardian-desktop-denial and title. Run `windows-mcp-stop.py` in the installed Windows MCP environment. Pass the installed Desktop CLI to `verify-deferred-titles.py --opencode-executable` and to `verify-context-reload.py` followed by the active profile and repository paths.

For rollback, wait for idle sessions and no pending permissions or forms. Restore the maintained files from the saved revision and the matching active profile, shell policy, instructions and Windows MCP script from the deployment backup. Restart both watchdogs and the shared service. Restore only affected files and preserve unrelated changes.


## Public distribution

This export omits the local skill library, training records, held-out conversations and patch archives. Supply your own runtime settings.


## Deployment notes

Local benchmark prompts and deployment evidence are excluded from this public profile.
