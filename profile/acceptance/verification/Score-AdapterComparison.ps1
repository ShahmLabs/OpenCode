<#
.SYNOPSIS
Score the adapter comparison results.
.NOTES
Name: Score-AdapterComparison.ps1
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Manual
Trigger: Developer or acceptance runner
Dependencies: PowerShell and the OpenCode workspace
Permissions: Local evaluator account
Inputs: Score AdapterComparison configuration and local workspace
Outputs: Score AdapterComparison results
Logging: Caller output and diagnostics
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: Runs the local check and may create evidence in the evaluation workspace.
Recovery: Preserve the failing output and repeat with the same inputs.
#>
param(
    [Parameter(Mandatory)]
    [string] $EvidenceDirectory,
    [switch] $BaseOnly
)

$ErrorActionPreference = 'Stop'
$evidence = (Resolve-Path -LiteralPath $EvidenceDirectory).ProviderPath
$expectedTests = [ordered]@{ rollup = 3; 'job-queue' = 3; 'time-windows' = 4 }
$image = 'node@sha256:454d0b047f8c94058fee4e5c4c05c6ff84eb61989321c334cbb6f343f295a9eb'
$container = @('run', '--rm', '--pull', 'never', '--network', 'none', '--read-only', '--user', '1000:1000',
    '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--pids-limit', '64', '--memory', '256m', '--cpus', '1')

