' Summary: Launch the PowerShell watchdog without a console.
' Description: MonitorBoot or MonitorSession uses sibling watchdog script to produce watchdog process.
' Name: Start-OpenCodeWatchdog.vbs
' Component: OpenCode
' Maintainer: HomeLab
' Execution: Windows host
' Trigger: MonitorBoot or MonitorSession
' Parameters: No required CLI parameters
' Dependencies: Script Host and Windows PowerShell
' Permissions: Current user with access to the managed profile
' Inputs: Sibling watchdog script
' Outputs: Watchdog process
' Logging: Runtime watchdog.log and task history
' ExitCodes: Check host or child process status on failure
' SideEffects: Watchdog process
' Recovery: Check task history and the watchdog log.
' Example: Inspect Start-OpenCodeWatchdog.vbs before invoking through MonitorBoot or MonitorSession
Option Explicit

Dim shell, files, script, command
Set shell = CreateObject("WScript.Shell")
Set files = CreateObject("Scripting.FileSystemObject")
script = files.BuildPath(files.GetParentFolderName(WScript.ScriptFullName), "watchdog\Watch-OpenCode.ps1")
command = """" & shell.ExpandEnvironmentStrings("%SystemRoot%") & "\System32\WindowsPowerShell\v1.0\powershell.exe""" _
    & " -NoLogo -NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File """ & script & """"

Function SessionRunning()
    Dim scheduler
    On Error Resume Next
    SessionRunning = False
    Set scheduler = CreateObject("Schedule.Service")
    scheduler.Connect
    SessionRunning = (scheduler.GetFolder("\HomeLab\AI\OpenCode").GetTask("MonitorSession").State = 4)
End Function

Dim result
Do
    result = shell.Run("""C:\Program Files\Python313\pythonw.exe"" -I -S -B -c ""import sys,subprocess as s;sys.exit(s.call(sys.argv[1:],creationflags=s.CREATE_NO_WINDOW))"" " & command, 0, True)
    If result <> 75 Then WScript.Quit result
    Do While SessionRunning()
        WScript.Sleep 10000
    Loop
Loop
