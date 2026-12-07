# Local OpenCode profile

Run `opencode` from the directory you want to work in. The launcher uses the shared OpenCode 2.4.5 service and makes this profile's configuration, workflow instructions, and skills available through its private directory under `%LOCALAPPDATA%\OpenCode-Local27B`. The Qwen 27B uses the AWAC gateway on loopback. Each launcher invocation updates the context limit from the active 27B runner and keeps the last known limit when the runner is unavailable. A fresh profile defaults to 65,536 tokens until the first successful check. The 4B model is disabled in OpenCode. After switching AWAC profiles while using the GUI, run `opencode service status` to refresh the shared configuration.

Load one workflow per task. Use Ponytail Lite or Karpathy for routine coding, Matt Pocock for planning, and UB-mode or UB gates when requested. Follow the target repository's instructions. ECC contributes Change Impact and Context and Decisions only. Heydamir Unslop is a UI design skill.

Launch the native Windows app from Start, the taskbar, or `opencode desktop`. This PC's standard OpenCode config, data, cache, and state directories are junctions to the private profile, so direct Desktop launches can find the same service as the web and mobile clients on port 28894.

Pair Android over the tailnet with `opencode pair --url https://pc.example.invalid:8443`. Tailscale Serve proxies port 8443 to OpenCode on loopback. Port 443 is reserved for the existing Nginx Proxy Manager routes.

The hidden `OpenCode Watchdog (Boot)` Windows task starts at boot or sign-in under the user's non-interactive S4U identity, checks the shared HTTP endpoint every ten seconds, and starts the service if it stops. It records recovery attempts in `%LOCALAPPDATA%\OpenCode-Local27B\watchdog.log`. The earlier sign-in-only task is disabled. `Register-OpenCodeWatchdog.ps1` registers the boot task from an elevated shell with `-User DOMAIN\Username`.

Windows-MCP runs over stdio in shared-mouse mode with the desktop ownership overlay disabled. PowerShell and Registry remain excluded. Guardian uses critical preflight mode for high-confidence destructive operations while OpenCode still asks before shell commands. Use the Kali skill for local read-only package and file integrity checks.

RTK 1.3.0, Fallow, OSV Scanner, OCR, Snyk Agent Scan 0.7.2, and the ECC CLI are available on the Windows user PATH. The official RTK plugin is installed in the shared OpenCode profile and rewrites supported tool commands when their permission decision is preserved. Use the Open Code Review delegate skill to keep review reasoning on the host model. Pass an explicit configuration path to Agent Scan's inspection command. Snyk verification requires Snyk credentials and sends scan metadata to Snyk.

Crapper, Dryer, and Mutator use a private virtual environment and are available on the Windows user PATH. UML Viewer uses the preinstalled Clojure runtime and existing Java 21. Run `uml-viewer` with an absolute path to the diagram EDN file. Find the installed Matt Pocock workflows under `@matt-pocock` in OpenCode.
