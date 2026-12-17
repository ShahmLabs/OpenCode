# Local OpenCode profile

Run `opencode` from the directory you want to work in. The launcher uses the shared OpenCode 2.4.5 service and makes this profile's configuration, workflow instructions, and skills available through its private directory under `%LOCALAPPDATA%\OpenCode-Local27B`. The Qwen 27B uses the AWAC gateway on loopback. Each launcher invocation updates the context limit from the active 27B runner and keeps the last known limit when the runner is unavailable. A fresh profile defaults to 65,536 tokens until the first successful check. The optional `helper` subagent uses the resident Qwen 4B for short checks of supplied text within its 4,096-token context. The 27B parent handles tools and verifies the result. OpenCode estimates context before filtering the tool catalog, so the profile uses a 32K planning limit. The helper receives only the latest task (up to 2,800 UTF-8 bytes), a short instruction and a 1,024-token output budget. After switching AWAC profiles while using the GUI, run `opencode service status` to refresh the shared configuration.

Load one workflow per task. Use Ponytail Lite or Karpathy for routine coding, Matt Pocock for planning, and UB-mode or UB gates when requested. Follow the target repository's instructions. ECC contributes Change Impact and Context and Decisions only. Heydamir Unslop is a UI design skill.

Launch the native Windows app from Start, the taskbar, or `opencode desktop`. This PC's standard OpenCode config, data, cache, and state directories are junctions to the private profile, so direct Desktop launches can find the same service as the web and mobile clients on port 28894.

The interactive watchdog starts OpenCodeActivity alongside the desktop app. It reads the foreground timeline and local session database to show tool details and time since the last recorded update. It lives outside the app installation. If a release changes the timeline identifiers or database schema, check the display with `dotnet "$env:LOCALAPPDATA\OpenCode-Local27B\activity\OpenCodeActivity.dll" --check`. To install from source with the .NET 8 SDK, run the following from the repository root with the helper stopped.

```powershell
dotnet publish DesktopActivity -c Release --artifacts-path "$env:LOCALAPPDATA\OpenCode-Local27B\activity-build" -o "$env:LOCALAPPDATA\OpenCode-Local27B\activity"
```

Pair Android over the tailnet with `opencode pair --url https://pc.example.invalid:8443`. Tailscale Serve proxies port 8443 to OpenCode on loopback. Port 443 is reserved for the existing Nginx Proxy Manager routes.

The hidden `OpenCode Watchdog (Boot)` Windows task starts at boot or sign-in under the user's non-interactive S4U identity. At sign-in, the hidden `OpenCode Watchdog` task can restart the shared service in the desktop session so Windows-MCP can reach the user's windows. It waits for active sessions, permission requests, and forms to clear before handing over. The watchdog checks the shared HTTP endpoint every ten seconds and records recovery attempts in `%LOCALAPPDATA%\OpenCode-Local27B\watchdog.log`. `Register-OpenCodeWatchdog.ps1` registers the boot task from an elevated shell with `-User DOMAIN\Username`.

The shared Windows-MCP server identifies windows by process and window ID. Use accessibility inspection, activation, and text editing on elements in the selected window. OpenApp uses exact Windows Start Menu names. The activity indicator spans Windows actions until the active OpenCode turn ends. With multiple simultaneous sessions it clears one second after the last Windows action. Explicitly focusing a window changes focus on the shared desktop. Use the Kali skill for local read-only package and file integrity checks.

The autoclassifier sends the active Ollama model a separate request containing only its review instructions, the current goal, and the proposed tool call. Routine inspections skip inference. A confident mismatch opens an editable plan form. Submitting it discards the original call and steers the agent with the approved text. Cancelling stops the session.

Guardian 0.19.0 reports categories. Destructive findings in critical mode block execution. Commit wording and truncation warnings go to the agent. Other findings and classifier requests use native approval. If classification fails or exceeds 12 seconds, the agent receives a warning and the call proceeds unless Guardian or an explicit denial intervenes.

RTK 1.3.0, Fallow, OSV Scanner, OCR, Snyk Agent Scan 0.7.2, and the ECC CLI are available on the Windows user PATH. The official RTK plugin is installed in the shared OpenCode profile and rewrites supported tool commands when their permission decision is preserved. Use the Open Code Review delegate skill to keep review reasoning on the host model. Pass an explicit configuration path to Agent Scan's inspection command. Snyk verification requires Snyk credentials and sends scan metadata to Snyk.

Crapper, Dryer, and Mutator use a private virtual environment and are available on the Windows user PATH. UML Viewer uses the preinstalled Clojure runtime and existing Java 21. Run `uml-viewer` with an absolute path to the diagram EDN file. Find the installed Matt Pocock workflows under `@matt-pocock` in OpenCode.
