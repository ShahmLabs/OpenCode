"""Run the installed Homelab MCP after a per-user release switch."""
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
