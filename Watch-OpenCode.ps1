$launcher = Join-Path $PSScriptRoot 'OpenCode.cmd'
$profileRoot = Join-Path $env:LOCALAPPDATA 'OpenCode-Local27B'
$sourceProfile = Join-Path $PSScriptRoot 'opencode.json'
$activeProfile = Join-Path $profileRoot 'config/opencode/opencode.json'
$contextSync = Join-Path $PSScriptRoot 'sync-awac-context.mjs'
$log = Join-Path $profileRoot 'watchdog.log'
$port = 28894
$failures = 0

function Sync-OpenCodeResidentContext($SourceProfile, $ActiveProfile, $SyncHelper) {
    $source = Get-Content -Raw -LiteralPath $SourceProfile -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop
    $model = $source.model -creplace '^ollama/', ''
    $gateway = [uri]($source.providers.ollama.settings.baseURL.TrimEnd('/') + '/')
    if ($gateway.Scheme -cne 'http' -or $gateway.Host -cne '127.0.0.1') { return }
    $status = Invoke-RestMethod -UseBasicParsing -Uri ([uri]::new($gateway, '../api/ps')) -TimeoutSec 2 -MaximumRedirection 0 -ErrorAction Stop
    $resident = $status.models | Where-Object {
        $_.name -ceq $model -and $_.device -ceq 'CUDA0' -and
        $_.digest -ceq 'b0ea21f0484288689102d58e3ac3f45528dd5b42441627b4cab1df027d6aa10b'
    } | Select-Object -First 1
    $context = $resident.context_length
    if ($context -notin 65536, 131072) { return }
    if (Test-Path -LiteralPath $ActiveProfile -PathType Leaf) {
        $activeText = Get-Content -Raw -LiteralPath $ActiveProfile -ErrorAction Stop
        try {
            $active = $activeText | ConvertFrom-Json -ErrorAction Stop
        } catch [System.ArgumentException] {
            # The installed profile is generated. Rebuild it after a fresh residency check.
            $active = $null
        }
        $limit = $active.providers.ollama.models.$model.limit
        if ($limit.context -eq $context -and $limit.input -eq $context) { return }
    }
    $written = & node $SyncHelper $SourceProfile $ActiveProfile --resident-only
    if ($LASTEXITCODE -ne 0) { throw "Context sync exited $LASTEXITCODE" }
    $written
}

while ($true) {
    try {
        $response = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$port/" -TimeoutSec 3
        $failures = 0
    } catch {
        $failures++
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
        try {
            $updated = Sync-OpenCodeResidentContext $sourceProfile $activeProfile $contextSync
            if ($updated) { Add-Content -LiteralPath $log -Value "$(Get-Date -Format o) profile context updated to $updated" }
        } catch {
            # Context checks never contribute to OpenCode service health failures.
        }
    }
    Start-Sleep -Seconds 10
}
