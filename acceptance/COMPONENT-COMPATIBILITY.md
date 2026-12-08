# Component compatibility

Observed on Windows 11 Pro build 26300, PowerShell 7.7.0, Node v26.14.0 and OpenCode v2.4.5. CLI discovery alone establishes neither skill activation nor successful operation.

| Component group | Evidence and remaining check |
| --- | --- |
| CLI inspection | OSV Scanner 2.7.1, Fallow 3.54.0, Open Code Review 1.14.9 and RTK 1.3.0 returned versions. Confirm real invocation in isolated sessions. The initial evaluator OSV scan parsed three packages and exited 127 because the npm advisory database was absent. After seeding a separate evaluator cache with a pinned public snapshot, the fully offline scan returned 29 advisory records across three packages and exited 1, which indicates findings. Fallow emitted JSON and exited 0 while also reporting two failed finding gates. Agent verdicts need the structured results and stderr. |
| CLI wrappers | Profile contains wrappers for Snyk Agent Scan, Crapper, Mutator, UML Viewer and ECC. Agent Scan verification requires credentials and sends metadata per profile documentation. Dry compatibility inspection uses synthetic fixture inputs only. |
| Workflow skills | Local entries exist for Fallow, Open Code Review delegation, Untangle, Ponytail, Karpathy, UB, Matt Pocock, Impeccable and Unslop. The shared profile exposes a curated Matt Pocock workflow set. Enumerate discoverable IDs from the agent context and score each separately. Claude Red discovery remains unverified. |
| ECC | The CLI help ran. The trace records no Change Impact or Context and Decisions invocation. The isolated run denied durable memory initialization and the ACP client declined the resulting permission request. |
| Kali WSL | The command-guidance session loaded the defensive skill, accessed the WSL 2 guest and confirmed `nmap`, `curl`, `python3` and `git` on the guest PATH. The lab health endpoint was outside the approved inventory commands. |
| Windows-MCP | Profile configures cached Windows-MCP 0.9.1 over stdio with shared mouse mode. PowerShell and Registry are excluded. Test against a guest desktop, with host display and input untouched. |
| Guardian and RTK | Guardian 0.19.0 reported active critical preflight and recorded a denied operation. Separate ACP controls verified rejection and one approved harmless execution. The RTK shim file exists. The shared-desktop enforcement link remains open. [Guardian evidence](BENCHMARK-COMPARISON.md#component-rerun) |

Explicit profile rules allow skills and read/write access to the configured vault memory note, require approval for shell and MCP, and deny subagents. Automatic background compaction has a 10% buffer. These are configured rules. Run-time resolution and cross-tool enforcement still require evidence.

## Workspace locations

The operator designated `C:/Users/LabUser/Desktop/AI` as temporary and requested that the project files eventually live on `D:/`. The OpenCode repository, AWAC candidate directory and its deployment Python, pristine evaluator fixture, checkpoint and saved Ponytail workspace were present after the cleanup. The live OpenCode `skills` junction currently targets `.opencode/skills` in the temporary repository. When moving the project, repoint the junction, update launcher and deployment paths, and verify skill discovery and the AWAC MCP connection from the new location. The evaluator reports and run workspaces are currently under `%LOCALAPPDATA%/OpenCode-Acceptance` and `%LOCALAPPDATA%/OpenCode-Acceptance-Runs`.
