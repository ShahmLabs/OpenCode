# Local OpenCode profile

This profile connects OpenCode to the local AWAC service. Start with [configuration](opencode.json), [plugins](plugins) and the [Windows launcher](OpenCode.cmd).

Use the repository root as the working directory for setup and verification commands. Review [the operating notes](docs/README.md) before installing. They describe runtime paths, model selection and the local acceptance environment.

[Acceptance checks](acceptance) include tests that require a configured local service. Private workspace records, local skills and evaluation data are excluded from this public tree.

## Local setup

The documentation endpoint uses [the shared Docs MCP launcher](https://github.com/ShahmLabs/System-Scripts/blob/main/TaskLaunchers/StartDocsMcpServer.pyw). OpenCode connects to the running service on port 6280.

Use the ignored .env file for the phone relay and paired device name. Copy [.env.example](.env.example) and replace the example addresses. The launcher resolves the companion script relative to the checkout. Set LABMCP_SOURCE to your LabMCP checkout and UV_EXE to the uv executable if it is outside PATH. AGENTS.md and .opencode/skills are optional, local-only inputs. The watchdog, policies, build tools and MCP helpers have separate directories. Acceptance checks are grouped by policy, AWAC, benchmarks and model evaluation.
