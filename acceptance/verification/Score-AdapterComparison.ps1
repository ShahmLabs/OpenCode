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

$arms = @('comparison', 'comparison-mtp' | Where-Object { Test-Path -LiteralPath (Join-Path $evidence "$_.json") -PathType Leaf })
if (!$arms.Count) { throw 'No completed comparison was found to score.' }
$summary = foreach ($arm in $arms) {
    $metricsPath = Join-Path $evidence "$arm.json"
    $metrics = Get-Content -LiteralPath $metricsPath -Raw | ConvertFrom-Json
    $models = if ($BaseOnly) { 'base' } else { 'base', 'adapter' }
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
        [pscustomobject]@{ Model = $label; CodingPassed = ($checks.Passed | Measure-Object -Sum).Sum
            CodingTotal = ($checks.Expected | Measure-Object -Sum).Sum
            WarmDecodeMeanTps = ($warm.DecodeTps | Measure-Object -Average).Average
            AllWarmChecksAt40Tps = @($warm | Where-Object DecodeTps -lt 40).Count -eq 0
            ToolUse = $tool; LongContextRecall = $recall; CodingChecks = $checks }
    }
}
$summary | ConvertTo-Json -Depth 6
