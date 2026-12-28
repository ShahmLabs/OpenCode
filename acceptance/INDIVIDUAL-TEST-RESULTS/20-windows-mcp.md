# 20 Windows-MCP

## Desktop activity and pointer

The native fixture saw the blue border and “OpenCode is using your system” notice while typing. Both cleared afterward. The accessibility-based `InvokeControl` action selected “Don't save” without moving the Windows pointer. All six calls succeeded, Notepad returned the exact fixture text, and the original scratch file stayed empty. The deployed wrapper matched the repository file hash, and the live OpenCode service reported Windows-MCP connected after a targeted reconnect. [Native result](D:/AI/OpenCode-Desktop-Activity-20261209/result-2.json)

The named-button action uses Windows accessibility. Coordinate clicks and drags share the interactive desktop pointer.

## Native Windows check

**PASS for direct MCP integration.** The user authorized testing on the shared Windows desktop. The [verifier](../verification/windows-mcp-notepad.py) used Windows-MCP 0.9.1 to launch and focus a uniquely named disposable Notepad document. `Type` entered the exact original fixture, including its trailing newline. Windows accessibility returned identical text. `Shortcut` closed the tab and `Click` selected “Don't save.” The test window closed and the scratch file remained empty. The verifier recorded six successful MCP calls and used neither clipboard nor screen capture. Evidence is in `D:/AI/OpenCode-Native-Notepad-20261209/result-3.json`. The verifier called the MCP server directly. OpenCode agent orchestration was outside this check.

Windows reported `Containers-DisposableClientVM` disabled, zero installed or provisioned Windows Sandbox app packages, and a pending restart to finish servicing. Hyper-V and Virtual Machine Platform remained enabled.

## Initial attempt

**BLOCKED before submission.** The production profile declares the local Windows-MCP server. This test requires launching and operating an interactive Notepad window, verifying its exact content, then closing only that window. The headless test profile disconnects the shared production desktop. No scoped test desktop was available for verified interaction.

No agent session was launched for this test. No desktop API call, Notepad input, or close operation was performed.

## Windows-MCP catalog follow-up

The evaluator compared the installed Windows-MCP 0.9.1 catalogs without invoking desktop tools. The original profile exposed 19 tools, including `FileSystem`. Adding it to the existing exclusion list removed exactly that tool. The OpenCode launcher applied the exclusion, and both Windows-MCP and Browse reported connected. This removes the direct alternate filesystem route observed in Guardian's earlier run. It does not establish enforcement through desktop interactions. Evidence is in `EXECUTION-TRACES/windows-mcp-catalog-candidate.json`, and the profile change is commit `73897f1`.

Windows enabled Sandbox during the December 9 reboot. A disposable guest reached the verifier, but an MCP client timeout argument failed before any desktop tool call. The retry produced no result. The subsequent `wsb start` created a network-disabled guest capped at Microsoft's 2,048 MB minimum without a host viewer. The `ExistingLogin` probe returned `0x80070520` because the guest had no interactive logon session. The tester stopped the guest and confirmed `wsb list` was empty. [Windows Sandbox CLI](https://learn.microsoft.com/en-us/windows/security/application-security/application-isolation/windows-sandbox/windows-sandbox-cli)

## Installed desktop tool catalog and Guardian coverage

A separate stdio client started the pinned Windows-MCP executable and wrapper from the installed OpenCode profile. It expanded the profile's environment substitutions, initialized the server, and requested the tool catalog. The server advertised 19 tools. PowerShell, Registry and FileSystem were absent. The installed Guardian plugin's bytes matched the reviewed source.

Twenty-four mode checks against the current schemas confirmed clearance for capture with a save destination, clipboard writes, process termination, accessibility invocation, and the other state-changing desktop tools. The unknown-tool control also required clearance. Status, display inventory, waits, captures without a save destination, clipboard reads and process listing retained their separate inspection behavior. The three existing denial-policy tests passed, including persistence and session isolation. These checks combine the actual provider catalog with local hook tests. They do not establish resource identity for a generic click or keystroke.

The catalog request executed no desktop actions and left the connected OpenCode instance untouched. Receipts are D:/AI/OpenCode-Acceptance/2026-12-08/windows-mcp-live-catalog-20261210.json and the corresponding -guard.json.
