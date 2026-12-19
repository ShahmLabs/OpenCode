@echo off
setlocal
set "dest=%LOCALAPPDATA%\OpenCode-Local27B\ShellBudget"
if not exist "%dest%" mkdir "%dest%" || exit /b 1
pushd "%ProgramFiles(x86)%\Microsoft Visual Studio\Installer" || exit /b 1
for /f "delims=" %%V in ('vswhere.exe -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath') do set "vs=%%V"
popd
if not defined vs exit /b 1
call "%vs%\VC\Auxiliary\Build\vcvars64.bat" >nul || exit /b 1
cl /nologo /W4 /WX /O2 /MT /Fo"%dest%\ShellBudget.obj" /Fe"%dest%\powershell.exe" "%~dp0ShellBudget.cpp"
exit /b %errorlevel%
