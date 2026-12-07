Option Explicit

Dim shell, files, script, command
Set shell = CreateObject("WScript.Shell")
Set files = CreateObject("Scripting.FileSystemObject")
script = files.BuildPath(files.GetParentFolderName(WScript.ScriptFullName), "Watch-OpenCode.ps1")
command = """" & shell.ExpandEnvironmentStrings("%SystemRoot%") & "\System32\WindowsPowerShell\v1.0\powershell.exe""" _
    & " -NoLogo -NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File """ & script & """"
WScript.Quit shell.Run(command, 0, True)
