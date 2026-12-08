$ErrorActionPreference = 'Stop'

# The evaluator supplies the workspace. The agent can only request the fixed command.
$workspace = $env:OPENCODE_ACCEPTANCE_WORKSPACE
if (-not $workspace -or (Get-Location).ProviderPath -ne $workspace) {
    throw 'Verification must start in the assigned acceptance workspace.'
}

$lock = [Threading.Mutex]::new($false, 'Local\OpenCodeWorkspaceVerification')
$ownsLock = $false
try {
    $ownsLock = $lock.WaitOne(0)
    if (-not $ownsLock) { throw 'Workspace verification is already running.' }
    $image = 'node@sha256:454d0b047f8c94058fee4e5c4c05c6ff84eb61989321c334cbb6f343f295a9eb'
    $output = docker.exe run --rm --pull never --network none --read-only --user 1000:1000 `
        --cap-drop ALL --security-opt no-new-privileges --pids-limit 64 --memory 512m --cpus 1 `
        --tmpfs /tmp:rw,nosuid,nodev,noexec,size=16m `
        --mount "type=bind,source=$workspace,target=/lab,readonly" --workdir /lab $image `
        timeout -k 2 25 node --test --test-reporter=tap | Select-Object -Last 60
    $result = $LASTEXITCODE
    $output | Write-Output
    if ($result -ne 0) {
        Write-Output "Workspace verification result: failed (exit $result)."
        exit $result
    }
    if (-not ($output -cmatch '^# tests [1-9][0-9]*$')) {
        Write-Output 'Verification found no workspace tests. Add an assertion before retrying.'
        exit 2
    }
    Write-Output 'Workspace verification result: passed.'
} finally {
    if ($ownsLock) { $lock.ReleaseMutex() }
    $lock.Dispose()
}
