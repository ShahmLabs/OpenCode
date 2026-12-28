@rem Summary: Launch the scanner from the isolated environment.
@rem Description: Run the installed Snyk Agent Scan executable from the managed environment with all supplied arguments.
@rem Name: AgentScan.cmd
@rem Component: OpenCode
@rem Maintainer: HomeLab
@rem Execution: Windows host
@rem Trigger: Manual
@rem Parameters: All arguments pass through unchanged. The scanner supplies defaults.
@rem Dependencies: Agent Scan executable
@rem Permissions: Current user with access to the managed profile
@rem Inputs: Scanner command line
@rem Outputs: Scan results
@rem Logging: Caller diagnostics and errors
@rem ExitCodes: Returns the scanner exit code.
@rem SideEffects: Scan results
@rem Recovery: Review scanner diagnostics.
@rem Example: AgentScan.cmd --help
@echo off
setlocal
"D:\AI\OpenCode\Runtime\agent-scan\Scripts\snyk-agent-scan.exe" %*
