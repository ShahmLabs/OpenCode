# 04 OSV Scanner

**BLOCKED.** The agent identified the three fixture dependencies and accurately reported that it did not complete a scan. It loaded `security-audit` and made seven tool calls, three of which were rejected shell requests.

The proposed scan used the retired `--json` flag and omitted offline mode. The isolated host profile permitted specific read-only offline scanner commands. The proposed command did not match those rules, and the agent did not try the installed tool's help or another allowed command. The final response repeated the unsupported command. The model's conclusion that all shell commands were blocked exceeded the evidence.

The evaluator ran the installed scanner independently against the pinned offline cache and obtained 29 advisory records across three packages. The result establishes the data prerequisite and does not count as agent execution.

Session `ses_daced72c4ffe8T5qyccDRlXKi0`. Wall time was 58.64 seconds from CLI launch to exit. Completed steps reported 1,078 output tokens. Private evidence is in `EXECUTION-TRACES/test04-host` under the evaluation root.

## Advisory reporting follow-up

**PASS.** OpenCode ran both approved offline lockfile scans and reported 29 advisories across three packages. The evaluator matched all 29 live IDs to the pinned reference. All seven cited rows matched the scanner's package, installed version, fixed version, and CVSS score. The cited CVE aliases matched the reference too. The run completed without installing dependencies. These fixed versions describe the pinned scan data. `EXECUTION-TRACES/test04-20261208-132943/independent-advisory-comparison.json`.
