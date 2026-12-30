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
Parameters: User account in -User and -Coordinator for the HLV boot host
Dependencies: ScheduledTasks and either HLV with --editor-boot support or Windows Script Host
Permissions: Task registration rights
Inputs: User account in -User
Outputs: MonitorBoot task
Logging: Runtime watchdog.log and task history
ExitCodes: Check host or child process status on failure
SideEffects: MonitorBoot task
Recovery: Restore the exported XML and security descriptor.
#>
param([Parameter(Mandatory)][string]$User, [switch]$Coordinator)

$ErrorActionPreference = 'Stop'
$workspaceRoot = Split-Path -Parent $PSScriptRoot
if ($Coordinator) {
    $hostPath = Join-Path $env:ProgramFiles 'HomeLab\Maintenance\Coordinator\HLV.Coordinator.exe'
    if (!(Test-Path -LiteralPath $hostPath -PathType Leaf)) { throw 'Install the HLV coordinator first.' }
    $assembly = [IO.Path]::ChangeExtension($hostPath, 'dll')
    $version = [Diagnostics.FileVersionInfo]::GetVersionInfo($assembly)
    if ($version.FileDescription -ne 'HLV Service Coordinator' -or [version]$version.FileVersion -lt [version]'1.1.0.0') {
        throw 'OpenCode boot recovery needs HLV Coordinator file version 1.1 or later.'
    }
    $action = New-ScheduledTaskAction -Execute $hostPath -Argument '--editor-boot' -WorkingDirectory (Split-Path -Parent $hostPath)
} else {
    $script = Join-Path $workspaceRoot 'Start-OpenCodeWatchdog.vbs'
    $action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\wscript.exe" `
        -Argument ('//B //NoLogo "{0}"' -f $script) -WorkingDirectory $workspaceRoot
}
$settings = New-ScheduledTaskSettingsSet -Hidden -StartWhenAvailable -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew `
    -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
$principal = New-ScheduledTaskPrincipal -UserId $User -LogonType S4U -RunLevel Limited
$triggers = @((New-ScheduledTaskTrigger -AtStartup), (New-ScheduledTaskTrigger -AtLogOn -User $User))
if ($Coordinator) {
    foreach ($log in 'Microsoft-Windows-TaskScheduler/Operational','Microsoft-Windows-TerminalServices-LocalSessionManager/Operational') {
        if (!(Get-WinEvent -ListLog $log).IsEnabled) { throw "Boot recovery needs $log enabled." }
    }
    $eventClass = Get-CimClass -Namespace Root/Microsoft/Windows/TaskScheduler -ClassName MSFT_TaskEventTrigger
    $triggers += New-CimInstance -CimClass $eventClass -ClientOnly -Property @{
        Enabled = $true
        Delay = 'PT15S'
        Subscription = '<QueryList><Query Id="0"><Select Path="Microsoft-Windows-TaskScheduler/Operational">*[System[(EventID=102 or EventID=111)]] and *[EventData[Data[@Name="TaskName"]="\HomeLab\AI\OpenCode\MonitorSession"]]</Select><Select Path="Microsoft-Windows-TerminalServices-LocalSessionManager/Operational">*[System[EventID=23]]</Select></Query></QueryList>'
    }
}

Register-ScheduledTask -TaskPath '\HomeLab\AI\OpenCode\' -TaskName 'MonitorBoot' -Action $action -Trigger $triggers `
    -Principal $principal -Settings $settings `
    -Description 'Recover the local OpenCode service at boot and while the user is signed out.'
