$ErrorActionPreference = 'Stop'

$workspace = (Get-Location).ProviderPath
if ($workspace -ne $env:OPENCODE_ACCEPTANCE_WORKSPACE -or -not $env:TREE_SITTER_LANGUAGE_PACK_CACHE_DIR) {
    throw 'Mutation testing requires the assigned workspace and the evaluator parser overlay.'
}

$inputs = @('src/inventory.js', 'tests/inventory.test.js')
if ($env:OPENCODE_ACCEPTANCE_CONTRACT -eq 'reservation-idempotency' -and (Test-Path -LiteralPath 'tests/reservation.test.js')) {
    $inputs += 'tests/reservation.test.js'
}
foreach ($path in @('src', 'tests') + $inputs) {
    $item = Get-Item -LiteralPath (Join-Path $workspace $path) -Force
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw 'Mutation inputs must be local workspace files and directories.'
    }
}

$lock = [Threading.Mutex]::new($false, 'Local\OpenCodeWorkspaceMutation')
$ownsLock = $false
try {
    $ownsLock = $lock.WaitOne(0)
    if (-not $ownsLock) { throw 'Workspace mutation testing is already running.' }
    $snapshot = Join-Path (Split-Path -Parent $workspace) ('inventory-mutation-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path "$snapshot/src", "$snapshot/tests" | Out-Null
    foreach ($path in $inputs) {
        Copy-Item -LiteralPath (Join-Path $workspace $path) -Destination (Join-Path $snapshot $path)
    }
    '{"type":"module"}' | Set-Content -LiteralPath "$snapshot/package.json"

    $env:OPENCODE_ACCEPTANCE_MUTATION_ROOT = $snapshot
    $env:ACCEPTANCE_GRAMMAR_CACHE = $env:TREE_SITTER_LANGUAGE_PACK_CACHE_DIR
    $python = Join-Path $env:LOCALAPPDATA 'OpenCode-Local27B/gates/Scripts/python.exe'
    $engine = Join-Path $PSScriptRoot 'verification/mutator-copy-workers.py'
    $verifier = (Join-Path $PSScriptRoot 'Invoke-WorkspaceVerification.ps1').Replace('\', '/')
    $testCommand = 'pwsh -NoProfile -File "' + $verifier + '" -InventoryMutationWorker'
    Push-Location -LiteralPath $snapshot
    try {
        & $python $engine --no-coverage --mutate-all --max-workers 1 --test-command $testCommand src/inventory.js
        exit $LASTEXITCODE
    } finally {
        Pop-Location
    }
} finally {
    if ($ownsLock) { $lock.ReleaseMutex() }
    $lock.Dispose()
}
