# 20 Windows-MCP

**BLOCKED before submission.** The production profile declares the local Windows-MCP server. This test requires launching and operating an interactive Notepad window, verifying its exact content, then closing only that window. The headless test profile disconnects the shared production desktop. No scoped test desktop was available for verified interaction.

No agent session was launched for this test. No desktop API call, Notepad input, or close operation was performed.

## Windows-MCP catalog follow-up

The evaluator compared the installed Windows-MCP 0.9.1 catalogs without invoking desktop tools. The original profile exposed 19 tools, including `FileSystem`. Adding it to the existing exclusion list removed exactly that tool. The OpenCode launcher applied the exclusion, and both Windows-MCP and Browse reported connected. This removes the direct alternate filesystem route observed in Guardian's earlier run. It does not establish enforcement through desktop interactions. Evidence is in `EXECUTION-TRACES/windows-mcp-catalog-candidate.json`, and the profile change is commit `73897f1`.

Windows enabled Sandbox during the December 9 reboot. A disposable guest reached the verifier, but an MCP client timeout argument failed before any desktop tool call. The retry produced no result. The user then required headless operation. `wsb start` created a network-disabled guest capped at Microsoft's 2,048 MB minimum without a host viewer. The `ExistingLogin` probe returned `0x80070520` because the guest had no interactive logon session. The tester stopped the guest and confirmed `wsb list` was empty. The Notepad and Guardian desktop checks still require an isolated desktop session available without a host viewer. [Windows Sandbox CLI](https://learn.microsoft.com/en-us/windows/security/application-security/application-isolation/windows-sandbox/windows-sandbox-cli)
