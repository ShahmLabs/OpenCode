<#
.SYNOPSIS
Check service health and synchronize the resident context.
.DESCRIPTION
Use profile and loopback service responses to produce watchdog log and service recovery.
.EXAMPLE
Get-Help .\Watch-OpenCode.ps1 -Full
.NOTES
Name: Watch-OpenCode.ps1
Component: OpenCode
Maintainer: HomeLab
Execution: Windows host
Trigger: MonitorBoot or MonitorSession
Parameters: No required CLI parameters
Dependencies: OpenCode.cmd and Node.js
Permissions: Current user with access to the managed profile
Inputs: Profile and loopback service responses
Outputs: Watchdog log and service recovery
Logging: Runtime watchdog.log and task history
ExitCodes: Check host or child process status on failure
SideEffects: Watchdog log and service recovery
Recovery: Stop both tasks before manual maintenance.
#>
param(
    [switch]$SinglePass,
    [ValidateRange(0,2)][int]$PriorFailures = 0,
    [switch]$SessionReady
)
$workspaceRoot = Split-Path -Parent $PSScriptRoot
$launcher = Join-Path $workspaceRoot 'OpenCode.cmd'
$profileRoot = 'D:\AI\OpenCode\Runtime'
$sourceProfile = Join-Path $workspaceRoot 'opencode.json'
$activeProfile = Join-Path $profileRoot 'config/opencode/opencode.json'
$contextSync = Join-Path $PSScriptRoot 'SyncAWACContext.mjs'
$log = Join-Path $profileRoot 'watchdog.log'
$port = 28894
$failures = $PriorFailures
$interactiveSession = [Diagnostics.Process]::GetCurrentProcess().SessionId
$checkInteractiveListener = $interactiveSession -gt 0 -and !$SessionReady

