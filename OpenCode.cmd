@echo off
setlocal
set "XDG_CONFIG_HOME=%LOCALAPPDATA%\OpenCode-Local27B\config"
set "XDG_DATA_HOME=%LOCALAPPDATA%\OpenCode-Local27B\data"
set "XDG_CACHE_HOME=%LOCALAPPDATA%\OpenCode-Local27B\cache"
set "XDG_STATE_HOME=%LOCALAPPDATA%\OpenCode-Local27B\state"
set "UV_CACHE_DIR=%LOCALAPPDATA%\OpenCode-Local27B\uv-cache"
set "UV_TOOL_DIR=%LOCALAPPDATA%\OpenCode-Local27B\uv-tools"
set "UV_PYTHON_INSTALL_DIR=%LOCALAPPDATA%\OpenCode-Local27B\uv-python"
set "PYTHONUTF8=1"
set "PATH=%LOCALAPPDATA%\OpenCode-Local27B\gates\Scripts;%LOCALAPPDATA%\OpenCode-Local27B\tools;%LOCALAPPDATA%\OpenCode-Local27B\node_modules\.bin;%PATH%"
set "OPENCODE_EXE=%LOCALAPPDATA%\OpenCode-Local27B\node_modules\@opencode\cli-windows-x64-baseline\bin\opencode.exe"
set "OPENCODE_PROFILE=%XDG_CONFIG_HOME%\opencode"
if not exist "%OPENCODE_PROFILE%" mkdir "%OPENCODE_PROFILE%"
node "%~dp0sync-awac-context.mjs" "%~dp0opencode.json" "%OPENCODE_PROFILE%\opencode.json" || exit /b 1
fc /b "%~dp0AGENTS.md" "%OPENCODE_PROFILE%\AGENTS.md" >nul 2>&1
if errorlevel 1 copy /y "%~dp0AGENTS.md" "%OPENCODE_PROFILE%\AGENTS.md" >nul || exit /b 1
if not exist "%OPENCODE_PROFILE%\skills\" mklink /J "%OPENCODE_PROFILE%\skills" "%~dp0.opencode\skills" >nul || exit /b 1
if /i "%~1"=="desktop" goto desktop
if /i "%~1"=="--server" goto service_command
if /i "%~1"=="pair" goto service_command
if /i "%~1"=="service" goto service_command
if /i "%~1"=="serve" goto service_command
if /i "%~1"=="api" goto service_command
"%OPENCODE_EXE%" --standalone %*
exit /b %errorlevel%

:service_command
"%OPENCODE_EXE%" %*
exit /b %errorlevel%

:desktop
start "" "%LOCALAPPDATA%\Programs\ai.opencode.desktop\OpenCode.exe"
exit /b %errorlevel%
