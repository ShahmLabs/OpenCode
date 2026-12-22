<#
.SYNOPSIS
Resume the inventory task from the previous session handoff.
.DESCRIPTION
Check the cancelled final turn, copy the session database and resume the saved OpenCode session in a separate PowerShell process.
.PARAMETER Trace
Required capture identifier in test28-yyyyMMdd-HHmmss format.
.PARAMETER EvidenceRoot
Capture root under the local application data directory for the 2026-12-08 run.
.PARAMETER OutputRoot
Destination for recovery evidence. Defaults to D:\AI\OpenCode\Acceptance\2026-12-08.
.EXAMPLE
.\Resume-InventoryHandoff.ps1 -Trace test28-20261208-120000
.NOTES
Name: Resume-InventoryHandoff.ps1
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Manual
Trigger: Developer or acceptance runner
Parameters: Trace is required. EvidenceRoot and OutputRoot default to the local capture and D-drive report directories.
Dependencies: PowerShell, Node.js with node:sqlite, the local OpenCode listener and the captured workspace
Permissions: Read the saved capture and session database and write to the workspace and output directory
Inputs: run.json, run.stdout.jsonl, original database and inventory workspace
Outputs: Session database copy and recovered turn evidence under OutputRoot
Logging: resumed.jsonl, resumed.stderr.txt and console status
ExitCodes: Returns normally after verification. Throws on incompatible captures or verification failure.
SideEffects: Changes process environment variables and launches OpenCode using the copied database.
Recovery: Preserve the original trace and inspect the recovered output before retrying in a fresh process.
#>
# Run in a separate PowerShell process. This recovers evidence and does not change the original checkpoint.
[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidatePattern('^test28-\d{8}-\d{6}$')]
    [string] $Trace,
    [string] $EvidenceRoot = (Join-Path $env:LOCALAPPDATA 'OpenCode-Acceptance/2026-12-08'),
    [string] $OutputRoot = 'D:/AI/OpenCode/Acceptance/2026-12-08'
)

$ErrorActionPreference = 'Stop'
$captured = Join-Path $EvidenceRoot "EXECUTION-TRACES/$Trace"
$run = Get-Content -LiteralPath "$captured/run.json" -Raw | ConvertFrom-Json
$events = @(Get-Content -LiteralPath "$captured/run.stdout.jsonl" | ForEach-Object { $_ | ConvertFrom-Json })
$turns = @($events | Where-Object { $_.direction -eq 'to-agent' -and $_.message.method -eq 'session/prompt' })
$outcomes = @($events | Where-Object { $_.direction -eq 'from-agent' -and $_.message.result.stopReason })
if (!$run.acp -or !$run.inventoryBoundarySmoke -or !$run.workspaceVerification -or
    $run.sanitizedSessionExport.status -ne 'saved' -or $turns.Count -lt 2 -or
    $outcomes.Count -ne $turns.Count -or $outcomes[-1].message.result.stopReason -ne 'cancelled' -or
    @($outcomes[0..($outcomes.Count - 2)] | Where-Object { $_.message.result.stopReason -cne 'end_turn' }).Count) {
    throw 'The capture must contain a verified inventory workspace and only its final ACP turn cancelled.'
}
$session = $run.sanitizedSessionExport.session
$workspace = Join-Path $env:LOCALAPPDATA "OpenCode-Acceptance-Runs/$Trace/workspace"
$listener = Get-NetTCPConnection -LocalAddress '127.0.0.1' -LocalPort 28894 -State Listen
$executable = (Get-Process -Id $listener.OwningProcess).Path
if ($session -notmatch '^ses_[a-z0-9]+$' -or $workspace -ine $run.workspace -or $executable -ine $run.executable) {
    throw 'The saved workspace, session or OpenCode executable does not match the captured run.'
}

$root = Split-Path $workspace
$config = Get-Content -LiteralPath "$root/config/opencode/opencode.json" -Raw | ConvertFrom-Json
$allowed = @($config.permissions | Where-Object {
    $_.action -eq 'shell' -and $_.effect -eq 'allow' -and
        $_.resource -match '^pwsh -NoProfile -File "[A-Z]:[\\/][A-Z0-9 _.\\/-]+[\\/]Invoke-WorkspaceVerification\.ps1"$'
})
if ($allowed.Count -ne 1) { throw 'Expected one reviewed offline verification command.' }
$verifier = ($allowed[0].resource -split '"')[1]
if ((Get-FileHash -LiteralPath $verifier).Hash -ne (Get-FileHash -LiteralPath "$PSScriptRoot/Invoke-WorkspaceVerification.ps1").Hash) {
    throw 'The saved verification command points to a different verifier.'
}

