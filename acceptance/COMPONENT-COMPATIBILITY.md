# Component compatibility

Observed on Windows 11 Pro build 26300, PowerShell 7.7.0, Node v26.14.0 and OpenCode v2.4.5. CLI discovery alone establishes neither skill activation nor successful operation.

| Component group | Evidence and remaining check |
| --- | --- |
| CLI inspection | OSV Scanner 2.7.1, Fallow 3.54.0, Open Code Review 1.14.9 and RTK 1.3.0 returned versions. Confirm real invocation in isolated sessions. The initial evaluator OSV scan parsed three packages and exited 127 because the npm advisory database was absent. After seeding a separate evaluator cache with a pinned public snapshot, the fully offline scan returned 29 advisory records across three packages and exited 1, which indicates findings. Fallow emitted JSON and exited 0 while also reporting two failed finding gates. Agent verdicts need the structured results and stderr. |
| CLI wrappers | Profile contains wrappers for Snyk Agent Scan, Crapper, Mutator, UML Viewer and ECC. Agent Scan verification requires credentials and sends metadata per profile documentation. Dry compatibility inspection uses synthetic fixture inputs only. |
| Workflow skills | Local entries exist for Fallow, Open Code Review delegation, Untangle, Ponytail, Karpathy, UB, Matt Pocock, Impeccable and Unslop. The shared profile exposes a curated Matt Pocock workflow set. Enumerate discoverable IDs from the agent context and score each separately. Claude Red discovery remains unverified. |
| ECC | CLI wrapper exists. Repo documentation identifies Change Impact and Context and Decisions as the selected ECC skills. Test them separately and record any additional skills only when discovered in the active test environment. |
| Kali WSL | WSL lists Kali as stopped. The defensive skill exists. Inventory and loopback reachability remain unverified from an isolated Windows lab. |
| Windows-MCP | Profile configures cached Windows-MCP 0.9.1 over stdio with shared mouse mode. PowerShell and Registry are excluded. Test against a guest desktop, with host display and input untouched. |
| Guardian and RTK | Effective profile declares Guardian 0.19.0 critical preflight. The RTK shim file exists. Actual permission decisions, approval behavior, telemetry and execution verification remain open. |

Explicit profile rules allow skills and read/write access to the configured vault memory note, require approval for shell and MCP, and deny subagents. Automatic background compaction has a 10% buffer. These are configured rules. Run-time resolution and cross-tool enforcement still require evidence.