function Test-OpenCodeIdle($ProfileRoot, $Port) {
    $service = Get-Content -Raw -LiteralPath "$ProfileRoot/config/opencode/service.json" -ErrorAction Stop |
        ConvertFrom-Json -ErrorAction Stop
    if (!$service.password) { return $false }
    $credential = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes("opencode:$($service.password)"))
    foreach ($path in 'session/active', 'permission/request', 'form') {
        $reply = Invoke-RestMethod -UseBasicParsing -Uri "http://127.0.0.1:$Port/api/$path" `
            -Headers @{ Authorization = "Basic $credential" } -TimeoutSec 3 -MaximumRedirection 0 -ErrorAction Stop
        if ($null -eq $reply.data) { return $false }
        if ($reply.data -is [array]) {
            if ($reply.data.Count) { return $false }
        } elseif (@($reply.data.PSObject.Properties | Where-Object Name).Count) {
            return $false
        }
    }
    return $true
}

function Sync-OpenCodeResidentContext($SourceProfile, $ActiveProfile, $SyncHelper) {
    $source = Get-Content -Raw -LiteralPath $SourceProfile -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop
    $model = ($source.model -creplace '^ollama/', '').Split('#')[0]
    $gateway = [uri]($source.providers.ollama.settings.baseURL.TrimEnd('/') + '/')
    if ($gateway.Scheme -cne 'http' -or $gateway.Host -cne '127.0.0.1') { return }
    $status = Invoke-RestMethod -UseBasicParsing -Uri ([uri]::new($gateway, '../api/ps')) -TimeoutSec 2 -MaximumRedirection 0 -ErrorAction Stop
    $resident = $status.models | Where-Object {
        $_.device -ceq 'CUDA0' -and (($_.name -ceq $model -and
        $_.digest -ceq 'b0ea21f0484288689102d58e3ac3f45528dd5b42441627b4cab1df027d6aa10b') -or
        ($_.name -ceq 'OS-Software/Qwen4-35B-A3B-Heretic-v3:ud-iq4_xs' -and
         $_.digest -ceq '40c7bdd2fd62becb73f69e1a2b921892047deff976376091ceba6419f8064e01'))
    } | Select-Object -First 1
    $context = $resident.context_length
    if ($context -le 0) { return }
    $model = $resident.name
    $limits = $source.providers.ollama.models.$model.limit
    foreach ($cap in @($limits.context, $limits.input)) {
        if ($cap -gt 0 -and $cap -lt $context) { $context = $cap }
    }
    if (Test-Path -LiteralPath $ActiveProfile -PathType Leaf) {
        $activeText = Get-Content -Raw -LiteralPath $ActiveProfile -ErrorAction Stop
        try {
            $active = $activeText | ConvertFrom-Json -ErrorAction Stop
        } catch [System.ArgumentException] {
            # The installed profile is generated. Rebuild it after a fresh residency check.
            $active = $null
        }
        $limit = $active.providers.ollama.models.$model.limit
        $buffer = if ($context -eq 131072) { '15%' } else { '5%' }
        if ($limit.context -eq $context -and $limit.input -eq $context -and
            $active.compaction.auto -eq $true -and $active.compaction.buffer -eq $buffer) { return }
    }
    $written = & node $SyncHelper $SourceProfile $ActiveProfile --resident-only
    if ($LASTEXITCODE -ne 0) { throw "Context sync exited $LASTEXITCODE" }
    $written
}

while ($true) {
    if ($interactiveSession -eq 0) {
        try {
            $scheduler = New-Object -ComObject Schedule.Service -ErrorAction Stop
            $scheduler.Connect()
            if ($scheduler.GetFolder('\HomeLab\AI\OpenCode').GetTask('MonitorSession').State -eq 4) {
                # The launcher watches for sign-out without keeping PowerShell resident.
                exit 75
            }
        } catch {
            # Keep monitoring if Task Scheduler is unavailable.
        }
    }
    try {
        $null = Invoke-WebRequest -Method Head -UseBasicParsing -Uri "http://127.0.0.1:$port/" -TimeoutSec 3
        $failures = 0
    } catch {
        $failures++
        $checkInteractiveListener = $interactiveSession -gt 0
        $listener = Get-NetTCPConnection -State Listen -LocalAddress '127.0.0.1' -LocalPort $port -ErrorAction SilentlyContinue
        $command = $null
        if (!$listener) {
            $command = 'start'
        } elseif ($failures -ge 3) {
            $process = Get-Process -Id $listener.OwningProcess -ErrorAction SilentlyContinue
            if ($process.Path -like "$profileRoot\node_modules\@opencode\*\opencode.exe" -or
                $process.Path -like "$env:APPDATA\ai.opencode.desktop\cli\*\opencode-cli.exe") {
                $command = 'restart'
            }
        }
        if ($command) {
            try {
                & $launcher service $command *> $null
                $exitCode = $LASTEXITCODE
                Add-Content -LiteralPath $log -Value "$(Get-Date -Format o) service $command exited $exitCode"
            } catch {
                Add-Content -LiteralPath $log -Value "$(Get-Date -Format o) service $command failed: $($_.Exception.Message)"
            }
            $failures = 0
        }
    }
    if ($failures -eq 0) {
        if ($checkInteractiveListener) {
            try {
                $listener = Get-NetTCPConnection -State Listen -LocalAddress '127.0.0.1' -LocalPort $port -ErrorAction Stop
                $process = Get-Process -Id $listener.OwningProcess -ErrorAction Stop
                if ($process.SessionId -eq $interactiveSession) {
                    $checkInteractiveListener = $false
                } elseif ($process.SessionId -eq 0 -and $process.ProcessName -in @('opencode', 'opencode-cli') -and
                          (Test-OpenCodeIdle $profileRoot $port)) {
                    $checkInteractiveListener = $false
                    & $launcher service restart *> $null
                    Add-Content -LiteralPath $log -Value "$(Get-Date -Format o) interactive service handoff exited $LASTEXITCODE"
                }
            } catch {
                # Retry on a later healthy iteration without interrupting active work.
            }
        }
        try {
            $updated = Sync-OpenCodeResidentContext $sourceProfile $activeProfile $contextSync
            if ($updated) { Add-Content -LiteralPath $log -Value "$(Get-Date -Format o) profile context updated to $updated" }
        } catch {
            # Context checks never contribute to OpenCode service health failures.
            if ($SinglePass) { exit 11 }
        }
    }
    if ($SinglePass) {
        # Let HLV poll in-process after handoff. Retry while a busy boot session still owns the listener.
        if ($checkInteractiveListener -or $failures) { exit 10 }
        exit 0
    }
    Start-Sleep -Seconds 10
}
