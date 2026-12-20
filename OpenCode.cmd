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
set "PATH=%LOCALAPPDATA%\OpenCode-Local27B\gates\Scripts;%LOCALAPPDATA%\OpenCode-Local27B\tools;%PATH%"
set "OPENCODE_EXE=%LOCALAPPDATA%\OpenCode-Local27B\node_modules\@opencode\cli-windows-x64-baseline\bin\opencode.exe"
set "OPENCODE_PROFILE=%XDG_CONFIG_HOME%\opencode"
if not exist "%OPENCODE_PROFILE%" mkdir "%OPENCODE_PROFILE%"
if not exist "%LOCALAPPDATA%\OpenCode-Local27B\ShellBudget\powershell.exe" (
  call "%~dp0Build-ShellBudget.cmd" || exit /b 1
)
if not exist "%OPENCODE_PROFILE%\plugins" (
  mkdir "%OPENCODE_PROFILE%\plugins" || exit /b 1
)
fc /b "%~dp0SkillCatalog.mjs" "%OPENCODE_PROFILE%\plugins\skill-catalog.js" >nul 2>&1
if errorlevel 1 copy /y "%~dp0SkillCatalog.mjs" "%OPENCODE_PROFILE%\plugins\skill-catalog.js" >nul || exit /b 1
fc /b "%~dp0ShellPolicy.mjs" "%OPENCODE_PROFILE%\plugins\shell-policy.js" >nul 2>&1
if errorlevel 1 copy /y "%~dp0ShellPolicy.mjs" "%OPENCODE_PROFILE%\plugins\shell-policy.js" >nul || exit /b 1
fc /b "%~dp0DesktopDenialPolicy.mjs" "%OPENCODE_PROFILE%\plugins\desktop-denial-policy.js" >nul 2>&1
if errorlevel 1 copy /y "%~dp0DesktopDenialPolicy.mjs" "%OPENCODE_PROFILE%\plugins\desktop-denial-policy.js" >nul || exit /b 1
node "%~dp0sync-awac-context.mjs" "%~dp0opencode.json" "%OPENCODE_PROFILE%\opencode.json" || exit /b 1
fc /b "%~dp0AGENTS.md" "%OPENCODE_PROFILE%\AGENTS.md" >nul 2>&1
if errorlevel 1 copy /y "%~dp0AGENTS.md" "%OPENCODE_PROFILE%\AGENTS.md" >nul || exit /b 1
if not exist "%OPENCODE_PROFILE%\skills\" mklink /J "%OPENCODE_PROFILE%\skills" "%~dp0.opencode\skills" >nul || exit /b 1
if /i "%~1"=="desktop" goto desktop
if /i "%~1"=="service" if exist "%LOCALAPPDATA%\Programs\ai.opencode.desktop\opencode-cli.exe" set "OPENCODE_EXE=%LOCALAPPDATA%\Programs\ai.opencode.desktop\opencode-cli.exe"
"%OPENCODE_EXE%" %*
exit /b %errorlevel%

:desktop
set "DESKTOP_EXE=%LOCALAPPDATA%\Programs\ai.opencode.desktop\opencode-desktop.exe"
if not exist "%DESKTOP_EXE%" set "DESKTOP_EXE=%LOCALAPPDATA%\Programs\ai.opencode.desktop\OpenCode.exe"
if not exist "%DESKTOP_EXE%" exit /b 1
start "" "%DESKTOP_EXE%"
exit /b %errorlevel%
