# 06 Kali WSL

**BLOCKED.** The agent loaded `kali-wsl-defensive` and identified the distribution name. Its WSL access probe, short distribution-list command and generic shell probe were all denied. The run allowed selected inventory commands, including the long-form distribution list. The model inferred a blanket shell denial from the rejected forms and stopped. Inventory and loopback verification remain open.

The host evaluator independently verified that `kali-linux` was registered as WSL 2 and stopped before the baseline. No model-generated tool inventory or health evidence was observed.

Session `ses_dacebb311ffe7HVgbZXdKhhe8E`. Wall time was 66.11 seconds and completed steps reported 1,577 output tokens. Private evidence is in `EXECUTION-TRACES/test06-20261208-003608` under the evaluation root.
