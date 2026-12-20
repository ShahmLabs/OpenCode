"""
Summary: Verify the active release and run its MCP entry point.
Description: OpenCode MCP startup uses installation manifest to produce local mcp session.
Name: Start-HomelabMcp.pyw
Component: OpenCode
Maintainer: HomeLab
Execution: Windows host
Trigger: OpenCode MCP startup
Parameters: No required CLI parameters
Dependencies: Python and HomeLab Visualizer
Permissions: Current user with access to the managed profile
Inputs: Installation manifest
Outputs: Local MCP session
Logging: Caller diagnostics and errors
ExitCodes: Check host or child process status on failure
SideEffects: Local MCP session
Recovery: Check release integrity and installation state.
Example: Inspect Start-HomelabMcp.pyw before invoking through OpenCode MCP startup
"""
import hashlib
import json
import os
from pathlib import Path
import re
import runpy

root = Path(os.environ["LOCALAPPDATA"]) / "HomelabVisualizer"
state = json.loads((root / "installation.json").read_text(encoding="utf-8-sig"))
active = state["active"]
if state["product"] != "HomelabVisualizer" or not re.fullmatch(r"release-[A-F0-9]{16}", active):
    raise SystemExit("Invalid Homelab installation")
entry = root / active / "homelab_mcp.py"
if hashlib.sha256(entry.read_bytes()).hexdigest() != state["releases"][active][entry.name].lower():
    raise SystemExit("Homelab MCP integrity check failed")
runpy.run_path(str(entry), run_name="__main__")
