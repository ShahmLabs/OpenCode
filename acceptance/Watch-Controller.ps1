<#
.SYNOPSIS
Recover the grouped AWAC controller after a failed launch and cooldown.
.NOTES
Name: Watch-Controller.ps1
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Scheduled
Trigger: \HomeLab\Applications\AWAC\RecoverController
Dependencies: PowerShell and the OpenCode workspace
Permissions: Task Scheduler access to the AWAC group
Inputs: Controller task state, result and last launch time
Outputs: Recovery request for a failed controller
Logging: Caller output and diagnostics
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: Can start the controller task.
Recovery: Inspect controller logs and last task result before any manual restart.
#>
#Requires -Version 7.5
$ErrorActionPreference = 'Stop'

$controller = Get-ScheduledTask -TaskPath '\HomeLab\Applications\AWAC\' -TaskName 'StartController'
if ($controller.State -ne 'Ready') { return }

# Only recover a failed launcher. Respect administrative stops and clean exits.
$lastRun = Get-ScheduledTaskInfo -InputObject $controller
if ($lastRun.LastTaskResult -ne 1) { return }
if ((Get-Date) -lt $lastRun.LastRunTime.AddMinutes(2)) { return }

$memory = Get-CimInstance Win32_OperatingSystem
if ($memory.FreePhysicalMemory -lt 1GB / 1KB) { return }

Start-ScheduledTask -InputObject $controller
