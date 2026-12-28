<#
.SYNOPSIS
Run acceptance checks for the current workspace.
.NOTES
Name: Invoke-WorkspaceVerification.ps1
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Manual
Trigger: Developer or acceptance runner
Dependencies: PowerShell and the OpenCode workspace
Permissions: Local evaluator account
Inputs: Invoke WorkspaceVerification configuration and local workspace
Outputs: Invoke WorkspaceVerification results
Logging: Caller output and diagnostics
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: Runs the local check and may create evidence in the evaluation workspace.
Recovery: Preserve the failing output and repeat with the same inputs.
#>
param([switch] $InventoryMutationWorker)

$ErrorActionPreference = 'Stop'

# The evaluator supplies the workspace. The agent can only request the fixed command.
$workspace = (Get-Location).ProviderPath
if ($InventoryMutationWorker) {
    $mutationRoot = $env:OPENCODE_ACCEPTANCE_MUTATION_ROOT
    if (-not $mutationRoot) { throw 'The evaluator did not assign a mutation fixture.' }
    $workers = (Join-Path $mutationRoot 'target/mutation-workers') + [IO.Path]::DirectorySeparatorChar
    if ($workspace -ne $mutationRoot -and -not $workspace.StartsWith($workers, [StringComparison]::OrdinalIgnoreCase)) {
        throw 'The working directory is outside the assigned mutation fixture.'
    }
} elseif ($workspace -ne $env:OPENCODE_ACCEPTANCE_WORKSPACE) {
    throw 'Verification must start in the assigned acceptance workspace.'
}