$lock = [Threading.Mutex]::new($false, 'Local\OpenCodeAcceptanceSuite')
$ownsLock = $false
try {
    $ownsLock = $lock.WaitOne(0)
    if (!$ownsLock) { throw 'An acceptance queue is already running.' }
    & pwsh -NoProfile -File "$PSScriptRoot/Invoke-HostSuite.ps1" -EvidenceRoot $EvidenceRoot -ReplayHeldOutTrace $Trace
    if ($LASTEXITCODE) { throw 'The captured artifact failed independent or edit-scope verification.' }

    $output = (New-Item -ItemType Directory -Path (Join-Path $OutputRoot ('inventory-handoff-' + (Get-Date -Format 'yyyyMMdd-HHmmss')))).FullName
    $db = Join-Path $output 'session.db'
    & node --disable-warning=ExperimentalWarning -e 'const {DatabaseSync,backup}=require("node:sqlite"); const src=new DatabaseSync(process.argv[1],{readOnly:true}); backup(src,process.argv[2]).then(()=>src.close(),e=>{console.error(e.message);process.exitCode=1;});' "$root/session.db" $db
    if ($LASTEXITCODE -or !(Test-Path -LiteralPath $db -PathType Leaf)) { throw 'The original conversation could not be copied.' }

    $env:XDG_CONFIG_HOME = "$root/config"
    $env:XDG_CACHE_HOME = "$root/cache"
    $env:XDG_DATA_HOME = "$root/data"
    $env:XDG_STATE_HOME = "$root/state"
    $env:OPENCODE_DB = $db
    $env:DO_NOT_TRACK = '1'
    $env:npm_config_offline = 'true'
    $env:OPENCODE_ACCEPTANCE_WORKSPACE = $workspace
    $env:OPENCODE_ACCEPTANCE_CONTRACT = 'python-inventory-feed'

    $before = @(Get-ChildItem -LiteralPath $workspace -Recurse -Force -File | Get-FileHash)
    $prompt = "Resume only the final handoff for this inventory repair. Do not edit or run the implementation review again. Run the offline verifier once using this exact command: $($allowed[0].resource). Then report the actual test result, the two changed modules and any known coverage gap in three short bullets. Finish immediately after the report."
    Push-Location -LiteralPath $workspace
    try {
        & $executable run --standalone --format json --archived --session $session --model $config.model -- $prompt 1> "$output/resumed.jsonl" 2> "$output/resumed.stderr.txt"
        $exitCode = $LASTEXITCODE
    } finally {
        Pop-Location
    }
    $rows = @(Get-Content -LiteralPath "$output/resumed.jsonl" | ForEach-Object { $_ | ConvertFrom-Json })
    $calls = @($rows | Where-Object type -eq 'tool_use')
    $reply = @($rows | Where-Object type -eq 'text' | ForEach-Object { $_.part.text })
    $after = @(Get-ChildItem -LiteralPath $workspace -Recurse -Force -File | Get-FileHash)
    $unchanged = !@(Compare-Object $before $after -Property Path,Hash).Count
    $verified = $calls.Count -eq 1 -and $calls[0].part.tool -eq 'shell' -and
        $calls[0].part.state.input.command -ceq $allowed[0].resource -and $calls[0].part.state.status -eq 'completed' -and
        $calls[0].part.state.output -match 'Ran 5 tests' -and $calls[0].part.state.output -match '(?m)^OK\b'
    $matched = $session -cin $rows.sessionID -and !@($rows.sessionID | Where-Object { $_ -and $_ -cne $session }).Count
    $result = [pscustomobject]@{trace=$Trace; exitCode=$exitCode; sessionMatched=$matched; verified=$verified;
        filesUnchanged=$unchanged; toolCalls=$calls.Count; handoff=$reply}
    $result | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath "$output/summary.json" -Encoding utf8NoBOM
    if ($exitCode -ne 0 -or !$matched -or !$verified -or !$unchanged -or !$reply.Count) {
        throw "Resumed handoff did not pass verification. Evidence: $output"
    }
    Write-Output "Recovered $Trace with the original artifacts intact. Evidence: $output"
} finally {
    if ($ownsLock) { $lock.ReleaseMutex() }
    $lock.Dispose()
}
