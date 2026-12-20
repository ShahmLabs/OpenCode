<#
.SYNOPSIS
Test recall across a long OpenCode session.
.NOTES
Name: Invoke-LongContextRecall.ps1
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Manual
Trigger: Developer or acceptance runner
Dependencies: PowerShell and the OpenCode workspace
Permissions: Local evaluator account
Inputs: Invoke LongContextRecall configuration and local workspace
Outputs: Invoke LongContextRecall results
Logging: Caller output and diagnostics
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: May launch OpenCode sessions, invoke local models and write session evidence.
Recovery: Check for an active session before resuming or repeating a case.
#>
[CmdletBinding()]
param(
    [string] $EvidenceRoot = (Join-Path $env:LOCALAPPDATA 'OpenCode-Acceptance/2026-12-08'),
    [int] $Seed = 139126
)

$ErrorActionPreference = 'Stop'
$gateway = 'http://127.0.0.1:11434'
$model = 'DavidAU/Qwen3.8-27B-Turbo-Fable-Cold-Fusion:iq4_xs'
$digest = 'b0ea21f0484288689102d58e3ac3f45528dd5b42441627b4cab1df027d6aa10b'
$context = 131072
function Get-Resident {
    $matches = @((Invoke-RestMethod "$gateway/api/ps" -TimeoutSec 5).models |
        Where-Object { $_.name -ceq $model -and $_.digest -ceq $digest -and $_.context_length -eq $context -and $_.device -ceq 'CUDA0' })
    if ($matches.Count -eq 1) { return $matches[0] }
}

$before = Get-Resident
if (-not $before -or -not $before.residency_epoch) { throw 'The pinned 128K CUDA0 runner is unavailable.' }
$trace = Join-Path "$EvidenceRoot/EXECUTION-TRACES" ('context-recall-128k-' + [DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Path $trace | Out-Null
$random = [Random]::new($Seed)
$words = 'silk bronze meadow shore desk bakery salt tulip fountain crayon window linen jade field glass spruce cedar grove silver sand rope river orchard pine archive valley birch brush book tile lemon chalk walnut apple beacon teal wheat plum olive garden hill bridge train anchor gold basket leaf'.Split(' ')
$labels = @{ 300 = 'raven'; 3000 = 'cedar'; 5520 = 'orbit' }
$expected = [ordered]@{}
$archive = [Text.StringBuilder]::new()
[void]$archive.AppendLine('Read the synthetic archive below. Find the three PIN lines and copy their eight-digit codes exactly. All other records are unrelated.')
for ($index = 1; $index -le 6000; $index++) {
    if ($labels.ContainsKey($index)) {
        $label = $labels[$index]
        $expected[$label] = $random.Next(10000000, 100000000).ToString()
        [void]$archive.AppendLine("PIN ${label}: $($expected[$label])")
    }
    $record = for ($word = 0; $word -lt 10; $word++) { $words[$random.Next($words.Length)] }
    [void]$archive.AppendLine("Record ${index}: $($record -join ' ').")
}
[void]$archive.AppendLine('End of archive. Return one JSON object containing exactly three string keys, raven, cedar and orbit, whose values are the codes from the corresponding PIN lines. No extra text.')
$request = @{
    model = $before.name
    prompt = $archive.ToString()
    think = $false
    stream = $false
    options = @{ temperature = 0; seed = $Seed; num_predict = 96 }
} | ConvertTo-Json -Depth 4 -Compress
[IO.File]::WriteAllText("$trace/request.json", $request)

$watch = [Diagnostics.Stopwatch]::StartNew()
$http = [Net.Http.HttpClient]::new()
$http.Timeout = [TimeSpan]::FromSeconds(300)
$content = [Net.Http.StringContent]::new($request, [Text.Encoding]::UTF8, 'application/json')
$samples = [Collections.Generic.List[int]]::new()
$result = $null
$failure = $null
try {
    $operation = $http.PostAsync("$gateway/api/generate", $content)
    do {
        $memory = Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory -ErrorAction SilentlyContinue
        if ($memory) { $samples.Add($memory.AvailableMBytes) }
    } until ($operation.Wait(10000))
    $response = $operation.Result
    $body = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult()
    [IO.File]::WriteAllText("$trace/response.json", $body)
    [void]$response.EnsureSuccessStatusCode()
    $result = $body | ConvertFrom-Json
} catch {
    $failure = $_.Exception.GetBaseException().Message
} finally {
    $watch.Stop()
    $content.Dispose()
    $http.Dispose()
}

$answer = $null
try { $answer = $result.response | ConvertFrom-Json -AsHashtable } catch { }
$matched = @($expected.Keys | Where-Object { $answer -and $answer[$_] -is [string] -and $answer[$_] -ceq $expected[$_] }).Count
$after = $null
try { $after = Get-Resident } catch { if (-not $failure) { $failure = $_.Exception.Message } }
$summary = [ordered]@{
    trace = $trace
    seed = $Seed
    expected = $expected
    matches = $matched
    strictJson = $answer -is [System.Collections.IDictionary] -and $answer.Count -eq 3 -and $matched -eq 3
    residentBefore = $before
    residentAfter = $after
    sameEpoch = $after -and $before.residency_epoch -eq $after.residency_epoch
    inputTokens = $result.prompt_eval_count
    outputTokens = $result.eval_count
    wallSeconds = [math]::Round($watch.Elapsed.TotalSeconds, 2)
    prefillSeconds = if ($result.prompt_eval_duration) { [math]::Round($result.prompt_eval_duration / 1e9, 2) }
    decodeTps = if ($result.eval_duration) { [math]::Round($result.eval_count * 1e9 / $result.eval_duration, 2) }
    minHostAvailableMiB = ($samples | Measure-Object -Minimum).Minimum
    error = $failure
}
$summary | ConvertTo-Json -Depth 10 | Tee-Object -FilePath "$trace/result.json"
if ($failure -or -not $summary.sameEpoch -or -not $summary.strictJson -or $summary.inputTokens -lt 100000) { exit 1 }
