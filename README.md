# Local OpenCode profile

Run `opencode` from the directory you want to work in. The launcher uses OpenCode 2.4.5 in standalone mode and makes this profile's configuration, workflow instructions, and skills available through its private directory under `%LOCALAPPDATA%\OpenCode-Local27B`. The Qwen 27B uses the AWAC gateway on loopback. Each launcher invocation updates the context limit from the active 27B runner and keeps the last known limit when the runner is unavailable. A fresh profile defaults to 65,536 tokens until the first successful check. The 4B model is disabled in OpenCode. After switching AWAC profiles while using the GUI, run `opencode service status` to refresh the shared configuration.

Load one workflow per task. Use Ponytail Lite or Karpathy for routine coding, Matt Pocock for planning, and UB-mode or UB gates when requested. Follow the target repository's instructions. ECC contributes Change Impact and Context and Decisions only. Heydamir Unslop is a UI design skill.

Launch the native Windows app from Start, the taskbar, or `opencode desktop`. This PC's standard OpenCode config, data, cache, and state directories are junctions to the private profile, so direct Desktop launches can find the same service as the web and mobile clients on port 28894.

Windows-MCP runs over stdio with strict desktop control and excludes PowerShell and Registry. Use the Kali skill for local read-only package and file integrity checks.

Fallow, OSV Scanner, and OCR are on the launcher's process PATH. Use the Open Code Review delegate skill to keep review reasoning on the host model. Agent Scan is available via `AgentScan.cmd`. Run its inspection command with an explicit configuration path. Snyk verification requires Snyk credentials and sends scan metadata to Snyk.

Crapper, Dryer, and Mutator are installed in a private virtual environment and available on the launcher PATH. Their help commands were verified. UML Viewer source is staged locally and still requires the Clojure CLI runtime.
