"""Run the scheduled patch check without allocating a visible console."""

import subprocess
import sys
from pathlib import Path

sys.exit(subprocess.call(
    [
        r"C:\Program Files\PowerShell\7\pwsh.exe",
        "-NoProfile", "-NonInteractive", "-File",
        str(Path(__file__).with_name("Update-BrowserPatch.ps1")),
    ],
    creationflags=subprocess.CREATE_NO_WINDOW,
))
