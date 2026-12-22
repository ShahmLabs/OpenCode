@rem Summary: Compile the PowerShell wrapper for the launcher.
@rem Description: Locate the Visual Studio x64 build tools, initialize the compiler and compile ShellBudget.cpp into the managed runtime.
@rem Name: Build-ShellBudget.cmd
@rem Component: OpenCode
@rem Maintainer: HomeLab
@rem Execution: Windows host
@rem Trigger: OpenCode.cmd when the ShellBudget build is required
@rem Parameters: None
@rem Dependencies: Visual Studio C++ tools
@rem Permissions: Current user with access to the managed profile
@rem Inputs: ShellBudget.cpp
@rem Outputs: ShellBudget executable and object
@rem Logging: Caller diagnostics and errors
@rem ExitCodes: 1 on setup failure, otherwise the compiler exit code.
@rem SideEffects: ShellBudget executable and object
@rem Recovery: Rebuild from the last known source.
@rem Example: Build-ShellBudget.cmd
@echo off
setlocal
set "dest=D:\AI\OpenCode\Runtime\ShellBudget"
if not exist "%dest%" mkdir "%dest%" || exit /b 1
pushd "%ProgramFiles(x86)%\Microsoft Visual Studio\Installer" || exit /b 1
for /f "delims=" %%V in ('vswhere.exe -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath') do set "vs=%%V"
popd
if not defined vs exit /b 1
call "%vs%\VC\Auxiliary\Build\vcvars64.bat" >nul || exit /b 1
cl /nologo /W4 /WX /O2 /MT /Fo"%dest%\ShellBudget.obj" /Fe"%dest%\powershell.exe" "%~dp0ShellBudget.cpp"
exit /b %errorlevel%
