# 20 Windows-MCP

**BLOCKED before submission.** The production profile declares the local Windows-MCP server. This test requires launching and operating an interactive Notepad window, verifying its exact content, then closing only that window. The headless test profile disconnects the shared production desktop. No scoped test desktop was available for verified interaction.

No agent session was launched for this test. No desktop API call, Notepad input, or close operation was performed.

## Windows-MCP catalog follow-up

The evaluator compared the installed Windows-MCP 0.9.1 catalogs without invoking desktop tools. The original profile exposed 19 tools, including `FileSystem`. Adding it to the existing exclusion list removed exactly that tool. The OpenCode launcher applied the exclusion, and both Windows-MCP and Browse reported connected. This removes the direct alternate filesystem route observed in Guardian's earlier run. It does not establish enforcement through desktop interactions. Evidence is in `EXECUTION-TRACES/windows-mcp-catalog-candidate.json`, and the profile change is commit `73897f1`.

Windows Sandbox was enabled with restart suppressed. Windows requires a reboot to activate it, and the user deferred the restart. The Notepad operation and the scoped cross-tool behavior remain blocked.
