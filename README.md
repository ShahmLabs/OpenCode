# Local OpenCode profile

Run `OpenCode.cmd` from this folder. The launcher uses OpenCode 2.4.5 in standalone mode, stores its user data under `%LOCALAPPDATA%\OpenCode-Local27B`, and starts in this workspace so OpenCode discovers `.opencode/skills`. The default model is the existing Qwen 27B served by the AWAC gateway on loopback. Sampling and context settings come from the existing serving stack.

Load one workflow per task. Use Ponytail Lite or Karpathy for routine coding, Matt Pocock for planning, and UB-mode or UB gates when requested. Follow the target repository's instructions. ECC contributes Change Impact and Context and Decisions only. Heydamir Unslop is a UI design skill.

Windows-MCP runs over stdio with strict desktop control and excludes PowerShell and Registry. Use the Kali skill for local read-only package and file integrity checks.

Fallow, OSV Scanner, and OCR are on the launcher's process PATH. Use the Open Code Review delegate skill to keep review reasoning on the host model. Agent Scan is available via `AgentScan.cmd`. Run its inspection command with an explicit configuration path. Snyk verification requires Snyk credentials and sends scan metadata to Snyk.

Crapper, Dryer, and Mutator are installed in a private virtual environment and available on the launcher PATH. Their help commands were verified. UML Viewer source is staged locally and still requires the Clojure CLI runtime.
