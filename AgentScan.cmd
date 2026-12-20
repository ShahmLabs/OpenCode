@rem Summary: Launch the scanner from the isolated environment.
@rem Description: Manual uses scanner command line to produce scan results.
@rem Name: AgentScan.cmd
@rem Component: OpenCode
@rem Maintainer: HomeLab
@rem Execution: Windows host
@rem Trigger: Manual
@rem Parameters: Scanner command line
@rem Dependencies: Agent Scan executable
@rem Permissions: Current user with access to the managed profile
@rem Inputs: Scanner command line
@rem Outputs: Scan results
@rem Logging: Caller diagnostics and errors
@rem ExitCodes: Check host or child process status on failure
@rem SideEffects: Scan results
@rem Recovery: Review scanner diagnostics.
@rem Example: Inspect AgentScan.cmd before invoking through Manual
@echo off
setlocal
"D:\AI\OpenCode\Runtime\agent-scan\Scripts\snyk-agent-scan.exe" %*