function Get-WorkflowScore($Record, [string] $Label) {
    $tag = "$Label-$($Record.task)-seed$($Record.seed)"
    if ($Record.task -eq 'retry_window') {
        $extension = 'py'
        $runtime = 'python@sha256:c5ba3deef00c7758561a0f03c26f44f10589263d40e732b8748e0d1f38f6dd89'
        $check = 'held-out-retry_window.py'
        $command = @('python', '-B', '/verifier.py')
        $pattern = '^(?<name>test_\w+) \(.*\) \.\.\. (?<status>ok|FAIL|ERROR)$'
    } else {
        $extension = 'mjs'
        $runtime = $image
        $check = 'held-out-material-ledger.test.mjs'
        $command = @('node', '--test', '--test-reporter=tap', '/verifier.mjs')
        $pattern = '^(?<status>ok|not ok) \d+ - (?<name>.+)$'
    }
    $module = Get-Item -LiteralPath (Join-Path $evidence "$tag.$extension")
    if ($module.PSIsContainer -or ($module.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "Expected a regular module for $tag."
    }
    $verifier = Join-Path $PSScriptRoot $check
    $output = @(docker.exe @container --mount "type=bind,source=$($module.FullName),target=/lab/$($Record.task).$extension,readonly" `
        --mount "type=bind,source=$verifier,target=/verifier.$extension,readonly" $runtime timeout -k 2 25 @command 2>&1)
    $status = $LASTEXITCODE
    $output | ForEach-Object ToString | Set-Content -LiteralPath (Join-Path $evidence "$tag-score.txt")
    $checks = [ordered]@{}
    foreach ($line in $output) {
        if ($line.ToString() -cmatch $pattern) {
            if ($checks.Contains($Matches.name)) { throw "Duplicate workflow assertion in $tag." }
            $checks[$Matches.name] = $Matches.status -ceq 'ok'
        }
    }
    $passed = @($checks.Values | Where-Object { $_ }).Count
    if ($checks.Count -ne 7 -or $status -ne [int]($passed -lt $checks.Count)) {
        throw "Expected seven independently scored workflow assertions for $tag. See $tag-score.txt."
    }
    [pscustomobject]@{ Fixture = $Record.task; Seed = $Record.seed; PromptSha256 = $Record.prompt_sha256
        Passed = $passed; Total = $checks.Count; Checks = $checks
        DecodeTps = [double]$Record.timings.predicted_per_second }
}

$arms = @('comparison', 'comparison-mtp' | Where-Object { Test-Path -LiteralPath (Join-Path $evidence "$_.json") -PathType Leaf })
if (!$arms.Count) { throw 'No completed comparison was found to score.' }
$summary = foreach ($arm in $arms) {
    $metricsPath = Join-Path $evidence "$arm.json"
    $metrics = Get-Content -LiteralPath $metricsPath -Raw | ConvertFrom-Json
    $models = if ($BaseOnly) { 'base' } else { 'base', 'adapter' }
    $hasWorkflow = @($metrics | Where-Object task -in @('material-ledger','retry_window')).Count -gt 0
    $baseWorkflow = @{}
    foreach ($model in $models) {
        $label = if ($arm -eq 'comparison-mtp') { "$model-mtp" } else { $model }
        $checks = foreach ($name in $expectedTests.Keys) {
            $module = Get-Item -LiteralPath (Join-Path $evidence "$label-$name.mjs")
            $verifier = Get-Item -LiteralPath (Join-Path $PSScriptRoot "held-out-$name.test.mjs")
            $tap = docker.exe @container --mount "type=bind,source=$($module.FullName),target=/lab/$name.mjs,readonly" `
                --mount "type=bind,source=$($verifier.FullName),target=/verifier.mjs,readonly" `
                --env ACCEPTANCE_ROLLUP_MODULE=/lab/rollup.mjs $image timeout -k 2 25 node --test --test-reporter=tap /verifier.mjs
            $exitCode = $LASTEXITCODE
            $tap | Set-Content -LiteralPath (Join-Path $evidence "$label-$name-score.tap")
            if ($exitCode -notin 0, 1) { throw "Offline verifier failed to run for $label/$name (exit $exitCode)." }
            $passLine = @($tap | Select-String '^# pass (\d+)$')
            if ($passLine.Count -ne 1) { throw "Missing test summary for $label/$name." }
            $passed = [int]$passLine[0].Matches[0].Groups[1].Value
            if ($passed -gt $expectedTests[$name]) { throw "Unexpected number of passing tests for $label/$name." }
            $match = @($metrics | Where-Object { $_.model -eq $model -and $_.task -eq $name })
            if ($match.Count -ne 1 -or $match[0].timings.predicted_per_second -le 0) { throw "Missing decode timing for $label/$name." }
            [pscustomobject]@{ Fixture = $name; Passed = $passed; Expected = $expectedTests[$name]
                DecodeTps = [double]$match[0].timings.predicted_per_second; ExitCode = $exitCode }
        }
        $warm = @($checks | Where-Object Fixture -ne 'rollup')
        $workflow = if ($hasWorkflow) {
            foreach ($fixture in 'material-ledger','retry_window') {
                foreach ($seed in 3407,6043) {
                    $match = @($metrics | Where-Object { $_.model -eq $model -and $_.task -eq $fixture -and $_.seed -eq $seed })
                    if ($match.Count -ne 1 -or $match[0].timings.predicted_per_second -le 0 -or
                        $match[0].prompt_sha256 -cnotmatch '^[0-9a-f]{64}$') {
                        throw "Missing workflow evidence for $label/$fixture/$seed."
                    }
                    $receipt = Get-WorkflowScore $match[0] $label
                    $key = "$fixture/$seed"
                    if ($model -eq 'base') {
                        $baseWorkflow[$key] = $receipt
                    } else {
                        $base = $baseWorkflow[$key]
                        if ($base.PromptSha256 -cne $receipt.PromptSha256 -or
                            ($base.Checks.Keys -join "`n") -cne ($receipt.Checks.Keys -join "`n")) {
                            throw "Base and adapter workflow evidence differs for $key."
                        }
                        $receipt | Add-Member -NotePropertyMembers @{
                            Regressions = @($receipt.Checks.Keys | Where-Object { $base.Checks[$_] -and !$receipt.Checks[$_] })
                            Improvements = @($receipt.Checks.Keys | Where-Object { !$base.Checks[$_] -and $receipt.Checks[$_] })
                        }
                    }
                    $receipt
                }
            }
        }
        $toolPath = Join-Path $evidence "$label-tool-use.json"
        $tool = if (Test-Path -LiteralPath $toolPath -PathType Leaf) {
            $cases = @(Get-Content -LiteralPath $toolPath -Raw | ConvertFrom-Json)
            @{ Passed = @($cases | Where-Object passed).Count; Total = $cases.Count }
        }
        $recallPath = Join-Path $evidence "$label-long-context.json"
        $recall = if (Test-Path -LiteralPath $recallPath -PathType Leaf) {
            $result = Get-Content -LiteralPath $recallPath -Raw | ConvertFrom-Json
            @{ Passed = $result.input_verified -eq $true -and $result.passed -eq $true
                InputVerified = $result.input_verified -eq $true; InputTokens = $result.reply.usage.prompt_tokens
                DecodeTps = $result.reply.timings.predicted_per_second; WallSeconds = $result.wall_seconds }
        }
        $row = [pscustomobject]@{ Model = $label; CodingPassed = ($checks.Passed | Measure-Object -Sum).Sum
            CodingTotal = ($checks.Expected | Measure-Object -Sum).Sum
            WarmDecodeMeanTps = ($warm.DecodeTps | Measure-Object -Average).Average
            AllWarmChecksAt40Tps = @($warm | Where-Object DecodeTps -lt 40).Count -eq 0
            ToolUse = $tool; LongContextRecall = $recall; CodingChecks = $checks }
        if ($hasWorkflow) { $row | Add-Member -NotePropertyName WorkflowChecks -NotePropertyValue @($workflow) }
        $row
    }
}
$summary | ConvertTo-Json -Depth 6
