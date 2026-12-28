<#
.SYNOPSIS
Register the boot monitor with limited privileges.
.DESCRIPTION
Use user account in -user to produce monitorboot task.
.EXAMPLE
Get-Help .\Register-OpenCodeWatchdog.ps1 -Full
.NOTES
Name: Register-OpenCodeWatchdog.ps1
Component: OpenCode
Maintainer: HomeLab
Execution: Windows host
Trigger: Operator installation
Parameters: User account in -User
Dependencies: ScheduledTasks and Windows Script Host
Permissions: Task registration rights
Inputs: User account in -User
Outputs: MonitorBoot task
Logging: Runtime watchdog.log and task history
ExitCodes: Check host or child process status on failure
SideEffects: MonitorBoot task
Recovery: Restore the exported XML and security descriptor.
#>
param([Parameter(Mandatory)][string]$User)

$ErrorActionPreference = 'Stop'
$workspaceRoot = Split-Path -Parent $PSScriptRoot
$script = Join-Path $workspaceRoot 'Start-OpenCodeWatchdog.vbs'
$action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\wscript.exe" `
    -Argument ('//B //NoLogo "{0}"' -f $script) -WorkingDirectory $workspaceRoot
$settings = New-ScheduledTaskSettingsSet -Hidden -StartWhenAvailable -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew `
    -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
$principal = New-ScheduledTaskPrincipal -UserId $User -LogonType S4U -RunLevel Limited
$triggers = @((New-ScheduledTaskTrigger -AtStartup), (New-ScheduledTaskTrigger -AtLogOn -User $User))

Register-ScheduledTask -TaskPath '\HomeLab\AI\OpenCode\' -TaskName 'MonitorBoot' -Action $action -Trigger $triggers `
    -Principal $principal -Settings $settings `
    -Description 'Recover the local OpenCode service at boot and while the user is signed out.'
