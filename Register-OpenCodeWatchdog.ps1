param([Parameter(Mandatory)][string]$User)

$ErrorActionPreference = 'Stop'
$script = Join-Path $PSScriptRoot 'Start-OpenCodeWatchdog.vbs'
$action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\wscript.exe" `
    -Argument ('//B //NoLogo "{0}"' -f $script) -WorkingDirectory $PSScriptRoot
$settings = New-ScheduledTaskSettingsSet -Hidden -StartWhenAvailable -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew `
    -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
$principal = New-ScheduledTaskPrincipal -UserId $User -LogonType S4U -RunLevel Limited
$triggers = @((New-ScheduledTaskTrigger -AtStartup), (New-ScheduledTaskTrigger -AtLogOn -User $User))

Register-ScheduledTask -TaskName 'OpenCode Watchdog (Boot)' -Action $action -Trigger $triggers `
    -Principal $principal -Settings $settings `
    -Description 'Recover the local OpenCode service at boot and while the user is signed out.'
