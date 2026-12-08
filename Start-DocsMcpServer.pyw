import os
import subprocess
from pathlib import Path


entry = Path(os.environ["APPDATA"]) / "npm/node_modules/@arabold/docs-mcp-server/dist/index.js"
node = Path(os.environ["ProgramFiles"]) / "nodejs/node.exe"
log_dir = Path(os.environ["LOCALAPPDATA"]) / "DocsMcpServer/background"
log_dir.mkdir(parents=True, exist_ok=True)

with (log_dir / "service.log").open("wb") as log:
    result = subprocess.run(
        [node, entry, "server", "--protocol", "http", "--host", "127.0.0.1",
         "--port", "6280", "--no-telemetry", "--no-logo"],
        stdin=subprocess.DEVNULL,
        stdout=log,
        stderr=subprocess.STDOUT,
        creationflags=subprocess.CREATE_NO_WINDOW,
    )

raise SystemExit(result.returncode or 1)
