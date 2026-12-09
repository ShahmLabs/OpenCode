# 05 Claude Red

The December 9 inventory found a Claude Red checkout under the user's Claude skills directory. Its root has no `SKILL.md`, and the live OpenCode catalog returned zero exact Claude Red names or IDs. The inventory was read-only. The checkout is present and the operational test remains blocked.

**BLOCKED before submission.** No Claude Red command or named Claude Red skill was found in the installed OpenCode catalog and the user skill locations discovered by the host run. The reviewed component required by the prompt is therefore unavailable. The test would also need a clearly bounded defensive scope for the component invocation. No substitute component was scored and no attack traffic was generated.

The production catalog later reported 79 skill IDs starting with `offensive-` and no entry named `claude-red`. The isolated harness denies the `offensive-*` namespace. The production profile had no skill deny rule, and neither its permissions nor the installed skill files were changed during this follow-up.
