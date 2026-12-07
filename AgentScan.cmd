@echo off
setlocal
set "UV_CACHE_DIR=%LOCALAPPDATA%\OpenCode-Local27B\uv-cache"
set "UV_PYTHON_INSTALL_DIR=%LOCALAPPDATA%\OpenCode-Local27B\uv-python"
uvx --offline --python 3.14 snyk-agent-scan@0.7.2 %*
