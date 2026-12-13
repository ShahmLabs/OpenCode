#Requires -Version 7.5
$ErrorActionPreference = 'Stop'

$controller = Get-ScheduledTask -TaskPath '\' -TaskName 'Custom - AWAC - Controller'
if ($controller.State -ne 'Ready') { return }

# Only recover a failed launcher. Respect administrative stops and clean exits.
$lastRun = Get-ScheduledTaskInfo -InputObject $controller
if ($lastRun.LastTaskResult -ne 1) { return }
if ((Get-Date) -lt $lastRun.LastRunTime.AddMinutes(2)) { return }

$memory = Get-CimInstance Win32_OperatingSystem
if ($memory.FreePhysicalMemory -lt 2GB / 1KB) { return }

Start-ScheduledTask -InputObject $controller
