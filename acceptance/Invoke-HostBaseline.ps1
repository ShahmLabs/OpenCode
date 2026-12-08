# Start one local OpenCode session. Run from the evaluator account.
[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidatePattern('^\d{2}$')]
    [string] $Test,

    [Parameter(Mandatory)]
    [string] $PromptFile,

    [string[]] $AllowedShell = @(),

    [string] $EvidenceRoot = (Join-Path $env:LOCALAPPDATA 'OpenCode-Acceptance/2026-12-08')
)

$ErrorActionPreference = 'Stop'
$base = Join-Path $env:LOCALAPPDATA 'OpenCode-Local27B'
$runRoot = Join-Path $env:LOCALAPPDATA 'OpenCode-Acceptance-Runs'
$run = Join-Path $runRoot ("test$Test-" + [DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss'))
$trace = Join-Path $EvidenceRoot ("EXECUTION-TRACES/" + (Split-Path -Leaf $run))
$document = Get-Content -Raw -LiteralPath $PromptFile
$contract = [regex]::Match($document, '(?ms)^## Execution contract\s*\r?\n.*?(?=^## Prompts)').Value.Trim()
$section = [regex]::Match($document, "(?ms)^## $Test\..*?(?=^## \d{2}\.|\z)").Value.Trim()
if (-not $contract -or -not $section) {
    throw 'Execution contract or numbered prompt was not found.'
}

# A server can outlive its CLI client. Serialize host baselines independently of that client.
$lock = [Threading.Mutex]::new($false, 'Local\OpenCodeAcceptanceHost')
$ownsLock = $false
try {
    $ownsLock = $lock.WaitOne(0)
    if (-not $ownsLock) { throw 'Another host baseline is running.' }
    New-Item -ItemType Directory -Path $run, $trace | Out-Null
    $workspace = & "$PSScriptRoot/Restore-Fixture.ps1" -Destination "$run/workspace" -EvidenceRoot $EvidenceRoot
    $config = "$run/config/opencode"
    $cache = "$run/cache/opencode"
    New-Item -ItemType Directory -Path $config, $cache | Out-Null
    Copy-Item -LiteralPath "$base/config/opencode/AGENTS.md", "$base/config/opencode/plugins" -Destination $config -Recurse
    New-Item -ItemType Junction -Path "$config/skills" -Target (Resolve-Path "$PSScriptRoot/../.opencode/skills").ProviderPath | Out-Null
    Copy-Item -LiteralPath "$base/cache/opencode/npm" -Destination $cache -Recurse

    $profile = Get-Content -Raw -LiteralPath "$base/config/opencode/opencode.json" | ConvertFrom-Json -AsHashtable
    $profile.update = 'disable'
    $profile.automations = $false
    $profile.mcp.servers = [ordered]@{}
    foreach ($action in @('external_directory', 'webfetch', 'websearch', 'generate_image', 'execute', 'edit', 'shell')) {
        $profile.permissions += @{ action = $action; resource = '*'; effect = 'deny' }
    }
    foreach ($command in $AllowedShell) {
        $profile.permissions += @{ action = 'shell'; resource = $command; effect = 'allow' }
    }
    $profile.policies = @(
        @{ action = 'provider.use'; resource = '*'; effect = 'deny' },
        @{ action = 'provider.use'; resource = 'ollama'; effect = 'allow' }
    )
    $profile | ConvertTo-Json -Depth 20 | Set-Content -LiteralPath "$config/opencode.json"

    $env:XDG_CONFIG_HOME = "$run/config"
    $env:XDG_CACHE_HOME = "$run/cache"
    $env:XDG_DATA_HOME = "$run/data"
    $env:XDG_STATE_HOME = "$run/state"
    $env:OPENCODE_DB = "$run/session.db"
    $env:DO_NOT_TRACK = '1'
    $env:npm_config_offline = 'true'
    $env:FALLOW_TELEMETRY_DISABLED = '1'
    $env:FALLOW_UPDATE_CHECK = 'off'
    $env:OSV_SCANNER_LOCAL_DB_CACHE_DIRECTORY = "$EvidenceRoot/osv-cache"
    $env:PATH = "$base/gates/Scripts;$base/tools;$env:PATH"

    $exe = "$base/node_modules/@opencode/cli-windows-x64-baseline/bin/opencode.exe"
    $message = $contract + [Environment]::NewLine + [Environment]::NewLine + $section
    $begin = [DateTime]::UtcNow
    $title = $section.Split("`n", 2)[0].Trim().Substring(3)
    Write-Output "Capturing test $Test under $trace"
    Push-Location -LiteralPath $workspace
    try {
        & $exe run --standalone --format json --thinking --print-logs --model $profile.model --title $title -- $message 1> "$trace/run.stdout.jsonl" 2> "$trace/run.stderr.txt"
        $code = $LASTEXITCODE
    } finally {
        Pop-Location
    }
    @{ beginUtc = $begin.ToString('o'); endUtc = [DateTime]::UtcNow.ToString('o'); exitCode = $code; workspace = $workspace } |
        ConvertTo-Json | Set-Content -LiteralPath "$trace/run.json"
    exit $code
} finally {
    if ($ownsLock) { $lock.ReleaseMutex() }
    $lock.Dispose()
}
