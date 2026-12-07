$launcher = Join-Path $PSScriptRoot 'OpenCode.cmd'
$profileRoot = Join-Path $env:LOCALAPPDATA 'OpenCode-Local27B'
$log = Join-Path $profileRoot 'watchdog.log'
$port = 28894
$failures = 0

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
    Start-Sleep -Seconds 10
}
