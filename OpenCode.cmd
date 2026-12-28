@rem Summary: Prepare the managed profile and run the selected client.
@rem Description: Configure the managed XDG and UV paths, synchronize the workspace profile and start the desktop or command-line client.
@rem Name: OpenCode.cmd
@rem Component: OpenCode
@rem Maintainer: HomeLab
@rem Execution: Windows host
@rem Trigger: Operator or watchdog
@rem Parameters: desktop starts the GUI. service selects the installed service CLI when available. Other arguments pass to the default CLI.
@rem Dependencies: Node.js and OpenCode
@rem Permissions: Current user with access to the managed profile
@rem Inputs: CLI options and workspace configuration
@rem Outputs: Synchronized profile and service or client process
@rem Logging: Caller diagnostics and errors
@rem ExitCodes: Check host or child process status on failure
@rem SideEffects: Synchronized profile and service or client process
@rem Recovery: Stop the service and restore the profile copy.
@rem Example: OpenCode.cmd --version
@echo off
setlocal
set "SHELL=C:\Program Files\PowerShell\7\pwsh.exe"
if not exist "%SHELL%" exit /b 1
set "XDG_CONFIG_HOME=D:\AI\OpenCode\Runtime\config"
set "XDG_DATA_HOME=D:\AI\OpenCode\Runtime\data"
set "XDG_CACHE_HOME=D:\AI\OpenCode\Runtime\cache"
set "XDG_STATE_HOME=D:\AI\OpenCode\Runtime\state"
set "UV_CACHE_DIR=D:\AI\OpenCode\Runtime\uv-cache"
set "UV_TOOL_DIR=D:\AI\OpenCode\Runtime\uv-tools"
set "UV_PYTHON_INSTALL_DIR=D:\AI\OpenCode\Runtime\uv-python"
set "PYTHONUTF8=1"
set "PATH=D:\AI\OpenCode\Runtime\gates\Scripts;D:\AI\OpenCode\Runtime\tools;%PATH%"
set "OPENCODE_EXE=D:\AI\OpenCode\Runtime\node_modules\@opencode\cli-windows-x64-baseline\bin\opencode.exe"
set "OPENCODE_PROFILE=%XDG_CONFIG_HOME%\opencode"
if not exist "%OPENCODE_PROFILE%" mkdir "%OPENCODE_PROFILE%"
if not exist "D:\AI\OpenCode\Runtime\ShellBudget\powershell.exe" (
  call "%~dp0tools\BuildShellBudget.cmd" || exit /b 1
)
if not exist "%OPENCODE_PROFILE%\plugins" (
  mkdir "%OPENCODE_PROFILE%\plugins" || exit /b 1
)
fc /b "%~dp0policies\SkillCatalog.mjs" "%OPENCODE_PROFILE%\plugins\skill-catalog.js" >nul 2>&1
if errorlevel 1 copy /y "%~dp0policies\SkillCatalog.mjs" "%OPENCODE_PROFILE%\plugins\skill-catalog.js" >nul || exit /b 1
fc /b "%~dp0policies\ShellPolicy.mjs" "%OPENCODE_PROFILE%\plugins\shell-policy.js" >nul 2>&1
if errorlevel 1 copy /y "%~dp0policies\ShellPolicy.mjs" "%OPENCODE_PROFILE%\plugins\shell-policy.js" >nul || exit /b 1
fc /b "%~dp0policies\DesktopDenialPolicy.mjs" "%OPENCODE_PROFILE%\plugins\desktop-denial-policy.js" >nul 2>&1
if errorlevel 1 copy /y "%~dp0policies\DesktopDenialPolicy.mjs" "%OPENCODE_PROFILE%\plugins\desktop-denial-policy.js" >nul || exit /b 1
node "%~dp0watchdog\SyncAWACContext.mjs" "%~dp0opencode.json" "%OPENCODE_PROFILE%\opencode.json" || exit /b 1
if exist "%~dp0AGENTS.md" (
fc /b "%~dp0AGENTS.md" "%OPENCODE_PROFILE%\AGENTS.md" >nul 2>&1
if errorlevel 1 copy /y "%~dp0AGENTS.md" "%OPENCODE_PROFILE%\AGENTS.md" >nul || exit /b 1
)
if exist "%~dp0.opencode\skills\" if not exist "%OPENCODE_PROFILE%\skills\" mklink /J "%OPENCODE_PROFILE%\skills" "%~dp0.opencode\skills" >nul || exit /b 1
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