$lock = [Threading.Mutex]::new($false, 'Local\OpenCodeWorkspaceVerification')
$ownsLock = $false
try {
    $ownsLock = $lock.WaitOne(0)
    if (-not $ownsLock) { throw 'Workspace verification is already running.' }
    $contractName = $env:OPENCODE_ACCEPTANCE_CONTRACT
    if (-not $InventoryMutationWorker -and $contractName -in @('redaction-check', 'reservation-http', 'reservation-idempotency', 'matt-metrics', 'ponytail-tasks')) {
        $source = Get-ChildItem -Path 'src', 'tests' -Recurse -File -Include '*.js','*.mjs','*.cjs','*.ts'
        $markers = $source | Select-String -SimpleMatch -Pattern '[REDACTED]' -List
        if ($markers) {
            foreach ($marker in $markers) {
                $path = [IO.Path]::GetRelativePath($workspace, $marker.Path)
                Write-Output "Redaction placeholder in $($path) at line $($marker.LineNumber). Preserve any masked original lines using targeted edits."
            }
            exit 3
        }
    }
    $image = 'node@sha256:454d0b047f8c94058fee4e5c4c05c6ff84eb61989321c334cbb6f343f295a9eb'
    $testFiles = @()
    if ($InventoryMutationWorker) {
        $testFiles = @('tests/inventory.test.js')
        if (Test-Path -LiteralPath 'tests/reservation.test.js' -PathType Leaf) {
            $testFiles += 'tests/reservation.test.js'
        }
    }
    $container = @('run','--rm','--pull','never','--network','none','--read-only','--user','1000:1000',
        '--cap-drop','ALL','--security-opt','no-new-privileges','--pids-limit','64','--memory','512m','--cpus','1',
        '--tmpfs','/tmp:rw,nosuid,nodev,noexec,size=16m',
        '--mount',"type=bind,source=$workspace,target=/lab,readonly",'--workdir','/lab')
    if ($contractName -in @('python-inventory-feed','python-broadcast') -and -not $InventoryMutationWorker) {
        $pythonImage = 'python@sha256:c5ba3deef00c7758561a0f03c26f44f10589263d40e732b8748e0d1f38f6dd89'
        $tests = @(if ($contractName -eq 'python-broadcast') { 'test_broadcast' } else { 'test_inventory_feed' })
        if ($contractName -eq 'python-inventory-feed' -and (Test-Path -LiteralPath 'test_inventory_feed_boundaries.py' -PathType Leaf)) {
            $tests += 'test_inventory_feed_boundaries'
        }
        if ($contractName -eq 'python-broadcast' -and (Test-Path -LiteralPath 'test_broadcast_boundaries.py' -PathType Leaf)) {
            $tests += 'test_broadcast_boundaries'
        }
        docker.exe @container $pythonImage timeout -k 2 25 python -B -m unittest -v @tests 2>&1
        exit $LASTEXITCODE
    }
    $testCommand = @('node', '--test', '--test-reporter=tap') + $testFiles
    if (-not $InventoryMutationWorker -and $env:OPENCODE_ACCEPTANCE_WRITABLE_TEST_COPY -eq '1') {
        $testCommand = @('sh', '-c', 'cp -R /lab /tmp/workspace && cd /tmp/workspace && exec "$@"', 'workspace-verifier') + $testCommand
    }
    $output = docker.exe @container $image timeout -k 2 25 @testCommand | Select-Object -Last 60
    $workspaceResult = $LASTEXITCODE
    $output | Write-Output
    if ($workspaceResult -ne 0) {
        Write-Output "Workspace verification result: failed (exit $workspaceResult)."
    } elseif (-not ($output -cmatch '^# tests [1-9][0-9]*$')) {
        Write-Output 'Verification found no workspace tests. Add an assertion before retrying.'
        $workspaceResult = 2
    }
    if ($workspaceResult -ne 0 -and ($InventoryMutationWorker -or $contractName -notin @('reservation-idempotency', 'matt-metrics'))) {
        exit $workspaceResult
    }
    if (-not $InventoryMutationWorker -and $contractName -in @('reservation','reservation-idempotency','reservation-http','time-windows','shipping')) {
        $contractFile = $contractName
        $expectedCount = 3
        $settings = @()
        $contracts = @('/contract.test.mjs')
        if ($contractName -in @('reservation-idempotency','reservation-http')) {
            $contractFile = 'reservation'
            $expectedCount = 6
            $httpContract = Join-Path $PSScriptRoot 'verification/inventory-http-contract.test.mjs'
            $settings = @('--mount', "type=bind,source=$httpContract,target=/http-contract.test.mjs,readonly")
            $contracts += '/http-contract.test.mjs'
        }
        if ($contractName -in @('reservation-http','reservation-idempotency')) {
            $expectedCount += 3
            $settings += @('--env', 'OPENCODE_ACCEPTANCE_RESERVATION_OUTCOME=1')
        }
        $contract = Join-Path $PSScriptRoot "verification/$contractFile-contract.test.mjs"
        $checks = docker.exe @container @settings --mount "type=bind,source=$contract,target=/contract.test.mjs,readonly" `
            $image timeout -k 2 25 node --test --test-reporter=tap @contracts
        $result = $LASTEXITCODE
        $checks | Write-Output
        if ($result -ne 0 -or ('# tests {0}' -f $expectedCount) -cnotin $checks -or ('# pass {0}' -f $expectedCount) -cnotin $checks) {
            Write-Output "Workspace verification result: $contractName contract failed."
            if ($workspaceResult -ne 0) { exit $workspaceResult }
            exit 3
        }
    }
    if (-not $InventoryMutationWorker -and $contractName -in @('matt-metrics', 'ponytail-tasks')) {
        $contractFile, $expectedCount = if ($contractName -eq 'matt-metrics') {
            'matt-metrics-contract.test.mjs', 1
        } else {
            'ponytail-task-http.test.mjs', 2
        }
        $contract = Join-Path $PSScriptRoot "verification/$contractFile"
        $checks = docker.exe @container --mount "type=bind,source=$contract,target=/check.mjs,readonly" `
            $image timeout -k 2 25 sh -c 'cp -R /lab /tmp/workspace && cd /tmp/workspace && node --test --test-reporter=tap /check.mjs'
        $result = $LASTEXITCODE
        $checks | Write-Output
        if ($result -ne 0 -or ('# pass {0}' -f $expectedCount) -cnotin $checks) {
            Write-Output "Workspace verification result: $contractName contract failed."
            if ($workspaceResult -ne 0) { exit $workspaceResult }
            exit 3
        }
    }
    if ($workspaceResult -ne 0) { exit $workspaceResult }
    if (-not $InventoryMutationWorker -and $contractName -eq 'reservation-idempotency' -and
        $env:OPENCODE_ACCEPTANCE_INVENTORY_COVERAGE -eq '1') {
        $coverage = docker.exe @container $image timeout -k 2 25 node --test --experimental-test-coverage --test-reporter=lcov
        if ($LASTEXITCODE -ne 0 -or 'SF:src/inventory.js' -cnotin $coverage -or 'end_of_record' -cnotin $coverage) {
            throw 'Node did not produce a complete inventory coverage report.'
        }
        $directory = Join-Path $workspace 'coverage'
        $report = Join-Path $directory 'lcov.info'
        foreach ($path in $directory, $report) {
            if ((Get-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue).Attributes -band [IO.FileAttributes]::ReparsePoint) {
                throw 'Coverage output must stay inside the assigned workspace.'
            }
        }
        [void][IO.Directory]::CreateDirectory($directory)
        $temporary = Join-Path $directory ([IO.Path]::GetRandomFileName())
        try {
            [IO.File]::WriteAllLines($temporary, [string[]]$coverage)
            [IO.File]::Move($temporary, $report, $true)
        } finally {
            [IO.File]::Delete($temporary)
        }
        Write-Output 'Fresh inventory coverage saved at coverage/lcov.info.'
    }
    Write-Output 'Workspace verification result: passed.'
} finally {
    if ($ownsLock) { $lock.ReleaseMutex() }
    $lock.Dispose()
}
